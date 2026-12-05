package com.queup.queue.event;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * A token lifecycle transition, published synchronously by the queue module for the notification
 * and streaming subscribers.
 *
 * @param type the transition that occurred.
 * @param queueId the owning queue.
 * @param businessId the owning business.
 * @param businessSlug the business slug (for TV-channel publishes).
 * @param tokenId the affected token.
 * @param tokenCode the display code (e.g. {@code A-014}).
 * @param customerPhone the token holder's phone, {@code null} for phone-less walk-ins.
 * @param seqNumber the token's sequence number for its service date.
 * @param position the live queue position after the transition (1-based) when meaningful.
 * @param timestamp when the transition happened.
 */
public record TokenLifecycleEvent(
    Type type,
    UUID queueId,
    UUID businessId,
    String businessSlug,
    UUID tokenId,
    String tokenCode,
    String customerPhone,
    int seqNumber,
    int position,
    OffsetDateTime timestamp) {

  /** Defaults a missing transition timestamp to now. */
  public TokenLifecycleEvent {
    timestamp = timestamp == null ? OffsetDateTime.now() : timestamp;
  }

  /** The lifecycle transitions the alarms and streams react to. */
  public enum Type {
    WAITING_ISSUED,
    /** A waiting token moved into the queue's {@code notifyAheadCount} window. */
    POSITION_CHANGED,
    CALLED,
    SERVING,
    SERVED,
    SKIPPED,
    RECALLED,
    CANCELLED
  }
}