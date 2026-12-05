package com.queup.analytics;

import com.queup.api.model.AnalyticsDaily;
import com.queup.api.model.AnalyticsDailyHourlyInner;
import com.queup.api.model.AnalyticsDailyQueuesInner;
import com.queup.api.model.AnalyticsDailyShop;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.QueueToken;
import com.queup.queue.entity.TokenSource;
import com.queup.queue.entity.TokenStatus;
import com.queup.queue.repository.QueueTokenRepository;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Aggregates one service day of tokens into the shop-wide and per-queue metrics exposed by the
 * daily analytics endpoint.
 *
 * <p>A single token query feeds every number: served/skipped counts, walk-in versus online
 * sources, and the average wait between joining ({@code createdAt}) and being called
 * ({@code calledAt}).
 */
@Service
public class AnalyticsService {

  private final QueueTokenRepository queueTokenRepository;

  /**
   * Creates the service.
   *
   * @param queueTokenRepository reads the business's tokens for one service day.
   */
  public AnalyticsService(QueueTokenRepository queueTokenRepository) {
    this.queueTokenRepository = queueTokenRepository;
  }

  /**
   * Builds the daily analytics payload for a business.
   *
   * @param businessId the authenticated business.
   * @param date the service day; {@code null} defaults to today in UTC.
   * @return the shop-wide totals plus one entry per queue that issued tokens that day.
   */
  @Transactional(readOnly = true)
  public AnalyticsDaily getDailyAnalytics(UUID businessId, LocalDate date) {
    LocalDate serviceDate = date == null ? LocalDate.now(ZoneOffset.UTC) : date;
    List<QueueToken> tokens =
        queueTokenRepository.findByBusinessIdAndServiceDate(businessId, serviceDate);

    Metrics shop = new Metrics();
    int[] servedByHour = new int[24];
    int[] skippedByHour = new int[24];
    Map<UUID, QueueMetrics> perQueue = new LinkedHashMap<>();
    for (QueueToken token : tokens) {
      shop.accept(token);
      if (token.getStatus() == TokenStatus.SERVED && token.getServedAt() != null) {
        servedByHour[utcHour(token.getServedAt())]++;
      } else if (token.getStatus() == TokenStatus.SKIPPED && token.getSkippedAt() != null) {
        skippedByHour[utcHour(token.getSkippedAt())]++;
      }
      Queue queue = token.getQueue();
      perQueue
          .computeIfAbsent(queue.getId(), id -> new QueueMetrics(id, queue.getName()))
          .accept(token);
    }

    List<AnalyticsDailyQueuesInner> queueMetrics = new ArrayList<>(perQueue.size());
    perQueue.values().stream()
        .sorted(Comparator.comparing(QueueMetrics::queueName)
            .thenComparing(QueueMetrics::queueId))
        .forEach(metrics -> queueMetrics.add(metrics.toDto()));

    List<AnalyticsDailyHourlyInner> hourly = new ArrayList<>(24);
    for (int hour = 0; hour < 24; hour++) {
      hourly.add(new AnalyticsDailyHourlyInner(hour, servedByHour[hour], skippedByHour[hour]));
    }

    return new AnalyticsDaily(serviceDate, shop.toShopDto(), queueMetrics, hourly);
  }

  /** Buckets a timestamp into its UTC hour, matching the UTC service-day interpretation. */
  private static int utcHour(OffsetDateTime timestamp) {
    return timestamp.withOffsetSameInstant(ZoneOffset.UTC).getHour();
  }

  /** Mutable accumulator shared by the shop and per-queue aggregations. */
  private static final class Metrics {

    private int served;
    private int skipped;
    private int walkIns;
    private int online;
    private int totalTokens;
    private long waitSeconds;
    private int waitSamples;

    private void accept(QueueToken token) {
      totalTokens++;
      if (token.getStatus() == TokenStatus.SERVED) {
        served++;
        if (token.getCreatedAt() != null && token.getCalledAt() != null) {
          waitSeconds +=
              Math.max(0, Duration.between(token.getCreatedAt(), token.getCalledAt()).getSeconds());
          waitSamples++;
        }
      } else if (token.getStatus() == TokenStatus.SKIPPED) {
        skipped++;
      }
      if (token.getSource() == TokenSource.WALK_IN) {
        walkIns++;
      } else if (token.getSource() == TokenSource.ONLINE) {
        online++;
      }
    }

    private int avgWaitSec() {
      return waitSamples == 0 ? 0 : (int) (waitSeconds / waitSamples);
    }

    private AnalyticsDailyShop toShopDto() {
      return new AnalyticsDailyShop(
          served, skipped, avgWaitSec(), walkIns, online, totalTokens);
    }
  }

  /** Per-queue accumulator; carries the queue identity alongside the shared metrics. */
  private static final class QueueMetrics {

    private final UUID queueId;
    private final String queueName;
    private final Metrics metrics = new Metrics();

    private QueueMetrics(UUID queueId, String queueName) {
      this.queueId = queueId;
      this.queueName = queueName;
    }

    private void accept(QueueToken token) {
      metrics.accept(token);
    }

    private String queueName() {
      return queueName;
    }

    private UUID queueId() {
      return queueId;
    }

    private AnalyticsDailyQueuesInner toDto() {
      return new AnalyticsDailyQueuesInner(
          queueId,
          queueName,
          metrics.served,
          metrics.skipped,
          metrics.avgWaitSec(),
          metrics.walkIns,
          metrics.online);
    }
  }
}
