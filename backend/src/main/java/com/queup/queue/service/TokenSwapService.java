package com.queup.queue.service;

import com.queup.api.model.CreateSwapRequest;
import com.queup.api.model.SwapAcceptResponse;
import com.queup.api.model.SwapOffer;
import com.queup.api.model.SwapOption;
import com.queup.api.model.SwapRequest;
import com.queup.api.model.SwapRequestStatus;
import com.queup.common.error.ApiException;
import com.queup.common.error.NotFoundException;
import com.queup.notification.repository.NotificationLogRepository;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.QueueToken;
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
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Live token position swap: P2P offers between two WAITING tokens of the same queue and service
 * day, resolved by an atomic exchange of their {@code seq_number} and {@code token_code}.
 *
 * <p>Full contract: {@code docs/plans/queue-position-swap.md} §6-§8. Acceptance runs the
 * 3-step sentinel swap as native SQL (Option B) — {@code uq_queue_token_seq} stays immediate —
 * under the queue row lock first and both token rows locked by ascending id, so no concurrent
 * join/rollover acceptin/journey can deadlock or corrupt daily numbering. All concurrency
 * backstops are revalidated under those locks before the exchange.
 */
@Service
public class TokenSwapService {

  private static final String TURN_APPROACHING = "TURN_APPROACHING";
  private static final String SWAP_REQUEST_NOT_FOUND = "SWAP_REQUEST_NOT_FOUND";

  private static final List<TokenSwapStatus> RATE_LIMITED_STATUSES =
      List.of(TokenSwapStatus.PENDING, TokenSwapStatus.ACCEPTED);

  private final TokenService tokenService;
  private final QueueRepository queueRepository;
  private final QueueTokenRepository tokenRepository;
  private final TokenSwapRequestRepository swapRequestRepository;
  private final NotificationLogRepository notificationLogRepository;
  private final EntityManager entityManager;
  private final TokenEventPublisher eventPublisher;
  private final TokenSwapEventPublisher swapEventPublisher;
  private final SwapProperties properties;
  private final TransactionTemplate requiresNewTransactionTemplate;

  /** Creates the swap service with its token, persistence, streaming, and tuning collaborators. */
  public TokenSwapService(
      TokenService tokenService,
      QueueRepository queueRepository,
      QueueTokenRepository tokenRepository,
      TokenSwapRequestRepository swapRequestRepository,
      NotificationLogRepository notificationLogRepository,
      EntityManager entityManager,
      TokenEventPublisher eventPublisher,
      TokenSwapEventPublisher swapEventPublisher,
      SwapProperties properties,
      TransactionTemplate requiresNewTransactionTemplate) {
    this.tokenService = tokenService;
    this.queueRepository = queueRepository;
    this.tokenRepository = tokenRepository;
    this.swapRequestRepository = swapRequestRepository;
    this.notificationLogRepository = notificationLogRepository;
    this.entityManager = entityManager;
    this.eventPublisher = eventPublisher;
    this.swapEventPublisher = swapEventPublisher;
    this.properties = properties;
    this.requiresNewTransactionTemplate = requiresNewTransactionTemplate;
  }

  /**
   * Lists the eligible WAITING tokens strictly behind the caller's token in the same queue and
   * service day, ordered by sequence number. The caller's own token must itself be eligible
   * (WAITING, phone present, not past TURN_APPROACHING, not already swapped); candidates failing
   * eligibility are merely omitted.
   *
   * @param tokenId the caller's token.
   * @param customerPhone the caller's verified phone (routing key for ownership).
   * @return the eligible swap partners, ascending by sequence number.
   */
  @Transactional(readOnly = true)
  public List<SwapOption> getSwapOptions(UUID tokenId, String customerPhone) {
    QueueToken token = tokenService.requireCustomerToken(tokenId, customerPhone);
    requireOwnEligibility(token);
    Queue queue = token.getQueue();
    List<SwapOption> options = new ArrayList<>();
    List<QueueToken> waiting =
        tokenRepository.findByQueueIdAndServiceDateAndStatusOrderBySeqNumberAsc(
            queue.getId(), token.getServiceDate(), TokenStatus.WAITING);
    for (QueueToken candidate : waiting) {
      if (candidate.getId().equals(tokenId)
          || candidate.getSeqNumber() <= token.getSeqNumber()
          || !isEligibleSwapPartner(candidate)) {
        continue;
      }
      int peopleAhead = tokenService.countPeopleAhead(candidate);
      options.add(
          new SwapOption(
              candidate.getId(),
              candidate.getTokenCode(),
              peopleAhead + 1,
              TokenService.estimateWaitSec(queue, peopleAhead)));
    }
    return options;
  }

  /**
   * Creates a PENDING swap offer from the caller's token to a strictly-behind target, after
   * expiring any stale pending request of the caller and validating every §6 eligibility rule
   * while both token rows are locked by ascending id.
   *
   * @param tokenId the caller's token (the requester).
   * @param customerPhone the caller's verified phone.
   * @param createSwapRequest the requested target token id.
   * @return the created offer.
   */
  @Transactional
  public SwapRequest requestSwap(
      UUID tokenId, String customerPhone, CreateSwapRequest createSwapRequest) {
    QueueToken requester = tokenService.requireCustomerToken(tokenId, customerPhone);
    UUID targetTokenId = createSwapRequest.getTargetTokenId();
    if (targetTokenId.equals(tokenId)) {
      throw swapApi(HttpStatus.BAD_REQUEST, "SWAP_SELF_NOT_ALLOWED",
          "A token cannot swap with itself.");
    }
    QueueToken target =
        tokenRepository
            .findById(targetTokenId)
            .orElseThrow(() -> new NotFoundException("Token not found."));

    QueueToken requesterLocked = null;
    QueueToken targetLocked = null;
    for (UUID id : lockOrder(requester.getId(), target.getId())) {
      QueueToken locked = lockToken(id);
      if (locked.getId().equals(requester.getId())) {
        requesterLocked = locked;
      } else {
        targetLocked = locked;
      }
    }

    OffsetDateTime now = OffsetDateTime.now();
    expireStaleRequesterRequests(requesterLocked.getId(), now);
    requireSwapEligibility(requesterLocked, targetLocked, now);
    requireNoPendingRequest(requesterLocked.getId());
    requireRateLimit(requesterLocked.getId(), now);

    Queue queue = requesterLocked.getQueue();
    TokenSwapRequest request = new TokenSwapRequest();
    request.setQueue(queue);
    request.setRequesterToken(requesterLocked);
    request.setTargetToken(targetLocked);
    request.setStatus(TokenSwapStatus.PENDING);
    request.setExpiresAt(now.plus(properties.ttlSeconds()));
    request.setCreatedAt(now);
    request.setUpdatedAt(now);
    swapRequestRepository.save(request);

    int offeredAhead = tokenService.countPeopleAhead(requesterLocked);
    int offeredPosition = offeredAhead + 1;
    int offeredWait = TokenService.estimateWaitSec(queue, offeredAhead);
    UUID queueId = queue.getId();
    UUID businessId = queue.getBusiness().getId();
    String businessSlug = queue.getBusiness().getSlug();
    // Both sides see the offered (requester) position; each event targets its own recipient.
    swapEventPublisher.publish(
        new TokenSwapEvent(
            TokenSwapEvent.Status.REQUESTING,
            TokenSwapEvent.Role.REQUESTER,
            request.getId(),
            queueId,
            businessId,
            businessSlug,
            requesterLocked.getId(),
            requesterLocked.getTokenCode(),
            requesterLocked.getCustomerPhone(),
            offeredPosition,
            offeredWait,
            targetLocked.getTokenCode(),
            request.getExpiresAt(),
            now));
    swapEventPublisher.publish(
        new TokenSwapEvent(
            TokenSwapEvent.Status.REQUESTING,
            TokenSwapEvent.Role.TARGET,
            request.getId(),
            queueId,
            businessId,
            businessSlug,
            targetLocked.getId(),
            targetLocked.getTokenCode(),
            targetLocked.getCustomerPhone(),
            offeredPosition,
            offeredWait,
            requesterLocked.getTokenCode(),
            request.getExpiresAt(),
            now));
    return toDto(request);
  }

  /**
   * The caller's active pending outgoing offer. Empty when there is none or when the pending offer
   * passed its deadline (expired lazily first).
   *
   * @param tokenId the caller's token.
   * @param customerPhone the caller's verified phone.
   * @return the pending outgoing offer, if any.
   */
  @Transactional(readOnly = true)
  public Optional<SwapRequest> getSwapRequest(UUID tokenId, String customerPhone) {
    tokenService.requireCustomerToken(tokenId, customerPhone);
    Optional<TokenSwapRequest> pending =
        swapRequestRepository.findByStatusAndRequesterTokenId(TokenSwapStatus.PENDING, tokenId);
    if (pending.isEmpty()) {
      return Optional.empty();
    }
    TokenSwapRequest request = pending.get();
    if (request.isExpired(OffsetDateTime.now())) {
      expireLazily(request);
      return Optional.empty();
    }
    return Optional.of(toDto(request));
  }

  /**
   * The caller's incoming pending offers, newest first, after eagerly expiring stale requests so
   * the target's offer banner survives refresh and SSE reconnect.
   *
   * @param tokenId the caller's token (the target of the offers).
   * @param customerPhone the caller's verified phone.
   * @return the active offers, newest first.
   */
  @Transactional(readOnly = true)
  public List<SwapOffer> getSwapOffers(UUID tokenId, String customerPhone) {
    tokenService.requireCustomerToken(tokenId, customerPhone);
    OffsetDateTime now = OffsetDateTime.now();
    List<SwapOffer> offers = new ArrayList<>();
    List<TokenSwapRequest> pending =
        swapRequestRepository.findByStatusAndTargetTokenIdOrderByCreatedAtDesc(
            TokenSwapStatus.PENDING, tokenId);
    for (TokenSwapRequest request : pending) {
      if (request.isExpired(now)) {
        expireLazily(request);
        continue;
      }
      QueueToken requester = request.getRequesterToken();
      int peopleAhead = tokenService.countPeopleAhead(requester);
      offers.add(
          new SwapOffer(
              request.getId(),
              requester.getTokenCode(),
              peopleAhead + 1,
              TokenService.estimateWaitSec(requester.getQueue(), peopleAhead),
              request.getExpiresAt()));
    }
    return offers;
  }

  /**
   * Accepts the caller's incoming offer: atomically exchanges both tokens' sequence number and
   * token code (3-step sentinel under the queue and token row locks), finalizes the offer as
   * ACCEPTED, and finalizes the sibling offers/outgoing request so exactly one swap happens.
   *
   * @param tokenId the caller's token (must be the offer's target).
   * @param customerPhone the caller's verified phone.
   * @param requestId the offer to accept.
   * @return the caller's new token code and positions after the exchange.
   */
  @Transactional
  public SwapAcceptResponse acceptSwap(UUID tokenId, String customerPhone, UUID requestId) {
    tokenService.requireCustomerToken(tokenId, customerPhone);
    TokenSwapRequest request = swapRequestById(requestId);
    if (!request.getTargetToken().getId().equals(tokenId)) {
      throw swapApi(HttpStatus.FORBIDDEN, "SWAP_NOT_YOUR_REQUEST",
          "The caller is not the target of this swap request.");
    }
    OffsetDateTime now = OffsetDateTime.now();
    requirePendingAndUnexpired(request, now);

    UUID requesterId = request.getRequesterToken().getId();
    UUID targetId = request.getTargetToken().getId();
    // Lock the queue row first (same lock order as TokenService.issueToken/callNext) so this
    // accept never interleaves with the daily counter, then lock both token rows by ascending id.
    lockQueue(request.getQueue().getId());
    QueueToken requester = null;
    QueueToken target = null;
    for (UUID id : lockOrder(requesterId, targetId)) {
      QueueToken locked = lockToken(id);
      if (locked.getId().equals(requesterId)) {
        requester = locked;
      } else {
        target = locked;
      }
    }
    // A concurrent decline/cancel does not take the queue lock; re-read the request fresh.
    entityManager.refresh(request);
    requirePendingAndUnexpired(request, now);
    requireSwapEligibility(requester, target, now);

    int requesterSeq = requester.getSeqNumber();
    int targetSeq = target.getSeqNumber();
    String requesterCode = requester.getTokenCode();
    String targetCode = target.getTokenCode();

    // Option B sentinel: park the requester on a negative sequence, move the target into the
    // requester's slot, then restore the requester to the target's former slot. The unique
    // constraint stays immediate; no intermediate row ever collides.
    entityManager
        .createNativeQuery(
            "update queue_token set seq_number = :parked, token_code = :targetCode "
                + "where id = :requesterId")
        .setParameter("parked", -requesterSeq)
        .setParameter("targetCode", targetCode)
        .setParameter("requesterId", requesterId)
        .executeUpdate();
    entityManager
        .createNativeQuery(
            "update queue_token set seq_number = :requesterSeq, token_code = :requesterCode "
                + "where id = :targetId")
        .setParameter("requesterSeq", requesterSeq)
        .setParameter("requesterCode", requesterCode)
        .setParameter("targetId", targetId)
        .executeUpdate();
    entityManager
        .createNativeQuery(
            "update queue_token set seq_number = :targetSeq where id = :requesterId")
        .setParameter("targetSeq", targetSeq)
        .setParameter("requesterId", requesterId)
        .executeUpdate();
    entityManager.refresh(requester);
    entityManager.refresh(target);

    int finalized =
        swapRequestRepository.markAccepted(requestId, TokenSwapStatus.ACCEPTED, now,
            TokenSwapStatus.PENDING);
    if (finalized == 0) {
      entityManager.refresh(request);
      if (request.getStatus() == TokenSwapStatus.PENDING) {
        expireLazily(request);
        throw swapApi(HttpStatus.CONFLICT, "SWAP_REQUEST_EXPIRED",
            "The swap request has expired.");
      }
      throw swapApi(HttpStatus.NOT_FOUND, SWAP_REQUEST_NOT_FOUND,
          "Swap request not found.");
    }
    finalizeSiblingRequests(request, requester, target, requesterCode, targetCode, now);

    Queue queue = request.getQueue();
    UUID queueId = queue.getId();
    UUID businessId = queue.getBusiness().getId();
    String businessSlug = queue.getBusiness().getSlug();
    int requesterAhead = tokenService.countPeopleAhead(requester);
    int targetAhead = tokenService.countPeopleAhead(target);
    int requesterPosition = requesterAhead + 1;
    int targetPosition = targetAhead + 1;
    eventPublisher.publish(
        new TokenLifecycleEvent(
            TokenLifecycleEvent.Type.POSITION_CHANGED,
            queueId,
            businessId,
            businessSlug,
            requester.getId(),
            requester.getTokenCode(),
            requester.getCustomerPhone(),
            requester.getSeqNumber(),
            requesterPosition,
            now));
    eventPublisher.publish(
        new TokenLifecycleEvent(
            TokenLifecycleEvent.Type.POSITION_CHANGED,
            queueId,
            businessId,
            businessSlug,
            target.getId(),
            target.getTokenCode(),
            target.getCustomerPhone(),
            target.getSeqNumber(),
            targetPosition,
            now));
    swapEventPublisher.publish(
        new TokenSwapEvent(
            TokenSwapEvent.Status.ACCEPTED,
            TokenSwapEvent.Role.REQUESTER,
            requestId,
            queueId,
            businessId,
            businessSlug,
            requester.getId(),
            requester.getTokenCode(),
            requester.getCustomerPhone(),
            requesterPosition,
            TokenService.estimateWaitSec(queue, requesterAhead),
            target.getTokenCode(),
            null,
            now));
    swapEventPublisher.publish(
        new TokenSwapEvent(
            TokenSwapEvent.Status.ACCEPTED,
            TokenSwapEvent.Role.TARGET,
            requestId,
            queueId,
            businessId,
            businessSlug,
            target.getId(),
            target.getTokenCode(),
            target.getCustomerPhone(),
            targetPosition,
            TokenService.estimateWaitSec(queue, targetAhead),
            requester.getTokenCode(),
            null,
            now));
    tokenService.publishSnapshots(queue);
    return new SwapAcceptResponse(
        requesterCode, targetPosition, requesterPosition,
        TokenService.estimateWaitSec(queue, targetAhead));
  }

  /**
   * Declines an incoming offer; the queue is unchanged. Idempotent for already-finalized requests
   * (returns the request in its current state).
   *
   * @param tokenId the caller's token (must be the offer's target).
   * @param customerPhone the caller's verified phone.
   * @param requestId the offer to decline.
   * @return the submitted offer with its new status.
   */
  @Transactional
  public SwapRequest declineSwap(UUID tokenId, String customerPhone, UUID requestId) {
    TokenSwapRequest request = resolveDecisionRequest(tokenId, customerPhone, requestId, true);
    OffsetDateTime now = OffsetDateTime.now();
    int finalized =
        swapRequestRepository.finalizePending(requestId, TokenSwapStatus.DECLINED, now,
            TokenSwapStatus.PENDING);
    if (finalized == 0) {
      entityManager.refresh(request);
      if (request.getStatus() == TokenSwapStatus.PENDING && request.isExpired(now)) {
        expireLazily(request);
        throw swapApi(HttpStatus.CONFLICT, "SWAP_REQUEST_EXPIRED", "The swap request has expired.");
      }
      return toDto(request);
    }
    QueueToken requester = request.getRequesterToken();
    int requesterAhead = tokenService.countPeopleAhead(requester);
    swapEventPublisher.publish(
        new TokenSwapEvent(
            TokenSwapEvent.Status.DECLINED,
            TokenSwapEvent.Role.REQUESTER,
            request.getId(),
            request.getQueue().getId(),
            request.getQueue().getBusiness().getId(),
            request.getQueue().getBusiness().getSlug(),
            requester.getId(),
            requester.getTokenCode(),
            requester.getCustomerPhone(),
            requesterAhead + 1,
            TokenService.estimateWaitSec(request.getQueue(), requesterAhead),
            request.getTargetToken().getTokenCode(),
            null,
            now));
    return toDto(request, SwapRequestStatus.DECLINED);
  }

  /**
   * Cancels the caller's own pending outgoing offer; the queue is unchanged. Idempotent for
   * already-finalized requests.
   *
   * @param tokenId the caller's token (must be the offer's requester).
   * @param customerPhone the caller's verified phone.
   * @param requestId the offer to cancel.
   * @return the submitted offer with its new status.
   */
  @Transactional
  public SwapRequest cancelSwap(UUID tokenId, String customerPhone, UUID requestId) {
    TokenSwapRequest request = resolveDecisionRequest(tokenId, customerPhone, requestId, false);
    OffsetDateTime now = OffsetDateTime.now();
    int finalized =
        swapRequestRepository.finalizePending(requestId, TokenSwapStatus.CANCELLED, now,
            TokenSwapStatus.PENDING);
    if (finalized == 0) {
      entityManager.refresh(request);
      if (request.getStatus() == TokenSwapStatus.PENDING && request.isExpired(now)) {
        expireLazily(request);
        throw swapApi(HttpStatus.CONFLICT, "SWAP_REQUEST_EXPIRED", "The swap request has expired.");
      }
      return toDto(request);
    }
    QueueToken target = request.getTargetToken();
    int targetAhead = tokenService.countPeopleAhead(target);
    swapEventPublisher.publish(
        new TokenSwapEvent(
            TokenSwapEvent.Status.CANCELLED,
            TokenSwapEvent.Role.TARGET,
            request.getId(),
            request.getQueue().getId(),
            request.getQueue().getBusiness().getId(),
            request.getQueue().getBusiness().getSlug(),
            target.getId(),
            target.getTokenCode(),
            target.getCustomerPhone(),
            targetAhead + 1,
            TokenService.estimateWaitSec(request.getQueue(), targetAhead),
            request.getRequesterToken().getTokenCode(),
            null,
            now));
    return toDto(request, SwapRequestStatus.CANCELLED);
  }

  /**
   * Replays the caller's active swap state as REQUESTING events for an SSE connect/reconnect, so
   * the pending panel and target banner rehydrate without waiting for user input. Stale pending
   * requests touching the token are expired first (each in its own transaction, emitting EXPIRED
   * to peers).
   *
   * @param tokenId the caller's token.
   * @param customerPhone the caller's verified phone.
   * @return the still-active outgoing request and incoming offers as events, in request order.
   */
  @Transactional(readOnly = true)
  public List<TokenSwapEvent> replaySwapState(UUID tokenId, String customerPhone) {
    tokenService.requireCustomerToken(tokenId, customerPhone);
    OffsetDateTime now = OffsetDateTime.now();
    expireStaleTouchingToken(tokenId);
    List<TokenSwapEvent> replay = new ArrayList<>();
    swapRequestRepository
        .findByStatusAndRequesterTokenId(TokenSwapStatus.PENDING, tokenId)
        .filter(request -> !request.isExpired(OffsetDateTime.now()))
        .ifPresent(request -> replay.add(requestingEvent(request, TokenSwapEvent.Role.REQUESTER,
            now)));
    for (TokenSwapRequest request :
        swapRequestRepository.findByStatusAndTargetTokenIdOrderByCreatedAtDesc(
            TokenSwapStatus.PENDING, tokenId)) {
      if (!request.isExpired(OffsetDateTime.now())) {
        replay.add(requestingEvent(request, TokenSwapEvent.Role.TARGET, now));
      }
    }
    return replay;
  }

  /** Hard-validates the caller's own token for swap participation (§6). */
  private void requireOwnEligibility(QueueToken token) {
    if (token.getStatus() != TokenStatus.WAITING) {
      throw swapApi(HttpStatus.CONFLICT, "SWAP_TOKEN_NOT_WAITING",
          "Only a waiting token can swap positions.");
    }
    if (token.getCustomerPhone() == null) {
      throw swapApi(HttpStatus.BAD_REQUEST, "SWAP_TARGET_INELIGIBLE",
          "A phone-less token cannot swap positions.");
    }
    if (hasTurnApproaching(token.getId())) {
      throw swapApi(HttpStatus.CONFLICT, "SWAP_TURN_APPROACHING",
          "A token that has been alerted cannot swap positions.");
    }
    if (hasAcceptedSwap(token.getId())) {
      throw swapApi(HttpStatus.CONFLICT, "SWAP_LIMIT_REACHED",
          "Each token can swap positions only once.");
    }
  }

  /** Validates every shared §6 rule for a requester/target pair. */
  private void requireSwapEligibility(QueueToken requester, QueueToken target, OffsetDateTime now) {
    if (requester.getStatus() != TokenStatus.WAITING) {
      throw swapApi(HttpStatus.CONFLICT, "SWAP_TOKEN_NOT_WAITING",
          "Only a waiting token can swap positions.");
    }
    if (target.getStatus() != TokenStatus.WAITING) {
      throw swapApi(HttpStatus.CONFLICT, "SWAP_TARGET_NOT_WAITING",
          "The target token is no longer waiting.");
    }
    if (requester.getCustomerPhone() == null || target.getCustomerPhone() == null) {
      throw swapApi(HttpStatus.BAD_REQUEST, "SWAP_TARGET_INELIGIBLE",
          "Both tokens must have a verified phone to swap positions.");
    }
    Queue queue = requester.getQueue();
    if (!queue.getId().equals(target.getQueue().getId())
        || !requester.getServiceDate().equals(target.getServiceDate())
        || !requester.getServiceDate().equals(queue.getCurrentServiceDate())) {
      throw swapApi(HttpStatus.BAD_REQUEST, "SWAP_TARGET_INELIGIBLE",
          "Swap partners must belong to the same queue and service day.");
    }
    if (target.getSeqNumber() <= requester.getSeqNumber()) {
      throw swapApi(HttpStatus.BAD_REQUEST, "SWAP_TARGET_NOT_BEHIND",
          "The target token must be strictly behind your token.");
    }
    if (hasTurnApproaching(requester.getId()) || hasTurnApproaching(target.getId())) {
      throw swapApi(HttpStatus.CONFLICT, "SWAP_TURN_APPROACHING",
          "A token that has been alerted cannot swap positions.");
    }
    if (hasAcceptedSwap(requester.getId()) || hasAcceptedSwap(target.getId())) {
      throw swapApi(HttpStatus.CONFLICT, "SWAP_LIMIT_REACHED",
          "Each token can swap positions only once.");
    }
  }

  private void requireNoPendingRequest(UUID requesterTokenId) {
    if (swapRequestRepository
        .findByStatusAndRequesterTokenId(TokenSwapStatus.PENDING, requesterTokenId)
        .isPresent()) {
      throw swapApi(HttpStatus.CONFLICT, "SWAP_ALREADY_PENDING",
          "You already have a pending swap request.");
    }
  }

  private void requireRateLimit(UUID requesterTokenId, OffsetDateTime now) {
    long recent =
        swapRequestRepository.countRecentByRequesterTokenId(
            requesterTokenId,
            RATE_LIMITED_STATUSES,
            now.minus(properties.rateLimitWindow()));
    if (recent >= properties.rateLimitMax()) {
      throw swapApi(HttpStatus.TOO_MANY_REQUESTS, "SWAP_RATE_LIMITED",
          "Too many swap requests; please try again later.");
    }
  }

  /** Expires the requester's stale PENDING rows inline so they never block a new offer. */
  private void expireStaleRequesterRequests(UUID requesterTokenId, OffsetDateTime now) {
    swapRequestRepository
        .findByStatusAndRequesterTokenId(TokenSwapStatus.PENDING, requesterTokenId)
        .filter(request -> request.isExpired(now))
        .ifPresent(request -> markExpired(request, now));
  }

  /** Expires every stale PENDING request touching the token inside one REQUIRES_NEW transaction. */
  private void expireStaleTouchingToken(UUID tokenId) {
    requiresNewTransactionTemplate.executeWithoutResult(
        status -> {
          OffsetDateTime now = OffsetDateTime.now();
          for (TokenSwapRequest request :
              swapRequestRepository.findPendingExpiredTouchingToken(
                  TokenSwapStatus.PENDING, tokenId, now)) {
            markExpired(request, now);
          }
        });
  }

  private void markExpired(TokenSwapRequest request, OffsetDateTime now) {
    request.setStatus(TokenSwapStatus.EXPIRED);
    request.setDecidedAt(now);
    request.setUpdatedAt(now);
    swapRequestRepository.save(request);
    publishExpiredEvents(request, now);
  }

  /**
   * Loads the request and enforces the caller is the party (target or requester) the action needs.
   */
  private TokenSwapRequest resolveDecisionRequest(
      UUID tokenId, String customerPhone, UUID requestId, boolean callerIsTarget) {
    tokenService.requireCustomerToken(tokenId, customerPhone);
    TokenSwapRequest request = swapRequestById(requestId);
    boolean owned = callerIsTarget
        ? request.getTargetToken().getId().equals(tokenId)
        : request.getRequesterToken().getId().equals(tokenId);
    if (!owned) {
      throw swapApi(HttpStatus.FORBIDDEN, "SWAP_NOT_YOUR_REQUEST",
          "The caller is not the party this swap request action requires.");
    }
    requirePendingAndUnexpired(request, OffsetDateTime.now());
    return request;
  }

  /** Ensures the request is PENDING and, if it passed its deadline, expires it and throws 409. */
  private void requirePendingAndUnexpired(TokenSwapRequest request, OffsetDateTime now) {
    if (request.getStatus() == TokenSwapStatus.PENDING && request.isExpired(now)) {
      expireLazily(request);
      throw swapApi(HttpStatus.CONFLICT, "SWAP_REQUEST_EXPIRED", "The swap request has expired.");
    }
    if (request.getStatus() != TokenSwapStatus.PENDING) {
      throw swapApi(HttpStatus.NOT_FOUND, SWAP_REQUEST_NOT_FOUND, "Swap request not found.");
    }
  }

  /** Persists EXPIRED and publishes EXPIRED to both parties inside a REQUIRES_NEW transaction. */
  private void expireLazily(TokenSwapRequest request) {
    requiresNewTransactionTemplate.executeWithoutResult(
        status -> {
          TokenSwapRequest current =
              swapRequestRepository
                  .findById(request.getId())
                  .orElse(null);
          if (current == null || current.getStatus() != TokenSwapStatus.PENDING
              || !current.isExpired(OffsetDateTime.now())) {
            return;
          }
          markExpired(current, OffsetDateTime.now());
        });
  }

  private void publishExpiredEvents(TokenSwapRequest request, OffsetDateTime now) {
    Queue queue = request.getQueue();
    QueueToken requester = request.getRequesterToken();
    QueueToken target = request.getTargetToken();
    UUID queueId = queue.getId();
    UUID businessId = queue.getBusiness().getId();
    String businessSlug = queue.getBusiness().getSlug();
    int requesterAhead = tokenService.countPeopleAhead(requester);
    int targetAhead = tokenService.countPeopleAhead(target);
    swapEventPublisher.publish(
        new TokenSwapEvent(
            TokenSwapEvent.Status.EXPIRED,
            TokenSwapEvent.Role.REQUESTER,
            request.getId(),
            queueId,
            businessId,
            businessSlug,
            requester.getId(),
            requester.getTokenCode(),
            requester.getCustomerPhone(),
            requesterAhead + 1,
            TokenService.estimateWaitSec(queue, requesterAhead),
            target.getTokenCode(),
            request.getExpiresAt(),
            now));
    swapEventPublisher.publish(
        new TokenSwapEvent(
            TokenSwapEvent.Status.EXPIRED,
            TokenSwapEvent.Role.TARGET,
            request.getId(),
            queueId,
            businessId,
            businessSlug,
            target.getId(),
            target.getTokenCode(),
            target.getCustomerPhone(),
            targetAhead + 1,
            TokenService.estimateWaitSec(queue, targetAhead),
            requester.getTokenCode(),
            request.getExpiresAt(),
            now));
  }

  /**
   * Finalizes the requests the parties held open once the swap is committed: every other pending
   * incoming offer aimed at either party is DECLINED, and any outgoing pending offer of the target
   * is CANCELLED. Sibling peers are notified so their banners clear.
   */
  private void finalizeSiblingRequests(
      TokenSwapRequest accepted,
      QueueToken requesterParty,
      QueueToken targetParty,
      String requesterPreSwapCode,
      String targetPreSwapCode,
      OffsetDateTime now) {
    UUID acceptedId = accepted.getId();
    UUID requesterId = requesterParty.getId();
    UUID targetId = targetParty.getId();
    List<TokenSwapRequest> siblings =
        swapRequestRepository.findByStatusAndTargetTokenIdInOrderByCreatedAtDesc(
            TokenSwapStatus.PENDING, List.of(requesterId, targetId));
    List<TokenSwapRequest> toDecline = new ArrayList<>();
    for (TokenSwapRequest sibling : siblings) {
      if (!sibling.getId().equals(acceptedId) && !sibling.isExpired(now)) {
        toDecline.add(sibling);
      }
    }
    if (!toDecline.isEmpty()) {
      swapRequestRepository.declineSiblingOffers(
          TokenSwapStatus.DECLINED, now, TokenSwapStatus.PENDING,
          List.of(requesterId, targetId), acceptedId);
    }
    for (TokenSwapRequest sibling : toDecline) {
      publishDeclinedToRequester(sibling, requesterId, targetId,
          requesterPreSwapCode, targetPreSwapCode, now);
    }
    swapRequestRepository
        .findByStatusAndRequesterTokenId(TokenSwapStatus.PENDING, targetId)
        .filter(outgoing -> !outgoing.isExpired(now))
        .ifPresent(
            outgoing -> {
              swapRequestRepository.finalizePending(
                  outgoing.getId(), TokenSwapStatus.CANCELLED, now, TokenSwapStatus.PENDING);
              publishCancelledToTarget(outgoing, targetPreSwapCode, now);
            });
  }

  private void publishDeclinedToRequester(
      TokenSwapRequest sibling,
      UUID requesterPartyId,
      UUID targetPartyId,
      String requesterPreSwapCode,
      String targetPreSwapCode,
      OffsetDateTime now) {
    Queue queue = sibling.getQueue();
    QueueToken requester = sibling.getRequesterToken();
    // The peer the sibling's requester watched was the swap party itself; report that party's
    // pre-swap code (the only code the requester ever saw).
    String peerCode =
        sibling.getTargetToken().getId().equals(requesterPartyId)
            ? requesterPreSwapCode
            : targetPreSwapCode;
    int peopleAhead = tokenService.countPeopleAhead(requester);
    swapEventPublisher.publish(
        new TokenSwapEvent(
            TokenSwapEvent.Status.DECLINED,
            TokenSwapEvent.Role.REQUESTER,
            sibling.getId(),
            queue.getId(),
            queue.getBusiness().getId(),
            queue.getBusiness().getSlug(),
            requester.getId(),
            requester.getTokenCode(),
            requester.getCustomerPhone(),
            peopleAhead + 1,
            TokenService.estimateWaitSec(queue, peopleAhead),
            peerCode,
            sibling.getExpiresAt(),
            now));
  }

  private void publishCancelledToTarget(
      TokenSwapRequest outgoing, String requesterPreSwapCode, OffsetDateTime now) {
    Queue queue = outgoing.getQueue();
    QueueToken target = outgoing.getTargetToken();
    int peopleAhead = tokenService.countPeopleAhead(target);
    swapEventPublisher.publish(
        new TokenSwapEvent(
            TokenSwapEvent.Status.CANCELLED,
            TokenSwapEvent.Role.TARGET,
            outgoing.getId(),
            queue.getId(),
            queue.getBusiness().getId(),
            queue.getBusiness().getSlug(),
            target.getId(),
            target.getTokenCode(),
            target.getCustomerPhone(),
            peopleAhead + 1,
            TokenService.estimateWaitSec(queue, peopleAhead),
            requesterPreSwapCode,
            outgoing.getExpiresAt(),
            now));
  }

  /** A REQUESTING event for one side of an active offer, carrying the offered position/wait. */
  private TokenSwapEvent requestingEvent(
      TokenSwapRequest request, TokenSwapEvent.Role role, OffsetDateTime now) {
    Queue queue = request.getQueue();
    QueueToken requester = request.getRequesterToken();
    QueueToken target = request.getTargetToken();
    int peopleAhead = tokenService.countPeopleAhead(requester);
    int offeredPosition = peopleAhead + 1;
    int offeredWait = TokenService.estimateWaitSec(queue, peopleAhead);
    UUID queueId = queue.getId();
    UUID businessId = queue.getBusiness().getId();
    String businessSlug = queue.getBusiness().getSlug();
    if (role == TokenSwapEvent.Role.TARGET) {
      return new TokenSwapEvent(
          TokenSwapEvent.Status.REQUESTING,
          role,
          request.getId(),
          queueId,
          businessId,
          businessSlug,
          target.getId(),
          target.getTokenCode(),
          target.getCustomerPhone(),
          offeredPosition,
          offeredWait,
          requester.getTokenCode(),
          request.getExpiresAt(),
          now);
    }
    return new TokenSwapEvent(
        TokenSwapEvent.Status.REQUESTING,
        role,
        request.getId(),
        queueId,
        businessId,
        businessSlug,
        requester.getId(),
        requester.getTokenCode(),
        requester.getCustomerPhone(),
        offeredPosition,
        offeredWait,
        target.getTokenCode(),
        request.getExpiresAt(),
        now);
  }

  private boolean isEligibleSwapPartner(QueueToken candidate) {
    return candidate.getStatus() == TokenStatus.WAITING
        && candidate.getCustomerPhone() != null
        && !hasTurnApproaching(candidate.getId())
        && !hasAcceptedSwap(candidate.getId());
  }

  private boolean hasTurnApproaching(UUID tokenId) {
    return notificationLogRepository.existsByTokenIdAndEventType(tokenId, TURN_APPROACHING);
  }

  private boolean hasAcceptedSwap(UUID tokenId) {
    return swapRequestRepository.hasAcceptedSwap(tokenId, TokenSwapStatus.ACCEPTED);
  }

  private Queue lockQueue(UUID queueId) {
    Queue queue =
        queueRepository
            .findWithLockById(queueId)
            .orElseThrow(() -> new NotFoundException("Queue not found."));
    entityManager.refresh(queue, LockModeType.PESSIMISTIC_WRITE);
    return queue;
  }

  private QueueToken lockToken(UUID tokenId) {
    QueueToken token =
        tokenRepository
            .findById(tokenId)
            .orElseThrow(() -> new NotFoundException("Token not found."));
    entityManager.refresh(token, LockModeType.PESSIMISTIC_WRITE);
    return token;
  }

  /** The two token ids in stable ascending order so every transaction locks them identically. */
  private static List<UUID> lockOrder(UUID first, UUID second) {
    return first.compareTo(second) <= 0 ? List.of(first, second) : List.of(second, first);
  }

  private TokenSwapRequest swapRequestById(UUID requestId) {
    return swapRequestRepository
        .findById(requestId)
        .orElseThrow(
            () -> swapApi(HttpStatus.NOT_FOUND, SWAP_REQUEST_NOT_FOUND, "Swap request not found."));
  }

  private static com.queup.api.model.SwapRequest toDto(TokenSwapRequest request) {
    return toDto(request, mapStatus(request.getStatus()));
  }

  private static com.queup.api.model.SwapRequest toDto(
      TokenSwapRequest request, SwapRequestStatus status) {
    return new SwapRequest(
        request.getId(),
        request.getRequesterToken().getTokenCode(),
        request.getTargetToken().getTokenCode(),
        status,
        request.getExpiresAt());
  }

  private static SwapRequestStatus mapStatus(TokenSwapStatus status) {
    return switch (status) {
      case PENDING -> SwapRequestStatus.PENDING;
      case ACCEPTED -> SwapRequestStatus.ACCEPTED;
      case DECLINED -> SwapRequestStatus.DECLINED;
      case CANCELLED -> SwapRequestStatus.CANCELLED;
      case EXPIRED -> SwapRequestStatus.EXPIRED;
    };
  }

  private static ApiException swapApi(HttpStatus status, String code, String message) {
    return new ApiException(status, code, message);
  }
}