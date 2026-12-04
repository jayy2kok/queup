package com.queup.appointment.entity;

/** Booking lifecycle states, stored as VARCHAR by the JPA {@code @Enumerated} mapping. */
public enum AppointmentStatus {
  BOOKED,
  CHECKED_IN,
  CANCELLED,
  COMPLETED
}