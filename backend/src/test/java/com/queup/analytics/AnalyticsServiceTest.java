package com.queup.analytics;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.queup.api.model.AnalyticsDaily;
import com.queup.api.model.AnalyticsDailyHourlyInner;
import com.queup.api.model.AnalyticsDailyQueuesInner;
import com.queup.api.model.AnalyticsDailyShop;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.QueueToken;
import com.queup.queue.entity.TokenSource;
import com.queup.queue.entity.TokenStatus;
import com.queup.queue.repository.QueueTokenRepository;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class AnalyticsServiceTest {

  private static final UUID BUSINESS_ID = UUID.randomUUID();
  private static final LocalDate SERVICE_DATE = LocalDate.of(2026, 5, 1);
  private static final OffsetDateTime NOON = OffsetDateTime.parse("2026-05-01T12:00:00+08:00");

  private final QueueTokenRepository queueTokenRepository = mock(QueueTokenRepository.class);
  private final AnalyticsService analyticsService = new AnalyticsService(queueTokenRepository);

  @Test
  void aggregatesShopAndPerQueueMetricsFromOneTokenQuery() {
    Queue main = queue("Main Counter");
    Queue repairs = queue("Repairs");
    when(queueTokenRepository.findByBusinessIdAndServiceDate(BUSINESS_ID, SERVICE_DATE))
        .thenReturn(List.of(
            token(main, TokenStatus.SERVED, TokenSource.ONLINE, NOON, NOON.plusSeconds(120)),
            token(main, TokenStatus.SERVED, TokenSource.WALK_IN, NOON, NOON.plusSeconds(180)),
            token(main, TokenStatus.SKIPPED, TokenSource.ONLINE, NOON, null),
            token(repairs, TokenStatus.SERVED, TokenSource.ONLINE, NOON, NOON.plusSeconds(60)),
            token(repairs, TokenStatus.CANCELLED, TokenSource.WALK_IN, null, null)));

    AnalyticsDaily result = analyticsService.getDailyAnalytics(BUSINESS_ID, SERVICE_DATE);

    assertThat(result.getDate()).isEqualTo(SERVICE_DATE);
    AnalyticsDailyShop shop = result.getShop();
    assertThat(shop.getServed()).isEqualTo(3);
    assertThat(shop.getSkipped()).isEqualTo(1);
    assertThat(shop.getWalkIns()).isEqualTo(2);
    assertThat(shop.getOnline()).isEqualTo(3);
    assertThat(shop.getTotalTokens()).isEqualTo(5);
    assertThat(shop.getAvgWaitSec()).isEqualTo(120);

    assertThat(result.getQueues()).extracting(AnalyticsDailyQueuesInner::getQueueName)
        .containsExactly("Main Counter", "Repairs");
    AnalyticsDailyQueuesInner mainMetrics = result.getQueues().get(0);
    assertThat(mainMetrics.getQueueId()).isEqualTo(main.getId());
    assertThat(mainMetrics.getServed()).isEqualTo(2);
    assertThat(mainMetrics.getSkipped()).isEqualTo(1);
    assertThat(mainMetrics.getWalkIns()).isEqualTo(1);
    assertThat(mainMetrics.getOnline()).isEqualTo(2);
    assertThat(mainMetrics.getAvgWaitSec()).isEqualTo(150);

    AnalyticsDailyQueuesInner repairsMetrics = result.getQueues().get(1);
    assertThat(repairsMetrics.getServed()).isEqualTo(1);
    assertThat(repairsMetrics.getSkipped()).isZero();
    assertThat(repairsMetrics.getWalkIns()).isEqualTo(1);
    assertThat(repairsMetrics.getOnline()).isEqualTo(1);
    assertThat(repairsMetrics.getAvgWaitSec()).isEqualTo(60);
  }

  @Test
  void emptyDayReturnsZeroMetricsAndNoQueues() {
    when(queueTokenRepository.findByBusinessIdAndServiceDate(any(), any()))
        .thenReturn(List.of());

    AnalyticsDaily result = analyticsService.getDailyAnalytics(BUSINESS_ID, SERVICE_DATE);

    assertThat(result.getShop().getServed()).isZero();
    assertThat(result.getShop().getSkipped()).isZero();
    assertThat(result.getShop().getAvgWaitSec()).isZero();
    assertThat(result.getShop().getTotalTokens()).isZero();
    assertThat(result.getQueues()).isEmpty();
  }

  @Test
  void defaultsToTodayUtcWhenDateIsOmitted() {
    when(queueTokenRepository.findByBusinessIdAndServiceDate(any(), any()))
        .thenReturn(List.of());
    LocalDate before = LocalDate.now(ZoneOffset.UTC);

    AnalyticsDaily result = analyticsService.getDailyAnalytics(BUSINESS_ID, null);

    assertThat(result.getDate()).isEqualTo(LocalDate.now(ZoneOffset.UTC));
    assertThat(result.getDate()).isAfterOrEqualTo(before);
    verify(queueTokenRepository).findByBusinessIdAndServiceDate(BUSINESS_ID, result.getDate());
  }

  @Test
  void bucketsServedAndSkippedTokensIntoUtcHourlyBuckets() {
    Queue queue = queue("Main Counter");
    QueueToken servedAtNoonUtc = token(queue, TokenStatus.SERVED, TokenSource.ONLINE, NOON, NOON);
    servedAtNoonUtc.setServedAt(OffsetDateTime.parse("2026-05-01T12:05:00Z"));
    QueueToken servedAtThreeUtc = token(queue, TokenStatus.SERVED, TokenSource.ONLINE, NOON, NOON);
    servedAtThreeUtc.setServedAt(OffsetDateTime.parse("2026-05-01T15:30:00Z"));
    QueueToken skippedAtNoonUtc = token(queue, TokenStatus.SKIPPED, TokenSource.ONLINE, NOON, null);
    skippedAtNoonUtc.setSkippedAt(OffsetDateTime.parse("2026-05-01T12:45:00Z"));
    QueueToken skippedWithoutTimestamp =
        token(queue, TokenStatus.SKIPPED, TokenSource.ONLINE, NOON, null);
    when(queueTokenRepository.findByBusinessIdAndServiceDate(BUSINESS_ID, SERVICE_DATE))
        .thenReturn(List.of(servedAtNoonUtc, servedAtThreeUtc, skippedAtNoonUtc,
            skippedWithoutTimestamp));

    AnalyticsDaily result = analyticsService.getDailyAnalytics(BUSINESS_ID, SERVICE_DATE);

    assertThat(result.getHourly()).hasSize(24);
    assertThat(result.getHourly())
        .extracting(AnalyticsDailyHourlyInner::getHour)
        .containsExactlyElementsOf(IntStream.range(0, 24).boxed().toList());
    AnalyticsDailyHourlyInner noon = result.getHourly().get(12);
    assertThat(noon.getServed()).isEqualTo(1);
    assertThat(noon.getSkipped()).isEqualTo(1);
    AnalyticsDailyHourlyInner threePm = result.getHourly().get(15);
    assertThat(threePm.getServed()).isEqualTo(1);
    assertThat(threePm.getSkipped()).isZero();
    AnalyticsDailyHourlyInner emptyHour = result.getHourly().get(0);
    assertThat(emptyHour.getServed()).isZero();
    assertThat(emptyHour.getSkipped()).isZero();
  }

  @Test
  void emptyDayHasTwentyFourZeroHourlyBuckets() {
    when(queueTokenRepository.findByBusinessIdAndServiceDate(any(), any()))
        .thenReturn(List.of());

    AnalyticsDaily result = analyticsService.getDailyAnalytics(BUSINESS_ID, SERVICE_DATE);

    assertThat(result.getHourly()).hasSize(24).allSatisfy(bucket -> {
      assertThat(bucket.getServed()).isZero();
      assertThat(bucket.getSkipped()).isZero();
    });
  }

  @Test
  void servedTokensWithoutTimestampsAreExcludedFromAverageWait() {
    Queue queue = queue("Main Counter");
    when(queueTokenRepository.findByBusinessIdAndServiceDate(BUSINESS_ID, SERVICE_DATE))
        .thenReturn(List.of(
            token(queue, TokenStatus.SERVED, TokenSource.WALK_IN, null, null)));

    AnalyticsDaily result = analyticsService.getDailyAnalytics(BUSINESS_ID, SERVICE_DATE);

    assertThat(result.getShop().getServed()).isEqualTo(1);
    assertThat(result.getShop().getAvgWaitSec()).isZero();
    assertThat(result.getQueues().get(0).getAvgWaitSec()).isZero();
  }

  private static Queue queue(String name) {
    Queue queue = new Queue();
    queue.setId(UUID.randomUUID());
    queue.setName(name);
    return queue;
  }

  private static QueueToken token(
      Queue queue,
      TokenStatus status,
      TokenSource source,
      OffsetDateTime createdAt,
      OffsetDateTime calledAt) {
    QueueToken token = new QueueToken();
    token.setQueue(queue);
    token.setStatus(status);
    token.setSource(source);
    token.setCreatedAt(createdAt);
    token.setCalledAt(calledAt);
    return token;
  }
}
