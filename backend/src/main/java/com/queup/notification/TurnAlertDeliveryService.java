package com.queup.notification;

import com.queup.notification.entity.NotificationLog;
import com.queup.notification.repository.NotificationLogRepository;
import com.queup.queue.event.TokenLifecycleEvent;
import com.queup.queue.repository.QueueTokenRepository;
import java.time.OffsetDateTime;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Claims and delivers a single turn alert in its own transaction.
 *
 * <p>The {@code UNIQUE(token_id, channel, event_type)} constraint on {@code notification_log} is
 * the deduplication gate. The claim row is flushed <em>before</em> the provider is called, so two
 * consumers reacting to the same transition can never both send. {@link Propagation#REQUIRES_NEW}
 * keeps a duplicate-key collision or a transport failure from marking the queue transaction that
 * published the event as rollback-only.
 */
@Service
public class TurnAlertDeliveryService {

  private static final Logger log = LoggerFactory.getLogger(TurnAlertDeliveryService.class);
  private static final String STATUS_SENT = "SENT";
  private static final String STATUS_FAILED = "FAILED";

  private final NotificationDispatcher notificationDispatcher;
  private final NotificationLogRepository notificationLogRepository;
  private final QueueTokenRepository queueTokenRepository;
  private final String channel;

  /**
   * Creates the delivery service.
   *
   * @param notificationDispatcher routes the alert to the active provider.
   * @param notificationLogRepository persists the deduplication claim.
   * @param queueTokenRepository supplies the token reference for the log foreign key.
   * @param channel the active provider channel recorded on the log row.
   */
  public TurnAlertDeliveryService(
      NotificationDispatcher notificationDispatcher,
      NotificationLogRepository notificationLogRepository,
      QueueTokenRepository queueTokenRepository,
      @Value("${queup.notification.default-channel:dev}") String channel) {
    this.notificationDispatcher = notificationDispatcher;
    this.notificationLogRepository = notificationLogRepository;
    this.queueTokenRepository = queueTokenRepository;
    this.channel = channel;
  }

  /**
   * Claims the alert, dispatches it, and records the provider reference.
   *
   * <p>A provider failure is captured as {@code FAILED} and logged; it never propagates. A
   * duplicate claim propagates a {@code DataIntegrityViolationException} so the caller can treat
   * it as the deduplication path.
   *
   * @param event the lifecycle transition that triggered the alert.
   * @param type the alert kind, stored as {@code notification_log.event_type}.
   * @param params template parameters rendered by the provider.
   */
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void deliver(TokenLifecycleEvent event, NotificationType type,
      Map<String, String> params) {
    NotificationLog entry = new NotificationLog();
    entry.setToken(queueTokenRepository.getReferenceById(event.tokenId()));
    entry.setChannel(channel);
    entry.setEventType(type.name());
    entry.setStatus(STATUS_SENT);
    entry.setSentAt(OffsetDateTime.now());
    // Flush now: the unique constraint must reject a duplicate before anything is sent.
    notificationLogRepository.saveAndFlush(entry);

    try {
      String providerRef =
          notificationDispatcher.send(
              new NotificationOutbound(event.customerPhone(), type, params));
      entry.setProviderRef(providerRef);
      notificationLogRepository.saveAndFlush(entry);
    } catch (RuntimeException sendFailure) {
      log.error("{} alert for token {} failed on channel {}",
          type, event.tokenId(), channel, sendFailure);
      entry.setStatus(STATUS_FAILED);
      notificationLogRepository.saveAndFlush(entry);
    }
  }
}
