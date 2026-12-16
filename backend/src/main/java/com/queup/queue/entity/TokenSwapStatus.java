package com.queup.queue.entity;

/**
 * Lifecycle of a token-position swap request, persisted as VARCHAR in {@code
 * token_swap_request.status}.
 *
 * <p>{@code PENDING} is the live offer: only one exists per requester at a time (partial unique
 * index). The rest are final states recorded with a {@code decided_at} timestamp.
 */
public enum TokenSwapStatus {
  PENDING,
  ACCEPTED,
  DECLINED,
  CANCELLED,
  EXPIRED
}