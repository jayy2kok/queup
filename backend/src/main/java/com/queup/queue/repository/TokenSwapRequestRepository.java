package com.queup.queue.repository;

import com.queup.queue.entity.TokenSwapRequest;
import com.queup.queue.entity.TokenSwapStatus;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Data access for {@link TokenSwapRequest}. */
public interface TokenSwapRequestRepository extends JpaRepository<TokenSwapRequest, UUID> {

  /** The requester's active outgoing offer; at most one by the partial unique index. */
  Optional<TokenSwapRequest> findByStatusAndRequesterTokenId(
      TokenSwapStatus status, UUID requesterTokenId);

  /** The target's incoming pending offers, newest first. */
  List<TokenSwapRequest> findByStatusAndTargetTokenIdOrderByCreatedAtDesc(
      TokenSwapStatus status, UUID targetTokenId);

  /** Pending offers pointed at any of the given target tokens, newest first. */
  List<TokenSwapRequest> findByStatusAndTargetTokenIdInOrderByCreatedAtDesc(
      TokenSwapStatus status, Collection<UUID> targetTokenIds);

  /** Pending offers where a token is either party (transition-time cancellation). */
  @Query("select r from TokenSwapRequest r where r.status = :status "
      + "and (r.requesterToken.id = :tokenId or r.targetToken.id = :tokenId)")
  List<TokenSwapRequest> findByStatusTouchingToken(
      @Param("status") TokenSwapStatus status, @Param("tokenId") UUID tokenId);

  /** Pending offers touching a token whose deadline already passed (lazy expiry). */
  @Query("select r from TokenSwapRequest r where r.status = :status and r.expiresAt <= :now "
      + "and (r.requesterToken.id = :tokenId or r.targetToken.id = :tokenId)")
  List<TokenSwapRequest> findPendingExpiredTouchingToken(
      @Param("status") TokenSwapStatus status, @Param("tokenId") UUID tokenId,
      @Param("now") OffsetDateTime now);

  /** Whether the token has already swapped positions once (one swap per lifetime). */
  @Query("select count(r) > 0 from TokenSwapRequest r where r.status = :accepted "
      + "and (r.requesterToken.id = :tokenId or r.targetToken.id = :tokenId)")
  boolean hasAcceptedSwap(@Param("tokenId") UUID tokenId,
      @Param("accepted") TokenSwapStatus accepted);

  /** Ongoing offers created by the requester within the rate-limit window. */
  @Query("select count(r) from TokenSwapRequest r where r.requesterToken.id = :tokenId "
      + "and r.status in :statuses and r.createdAt >= :since")
  long countRecentByRequesterTokenId(@Param("tokenId") UUID tokenId,
      @Param("statuses") Collection<TokenSwapStatus> statuses,
      @Param("since") OffsetDateTime since);

  /**
   * Idempotently marks a PENDING, still-unexpired offer as ACCEPTED. Returns the number of rows
   * affected (0 when a concurrent decline/cancel/expiry already finalized the offer).
   */
  @Modifying
  @Query("update TokenSwapRequest r set r.status = :accepted, r.acceptedAt = :now, "
      + "r.decidedAt = :now, r.updatedAt = :now "
      + "where r.id = :requestId and r.status = :pending and r.expiresAt > :now")
  int markAccepted(@Param("requestId") UUID requestId,
      @Param("accepted") TokenSwapStatus accepted, @Param("now") OffsetDateTime now,
      @Param("pending") TokenSwapStatus pending);

  /**
   * Idempotently finalizes a PENDING, still-unexpired offer as DECLINED or CANCELLED. Returns the
   * number of rows affected (0 when it already left PENDING).
   */
  @Modifying
  @Query("update TokenSwapRequest r set r.status = :target, r.decidedAt = :now, r.updatedAt = :now "
      + "where r.id = :requestId and r.status = :pending and r.expiresAt > :now")
  int finalizePending(@Param("requestId") UUID requestId,
      @Param("target") TokenSwapStatus target, @Param("now") OffsetDateTime now,
      @Param("pending") TokenSwapStatus pending);

  /** Declines every other pending offer targeted at either swap party. */
  @Modifying
  @Query("update TokenSwapRequest r set r.status = :declined, r.decidedAt = :now, "
      + "r.updatedAt = :now "
      + "where r.status = :pending and r.targetToken.id in :targets and r.id <> :acceptedId "
      + "and r.expiresAt > :now")
  int declineSiblingOffers(@Param("declined") TokenSwapStatus declined,
      @Param("now") OffsetDateTime now, @Param("pending") TokenSwapStatus pending,
      @Param("targets") Collection<UUID> targets, @Param("acceptedId") UUID acceptedId);
}