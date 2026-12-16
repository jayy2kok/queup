package com.queup.queue.event;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * A swap-request transition, published for the streaming subscriber.
 *
 * <p>One event is published per recipient and routed to that recipient's session by the customer
 * phone. The payload is strictly PII-safe: only token codes and UUIDs, never names, initials, or
 * avatars. {@link #customerPhone()} is used only for in-app routing, never broadcast.
 *
 * @param status the swap-request transition the recipient should reflect.
 * @param role whether the recipient is the requester (holder of the offer) or the target
 *     (the one being asked).
 * @param requestId the swap request id.
 * @param queueId the owning queue.
 * @param businessId the owning business.
 * @param businessSlug the business slug.
 * @param tokenId the recipient's token.
 * @param tokenCode the recipient's token code as displayed.
 * @param customerPhone the recipient's phone (routing key, {@code null} never reaches a session).
 * @param position the recipient's queue position after the transition (1-based); for a fresh
 *     {@code REQUESTING} event both sides report the offered (requester) position.
 * @param estimatedWaitSec the recipient's estimated wait in seconds after the transition.
 * @param peerTokenCode the other party's token code after the transition.
 * @param expiresAt the request deadline, {@code null} once the request is finalized.
 * @param timestamp when the transition happened.
 */
public record TokenSwapEvent(
    Status status,
    Role role,
    UUID requestId,
    UUID queueId,
    UUID businessId,
    String businessSlug,
    UUID tokenId,
    String tokenCode,
    String customerPhone,
    int position,
    int estimatedWaitSec,
    String peerTokenCode,
    OffsetDateTime expiresAt,
    OffsetDateTime timestamp) {

  /** Defaults a missing transition timestamp to now. */
  public TokenSwapEvent {
    timestamp = timestamp == null ? OffsetDateTime.now() : timestamp;
  }

  /** The transitions a swap request goes through. */
  public enum Status {
    REQUESTING,
    ACCEPTED,
    DECLINED,
    CANCELLED,
    EXPIRED
  }

  /** Which side of the request the recipient of this event is. */
  public enum Role {
    REQUESTER,
    TARGET
  }
}