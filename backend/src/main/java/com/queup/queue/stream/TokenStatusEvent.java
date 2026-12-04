package com.queup.queue.stream;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * The {@code token.status} SSE payload: the authenticated customer's own token transition.
 *
 * <p>Only ever sent to the session that owns the token, so it may carry the token code and queue
 * position that public TV snapshots mask out.
 *
 * @param tokenId the affected token.
 * @param tokenCode the display code (e.g. {@code A-014}).
 * @param status the token's status after the transition.
 * @param seqNumber the token's sequence number for its service date.
 * @param position the live 1-based queue position after the transition.
 * @param timestamp when the transition happened.
 */
public record TokenStatusEvent(
    UUID tokenId,
    String tokenCode,
    String status,
    int seqNumber,
    int position,
    OffsetDateTime timestamp) {}
