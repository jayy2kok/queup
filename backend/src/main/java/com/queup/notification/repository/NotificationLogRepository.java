package com.queup.notification.repository;

import com.queup.notification.entity.NotificationLog;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

/** Data access for {@link NotificationLog}. */
public interface NotificationLogRepository extends JpaRepository<NotificationLog, UUID> {

  /**
   * Dedup pre-check; the {@code UNIQUE(token_id, channel, event_type)} constraint is the
   * backstop.
   */
  boolean existsByTokenIdAndChannelAndEventType(UUID tokenId, String channel, String eventType);

  /** Whether the token was ever sent a TURN_APPROACHING alert (blocks swapping once alerted). */
  boolean existsByTokenIdAndEventType(UUID tokenId, String eventType);

  /** Every alert recorded for one token. */
  List<NotificationLog> findByTokenId(UUID tokenId);
}