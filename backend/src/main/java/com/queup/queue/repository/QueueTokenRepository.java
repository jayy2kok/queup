package com.queup.queue.repository;

import com.queup.queue.entity.QueueToken;
import com.queup.queue.entity.TokenStatus;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Data access for {@link QueueToken}. */
public interface QueueTokenRepository extends JpaRepository<QueueToken, UUID> {

  List<QueueToken> findByQueueIdAndServiceDateOrderBySeqNumberAsc(
      UUID queueId, LocalDate serviceDate);

  List<QueueToken> findByQueueIdAndServiceDateAndStatusOrderBySeqNumberAsc(
      UUID queueId, LocalDate serviceDate, TokenStatus status);

  List<QueueToken> findByQueueIdAndServiceDateAndStatusInOrderBySeqNumberAsc(
      UUID queueId, LocalDate serviceDate, Collection<TokenStatus> statuses);

  /** Prior-day tokens that still hold a place; cancelled when the queue rolls to a new day. */
  List<QueueToken> findByQueueIdAndServiceDateBeforeAndStatusIn(
      UUID queueId, LocalDate serviceDate, Collection<TokenStatus> statuses);

  /**
   * The customer's current active token (WAITING/CALLED/SERVING), if any. The partial unique index
   * guarantees at most one row matches. Returns the most recent by sequence number so a stale
   * SKIPPED token is never picked when the customer re-joined.
   */
  Optional<QueueToken> findFirstByQueueIdAndCustomerPhoneAndStatusInOrderBySeqNumberDesc(
      UUID queueId, String phone, Collection<TokenStatus> activeStatuses);

  /** Number of people waiting ahead of a token with the given sequence number. */
  long countByQueueIdAndServiceDateAndStatusAndSeqNumberLessThan(
      UUID queueId, LocalDate serviceDate, TokenStatus status, int seqNumber);

  long countByQueueIdAndServiceDateAndStatus(
      UUID queueId, LocalDate serviceDate, TokenStatus status);

  long countByQueueIdAndStatus(UUID queueId, TokenStatus status);

  /** All tokens minted by a business on a service day (for analytics); one query, no N+1. */
  @Query("select t from QueueToken t where t.queue.business.id = :businessId "
      + "and t.serviceDate = :serviceDate")
  List<QueueToken> findByBusinessIdAndServiceDate(
      @Param("businessId") UUID businessId, @Param("serviceDate") LocalDate serviceDate);
}