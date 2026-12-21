package com.queup.queue.service;

import com.queup.appointment.entity.AppointmentStatus;
import com.queup.common.error.ActiveTokenExistsException;
import com.queup.common.error.InvalidTransitionException;
import com.queup.common.error.NotFoundException;
import com.queup.common.error.QueueEmptyException;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.QueueToken;
import com.queup.queue.entity.TokenSource;
import com.queup.queue.entity.TokenStatus;
import com.queup.queue.entity.TokenSwapRequest;
import com.queup.queue.entity.TokenSwapStatus;
import com.queup.queue.event.TokenEventPublisher;
import com.queup.queue.event.TokenLifecycleEvent;
import com.queup.queue.event.TokenSwapEvent;
import com.queup.queue.event.TokenSwapEventPublisher;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.repository.QueueTokenRepository;
import com.queup.queue.repository.TokenSwapRequestRepository;
import com.queup.streaming.SseBroadcaster;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Owns the token lifecycle: atomic daily numbering, every legal state transition, and the SSE /
 * lifecycle-event fan-out each transition produces.
 *
 * <p>The daily counter lives on the {@code queue} row and is mutated only while that row is locked
 * with {@code SELECT ... FOR UPDATE}, so concurrent joins can never mint the same sequence number.
 * The database's {@code (queue_id, service_date, seq_number)} unique constraint is the final
 * backstop.
 */
@Service
public class TokenService {

  /** Statuses that still hold a customer's place in the queue. */
  static final List<TokenStatus> ACTIVE_STATUSES =
      List.of(TokenStatus.WAITING, TokenStatus.CALLED, TokenStatus.SERVING);

  private final QueueRepository queueRepository;
  private final QueueTokenRepository tokenRepository;
  private final SnapshotService snapshotService;
  private final SseBroadcaster sseBroadcaster;
  private final TokenEventPublisher eventPublisher;
  private final EntityManager entityManager;
  private final TokenSwapRequestRepository swapRequestRepository;
  private final TokenSwapEventPublisher swapEventPublisher;

  /** Creates the service with its persistence, streaming, event, and swap collaborators. */
  public TokenService(
      QueueRepository queueRepository,
      QueueTokenRepository tokenRepository,
      SnapshotService snapshotService,
      SseBroadcaster sseBroadcaster,
      TokenEventPublisher eventPublisher,
      EntityManager entityManager,
      TokenSwapRequestRepository swapRequestRepository,
      TokenSwapEventPublisher swapEventPublisher) {
    this.queueRepository = queueRepository;
    this.tokenRepository = tokenRepository;
    this.snapshotService = snapshotService;
    this.sseBroadcaster = sseBroadcaster;
    this.eventPublisher = eventPublisher;
    this.entityManager = entityManager;
    this.swapRequestRepository = swapRequestRepository;
    this.swapEventPublisher = swapEventPublisher;
  }

  /**
   * Issues a fresh WAITING token at the back of the queue in one atomic transaction.
   *
   * @param queueId the queue to join.
   * @param customerPhone the holder's phone, or {@code null} for a phone-less walk-in.
   * @param customerName the holder's display name, possibly {@code null}.
   * @param source how the token entered the queue.
   * @return the persisted token with its live position and wait estimate.
   */
  @Transactional
  public com.queup.api.model.QueueToken issueToken(
      UUID queueId, String customerPhone, String customerName, TokenSource source) {
    return issueToken(queueId, customerPhone, customerName, source, null);
  }

  /**
   * Issues a fresh WAITING token, optionally linked to the appointment it was checked in from.
   *
   * @param queueId the queue to join.
   * @param customerPhone the holder's phone, or {@code null} for a phone-less walk-in.
   * @param customerName the holder's display name, possibly {@code null}.
   * @param source how the token entered the queue.
   * @param appointment the originating appointment, or {@code null} for online/walk-in tokens.
   * @return the persisted token with its live position and wait estimate.
   */
  @Transactional
  public com.queup.api.model.QueueToken issueToken(
      UUID queueId,
      String customerPhone,
      String customerName,
      TokenSource source,
      com.queup.appointment.entity.Appointment appointment) {
    Queue queue =
        queueRepository
            .findWithLockById(queueId)
            .orElseThrow(() -> new NotFoundException("Queue not found."));
    // Callers may already hold the queue in the persistence context (a join reads it first to
    // enforce open/geofence rules). The locked find then returns that stale instance, so re-read
    // the row while the lock is held before touching the daily counter.
    entityManager.refresh(queue, LockModeType.PESSIMISTIC_WRITE);

    LocalDate today = LocalDate.now(ZoneOffset.UTC);
    if (queue.getCurrentServiceDate() == null || queue.getCurrentServiceDate().isBefore(today)) {
      // Prior-day active tokens are invisible to the date-scoped staff views (getQueue/callNext)
      // but still block customers through uq_active_token_per_phone_queue and still inflate
      // directory waiting counts. Close them as part of the rollover.
      tokenRepository
          .findByQueueIdAndServiceDateBeforeAndStatusIn(queueId, today, ACTIVE_STATUSES)
          .forEach(
              stale -> {
                stale.setStatus(TokenStatus.CANCELLED);
                cancelPendingSwaps(stale);
              });
      queue.setCurrentServiceDate(today);
      queue.setLastSeqNumber(0);
    }
    // The active-token guard runs while the queue row is locked, so two concurrent requests for
    // the same phone serialize here instead of racing into the partial unique index (a 500).
    if (customerPhone != null) {
      requireNoActiveToken(queueId, customerPhone);
    }
    int seqNumber = queue.getLastSeqNumber() + 1;
    queue.setLastSeqNumber(seqNumber);

    QueueToken token = new QueueToken();
    token.setQueue(queue);
    token.setAppointment(appointment);
    token.setServiceDate(queue.getCurrentServiceDate());
    token.setSeqNumber(seqNumber);
    token.setTokenCode(queue.getPrefix() + "-" + String.format("%03d", seqNumber));
    token.setCustomerPhone(customerPhone);
    token.setCustomerName(customerName);
    token.setSource(source);
    token.setStatus(TokenStatus.WAITING);
    token.setCreatedAt(OffsetDateTime.now());
    tokenRepository.save(token);

    int peopleAhead = countPeopleAhead(token);
    publish(token, TokenLifecycleEvent.Type.WAITING_ISSUED, peopleAhead + 1);
    publishSnapshots(queue);
    return QueueDtoMapper.toDto(token, peopleAhead, estimateWaitSec(queue, peopleAhead));
  }

  /** Calls the lowest-sequence WAITING token of the queue. */
  @Transactional
  public com.queup.api.model.QueueToken callNext(UUID queueId, UUID businessId) {
    Queue queue =
        queueRepository
            .findWithLockById(queueId)
            .orElseThrow(() -> new NotFoundException("Queue not found."));
    requireQueueOwner(queue, businessId);

    List<QueueToken> waiting =
        tokenRepository.findByQueueIdAndServiceDateAndStatusOrderBySeqNumberAsc(
            queueId, queue.getCurrentServiceDate(), TokenStatus.WAITING);
    if (waiting.isEmpty()) {
      throw new QueueEmptyException("There are no waiting tokens in this queue.");
    }
    QueueToken token = waiting.get(0);
    token.setStatus(TokenStatus.CALLED);
    token.setCalledAt(OffsetDateTime.now());
    cancelPendingSwaps(token);
    return afterTransition(token, TokenLifecycleEvent.Type.CALLED);
  }

  /** Moves a CALLED token to SERVING. */
  @Transactional
  public com.queup.api.model.QueueToken serveToken(UUID tokenId, UUID businessId) {
    QueueToken token = requireOwnedToken(tokenId, businessId);
    requireStatus(token, TokenStatus.CALLED, "Only a CALLED token can be marked as SERVING.");
    token.setStatus(TokenStatus.SERVING);
    token.setServingAt(OffsetDateTime.now());
    cancelPendingSwaps(token);
    return afterTransition(token, TokenLifecycleEvent.Type.SERVING);
  }

  /** Completes a SERVING token. */
  @Transactional
  public com.queup.api.model.QueueToken completeToken(UUID tokenId, UUID businessId) {
    QueueToken token = requireOwnedToken(tokenId, businessId);
    requireStatus(token, TokenStatus.SERVING, "Only a SERVING token can be completed.");
    token.setStatus(TokenStatus.SERVED);
    token.setServedAt(OffsetDateTime.now());
    completeOriginAppointment(token);
    return afterTransition(token, TokenLifecycleEvent.Type.SERVED);
  }

  /**
   * Marks the originating appointment COMPLETED when its token finishes, so a checked-in
   * appointment stops occupying its slot's capacity (availability counts BOOKED and CHECKED_IN).
   * The appointment is loaded lazily by the same persistence context, so the mutation is flushed
   * with this transaction.
   */
  private static void completeOriginAppointment(QueueToken token) {
    com.queup.appointment.entity.Appointment appointment = token.getAppointment();
    if (appointment != null && appointment.getStatus() != AppointmentStatus.COMPLETED) {
      appointment.setStatus(AppointmentStatus.COMPLETED);
    }
  }

  /** Marks a CALLED token as a no-show. */
  @Transactional
  public com.queup.api.model.QueueToken skipToken(UUID tokenId, UUID businessId) {
    QueueToken token = requireOwnedToken(tokenId, businessId);
    requireStatus(token, TokenStatus.CALLED, "Only a CALLED token can be skipped.");
    token.setStatus(TokenStatus.SKIPPED);
    token.setSkippedAt(OffsetDateTime.now());
    return afterTransition(token, TokenLifecycleEvent.Type.SKIPPED);
  }

  /** Recalls a SKIPPED token back to CALLED. */
  @Transactional
  public com.queup.api.model.QueueToken recallToken(UUID tokenId, UUID businessId) {
    QueueToken token = requireOwnedToken(tokenId, businessId);
    requireStatus(token, TokenStatus.SKIPPED, "Only a SKIPPED token can be recalled.");
    token.setStatus(TokenStatus.CALLED);
    token.setCalledAt(OffsetDateTime.now());
    return afterTransition(token, TokenLifecycleEvent.Type.RECALLED);
  }

  /** Cancels a WAITING token the authenticated customer owns. */
  @Transactional
  public com.queup.api.model.QueueToken leaveQueue(UUID tokenId, String customerPhone) {
    QueueToken token = requireCustomerToken(tokenId, customerPhone);
    requireStatus(token, TokenStatus.WAITING, "Only a WAITING token can be cancelled.");
    token.setStatus(TokenStatus.CANCELLED);
    cancelPendingSwaps(token);
    return afterTransition(token, TokenLifecycleEvent.Type.CANCELLED);
  }

  /**
   * Re-joins after being skipped: the old token stays SKIPPED and a fresh WAITING token is issued
   * with the next sequence number at the back of the line.
   */
  @Transactional
  public com.queup.api.model.QueueToken rejoinQueue(
      UUID tokenId, String customerPhone, String displayName) {
    QueueToken referenced = requireCustomerToken(tokenId, customerPhone);
    Queue queue = referenced.getQueue();

    requireStatus(referenced, TokenStatus.SKIPPED, "Only a SKIPPED token can be re-joined.");
    String customerName =
        referenced.getCustomerName() != null ? referenced.getCustomerName() : displayName;
    return issueToken(queue.getId(), customerPhone, customerName, TokenSource.ONLINE);
  }

  /** Reads a token with its live queue position and wait estimate. */
  @Transactional(readOnly = true)
  public com.queup.api.model.QueueToken getToken(
      UUID tokenId, String customerPhone, UUID businessId) {
    QueueToken token =
        tokenRepository
            .findById(tokenId)
            .orElseThrow(() -> new NotFoundException("Token not found."));
    if (customerPhone != null) {
      requireCustomerToken(token, customerPhone);
    } else if (businessId != null) {
      requireQueueOwner(token.getQueue(), businessId);
    } else {
      throw new NotFoundException("Token not found.");
    }
    int peopleAhead = token.getStatus() == TokenStatus.WAITING ? countPeopleAhead(token) : 0;
    return QueueDtoMapper.toDto(
        token, peopleAhead, estimateWaitSec(token.getQueue(), peopleAhead));
  }

  /** The customer's current active token in a queue, if any. */
  @Transactional(readOnly = true)
  public Optional<com.queup.api.model.QueueToken> findActiveToken(
      UUID queueId, String customerPhone) {
    return tokenRepository
        .findFirstByQueueIdAndCustomerPhoneAndStatusInOrderBySeqNumberDesc(
            queueId, customerPhone, ACTIVE_STATUSES)
        .map(this::toDtoWithPosition);
  }

  /** The customer's active tokens for today across every business and queue, newest first. */
  @Transactional(readOnly = true)
  public List<com.queup.api.model.QueueToken> getMyActiveTokens(String customerPhone) {
    return tokenRepository
        .findActiveByCustomerPhoneAndServiceDate(
            customerPhone, ACTIVE_STATUSES, LocalDate.now(ZoneOffset.UTC))
        .stream()
        .map(this::toDtoWithPosition)
        .toList();
  }

  /**
   * Rejects a second active token for one phone in the same queue.
   *
   * <p>The partial unique index is the database backstop; this guard turns the constraint
   * violation into the contract's 409 {@code ACTIVE_TOKEN_EXISTS} with the existing token. Shared
   * by online joins, walk-ins, and appointment check-in.
   *
   * @param queueId the queue being joined.
   * @param customerPhone the verified phone; callers skip the guard for phone-less walk-ins.
   * @throws com.queup.common.error.ActiveTokenExistsException when an active token already exists.
   */
  public void requireNoActiveToken(UUID queueId, String customerPhone) {
    tokenRepository
        .findFirstByQueueIdAndCustomerPhoneAndStatusInOrderBySeqNumberDesc(
            queueId, customerPhone, ACTIVE_STATUSES)
        .ifPresent(
            existing -> {
              throw new com.queup.common.error.ActiveTokenExistsException(
                  "You already hold an active token in this queue.",
                  QueueDtoMapper.toDto(existing, null, null));
            });
  }

  private com.queup.api.model.QueueToken afterTransition(
      QueueToken token, TokenLifecycleEvent.Type type) {
    int peopleAhead = countPeopleAhead(token);
    publish(token, type, peopleAhead + 1);
    if (type == TokenLifecycleEvent.Type.CALLED
        || type == TokenLifecycleEvent.Type.CANCELLED) {
      // Removing one waiting token shifts everyone behind it up one place; the token that moves
      // into the notifyAheadCount window now gets its TURN_APPROACHING alert.
      publishApproachingAlert(token.getQueue());
    }
    publishSnapshots(token.getQueue());
    return QueueDtoMapper.toDto(
        token, peopleAhead, estimateWaitSec(token.getQueue(), peopleAhead));
  }

  private com.queup.api.model.QueueToken toDtoWithPosition(QueueToken token) {
    int peopleAhead = token.getStatus() == TokenStatus.WAITING ? countPeopleAhead(token) : 0;
    return QueueDtoMapper.toDto(
        token, peopleAhead, estimateWaitSec(token.getQueue(), peopleAhead));
  }

  private void publishApproachingAlert(Queue queue) {
    int threshold = queue.getNotifyAheadCount();
    if (threshold < 1) {
      return;
    }
    List<QueueToken> waiting =
        tokenRepository.findByQueueIdAndServiceDateAndStatusOrderBySeqNumberAsc(
            queue.getId(), queue.getCurrentServiceDate(), TokenStatus.WAITING);
    if (waiting.size() < threshold) {
      return;
    }
    QueueToken enteringWindow = waiting.get(threshold - 1);
    if (enteringWindow.getCustomerPhone() != null) {
      publish(enteringWindow, TokenLifecycleEvent.Type.POSITION_CHANGED, threshold);
    }
  }

  int countPeopleAhead(QueueToken token) {
    return (int)
        tokenRepository.countByQueueIdAndServiceDateAndStatusAndSeqNumberLessThan(
            token.getQueue().getId(),
            token.getServiceDate(),
            TokenStatus.WAITING,
            token.getSeqNumber());
  }

  static int estimateWaitSec(Queue queue, int peopleAhead) {
    return peopleAhead * queue.getAvgServiceSec();
  }

  private QueueToken requireOwnedToken(UUID tokenId, UUID businessId) {
    QueueToken token =
        tokenRepository
            .findById(tokenId)
            .orElseThrow(() -> new NotFoundException("Token not found."));
    requireQueueOwner(token.getQueue(), businessId);
    return token;
  }

  QueueToken requireCustomerToken(UUID tokenId, String customerPhone) {
    QueueToken token =
        tokenRepository
            .findById(tokenId)
            .orElseThrow(() -> new NotFoundException("Token not found."));
    return requireCustomerToken(token, customerPhone);
  }

  private static QueueToken requireCustomerToken(QueueToken token, String customerPhone) {
    if (customerPhone == null || !customerPhone.equals(token.getCustomerPhone())) {
      throw new NotFoundException("Token not found.");
    }
    return token;
  }

  private static void requireQueueOwner(Queue queue, UUID businessId) {
    if (businessId == null || !businessId.equals(queue.getBusiness().getId())) {
      throw new NotFoundException("Queue not found.");
    }
  }

  private static void requireStatus(QueueToken token, TokenStatus expected, String message) {
    if (token.getStatus() != expected) {
      throw new InvalidTransitionException(message);
    }
  }

  private void publish(QueueToken token, TokenLifecycleEvent.Type type, int position) {
    Queue queue = token.getQueue();
    eventPublisher.publish(
        new TokenLifecycleEvent(
            type,
            queue.getId(),
            queue.getBusiness().getId(),
            queue.getBusiness().getSlug(),
            token.getId(),
            token.getTokenCode(),
            token.getCustomerPhone(),
            token.getSeqNumber(),
            position,
            OffsetDateTime.now()));
  }

  void publishSnapshots(Queue queue) {
    UUID queueId = queue.getId();
    String businessSlug = queue.getBusiness().getSlug();
    // Build the payloads inside the transaction (the writes may still be pending in the
    // persistence context), but deliver them only after commit so clients never observe a
    // transition that later rolls back.
    com.queup.api.model.QueueSnapshot queueSnapshot =
        snapshotService.buildQueueSnapshot(queueId, null);
    com.queup.api.model.TvSnapshot tvSnapshot =
        snapshotService.buildTvSnapshot(businessSlug);
    Runnable publish =
        () -> {
          sseBroadcaster.publishToQueue(queueId, queueSnapshot);
          sseBroadcaster.publishToBusiness(businessSlug, tvSnapshot);
        };
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              publish.run();
            }
          });
    } else {
      publish.run();
    }
  }

  /**
   * Cancels every still-valid PENDING swap offer touching a token as it leaves {@code WAITING}
   * (called, served, cancelled, or closed by the daily rollover). The unaffected peer of each
   * offer is notified with a {@code CANCELLED} swap event, so offered positions stay accurate.
   * Expired offers are left for the swap service's lazy expiry so the {@code EXPIRED} state, not
   * a rewrite, is what peers observe.
   *
   * @param token the token leaving the waiting pool.
   */
  private void cancelPendingSwaps(QueueToken token) {
    List<TokenSwapRequest> pending =
        swapRequestRepository.findByStatusTouchingToken(TokenSwapStatus.PENDING, token.getId());
    if (pending.isEmpty()) {
      return;
    }
    OffsetDateTime now = OffsetDateTime.now();
    for (TokenSwapRequest request : pending) {
      if (request.isExpired(now)) {
        continue;
      }
      request.setStatus(TokenSwapStatus.CANCELLED);
      request.setDecidedAt(now);
      swapRequestRepository.save(request);
      Queue queue = request.getQueue();
      boolean tokenIsRequester = request.getRequesterToken().getId().equals(token.getId());
      QueueToken peer = tokenIsRequester ? request.getTargetToken() : request.getRequesterToken();
      int peerAhead = countPeopleAhead(peer);
      swapEventPublisher.publish(
          new TokenSwapEvent(
              TokenSwapEvent.Status.CANCELLED,
              tokenIsRequester ? TokenSwapEvent.Role.TARGET : TokenSwapEvent.Role.REQUESTER,
              request.getId(),
              queue.getId(),
              queue.getBusiness().getId(),
              queue.getBusiness().getSlug(),
              peer.getId(),
              peer.getTokenCode(),
              peer.getCustomerPhone(),
              peerAhead + 1,
              estimateWaitSec(queue, peerAhead),
              token.getTokenCode(),
              request.getExpiresAt(),
              now));
    }
  }
}
