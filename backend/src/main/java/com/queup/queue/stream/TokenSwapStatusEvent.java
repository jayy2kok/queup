package com.queup.queue.stream;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * The {@code token.swap} SSE payload: the targeted swap-state transition for one subscriber.
 *
 * <p>Always sent to the session that owns the {@code tokenId}, so it may carry the token code.
 * Strictly PII-safe: only token codes and UUIDs — never names, initials, or avatars. On
 * {@code REQUESTING} with role {@code TARGET}, {@code position}/{@code estimatedWaitSec} report the
 * offered (requester's) position; on {@code ACCEPTED} they report the recipient's new standing.
 *
 * @param requestId the swap request id.
 * @param tokenId the recipient's token.
 * @param tokenCode the recipient's token code (post-swap on {@code ACCEPTED}).
 * @param role whether the recipient is {@code REQUESTER} or {@code TARGET}.
 * @param status the swap-request transition: {@code REQUESTING}, {@code ACCEPTED},
 *     {@code DECLINED}, {@code CANCELLED}, or {@code EXPIRED}.
 * @param position the recipient's 1-based queue position after the transition.
 * @param estimatedWaitSec the recipient's estimated wait in seconds after the transition.
 * @param peerTokenCode the other party's token code.
 * @param expiresAt the request deadline, {@code null} once finalized.
 */
public record TokenSwapStatusEvent(
    UUID requestId,
    UUID tokenId,
    String tokenCode,
    String role,
    String status,
    int position,
    int estimatedWaitSec,
    String peerTokenCode,
    OffsetDateTime expiresAt) {}