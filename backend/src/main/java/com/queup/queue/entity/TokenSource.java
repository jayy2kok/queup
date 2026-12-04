package com.queup.queue.entity;

/** How a token entered the queue, stored as VARCHAR by the JPA {@code @Enumerated} mapping. */
public enum TokenSource {
  ONLINE,
  WALK_IN,
  APPOINTMENT
}