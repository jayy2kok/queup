package com.queup.queue.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.queup.api.model.QueueToken;
import com.queup.common.error.ActiveTokenExistsException;
import com.queup.common.error.InvalidTransitionException;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.TokenSource;
import com.queup.queue.entity.TokenStatus;
import com.queup.queue.event.TokenEventPublisher;
import com.queup.queue.event.TokenLifecycleEvent;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.repository.QueueTokenRepository;
import com.queup.streaming.SseBroadcaster;
import com.queup.business.entity.Business;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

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
  @InjectMocks private TokenService tokenService;

  @Test
  void servingAWaitingTokenIsRejected() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.WAITING, 1);

    assertThatThrownBy(() -> tokenService.serveToken(token.getId(), BUSINESS_ID))
        .isInstanceOf(InvalidTransitionException.class);
    verify(eventPublisher, never()).publish(any());
  }

  @Test
  void completingACalledTokenIsRejected() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.CALLED, 1);

    assertThatThrownBy(() -> tokenService.completeToken(token.getId(), BUSINESS_ID))
        .isInstanceOf(InvalidTransitionException.class);
  }

  @Test
  void skippingAWaitingTokenIsRejected() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.WAITING, 1);

    assertThatThrownBy(() -> tokenService.skipToken(token.getId(), BUSINESS_ID))
        .isInstanceOf(InvalidTransitionException.class);
  }

  @Test
  void recallingACalledTokenIsRejected() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.CALLED, 1);

    assertThatThrownBy(() -> tokenService.recallToken(token.getId(), BUSINESS_ID))
        .isInstanceOf(InvalidTransitionException.class);
  }

  @Test
  void leavingACalledTokenIsRejected() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.CALLED, 1);

    assertThatThrownBy(() -> tokenService.leaveQueue(token.getId(), PHONE))
        .isInstanceOf(InvalidTransitionException.class);
  }

  @Test
  void servingACalledTokenStampsServingAtAndPublishesLifecycle() {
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
  void rejoiningWhileAlreadyActiveIsRejectedAndCarriesTheExistingToken() {
    com.queup.queue.entity.QueueToken skipped = token(TokenStatus.SKIPPED, 2);
    com.queup.queue.entity.QueueToken active = token(TokenStatus.WAITING, 7);
    when(tokenRepository.findFirstByQueueIdAndCustomerPhoneAndStatusInOrderBySeqNumberDesc(
        any(), any(), any())).thenReturn(Optional.of(active));

    assertThatThrownBy(() -> tokenService.rejoinQueue(skipped.getId(), PHONE, "Rina"))
        .isInstanceOf(ActiveTokenExistsException.class)
        .satisfies(error ->
            assertThat(((ActiveTokenExistsException) error).getToken().getTokenCode())
                .isEqualTo("A-007"));
  }

  @Test
  void rejoiningANonSkippedTokenIsRejected() {
    com.queup.queue.entity.QueueToken called = token(TokenStatus.CALLED, 2);
    when(tokenRepository.findFirstByQueueIdAndCustomerPhoneAndStatusInOrderBySeqNumberDesc(
        any(), any(), any())).thenReturn(Optional.empty());

    assertThatThrownBy(() -> tokenService.rejoinQueue(called.getId(), PHONE, "Rina"))
        .isInstanceOf(InvalidTransitionException.class);
  }

  @Test
  void customerCannotReadAnotherCustomersToken() {
    com.queup.queue.entity.QueueToken token = token(TokenStatus.WAITING, 2);

    assertThatThrownBy(() -> tokenService.getToken(token.getId(), "+60999999999", null))
        .isInstanceOf(com.queup.common.error.NotFoundException.class);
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
}
