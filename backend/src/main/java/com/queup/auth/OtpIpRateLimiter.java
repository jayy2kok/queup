package com.queup.auth;

import com.queup.common.error.RateLimitException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Small in-memory OTP request limiter keyed by client IP.
 *
 * <p>Milestone 2 deliberately avoids Redis (per {@code docs/architecture.md}), so a bounded,
 * process-local sliding window is enough at pilot scale. State is lost on restart, which is
 * acceptable because OTP rows in PostgreSQL are the authoritative per-phone limit. The tracker
 * never grows without bound: once the number of distinct IPs exceeds
 * {@link #MAX_TRACKED_IPS}, entries whose whole window has expired are pruned.
 */
@Component
public class OtpIpRateLimiter {

  /** Default OTP requests allowed per IP inside {@link #WINDOW}. */
  public static final int MAX_REQUESTS_PER_IP = 5;

  /** The sliding window over which the per-IP budget applies. */
  public static final Duration WINDOW = Duration.ofMinutes(10);

  /** Distinct IPs tracked before expired windows are pruned to keep memory bounded. */
  public static final int MAX_TRACKED_IPS = 10_000;

  private final int maxRequestsPerIp;
  private final ConcurrentHashMap<String, ArrayDeque<Instant>> requestsByIp =
      new ConcurrentHashMap<>();

  /**
   * Creates the limiter with a configurable per-IP budget.
   *
   * @param maxRequestsPerIp requests allowed per IP inside {@link #WINDOW}; defaults to
   *     {@link #MAX_REQUESTS_PER_IP}. Test/demo environments relax this to survive many flows from
   *     one address (e.g. {@code queup.otp.max-requests-per-ip}).
   */
  public OtpIpRateLimiter(
      @Value("${queup.otp.max-requests-per-ip:" + MAX_REQUESTS_PER_IP + "}") int maxRequestsPerIp) {
    this.maxRequestsPerIp = maxRequestsPerIp;
  }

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
    Instant windowStart = now.minus(WINDOW);
    boolean[] limited = {false};
    // compute holds the map bin for this key, so the deque is only ever read and mutated under
    // that lock — no unsynchronized peek, and no window evicted between lookup and insertion.
    requestsByIp.compute(
        clientIp,
        (key, timestamps) -> {
          ArrayDeque<Instant> window = timestamps == null ? new ArrayDeque<>() : timestamps;
          while (!window.isEmpty() && window.peekFirst().isBefore(windowStart)) {
            window.pollFirst();
          }
          if (window.size() >= maxRequestsPerIp) {
            limited[0] = true;
            return window;
          }
          window.addLast(now);
          return window;
        });
    if (limited[0]) {
      throw new RateLimitException(
          "Too many OTP requests from this address; please try again later.");
    }
    if (requestsByIp.size() > MAX_TRACKED_IPS) {
      pruneExpiredWindows(windowStart);
    }
  }

  private void pruneExpiredWindows(Instant windowStart) {
    requestsByIp
        .keySet()
        .forEach(
            clientIp ->
                requestsByIp.computeIfPresent(
                    clientIp,
                    (key, timestamps) ->
                        timestamps.isEmpty() || timestamps.peekLast().isBefore(windowStart)
                            ? null
                            : timestamps));
  }
}