package com.queup.auth;

import com.queup.common.error.RateLimitException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

/**
 * Small in-memory OTP request limiter keyed by client IP.
 *
 * <p>Milestone 2 deliberately avoids Redis (per {@code plan/architecture.md}), so a bounded,
 * process-local sliding window is enough at pilot scale. State is lost on restart, which is
 * acceptable because OTP rows in PostgreSQL are the authoritative per-phone limit. The tracker
 * never grows without bound: once the number of distinct IPs exceeds
 * {@link #MAX_TRACKED_IPS}, entries whose whole window has expired are pruned.
 */
@Component
public class OtpIpRateLimiter {

  /** Maximum OTP requests allowed per IP inside {@link #WINDOW}. */
  public static final int MAX_REQUESTS_PER_IP = 5;

  /** The sliding window over which {@link #MAX_REQUESTS_PER_IP} applies. */
  public static final Duration WINDOW = Duration.ofMinutes(10);

  /** Distinct IPs tracked before expired windows are pruned to keep memory bounded. */
  public static final int MAX_TRACKED_IPS = 10_000;

  private final ConcurrentHashMap<String, ArrayDeque<Instant>> requestsByIp =
      new ConcurrentHashMap<>();

  /**
   * Records one OTP request for {@code clientIp} or rejects it when the address already exhausted
   * its budget inside the sliding window.
   *
   * @param clientIp the resolved remote address of the caller.
   * @throws RateLimitException when more than {@link #MAX_REQUESTS_PER_IP} requests arrived from
   *     this IP inside {@link #WINDOW}.
   */
  public void check(String clientIp) {
    Instant now = Instant.now();
    ArrayDeque<Instant> timestamps =
        requestsByIp.computeIfAbsent(clientIp, ignored -> new ArrayDeque<>());
    synchronized (timestamps) {
      Instant windowStart = now.minus(WINDOW);
      while (!timestamps.isEmpty() && timestamps.peekFirst().isBefore(windowStart)) {
        timestamps.pollFirst();
      }
      if (timestamps.size() >= MAX_REQUESTS_PER_IP) {
        throw new RateLimitException(
            "Too many OTP requests from this address; please try again later.");
      }
      timestamps.addLast(now);
    }
    if (requestsByIp.size() > MAX_TRACKED_IPS) {
      pruneExpiredWindows(now);
    }
  }

  private void pruneExpiredWindows(Instant now) {
    Instant windowStart = now.minus(WINDOW);
    requestsByIp.forEach(
        (clientIp, timestamps) -> {
          if (timestamps.isEmpty() || timestamps.peekLast().isBefore(windowStart)) {
            requestsByIp.remove(clientIp, timestamps);
          }
        });
  }
}