package com.queup.queue.service;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Tunables for live token position swap (contract: {@code docs/plans/queue-position-swap.md} §11).
 *
 * <p>Binding prefix {@code queup.swap}; every value has a safe local default so dev and Docker
 * Compose run without additional environment.
 *
 * @param ttlSeconds how long a PENDING swap offer stays decidable before it expires.
 * @param rateLimitWindow the sliding window over which a requester's outgoing offers are counted.
 * @param rateLimitMax the max outgoing offers a requester may create within the window.
 */
@ConfigurationProperties(prefix = "queup.swap")
public record SwapProperties(Duration ttlSeconds, Duration rateLimitWindow, Integer rateLimitMax) {

  /** Normalizes missing or unbounded values to the contract defaults. */
  public SwapProperties {
    if (ttlSeconds == null || ttlSeconds.isNegative() || ttlSeconds.isZero()) {
      ttlSeconds = Duration.ofSeconds(120);
    }
    if (rateLimitWindow == null || rateLimitWindow.isNegative() || rateLimitWindow.isZero()) {
      rateLimitWindow = Duration.ofMinutes(10);
    }
    if (rateLimitMax == null || rateLimitMax <= 0) {
      rateLimitMax = 5;
    }
  }
}