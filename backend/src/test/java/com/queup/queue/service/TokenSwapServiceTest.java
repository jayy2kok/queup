package com.queup.queue.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.queup.api.model.CreateSwapRequest;
import com.queup.api.model.SwapAcceptResponse;
import com.queup.api.model.SwapOption;
import com.queup.api.model.SwapRequest;
import com.queup.api.model.SwapRequestStatus;
import com.queup.business.entity.Business;
import com.queup.common.error.ApiException;
import com.queup.notification.repository.NotificationLogRepository;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.QueueToken;
import com.queup.queue.entity.TokenStatus;
import com.queup.queue.entity.TokenSwapRequest;
import com.queup.queue.entity.TokenSwapStatus;
import com.queup.queue.event.TokenEventPublisher;
import com.queup.queue.event.TokenSwapEvent;
import com.queup.queue.event.TokenSwapEventPublisher;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.repository.QueueTokenRepository;
import com.queup.queue.repository.TokenSwapRequestRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Consumer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;

/** Unit tests for the swap policy rules, request lifecycle, and acceptance exchange. */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TokenSwapServiceTest {

  private static final UUID BUSINESS_ID = UUID.randomUUID();
  private static final UUID QUEUE_ID = UUID.randomUUID();
  private static final String PHONE = "+60123456789";
  private static final String TURN_APPROACHING = "TURN_APPROACHING";

  @Mock private TokenService tokenService;
  @Mock private QueueRepository queueRepository;
  @Mock private QueueTokenRepository tokenRepository;
  @Mock private TokenSwapRequestRepository swapRequestRepository;
  @Mock private NotificationLogRepository notificationLogRepository;
  @Mock private EntityManager entityManager;
  @Mock private TokenEventPublisher eventPublisher;
  @Mock private TokenSwapEventPublisher swapEventPublisher;
  @Mock private TransactionTemplate requiresNewTransactionTemplate;
  @Mock private TransactionStatus transactionStatus;

  private TokenSwapService swapService;

  @BeforeEach
  void setUp() {
    // executeWithoutResult is an interface default that the class mock would otherwise drop; run
    // the REQUIRES_NEW consumer synchronously so lazy-expiry paths are exercised in-memory.
    doAnswer(
            invocation -> {
              Consumer<TransactionStatus> action = invocation.getArgument(0);
              action.accept(transactionStatus);
              return null;
            })
        .when(requiresNewTransactionTemplate)
        .executeWithoutResult(any());
    when(notificationLogRepository.existsByTokenIdAndEventType(any(), anyString()))
        .thenReturn(false);
    when(swapRequestRepository.hasAcceptedSwap(any(), eq(TokenSwapStatus.ACCEPTED)))
        .thenReturn(false);
    when(swapRequestRepository.findByStatusAndRequesterTokenId(
            eq(TokenSwapStatus.PENDING), any()))
        .thenReturn(Optional.empty());
    when(swapRequestRepository.findByStatusAndTargetTokenIdOrderByCreatedAtDesc(
            eq(TokenSwapStatus.PENDING), any()))
        .thenReturn(List.of());
    when(swapRequestRepository.findByStatusAndTargetTokenIdInOrderByCreatedAtDesc(
            eq(TokenSwapStatus.PENDING), any()))
        .thenReturn(List.of());
    when(swapRequestRepository.findPendingExpiredTouchingToken(
            eq(TokenSwapStatus.PENDING), any(), any()))
        .thenReturn(List.of());
    when(swapRequestRepository.countRecentByRequesterTokenId(any(), any(), any())).thenReturn(0L);
    swapService =
        new TokenSwapService(
            tokenService,
            queueRepository,
            tokenRepository,
            swapRequestRepository,
            notificationLogRepository,
            entityManager,
            eventPublisher,
            swapEventPublisher,
            new SwapProperties(Duration.ofSeconds(120), Duration.ofMinutes(10), 5),
            requiresNewTransactionTemplate);
  }

  @Test
  void getSwapOptionsReturnsOnlyEligiblePartnersStrictlyBehindInOrder() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID c2Id = UUID.randomUUID();
    UUID c4Id = UUID.randomUUID();
    UUID c5Id = UUID.randomUUID();
    UUID c6Id = UUID.randomUUID();
    QueueToken ahead = token(UUID.randomUUID(), 5, "A-005", queue);
    QueueToken c2 = token(c2Id, 15, "A-015", queue);
    QueueToken phoneLess = token(UUID.randomUUID(), 20, "A-020", queue);
    phoneLess.setCustomerPhone(null);
    QueueToken alerted = token(c4Id, 25, "A-025", queue);
    QueueToken swapped = token(c5Id, 30, "A-030", queue);
    QueueToken c6 = token(c6Id, 40, "A-040", queue);

    when(tokenService.requireCustomerToken(requesterId, PHONE)).thenReturn(requester);
    when(tokenRepository.findByQueueIdAndServiceDateAndStatusOrderBySeqNumberAsc(
            eq(QUEUE_ID), any(), eq(TokenStatus.WAITING)))
        .thenReturn(List.of(ahead, c2, phoneLess, alerted, swapped, c6));
    when(notificationLogRepository.existsByTokenIdAndEventType(eq(c4Id), anyString()))
        .thenReturn(true);
    when(swapRequestRepository.hasAcceptedSwap(eq(c5Id), eq(TokenSwapStatus.ACCEPTED)))
        .thenReturn(true);
    when(tokenService.countPeopleAhead(c2)).thenReturn(14);
    when(tokenService.countPeopleAhead(c6)).thenReturn(40);

    List<SwapOption> options = swapService.getSwapOptions(requesterId, PHONE);

    assertThat(options).hasSize(2);
    assertThat(options.get(0).getTargetTokenId()).isEqualTo(c2Id);
    assertThat(options.get(0).getTokenCode()).isEqualTo("A-015");
    assertThat(options.get(0).getPosition()).isEqualTo(15);
    assertThat(options.get(0).getEstimatedWaitSec()).isEqualTo(1680);
    assertThat(options.get(1).getTargetTokenId()).isEqualTo(c6Id);
    assertThat(options.get(1).getPosition()).isEqualTo(41);
  }

  @Test
  void getSwapOptionsRejectsCallerWhoAlreadySwapped() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    when(tokenService.requireCustomerToken(requesterId, PHONE)).thenReturn(requester);
    when(swapRequestRepository.hasAcceptedSwap(eq(requesterId), eq(TokenSwapStatus.ACCEPTED)))
        .thenReturn(true);

    assertThatThrownBy(() -> swapService.getSwapOptions(requesterId, PHONE))
        .isInstanceOf(ApiException.class)
        .hasFieldOrPropertyWithValue("code", "SWAP_LIMIT_REACHED")
        .hasFieldOrPropertyWithValue("status", HttpStatus.CONFLICT);
  }

  @Test
  void requestSwapCreatesPendingOfferAndPublishesRequestingToBothSides() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID targetId = UUID.randomUUID();
    QueueToken target = token(targetId, 15, "A-015", queue);
    UUID requestId = UUID.randomUUID();

    when(tokenService.requireCustomerToken(requesterId, PHONE)).thenReturn(requester);
    when(tokenRepository.findById(requesterId)).thenReturn(Optional.of(requester));
    when(tokenRepository.findById(targetId)).thenReturn(Optional.of(target));
    when(tokenService.countPeopleAhead(requester)).thenReturn(4);
    when(swapRequestRepository.save(any(TokenSwapRequest.class)))
        .thenAnswer(
            invocation -> {
              TokenSwapRequest created = invocation.getArgument(0);
              created.setId(requestId);
              return created;
            });

    SwapRequest created =
        swapService.requestSwap(requesterId, PHONE, new CreateSwapRequest(targetId));

    assertThat(created.getId()).isEqualTo(requestId);
    assertThat(created.getRequesterTokenCode()).isEqualTo("A-010");
    assertThat(created.getTargetTokenCode()).isEqualTo("A-015");
    assertThat(created.getStatus()).isEqualTo(SwapRequestStatus.PENDING);
    verify(swapRequestRepository).save(any(TokenSwapRequest.class));

    ArgumentCaptor<TokenSwapEvent> published =
        ArgumentCaptor.forClass(TokenSwapEvent.class);
    verify(swapEventPublisher, times(2)).publish(published.capture());
    List<TokenSwapEvent> events = published.getAllValues();
    TokenSwapEvent requesterEvent = eventFor(events, TokenSwapEvent.Role.REQUESTER);
    TokenSwapEvent targetEvent = eventFor(events, TokenSwapEvent.Role.TARGET);
    assertThat(requesterEvent.status()).isEqualTo(TokenSwapEvent.Status.REQUESTING);
    assertThat(requesterEvent.requestId()).isEqualTo(requestId);
    assertThat(requesterEvent.tokenId()).isEqualTo(requesterId);
    assertThat(requesterEvent.tokenCode()).isEqualTo("A-010");
    assertThat(requesterEvent.peerTokenCode()).isEqualTo("A-015");
    assertThat(requesterEvent.position()).isEqualTo(5);
    assertThat(requesterEvent.estimatedWaitSec()).isEqualTo(480);
    assertThat(targetEvent.tokenId()).isEqualTo(targetId);
    assertThat(targetEvent.tokenCode()).isEqualTo("A-015");
    assertThat(targetEvent.peerTokenCode()).isEqualTo("A-010");
    assertThat(targetEvent.position()).isEqualTo(5);
  }

  @Test
  void requestSwapRejectsSelfSwap() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    when(tokenService.requireCustomerToken(requesterId, PHONE)).thenReturn(requester);

    assertThatThrownBy(
            () -> swapService.requestSwap(requesterId, PHONE, new CreateSwapRequest(requesterId)))
        .isInstanceOf(ApiException.class)
        .hasFieldOrPropertyWithValue("code", "SWAP_SELF_NOT_ALLOWED")
        .hasFieldOrPropertyWithValue("status", HttpStatus.BAD_REQUEST);
  }

  @Test
  void requestSwapRejectsTargetNotBehind() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID targetId = UUID.randomUUID();
    QueueToken target = token(targetId, 5, "A-005", queue);

    when(tokenService.requireCustomerToken(requesterId, PHONE)).thenReturn(requester);
    when(tokenRepository.findById(requesterId)).thenReturn(Optional.of(requester));
    when(tokenRepository.findById(targetId)).thenReturn(Optional.of(target));

    assertSwapFailure(
        () -> swapService.requestSwap(requesterId, PHONE, new CreateSwapRequest(targetId)),
        HttpStatus.BAD_REQUEST,
        "SWAP_TARGET_NOT_BEHIND");
  }

  @Test
  void requestSwapRejectsPhoneLessTarget() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID targetId = UUID.randomUUID();
    QueueToken target = token(targetId, 15, "A-015", queue);
    target.setCustomerPhone(null);

    when(tokenService.requireCustomerToken(requesterId, PHONE)).thenReturn(requester);
    when(tokenRepository.findById(requesterId)).thenReturn(Optional.of(requester));
    when(tokenRepository.findById(targetId)).thenReturn(Optional.of(target));

    assertSwapFailure(
        () -> swapService.requestSwap(requesterId, PHONE, new CreateSwapRequest(targetId)),
        HttpStatus.BAD_REQUEST,
        "SWAP_TARGET_INELIGIBLE");
  }

  @Test
  void requestSwapRejectsAlertedTarget() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID targetId = UUID.randomUUID();
    QueueToken target = token(targetId, 15, "A-015", queue);

    when(tokenService.requireCustomerToken(requesterId, PHONE)).thenReturn(requester);
    when(tokenRepository.findById(requesterId)).thenReturn(Optional.of(requester));
    when(tokenRepository.findById(targetId)).thenReturn(Optional.of(target));
    when(notificationLogRepository.existsByTokenIdAndEventType(eq(targetId), anyString()))
        .thenReturn(true);

    assertSwapFailure(
        () -> swapService.requestSwap(requesterId, PHONE, new CreateSwapRequest(targetId)),
        HttpStatus.CONFLICT,
        "SWAP_TURN_APPROACHING");
  }

  @Test
  void requestSwapRejectsCallerWhoAlreadySwapped() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID targetId = UUID.randomUUID();
    QueueToken target = token(targetId, 15, "A-015", queue);

    when(tokenService.requireCustomerToken(requesterId, PHONE)).thenReturn(requester);
    when(tokenRepository.findById(requesterId)).thenReturn(Optional.of(requester));
    when(tokenRepository.findById(targetId)).thenReturn(Optional.of(target));
    when(swapRequestRepository.hasAcceptedSwap(eq(requesterId), eq(TokenSwapStatus.ACCEPTED)))
        .thenReturn(true);

    assertSwapFailure(
        () -> swapService.requestSwap(requesterId, PHONE, new CreateSwapRequest(targetId)),
        HttpStatus.CONFLICT,
        "SWAP_LIMIT_REACHED");
  }

  @Test
  void requestSwapRejectsDuplicatePending() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID targetId = UUID.randomUUID();
    QueueToken target = token(targetId, 15, "A-015", queue);
    TokenSwapRequest existing =
        request(UUID.randomUUID(), requester, target, future());

    when(tokenService.requireCustomerToken(requesterId, PHONE)).thenReturn(requester);
    when(tokenRepository.findById(requesterId)).thenReturn(Optional.of(requester));
    when(tokenRepository.findById(targetId)).thenReturn(Optional.of(target));
    when(swapRequestRepository.findByStatusAndRequesterTokenId(
            eq(TokenSwapStatus.PENDING), eq(requesterId)))
        .thenReturn(Optional.of(existing));

    assertSwapFailure(
        () -> swapService.requestSwap(requesterId, PHONE, new CreateSwapRequest(targetId)),
        HttpStatus.CONFLICT,
        "SWAP_ALREADY_PENDING");
  }

  @Test
  void requestSwapRejectsWhenRateLimitExhausted() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID targetId = UUID.randomUUID();
    QueueToken target = token(targetId, 15, "A-015", queue);

    when(tokenService.requireCustomerToken(requesterId, PHONE)).thenReturn(requester);
    when(tokenRepository.findById(requesterId)).thenReturn(Optional.of(requester));
    when(tokenRepository.findById(targetId)).thenReturn(Optional.of(target));
    when(swapRequestRepository.countRecentByRequesterTokenId(any(), any(), any())).thenReturn(5L);

    assertSwapFailure(
        () -> swapService.requestSwap(requesterId, PHONE, new CreateSwapRequest(targetId)),
        HttpStatus.TOO_MANY_REQUESTS,
        "SWAP_RATE_LIMITED");
  }

  @Test
  void acceptSwapExchangesSeqAndCodeAndPublishesAccepted() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID targetId = UUID.randomUUID();
    QueueToken target = token(targetId, 15, "A-015", queue);
    UUID requestId = UUID.randomUUID();
    TokenSwapRequest swapRequest = request(requestId, requester, target, future());

    when(tokenService.requireCustomerToken(targetId, PHONE)).thenReturn(target);
    when(swapRequestRepository.findById(requestId)).thenReturn(Optional.of(swapRequest));
    when(queueRepository.findWithLockById(QUEUE_ID)).thenReturn(Optional.of(queue));
    when(tokenRepository.findById(requesterId)).thenReturn(Optional.of(requester));
    when(tokenRepository.findById(targetId)).thenReturn(Optional.of(target));
    stubSentinelSwap();
    when(swapRequestRepository.markAccepted(
            eq(requestId), eq(TokenSwapStatus.ACCEPTED), any(), eq(TokenSwapStatus.PENDING)))
        .thenReturn(1);
    when(tokenService.countPeopleAhead(requester)).thenReturn(14);
    when(tokenService.countPeopleAhead(target)).thenReturn(9);

    SwapAcceptResponse response = swapService.acceptSwap(targetId, PHONE, requestId);

    assertThat(response.getMyNewTokenCode()).isEqualTo("A-010");
    assertThat(response.getNewPosition()).isEqualTo(10);
    assertThat(response.getPeerNewPosition()).isEqualTo(15);
    assertThat(response.getNewEstimatedWaitSec()).isEqualTo(1080);
    verify(entityManager, times(3)).refresh(any());
    verify(entityManager, times(3)).createNativeQuery(anyString());
    verify(swapRequestRepository)
        .markAccepted(eq(requestId), eq(TokenSwapStatus.ACCEPTED), any(),
            eq(TokenSwapStatus.PENDING));

    ArgumentCaptor<TokenSwapEvent> published =
        ArgumentCaptor.forClass(TokenSwapEvent.class);
    verify(swapEventPublisher, times(2)).publish(published.capture());
    List<TokenSwapEvent> events = published.getAllValues();
    TokenSwapEvent requesterEvent = eventFor(events, TokenSwapEvent.Role.REQUESTER);
    TokenSwapEvent targetEvent = eventFor(events, TokenSwapEvent.Role.TARGET);
    assertThat(requesterEvent.status()).isEqualTo(TokenSwapEvent.Status.ACCEPTED);
    assertThat(requesterEvent.tokenId()).isEqualTo(requesterId);
    assertThat(requesterEvent.position()).isEqualTo(15);
    assertThat(targetEvent.status()).isEqualTo(TokenSwapEvent.Status.ACCEPTED);
    assertThat(targetEvent.tokenId()).isEqualTo(targetId);
    assertThat(targetEvent.position()).isEqualTo(10);
  }

  @Test
  void acceptSwapRejectsCallerWhoIsNotTheTarget() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID callerId = UUID.randomUUID();
    QueueToken caller = token(callerId, 15, "A-015", queue);
    UUID someTargetId = UUID.randomUUID();
    QueueToken someTarget = token(someTargetId, 20, "A-020", queue);
    TokenSwapRequest other = request(UUID.randomUUID(), requester, someTarget, future());

    when(tokenService.requireCustomerToken(callerId, PHONE)).thenReturn(caller);
    when(swapRequestRepository.findById(other.getId())).thenReturn(Optional.of(other));

    assertSwapFailure(
        () -> swapService.acceptSwap(callerId, PHONE, other.getId()),
        HttpStatus.FORBIDDEN,
        "SWAP_NOT_YOUR_REQUEST");
  }

  @Test
  void acceptSwapExpiredPublishesExpiredAndThrowsConflict() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID targetId = UUID.randomUUID();
    QueueToken target = token(targetId, 15, "A-015", queue);
    UUID requestId = UUID.randomUUID();
    TokenSwapRequest expired = request(requestId, requester, target, past());

    when(tokenService.requireCustomerToken(targetId, PHONE)).thenReturn(target);
    when(swapRequestRepository.findById(requestId)).thenReturn(Optional.of(expired));

    assertSwapFailure(
        () -> swapService.acceptSwap(targetId, PHONE, requestId),
        HttpStatus.CONFLICT,
        "SWAP_REQUEST_EXPIRED");
    verify(swapRequestRepository).save(expired);
    ArgumentCaptor<TokenSwapEvent> published =
        ArgumentCaptor.forClass(TokenSwapEvent.class);
    verify(swapEventPublisher, times(2)).publish(published.capture());
    assertThat(published.getAllValues())
        .allSatisfy(
            event -> {
              assertThat(event.status()).isEqualTo(TokenSwapEvent.Status.EXPIRED);
              assertThat(event.requestId()).isEqualTo(requestId);
            });
  }

  @Test
  void acceptSwapConcurrentFinalizeThrowsNotFound() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID targetId = UUID.randomUUID();
    QueueToken target = token(targetId, 15, "A-015", queue);
    UUID requestId = UUID.randomUUID();
    TokenSwapRequest swapRequest = request(requestId, requester, target, future());

    when(tokenService.requireCustomerToken(targetId, PHONE)).thenReturn(target);
    when(swapRequestRepository.findById(requestId)).thenReturn(Optional.of(swapRequest));
    when(queueRepository.findWithLockById(QUEUE_ID)).thenReturn(Optional.of(queue));
    when(tokenRepository.findById(requesterId)).thenReturn(Optional.of(requester));
    when(tokenRepository.findById(targetId)).thenReturn(Optional.of(target));
    // A concurrent decline finalizes the row while we hold the locks; the refresh must reveal it.
    when(swapRequestRepository.markAccepted(
            eq(requestId), eq(TokenSwapStatus.ACCEPTED), any(), eq(TokenSwapStatus.PENDING)))
        .thenReturn(0);
    doAnswer(
            invocation -> {
              swapRequest.setStatus(TokenSwapStatus.DECLINED);
              return null;
            })
        .when(entityManager)
        .refresh(swapRequest);

    assertSwapFailure(
        () -> swapService.acceptSwap(targetId, PHONE, requestId),
        HttpStatus.NOT_FOUND,
        "SWAP_REQUEST_NOT_FOUND");
  }

  @Test
  void declineSwapPublishesDeclinedToRequester() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID targetId = UUID.randomUUID();
    QueueToken target = token(targetId, 15, "A-015", queue);
    UUID requestId = UUID.randomUUID();
    TokenSwapRequest swapRequest = request(requestId, requester, target, future());

    when(tokenService.requireCustomerToken(targetId, PHONE)).thenReturn(target);
    when(swapRequestRepository.findById(requestId)).thenReturn(Optional.of(swapRequest));
    when(swapRequestRepository.finalizePending(
            eq(requestId), eq(TokenSwapStatus.DECLINED), any(), eq(TokenSwapStatus.PENDING)))
        .thenReturn(1);
    when(tokenService.countPeopleAhead(requester)).thenReturn(4);

    SwapRequest result = swapService.declineSwap(targetId, PHONE, requestId);

    assertThat(result.getStatus()).isEqualTo(SwapRequestStatus.DECLINED);
    ArgumentCaptor<TokenSwapEvent> published =
        ArgumentCaptor.forClass(TokenSwapEvent.class);
    verify(swapEventPublisher).publish(published.capture());
    TokenSwapEvent event = published.getValue();
    assertThat(event.status()).isEqualTo(TokenSwapEvent.Status.DECLINED);
    assertThat(event.role()).isEqualTo(TokenSwapEvent.Role.REQUESTER);
    assertThat(event.tokenId()).isEqualTo(requesterId);
    assertThat(event.peerTokenCode()).isEqualTo("A-015");
    assertThat(event.position()).isEqualTo(5);
  }

  @Test
  void cancelSwapPublishesCancelledToTarget() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID targetId = UUID.randomUUID();
    QueueToken target = token(targetId, 15, "A-015", queue);
    UUID requestId = UUID.randomUUID();
    TokenSwapRequest swapRequest = request(requestId, requester, target, future());

    when(tokenService.requireCustomerToken(requesterId, PHONE)).thenReturn(requester);
    when(swapRequestRepository.findById(requestId)).thenReturn(Optional.of(swapRequest));
    when(swapRequestRepository.finalizePending(
            eq(requestId), eq(TokenSwapStatus.CANCELLED), any(), eq(TokenSwapStatus.PENDING)))
        .thenReturn(1);
    when(tokenService.countPeopleAhead(target)).thenReturn(9);

    SwapRequest result = swapService.cancelSwap(requesterId, PHONE, requestId);

    assertThat(result.getStatus()).isEqualTo(SwapRequestStatus.CANCELLED);
    ArgumentCaptor<TokenSwapEvent> published =
        ArgumentCaptor.forClass(TokenSwapEvent.class);
    verify(swapEventPublisher).publish(published.capture());
    TokenSwapEvent event = published.getValue();
    assertThat(event.status()).isEqualTo(TokenSwapEvent.Status.CANCELLED);
    assertThat(event.role()).isEqualTo(TokenSwapEvent.Role.TARGET);
    assertThat(event.tokenId()).isEqualTo(targetId);
    assertThat(event.peerTokenCode()).isEqualTo("A-010");
    assertThat(event.position()).isEqualTo(10);
  }

  @Test
  void getSwapRequestReturnsDtoThenLazilyExpiresStaleRequest() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID targetId = UUID.randomUUID();
    QueueToken target = token(targetId, 15, "A-015", queue);
    UUID pendingId = UUID.randomUUID();
    UUID expiredId = UUID.randomUUID();
    when(tokenService.requireCustomerToken(requesterId, PHONE)).thenReturn(requester);

    TokenSwapRequest pending = request(pendingId, requester, target, future());
    when(swapRequestRepository.findByStatusAndRequesterTokenId(
            eq(TokenSwapStatus.PENDING), eq(requesterId)))
        .thenReturn(Optional.of(pending));
    Optional<SwapRequest> dto = swapService.getSwapRequest(requesterId, PHONE);
    assertThat(dto).isPresent();
    assertThat(dto.orElseThrow().getStatus()).isEqualTo(SwapRequestStatus.PENDING);

    TokenSwapRequest expired = request(expiredId, requester, target, past());
    when(swapRequestRepository.findById(expiredId)).thenReturn(Optional.of(expired));
    when(swapRequestRepository.findByStatusAndRequesterTokenId(
            eq(TokenSwapStatus.PENDING), eq(requesterId)))
        .thenReturn(Optional.of(expired));
    Optional<SwapRequest> empty = swapService.getSwapRequest(requesterId, PHONE);
    assertThat(empty).isEmpty();
    verify(swapRequestRepository).save(expired);
  }

  @Test
  void replaySwapStateReturnsActiveRequestingEventsWithoutPublishing() {
    Queue queue = queue();
    UUID requesterId = UUID.randomUUID();
    QueueToken requester = token(requesterId, 10, "A-010", queue);
    UUID targetId = UUID.randomUUID();
    QueueToken target = token(targetId, 15, "A-015", queue);
    UUID otherId = UUID.randomUUID();
    QueueToken other = token(otherId, 20, "A-020", queue);
    UUID outgoingId = UUID.randomUUID();
    UUID incomingId = UUID.randomUUID();
    TokenSwapRequest outgoing = request(outgoingId, requester, target, future());
    TokenSwapRequest incoming = request(incomingId, other, requester, future());

    when(tokenService.requireCustomerToken(requesterId, PHONE)).thenReturn(requester);
    when(swapRequestRepository.findByStatusAndRequesterTokenId(
            eq(TokenSwapStatus.PENDING), eq(requesterId)))
        .thenReturn(Optional.of(outgoing));
    when(swapRequestRepository.findByStatusAndTargetTokenIdOrderByCreatedAtDesc(
            eq(TokenSwapStatus.PENDING), eq(requesterId)))
        .thenReturn(List.of(incoming));

    List<TokenSwapEvent> replay = swapService.replaySwapState(requesterId, PHONE);

    assertThat(replay).hasSize(2);
    assertThat(replay.get(0).role()).isEqualTo(TokenSwapEvent.Role.REQUESTER);
    assertThat(replay.get(0).requestId()).isEqualTo(outgoingId);
    assertThat(replay.get(0).peerTokenCode()).isEqualTo("A-015");
    assertThat(replay.get(1).role()).isEqualTo(TokenSwapEvent.Role.TARGET);
    assertThat(replay.get(1).requestId()).isEqualTo(incomingId);
    assertThat(replay.get(1).peerTokenCode()).isEqualTo("A-020");
    verify(swapEventPublisher, never()).publish(any());
  }

  private void stubSentinelSwap() {
    Query query = mock(Query.class);
    when(query.setParameter(anyString(), any())).thenReturn(query);
    when(query.executeUpdate()).thenReturn(1);
    when(entityManager.createNativeQuery(anyString())).thenReturn(query);
  }

  private static void assertSwapFailure(ThrowingCall call, HttpStatus status, String code) {
    assertThatThrownBy(call::run)
        .isInstanceOf(ApiException.class)
        .hasFieldOrPropertyWithValue("code", code)
        .hasFieldOrPropertyWithValue("status", status);
  }

  private interface ThrowingCall {
    void run();
  }

  private static TokenSwapEvent eventFor(
      List<TokenSwapEvent> events, TokenSwapEvent.Role role) {
    return events.stream()
        .filter(event -> event.role() == role)
        .findFirst()
        .orElseThrow();
  }

  private static TokenSwapRequest request(
      UUID id, QueueToken requester, QueueToken target, OffsetDateTime expiresAt) {
    TokenSwapRequest request = new TokenSwapRequest();
    request.setId(id);
    request.setQueue(requester.getQueue());
    request.setRequesterToken(requester);
    request.setTargetToken(target);
    request.setStatus(TokenSwapStatus.PENDING);
    request.setExpiresAt(expiresAt);
    request.setCreatedAt(OffsetDateTime.now());
    request.setUpdatedAt(OffsetDateTime.now());
    return request;
  }

  private static OffsetDateTime future() {
    return OffsetDateTime.now().plus(Duration.ofMinutes(10));
  }

  private static OffsetDateTime past() {
    return OffsetDateTime.now().minus(Duration.ofMinutes(1));
  }

  private static Queue queue() {
    Queue queue = new Queue();
    queue.setId(QUEUE_ID);
    queue.setBusiness(business());
    queue.setName("Main");
    queue.setPrefix("A");
    queue.setCurrentServiceDate(LocalDate.now(ZoneOffset.UTC));
    queue.setLastSeqNumber(0);
    queue.setAvgServiceSec(120);
    queue.setNotifyAheadCount(2);
    queue.setOpen(true);
    queue.setAppointmentCapacity(1);
    return queue;
  }

  private static Business business() {
    Business business = new Business();
    business.setId(BUSINESS_ID);
    business.setName("Test Cafe");
    business.setSlug("test-cafe");
    return business;
  }

  private static QueueToken token(UUID id, int seq, String code, Queue queue) {
    QueueToken token = new QueueToken();
    token.setId(id);
    token.setQueue(queue);
    token.setServiceDate(queue.getCurrentServiceDate());
    token.setSeqNumber(seq);
    token.setTokenCode(code);
    token.setCustomerPhone(PHONE);
    token.setStatus(TokenStatus.WAITING);
    return token;
  }
}