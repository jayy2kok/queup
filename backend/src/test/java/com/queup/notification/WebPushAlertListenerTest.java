package com.queup.notification;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.queup.queue.entity.Queue;
import com.queup.queue.event.TokenLifecycleEvent;
import com.queup.queue.event.TokenSwapEvent;
import com.queup.queue.repository.QueueRepository;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;

@ExtendWith(MockitoExtension.class)
class WebPushAlertListenerTest {

  private static final UUID QUEUE_ID = UUID.randomUUID();
  private static final UUID BUSINESS_ID = UUID.randomUUID();
  private static final UUID TOKEN_ID = UUID.randomUUID();
  private static final UUID REQUEST_ID = UUID.randomUUID();
  private static final String PHONE = "+601234567890";
  private static final String TOKEN_CODE = "A-014";
  private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-27T00:30:00+05:30");

  @Mock
  private WebPushService webPushService;

  @Mock
  private QueueRepository queueRepository;

  private WebPushAlertListener listener;

  @BeforeEach
  void setUp() {
    WebPushProperties enabled =
        new WebPushProperties("pub-key", "priv-key", "mailto:test@queup.test");
    listener = new WebPushAlertListener(enabled, webPushService, queueRepository);
  }

  @Test
  void disabledVapidSkipsAllEvents() {
    WebPushProperties disabled = new WebPushProperties("", "", "");
    WebPushAlertListener disabledListener =
        new WebPushAlertListener(disabled, webPushService, queueRepository);

    disabledListener.onTokenLifecycle(lifecycle(TokenLifecycleEvent.Type.CALLED, PHONE, 0));
    disabledListener.onTokenSwap(
        swap(TokenSwapEvent.Status.REQUESTING, TokenSwapEvent.Role.TARGET));

    verifyNoInteractions(webPushService, queueRepository);
  }

  @Test
  void calledTokenClaimsAndSendsUrgentPush() {
    listener.onTokenLifecycle(lifecycle(TokenLifecycleEvent.Type.CALLED, PHONE, 0));

    verify(webPushService).claimAlert(TOKEN_ID, "TOKEN_CALLED");
    ArgumentCaptor<WebPushPayload> captor = ArgumentCaptor.forClass(WebPushPayload.class);
    verify(webPushService).sendToPhone(eq(PHONE), captor.capture());
    WebPushPayload payload = captor.getValue();
    assertThat(payload.type()).isEqualTo("TOKEN_CALLED");
    assertThat(payload.requireInteraction()).isTrue();
    assertThat(payload.title()).contains(TOKEN_CODE);
    assertThat(payload.url()).isEqualTo("/tickets/" + TOKEN_ID);
    assertThat(payload.vibrate()).isNotEmpty();
  }

  @Test
  void recalledTokenSendsPushWithoutSingleUseBlock() {
    listener.onTokenLifecycle(lifecycle(TokenLifecycleEvent.Type.RECALLED, PHONE, 0));

    ArgumentCaptor<WebPushPayload> captor = ArgumentCaptor.forClass(WebPushPayload.class);
    verify(webPushService).sendToPhone(eq(PHONE), captor.capture());
    assertThat(captor.getValue().type()).isEqualTo("TOKEN_RECALLED");
    assertThat(captor.getValue().requireInteraction()).isTrue();
  }

  @Test
  void approachingTurnClaimsAndSendsGentlePush() {
    Queue queue = new Queue();
    queue.setId(QUEUE_ID);
    queue.setName("Main Counter");
    queue.setNotifyAheadCount(2);
    when(queueRepository.findById(QUEUE_ID)).thenReturn(Optional.of(queue));

    listener.onTokenLifecycle(lifecycle(TokenLifecycleEvent.Type.POSITION_CHANGED, PHONE, 2));

    verify(webPushService).claimAlert(TOKEN_ID, "TURN_APPROACHING");
    ArgumentCaptor<WebPushPayload> captor = ArgumentCaptor.forClass(WebPushPayload.class);
    verify(webPushService).sendToPhone(eq(PHONE), captor.capture());
    assertThat(captor.getValue().type()).isEqualTo("TURN_APPROACHING");
    assertThat(captor.getValue().requireInteraction()).isFalse();
    assertThat(captor.getValue().body()).contains("Main Counter");
  }

  @Test
  void duplicateClaimSuppressesSecondPush() {
    doThrow(new DataIntegrityViolationException("uq_notification_dedup"))
        .when(webPushService)
        .claimAlert(TOKEN_ID, "TOKEN_CALLED");

    listener.onTokenLifecycle(lifecycle(TokenLifecycleEvent.Type.CALLED, PHONE, 0));

    verify(webPushService).claimAlert(TOKEN_ID, "TOKEN_CALLED");
    verifyNoInteractions(queueRepository);
  }

  @Test
  void incomingSwapOfferSendsPushToTarget() {
    listener.onTokenSwap(swap(TokenSwapEvent.Status.REQUESTING, TokenSwapEvent.Role.TARGET));

    ArgumentCaptor<WebPushPayload> captor = ArgumentCaptor.forClass(WebPushPayload.class);
    verify(webPushService).sendToPhone(eq(PHONE), captor.capture());
    WebPushPayload payload = captor.getValue();
    assertThat(payload.type()).isEqualTo("SWAP_OFFER");
    assertThat(payload.requireInteraction()).isTrue();
    assertThat(payload.body()).contains("A-019").contains("#3");
  }

  @Test
  void outgoingSwapRequestDoesNotPushRequester() {
    listener.onTokenSwap(swap(TokenSwapEvent.Status.REQUESTING, TokenSwapEvent.Role.REQUESTER));

    verifyNoInteractions(webPushService);
  }

  @Test
  void acceptedSwapSendsPushToRequester() {
    listener.onTokenSwap(swap(TokenSwapEvent.Status.ACCEPTED, TokenSwapEvent.Role.REQUESTER));

    ArgumentCaptor<WebPushPayload> captor = ArgumentCaptor.forClass(WebPushPayload.class);
    verify(webPushService).sendToPhone(eq(PHONE), captor.capture());
    assertThat(captor.getValue().type()).isEqualTo("SWAP_ACCEPTED");
    assertThat(captor.getValue().requireInteraction()).isFalse();
  }

  @Test
  void blankPhoneIsIgnored() {
    listener.onTokenLifecycle(lifecycle(TokenLifecycleEvent.Type.CALLED, " ", 0));
    listener.onTokenSwap(
        new TokenSwapEvent(
            TokenSwapEvent.Status.REQUESTING, TokenSwapEvent.Role.TARGET, REQUEST_ID,
            QUEUE_ID, BUSINESS_ID, "test-cafe", TOKEN_ID, TOKEN_CODE, null,
            3, 180, "A-019", NOW.plusMinutes(2), NOW));

    verifyNoInteractions(webPushService, queueRepository);
  }

  private static TokenLifecycleEvent lifecycle(
      TokenLifecycleEvent.Type type, String phone, int position) {
    return new TokenLifecycleEvent(
        type, QUEUE_ID, BUSINESS_ID, "test-cafe", TOKEN_ID, TOKEN_CODE, phone, 14, position, NOW);
  }

  private static TokenSwapEvent swap(TokenSwapEvent.Status status, TokenSwapEvent.Role role) {
    return new TokenSwapEvent(
        status, role, REQUEST_ID, QUEUE_ID, BUSINESS_ID, "test-cafe",
        TOKEN_ID, TOKEN_CODE, PHONE, 3, 180, "A-019", NOW.plusMinutes(2), NOW);
  }
}
