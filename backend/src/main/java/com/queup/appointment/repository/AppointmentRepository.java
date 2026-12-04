package com.queup.appointment.repository;

import com.queup.appointment.entity.Appointment;
import com.queup.appointment.entity.AppointmentStatus;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

/** Data access for {@link Appointment}. */
public interface AppointmentRepository extends JpaRepository<Appointment, UUID> {

  /** Counts active bookings occupying [slotStart, slotEnd) — the slot occupancy check. */
  long countByQueueIdAndStatusInAndSlotStartLessThanAndSlotEndGreaterThan(
      UUID queueId, Collection<AppointmentStatus> activeStatuses,
      OffsetDateTime slotEnd, OffsetDateTime slotStart);

  /** Counts active bookings at exactly one generated slot start (availability per slot). */
  long countByQueueIdAndStatusInAndSlotStart(
      UUID queueId, Collection<AppointmentStatus> activeStatuses, OffsetDateTime slotStart);

  List<Appointment> findByQueueIdAndStatusInOrderBySlotStartAsc(
      UUID queueId, Collection<AppointmentStatus> activeStatuses);
}