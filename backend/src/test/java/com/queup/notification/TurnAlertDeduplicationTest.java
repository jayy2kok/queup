package com.queup.notification;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.notification.entity.NotificationLog;
import com.queup.notification.repository.NotificationLogRepository;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.QueueToken;
import com.queup.queue.entity.TokenSource;
import com.queup.queue.entity.TokenStatus;
import com.queup.queue.event.TokenLifecycleEvent;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.repository.QueueTokenRepository;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Verifies the real {@code UNIQUE(token_id, channel, event_type)} deduplication guarantee and the
 * failure-recording path against PostgreSQL 17.
 */
@Testcontainers(disabledWithoutDocker = true)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
class TurnAlertDeduplicationTest {

  private static final LocalDate SERVICE_DATE = LocalDate.now(ZoneOffset.UTC);

  @Container
  static final PostgreSQLContainer<?> POSTGRES =
      new PostgreSQLContainer<>("postgres:17-alpine");

  @DynamicPropertySource
  static void datasourceProperties(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
    registry.add("spring.datasource.username", POSTGRES::getUsername);
    registry.add("spring.datasource.password", POSTGRES::getPassword);
  }

  @Autowired
  private TurnAlertListener listener;

  @Autowired
  private NotificationLogRepository notificationLogRepository;

  @Autowired
  private BusinessRepository businessRepository;

  @Autowired
  private QueueRepository queueRepository;

  @Autowired
  private QueueTokenRepository queueTokenRepository;

  @MockitoBean
  private NotificationDispatcher notificationDispatcher;

  @BeforeEach
  void clearNotificationLog() {
    notificationLogRepository.deleteAll();
  }

  @Test
  void repeatedLifecycleEventSendsOnceAndPersistsOneLog() {
    when(notificationDispatcher.send(any())).thenReturn("dev-reference");
    Fixture fixture = createFixture();
    TokenLifecycleEvent event = event(fixture, 1);

    listener.onTokenLifecycle(event);
    listener.onTokenLifecycle(event);

    verify(notificationDispatcher, times(1)).send(any());
    List<NotificationLog> entries = notificationLogRepository.findByTokenId(fixture.tokenId());
    assertThat(entries).hasSize(1);
    NotificationLog entry = entries.getFirst();
    assertThat(entry.getEventType()).isEqualTo("TURN_APPROACHING");
    assertThat(entry.getChannel()).isEqualTo("dev");
    assertThat(entry.getStatus()).isEqualTo("SENT");
    assertThat(entry.getProviderRef()).isEqualTo("dev-reference");
  }

  @Test
  void providerFailureIsRecordedAsFailedAndDoesNotEscape() {
    when(notificationDispatcher.send(any()))
        .thenThrow(new UnsupportedOperationException("credentials not configured in M2"));
    Fixture fixture = createFixture();

    listener.onTokenLifecycle(event(fixture, 1));

    NotificationLog entry =
        notificationLogRepository.findByTokenId(fixture.tokenId()).getFirst();
    assertThat(entry.getStatus()).isEqualTo("FAILED");
    assertThat(entry.getProviderRef()).isNull();
  }

  @Test
  void calledTransitionRecordsTheCalledEventType() {
    when(notificationDispatcher.send(any())).thenReturn("dev-reference");
    Fixture fixture = createFixture();

    listener.onTokenLifecycle(
        new TokenLifecycleEvent(
            TokenLifecycleEvent.Type.CALLED, fixture.queueId(), fixture.businessId(),
            "test-cafe", fixture.tokenId(), "A-014", "+601234567890", 14, 0,
            OffsetDateTime.now()));

    NotificationLog entry =
        notificationLogRepository.findByTokenId(fixture.tokenId()).getFirst();
    assertThat(entry.getEventType()).isEqualTo("TOKEN_CALLED");
  }

  private TokenLifecycleEvent event(Fixture fixture, int position) {
    return new TokenLifecycleEvent(
        TokenLifecycleEvent.Type.WAITING_ISSUED, fixture.queueId(), fixture.businessId(),
        "test-cafe", fixture.tokenId(), "A-014", "+601234567890", 14, position,
        OffsetDateTime.now());
  }

  private Fixture createFixture() {
    Business business = new Business();
    business.setOwnerPhone("+6012" + String.format("%07d", System.nanoTime() % 10_000_000));
    business.setOwnerEmail("owner-" + UUID.randomUUID() + "@test.example");
    business.setName("Test Cafe");
    business.setCategory("cafe");
    business.setSlug("test-cafe-" + UUID.randomUUID());
    business.setAddress("1 Test Street");
    businessRepository.save(business);

    Queue queue = new Queue();
    queue.setBusiness(business);
    queue.setName("Main");
    queue.setPrefix("A");
    queue.setCurrentServiceDate(SERVICE_DATE);
    queue.setLastSeqNumber(14);
    queue.setAvgServiceSec(120);
    queue.setNotifyAheadCount(3);
    queue.setOpen(true);
    queue.setAppointmentCapacity(1);
    queueRepository.save(queue);

    QueueToken token = new QueueToken();
    token.setQueue(queue);
    token.setServiceDate(SERVICE_DATE);
    token.setSeqNumber(14);
    token.setTokenCode("A-014");
    token.setCustomerPhone("+601234567890");
    token.setSource(TokenSource.ONLINE);
    token.setStatus(TokenStatus.WAITING);
    token.setCreatedAt(OffsetDateTime.now());
    queueTokenRepository.save(token);

    return new Fixture(business.getId(), queue.getId(), token.getId());
  }

  private record Fixture(UUID businessId, UUID queueId, UUID tokenId) {}
}
