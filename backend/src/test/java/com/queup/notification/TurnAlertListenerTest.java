package com.queup.notification;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.queup.queue.entity.Queue;
import com.queup.queue.event.TokenLifecycleEvent;
import com.queup.queue.repository.QueueRepository;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;

@ExtendWith(MockitoExtension.class)
class TurnAlertListenerTest {

  private static final UUID QUEUE_ID = UUID.randomUUID();
  private static final UUID BUSINESS_ID = UUID.randomUUID();
  private static final UUID TOKEN_ID = UUID.randomUUID();
  private static final String PHONE = "+601234567890";
  private static final String TOKEN_CODE = "A-014";
  private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-05-01T12:00:00+08:00");

  @Mock
  private QueueRepository queueRepository;

  @Mock
  private TurnAlertDeliveryService deliveryService;

  @InjectMocks
  private TurnAlertListener listener;

  @Test
  void calledTokenDispatchesCalledAlert() {
    TokenLifecycleEvent event = event(TokenLifecycleEvent.Type.CALLED, PHONE, 0);

    listener.onTokenLifecycle(event);

    verify(deliveryService).deliver(
        event, NotificationType.TOKEN_CALLED, Map.of("tokenCode", TOKEN_CODE));
  }

  @Test
  void issuedTokenWithinThresholdDispatchesApproachingAlert() {
    when(queueRepository.findById(QUEUE_ID)).thenReturn(Optional.of(queue(3)));
    TokenLifecycleEvent event = event(TokenLifecycleEvent.Type.WAITING_ISSUED, PHONE, 2);

    listener.onTokenLifecycle(event);

    verify(deliveryService).deliver(event, NotificationType.TURN_APPROACHING,
        Map.of("tokenCode", TOKEN_CODE, "position", "2"));
  }

  @Test
  void recalledTokenWithinThresholdDispatchesApproachingAlert() {
    when(queueRepository.findById(QUEUE_ID)).thenReturn(Optional.of(queue(2)));
    TokenLifecycleEvent event = event(TokenLifecycleEvent.Type.RECALLED, PHONE, 1);

    listener.onTokenLifecycle(event);

    verify(deliveryService).deliver(event, NotificationType.TURN_APPROACHING,
        Map.of("tokenCode", TOKEN_CODE, "position", "1"));
  }

  @Test
  void positionChangedWithinThresholdDispatchesApproachingAlert() {
    when(queueRepository.findById(QUEUE_ID)).thenReturn(Optional.of(queue(2)));
    TokenLifecycleEvent event = event(TokenLifecycleEvent.Type.POSITION_CHANGED, PHONE, 2);

    listener.onTokenLifecycle(event);

    verify(deliveryService).deliver(event, NotificationType.TURN_APPROACHING,
        Map.of("tokenCode", TOKEN_CODE, "position", "2"));
  }

  @Test
  void issuedTokenBeyondThresholdSendsNothing() {
    when(queueRepository.findById(QUEUE_ID)).thenReturn(Optional.of(queue(3)));
    TokenLifecycleEvent event = event(TokenLifecycleEvent.Type.WAITING_ISSUED, PHONE, 4);

    listener.onTokenLifecycle(event);

    verifyNoInteractions(deliveryService);
  }

  @Test
  void phoneLessTokenIsIgnored() {
    TokenLifecycleEvent event = event(TokenLifecycleEvent.Type.CALLED, null, 0);

    listener.onTokenLifecycle(event);

    verifyNoInteractions(queueRepository, deliveryService);
  }

  @Test
  void queueMissingFromTheDatabaseSkipsTheAlert() {
    when(queueRepository.findById(QUEUE_ID)).thenReturn(Optional.empty());
    TokenLifecycleEvent event = event(TokenLifecycleEvent.Type.WAITING_ISSUED, PHONE, 1);

    listener.onTokenLifecycle(event);

    verifyNoInteractions(deliveryService);
  }

  @Test
  void duplicateConstraintViolationIsAbsorbed() {
    TokenLifecycleEvent event = event(TokenLifecycleEvent.Type.CALLED, PHONE, 0);
    doThrow(new DataIntegrityViolationException("uq_notification_dedup"))
        .when(deliveryService)
        .deliver(event, NotificationType.TOKEN_CALLED, Map.of("tokenCode", TOKEN_CODE));

    assertThatCode(() -> listener.onTokenLifecycle(event)).doesNotThrowAnyException();
  }

  private static Queue queue(int notifyAheadCount) {
    Queue queue = new Queue();
    queue.setId(QUEUE_ID);
    queue.setNotifyAheadCount(notifyAheadCount);
    return queue;
  }

  private static TokenLifecycleEvent event(
      TokenLifecycleEvent.Type type, String customerPhone, int position) {
    return new TokenLifecycleEvent(
        type, QUEUE_ID, BUSINESS_ID, "test-cafe", TOKEN_ID, TOKEN_CODE, customerPhone, 14,
        position, NOW);
  }
}
