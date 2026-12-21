package com.queup.queue.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.queup.api.model.QueueToken;
import com.queup.business.entity.Business;
import com.queup.common.error.ActiveTokenExistsException;
import com.queup.common.error.InvalidTransitionException;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.TokenSource;
import com.queup.queue.entity.TokenStatus;
import com.queup.queue.event.TokenEventPublisher;
import com.queup.queue.event.TokenLifecycleEvent;
import com.queup.queue.event.TokenSwapEventPublisher;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.repository.QueueTokenRepository;
import com.queup.queue.repository.TokenSwapRequestRepository;
import com.queup.streaming.SseBroadcaster;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Unit tests for token state-machine guards and live position computation. */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TokenServiceTest {

  private static final UUID BUSINESS_ID = UUID.randomUUID();
  private static final String SLUG = "test-shop";
  private static final String PHONE = "+60123456789";

  @Mock private QueueRepository queueRepository;
  @Mock private QueueTokenRepository tokenRepository;
  @Mock private SnapshotService snapshotService;
  @Mock private SseBroadcaster sseBroadcaster;
  @Mock private TokenEventPublisher eventPublisher;
  @Mock private EntityManager entityManager;
  @Mock private TokenSwapRequestRepository swapRequestRepository;
  @Mock private TokenSwapEventPublisher swapEventPublisher;
  @InjectMocks private TokenService tokenService;

  @BeforeEach
  void stubSwapCancellation() {
    when(swapRequestRepository.findByStatusTouchingToken(any(), any())).thenReturn(List.of());
  }

  @Test
  void servingWaitingTokenIsRejected() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.WAITING, 1);

    assertThatThrownBy(() -> tokenService.serveToken(token.getId(), BUSINESS_ID))
        .isInstanceOf(InvalidTransitionException.class);
    verify(eventPublisher, never()).publish(any());
  }

  @Test
  void completingCalledTokenIsRejected() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.CALLED, 1);

    assertThatThrownBy(() -> tokenService.completeToken(token.getId(), BUSINESS_ID))
        .isInstanceOf(InvalidTransitionException.class);
  }

  @Test
  void skippingWaitingTokenIsRejected() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.WAITING, 1);

    assertThatThrownBy(() -> tokenService.skipToken(token.getId(), BUSINESS_ID))
        .isInstanceOf(InvalidTransitionException.class);
  }

  @Test
  void recallingCalledTokenIsRejected() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.CALLED, 1);

    assertThatThrownBy(() -> tokenService.recallToken(token.getId(), BUSINESS_ID))
        .isInstanceOf(InvalidTransitionException.class);
  }

  @Test
  void leavingCalledTokenIsRejected() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.CALLED, 1);

    assertThatThrownBy(() -> tokenService.leaveQueue(token.getId(), PHONE))
        .isInstanceOf(InvalidTransitionException.class);
  }

  @Test
  void servingCalledTokenStampsServingAtAndPublishesLifecycle() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.CALLED, 2);

    QueueToken result = tokenService.serveToken(token.getId(), BUSINESS_ID);

    assertThat(token.getStatus()).isEqualTo(TokenStatus.SERVING);
    assertThat(token.getServingAt()).isNotNull();
    assertThat(result.getStatus().getValue()).isEqualTo("SERVING");

    ArgumentCaptor<TokenLifecycleEvent> event = ArgumentCaptor.forClass(TokenLifecycleEvent.class);
    verify(eventPublisher).publish(event.capture());
    assertThat(event.getValue().type()).isEqualTo(TokenLifecycleEvent.Type.SERVING);
    assertThat(event.getValue().businessSlug()).isEqualTo(SLUG);
    verify(sseBroadcaster).publishToQueue(any(), any());
    verify(sseBroadcaster).publishToBusiness(any(), any());
  }

  @Test
  void getTokenComputesPeopleAheadAndWaitEstimate() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.WAITING, 4);
    when(tokenRepository.countByQueueIdAndServiceDateAndStatusAndSeqNumberLessThan(
        any(), any(), any(), anyInt())).thenReturn(3L);

    QueueToken result = tokenService.getToken(token.getId(), PHONE, null);

    assertThat(result.getPeopleAhead()).isEqualTo(3);
    assertThat(result.getEstimatedWaitSec()).isEqualTo(360);
  }

  @Test
  void tokenResponsesCarryPublicBusinessContext() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.WAITING, 4);

    QueueToken result = tokenService.getToken(token.getId(), PHONE, null);

    assertThat(result.getBusinessName()).isEqualTo("Test Shop");
    assertThat(result.getBusinessSlug()).isEqualTo(SLUG);
    assertThat(result.getBusinessAddress()).isEqualTo("1 Test Street");
  }

  @Test
  void rejoiningWhileAlreadyActiveIsRejectedAndCarriesTheExistingToken() {
    Queue queue = queue();
    com.queup.queue.entity.QueueToken skipped = token(TokenStatus.SKIPPED, 2);
    skipped.setQueue(queue);
    com.queup.queue.entity.QueueToken active = token(TokenStatus.WAITING, 7);
    active.setQueue(queue);
    // The re-join delegates to issueToken, which enforces the one-active-token rule while the
    // queue row is locked.
    when(queueRepository.findWithLockById(queue.getId())).thenReturn(Optional.of(queue));
    when(tokenRepository.findFirstByQueueIdAndCustomerPhoneAndStatusInOrderBySeqNumberDesc(
        any(), any(), any())).thenReturn(Optional.of(active));

    assertThatThrownBy(() -> tokenService.rejoinQueue(skipped.getId(), PHONE, "Rina"))
        .isInstanceOf(ActiveTokenExistsException.class)
        .satisfies(error ->
            assertThat(((ActiveTokenExistsException) error).getToken().getTokenCode())
                .isEqualTo("A-007"));
  }

  @Test
  void rejoiningNonSkippedTokenIsRejected() {
    com.queup.queue.entity.QueueToken called = token(TokenStatus.CALLED, 2);

    assertThatThrownBy(() -> tokenService.rejoinQueue(called.getId(), PHONE, "Rina"))
        .isInstanceOf(InvalidTransitionException.class);
  }

  @Test
  void customerCannotReadAnotherCustomersToken() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.WAITING, 2);

    assertThatThrownBy(() -> tokenService.getToken(token.getId(), "+60999999999", null))
        .isInstanceOf(com.queup.common.error.NotFoundException.class);
  }

  @Test
  void callingNextAlertsTheTokenEnteringTheNotifyWindow() {
    Queue queue = queue();
    queue.setNotifyAheadCount(2);
    com.queup.queue.entity.QueueToken first = token(TokenStatus.WAITING, 1);
    first.setQueue(queue);
    com.queup.queue.entity.QueueToken second = token(TokenStatus.WAITING, 2);
    second.setQueue(queue);
    when(queueRepository.findWithLockById(queue.getId())).thenReturn(Optional.of(queue));
    when(tokenRepository.findByQueueIdAndServiceDateAndStatusOrderBySeqNumberAsc(
        any(), any(), any())).thenReturn(List.of(first, second));
    when(tokenRepository.countByQueueIdAndServiceDateAndStatusAndSeqNumberLessThan(
        any(), any(), any(), anyInt())).thenReturn(0L);

    tokenService.callNext(queue.getId(), BUSINESS_ID);

    ArgumentCaptor<TokenLifecycleEvent> events = ArgumentCaptor.forClass(TokenLifecycleEvent.class);
    verify(eventPublisher, times(2)).publish(events.capture());
    assertThat(events.getAllValues().get(0).type()).isEqualTo(TokenLifecycleEvent.Type.CALLED);
    assertThat(events.getAllValues().get(0).tokenCode()).isEqualTo("A-001");
    assertThat(events.getAllValues().get(1).type())
        .isEqualTo(TokenLifecycleEvent.Type.POSITION_CHANGED);
    assertThat(events.getAllValues().get(1).tokenCode()).isEqualTo("A-002");
    assertThat(events.getAllValues().get(1).position()).isEqualTo(2);
  }

  @Test
  void nonWaitingTokensReportZeroPeopleAhead() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.CALLED, 4);

    QueueToken result = tokenService.getToken(token.getId(), PHONE, null);

    assertThat(result.getPeopleAhead()).isZero();
    assertThat(result.getEstimatedWaitSec()).isZero();
    verify(tokenRepository, never())
        .countByQueueIdAndServiceDateAndStatusAndSeqNumberLessThan(any(), any(), any(), anyInt());
  }

  @Test
  void getMyActiveTokensMapsWaitingCalledAndServingAcrossTwoBusinesses() {
    Queue secondQueue = secondQueue();
    com.queup.queue.entity.QueueToken waiting = token(TokenStatus.WAITING, 4);
    com.queup.queue.entity.QueueToken called = token(TokenStatus.CALLED, 2);
    called.setQueue(secondQueue);
    com.queup.queue.entity.QueueToken serving = token(TokenStatus.SERVING, 1);
    serving.setQueue(secondQueue);
    when(tokenRepository.findActiveByCustomerPhoneAndServiceDate(any(), any(), any()))
        .thenReturn(List.of(waiting, called, serving));
    when(tokenRepository.countByQueueIdAndServiceDateAndStatusAndSeqNumberLessThan(
        any(), any(), any(), anyInt())).thenReturn(3L);

    List<QueueToken> result = tokenService.getMyActiveTokens(PHONE);

    assertThat(result).hasSize(3);
    QueueToken first = result.get(0);
    assertThat(first.getTokenCode()).isEqualTo("A-004");
    assertThat(first.getStatus().getValue()).isEqualTo("WAITING");
    assertThat(first.getBusinessName()).isEqualTo("Test Shop");
    assertThat(first.getQueueName()).isEqualTo("General");
    assertThat(first.getPeopleAhead()).isEqualTo(3);
    assertThat(first.getEstimatedWaitSec()).isEqualTo(360);

    QueueToken second = result.get(1);
    assertThat(second.getStatus().getValue()).isEqualTo("CALLED");
    assertThat(second.getBusinessSlug()).isEqualTo("second-shop");
    assertThat(second.getQueueName()).isEqualTo("Priority");
    assertThat(second.getPeopleAhead()).isZero();
    assertThat(second.getEstimatedWaitSec()).isZero();

    QueueToken third = result.get(2);
    assertThat(third.getStatus().getValue()).isEqualTo("SERVING");
    assertThat(third.getPeopleAhead()).isZero();
    assertThat(third.getEstimatedWaitSec()).isZero();
  }

  @Test
  void getMyActiveTokensQueriesOnlyActiveStatusesForToday() {
    when(tokenRepository.findActiveByCustomerPhoneAndServiceDate(any(), any(), any()))
        .thenReturn(List.of());

    List<QueueToken> result = tokenService.getMyActiveTokens(PHONE);

    assertThat(result).isEmpty();
    verify(tokenRepository)
        .findActiveByCustomerPhoneAndServiceDate(
            eq(PHONE),
            argThat(statuses -> statuses != null
                && statuses.equals(TokenService.ACTIVE_STATUSES)),
            eq(LocalDate.now(ZoneOffset.UTC)));
  }

  @Test
  void issuingOnNewServiceDayCancelsStaleActiveTokensAndResetsCounter() {
    LocalDate yesterday = LocalDate.now(ZoneOffset.UTC).minusDays(1);
    Queue queue = queue();
    queue.setCurrentServiceDate(yesterday);
    queue.setLastSeqNumber(3);
    com.queup.queue.entity.QueueToken stale = new com.queup.queue.entity.QueueToken();
    stale.setCustomerPhone("+60999887766");
    when(queueRepository.findWithLockById(queue.getId())).thenReturn(Optional.of(queue));
    when(tokenRepository.findByQueueIdAndServiceDateBeforeAndStatusIn(any(), any(), any()))
        .thenReturn(List.of(stale));
    when(tokenRepository.countByQueueIdAndServiceDateAndStatusAndSeqNumberLessThan(
        any(), any(), any(), anyInt())).thenReturn(0L);
    when(tokenRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

    tokenService.issueToken(queue.getId(), null, null, TokenSource.WALK_IN);

    assertThat(stale.getStatus()).isEqualTo(TokenStatus.CANCELLED);
    assertThat(queue.getCurrentServiceDate()).isEqualTo(LocalDate.now(ZoneOffset.UTC));
    assertThat(queue.getLastSeqNumber()).isEqualTo(1);
  }

  @Test
  void snapshotsArePublishedOnlyAfterCommit() {
    Queue queue = queue();
    when(queueRepository.findWithLockById(queue.getId())).thenReturn(Optional.of(queue));
    when(tokenRepository.countByQueueIdAndServiceDateAndStatusAndSeqNumberLessThan(
        any(), any(), any(), anyInt())).thenReturn(0L);
    when(tokenRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

    TransactionSynchronizationManager.initSynchronization();
    try {
      tokenService.issueToken(queue.getId(), null, null, TokenSource.WALK_IN);

      verify(sseBroadcaster, never()).publishToQueue(any(), any());
      verify(sseBroadcaster, never()).publishToBusiness(any(), any());

      TransactionSynchronizationManager.getSynchronizations()
          .forEach(TransactionSynchronization::afterCommit);

      verify(sseBroadcaster).publishToQueue(any(), any());
      verify(sseBroadcaster).publishToBusiness(any(), any());
    } finally {
      TransactionSynchronizationManager.clear();
    }
  }

  private com.queup.queue.entity.QueueToken token(TokenStatus status, int seqNumber) {
    Queue queue = queue();
    com.queup.queue.entity.QueueToken token = new com.queup.queue.entity.QueueToken();
    token.setId(UUID.randomUUID());
    token.setQueue(queue);
    token.setServiceDate(LocalDate.now(ZoneOffset.UTC));
    token.setSeqNumber(seqNumber);
    token.setTokenCode("A-" + String.format("%03d", seqNumber));
    token.setCustomerPhone(PHONE);
    token.setCustomerName("Rina Sharma");
    token.setSource(TokenSource.ONLINE);
    token.setStatus(status);
    token.setCreatedAt(OffsetDateTime.now());
    when(tokenRepository.findById(token.getId())).thenReturn(Optional.of(token));
    return token;
  }

  private static Queue queue() {
    Business business = new Business();
    business.setId(BUSINESS_ID);
    business.setSlug(SLUG);
    business.setName("Test Shop");
    business.setAddress("1 Test Street");
    Queue queue = new Queue();
    queue.setId(UUID.randomUUID());
    queue.setBusiness(business);
    queue.setName("General");
    queue.setPrefix("A");
    queue.setCurrentServiceDate(LocalDate.now(ZoneOffset.UTC));
    queue.setLastSeqNumber(0);
    queue.setAvgServiceSec(120);
    queue.setNotifyAheadCount(2);
    queue.setOpen(true);
    return queue;
  }

  private static Queue secondQueue() {
    Business business = new Business();
    business.setId(UUID.randomUUID());
    business.setSlug("second-shop");
    business.setName("Second Shop");
    business.setAddress("2 Test Street");
    Queue queue = new Queue();
    queue.setId(UUID.randomUUID());
    queue.setBusiness(business);
    queue.setName("Priority");
    queue.setPrefix("B");
    queue.setCurrentServiceDate(LocalDate.now(ZoneOffset.UTC));
    queue.setLastSeqNumber(0);
    queue.setAvgServiceSec(90);
    queue.setNotifyAheadCount(2);
    queue.setOpen(true);
    return queue;
  }
}
