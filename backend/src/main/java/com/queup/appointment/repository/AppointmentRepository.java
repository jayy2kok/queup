package com.queup.appointment.repository;

import com.queup.appointment.entity.Appointment;
import com.queup.appointment.entity.AppointmentStatus;
import jakarta.persistence.LockModeType;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Data access for {@link Appointment}. */
public interface AppointmentRepository extends JpaRepository<Appointment, UUID> {

  /** Locks one appointment until commit so concurrent check-ins cannot both mint a token. */
  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select a from Appointment a where a.id = :id")
  Optional<Appointment> findWithLockById(@Param("id") UUID id);

  /** Counts active bookings occupying [slotStart, slotEnd) — the slot occupancy check. */
  long countByQueueIdAndStatusInAndSlotStartLessThanAndSlotEndGreaterThan(
      UUID queueId, Collection<AppointmentStatus> activeStatuses,
      OffsetDateTime slotEnd, OffsetDateTime slotStart);

  /** Lists a queue's appointments in the given statuses, oldest slot first. */
  List<Appointment> findByQueueIdAndStatusInOrderBySlotStartAsc(
      UUID queueId, Collection<AppointmentStatus> activeStatuses);

  /** A business's appointments whose slot starts inside [slotStart, slotEnd), oldest first. */
  @Query("select a from Appointment a where a.business.id = :businessId "
      + "and a.slotStart >= :slotStart and a.slotStart < :slotEnd "
      + "order by a.slotStart asc")
  List<Appointment> findByBusinessIdAndSlotStartGreaterThanEqualAndSlotStartLessThan(
      @Param("businessId") UUID businessId,
      @Param("slotStart") OffsetDateTime slotStart,
      @Param("slotEnd") OffsetDateTime slotEnd);
}