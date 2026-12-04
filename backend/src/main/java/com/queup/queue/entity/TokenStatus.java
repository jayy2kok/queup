package com.queup.queue.entity;

/** Lifecycle states of a token, stored as VARCHAR by the JPA {@code @Enumerated} mapping. */
public enum TokenStatus {
  WAITING,
  CALLED,
  SERVING,
  SERVED,
  SKIPPED,
  CANCELLED
}