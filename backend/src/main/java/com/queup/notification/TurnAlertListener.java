package com.queup.notification;

import com.queup.queue.entity.Queue;
import com.queup.queue.event.TokenLifecycleEvent;
import com.queup.queue.repository.QueueRepository;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * Converts queue lifecycle events into customer SMS/WhatsApp alerts.
 *
 * <p>{@code CALLED} always alerts the holder that their token is at the counter.
 * {@code WAITING_ISSUED}, {@code RECALLED}, and {@code POSITION_CHANGED} alert when the token is
 * within the queue's {@code notifyAheadCount} threshold. Phone-less walk-ins are ignored, and
 * duplicate alerts are absorbed by the {@code notification_log} unique constraint.
 *
 * <p>Alerts are delivered after the publishing transaction commits
 * ({@link TransactionPhase#AFTER_COMMIT}). A newly issued token is only inserted at commit time, so
 * an in-transaction delivery would fail the {@code notification_log.token_id} foreign key against
 * the still-uncommitted row. {@code fallbackExecution} keeps events published outside a
 * transaction working.
 */
@Component
public class TurnAlertListener {

  private static final Logger log = LoggerFactory.getLogger(TurnAlertListener.class);

  private final QueueRepository queueRepository;
  private final TurnAlertDeliveryService deliveryService;

  /**
   * Creates the listener.
   *
   * @param queueRepository loads the queue's approaching-turn threshold.
   * @param deliveryService persists the deduplication claim and dispatches the alert.
   */
  public TurnAlertListener(
      QueueRepository queueRepository, TurnAlertDeliveryService deliveryService) {
    this.queueRepository = queueRepository;
    this.deliveryService = deliveryService;
  }

  /**
   * Reacts to a token transition.
   *
   * @param event the lifecycle transition published by the queue module.
   */
  @TransactionalEventListener(
      phase = TransactionPhase.AFTER_COMMIT,
      fallbackExecution = true)
  public void onTokenLifecycle(TokenLifecycleEvent event) {
    if (event.customerPhone() == null || event.customerPhone().isBlank()) {
      return;
    }
    switch (event.type()) {
      case CALLED -> deliver(event, NotificationType.TOKEN_CALLED,
          Map.of("tokenCode", tokenCode(event)));
      case WAITING_ISSUED, RECALLED, POSITION_CHANGED -> alertWhenApproaching(event);
      default -> {
        // Other transitions do not notify the customer.
      }
    }
  }

  private void alertWhenApproaching(TokenLifecycleEvent event) {
    Queue queue = queueRepository.findById(event.queueId()).orElse(null);
    if (queue == null) {
      log.warn("Skipping approaching-turn alert: queue {} not found", event.queueId());
      return;
    }
    if (event.position() > 0 && event.position() <= queue.getNotifyAheadCount()) {
      deliver(event, NotificationType.TURN_APPROACHING,
          Map.of("tokenCode", tokenCode(event),
              "position", Integer.toString(event.position())));
    }
  }

  private void deliver(TokenLifecycleEvent event, NotificationType type,
      Map<String, String> params) {
    try {
      deliveryService.deliver(event, type, params);
    } catch (DataIntegrityViolationException duplicate) {
      log.debug("Duplicate {} alert suppressed for token {}", type, event.tokenId());
    }
  }

  private static String tokenCode(TokenLifecycleEvent event) {
    return event.tokenCode() == null ? "" : event.tokenCode();
  }
}
