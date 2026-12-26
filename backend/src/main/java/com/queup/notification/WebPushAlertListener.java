package com.queup.notification;

import com.queup.queue.entity.Queue;
import com.queup.queue.event.TokenLifecycleEvent;
import com.queup.queue.event.TokenSwapEvent;
import com.queup.queue.repository.QueueRepository;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * Delivers browser Web Push notifications for queue lifecycle alerts and token swap events after
 * the publishing transaction commits.
 *
 * <p>Runs alongside {@link TurnAlertListener} without interfering with SMS/dev channel logs:
 * deduplicated alerts use {@code channel = "web_push"} in {@code notification_log}.
 */
@Component
public class WebPushAlertListener {

  private static final Logger log = LoggerFactory.getLogger(WebPushAlertListener.class);
  private static final List<Integer> URGENT_VIBRATE = List.of(300, 120, 300, 120, 500);
  private static final List<Integer> GENTLE_VIBRATE = List.of(180, 100, 180);
  private static final List<Integer> SWAP_VIBRATE = List.of(200, 100, 200);

  private final WebPushProperties properties;
  private final WebPushService webPushService;
  private final QueueRepository queueRepository;

  /** Creates the Web Push event listener. */
  public WebPushAlertListener(
      WebPushProperties properties,
      WebPushService webPushService,
      QueueRepository queueRepository) {
    this.properties = properties;
    this.webPushService = webPushService;
    this.queueRepository = queueRepository;
  }

  /**
   * Sends Web Push alerts on token called, recalled, or entering the approaching-turn window.
   *
   * @param event committed token lifecycle transition.
   */
  @TransactionalEventListener(
      phase = TransactionPhase.AFTER_COMMIT,
      fallbackExecution = true)
  public void onTokenLifecycle(TokenLifecycleEvent event) {
    if (!properties.isEnabled()
        || event.customerPhone() == null
        || event.customerPhone().isBlank()) {
      return;
    }
    String code = safeCode(event.tokenCode());
    String ticketUrl = "/tickets/" + event.tokenId();

    switch (event.type()) {
      case CALLED -> {
        if (claimOnce(event, NotificationType.TOKEN_CALLED.name())) {
          webPushService.sendToPhone(
              event.customerPhone(),
              new WebPushPayload(
                  "It's your turn! Token " + code,
                  "Please proceed to the counter now.",
                  ticketUrl,
                  "queup-token-" + event.tokenId() + "-called",
                  NotificationType.TOKEN_CALLED.name(),
                  true,
                  URGENT_VIBRATE));
        }
      }
      case RECALLED -> webPushService.sendToPhone(
          event.customerPhone(),
          new WebPushPayload(
              "Recalled! Token " + code,
              "Your token is being recalled to the counter now.",
              ticketUrl,
              "queup-token-" + event.tokenId() + "-recalled",
              NotificationType.TOKEN_RECALLED.name(),
              true,
              URGENT_VIBRATE));
      case WAITING_ISSUED, POSITION_CHANGED -> alertWhenApproaching(event, code, ticketUrl);
      default -> {
        // Other transitions do not trigger Web Push alerts.
      }
    }
  }

  /**
   * Sends Web Push alerts for incoming token swap offers and confirmed swap acceptances.
   *
   * @param event committed token swap transition.
   */
  @TransactionalEventListener(
      phase = TransactionPhase.AFTER_COMMIT,
      fallbackExecution = true)
  public void onTokenSwap(TokenSwapEvent event) {
    if (!properties.isEnabled()
        || event.customerPhone() == null
        || event.customerPhone().isBlank()) {
      return;
    }
    String ticketUrl = "/tickets/" + event.tokenId();

    if (event.status() == TokenSwapEvent.Status.REQUESTING
        && event.role() == TokenSwapEvent.Role.TARGET) {
      String ownCode = safeCode(event.tokenCode());
      String peerCode = safeCode(event.peerTokenCode());
      webPushService.sendToPhone(
          event.customerPhone(),
          new WebPushPayload(
              "Swap offer for token " + ownCode,
              "Ticket " + peerCode + " wants to swap to position #" + event.position() + ".",
              ticketUrl,
              "queup-swap-" + event.requestId(),
              "SWAP_OFFER",
              true,
              SWAP_VIBRATE));
      return;
    }

    if (event.status() == TokenSwapEvent.Status.ACCEPTED
        && event.role() == TokenSwapEvent.Role.REQUESTER) {
      String newCode = safeCode(event.tokenCode());
      String peerCode = safeCode(event.peerTokenCode());
      webPushService.sendToPhone(
          event.customerPhone(),
          new WebPushPayload(
              "Swap accepted! New token " + newCode,
              "Your swap with " + peerCode + " is confirmed (position #" + event.position() + ").",
              ticketUrl,
              "queup-swap-accepted-" + event.requestId(),
              "SWAP_ACCEPTED",
              false,
              GENTLE_VIBRATE));
    }
  }

  private void alertWhenApproaching(TokenLifecycleEvent event, String code, String ticketUrl) {
    Queue queue = queueRepository.findById(event.queueId()).orElse(null);
    if (queue == null) {
      log.warn("Skipping Web Push approaching alert: queue {} not found", event.queueId());
      return;
    }
    if (event.position() > 0 && event.position() <= queue.getNotifyAheadCount()) {
      if (claimOnce(event, NotificationType.TURN_APPROACHING.name())) {
        String body =
            event.position() == 1
                ? "You're next in line! Head toward the counter."
                : event.position() + " turns ahead in " + queue.getName() + ".";
        webPushService.sendToPhone(
            event.customerPhone(),
            new WebPushPayload(
                "Almost your turn! Token " + code,
                body,
                ticketUrl,
                "queup-token-" + event.tokenId() + "-approaching",
                NotificationType.TURN_APPROACHING.name(),
                false,
                GENTLE_VIBRATE));
      }
    }
  }

  private boolean claimOnce(TokenLifecycleEvent event, String eventType) {
    try {
      webPushService.claimAlert(event.tokenId(), eventType);
      return true;
    } catch (DataIntegrityViolationException duplicate) {
      log.debug("Duplicate web_push {} alert suppressed for token {}", eventType, event.tokenId());
      return false;
    }
  }

  private static String safeCode(String tokenCode) {
    return tokenCode == null ? "" : tokenCode;
  }
}
