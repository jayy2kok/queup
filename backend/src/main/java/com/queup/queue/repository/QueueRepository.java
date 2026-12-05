package com.queup.queue.repository;

import com.queup.queue.entity.Queue;
import jakarta.persistence.LockModeType;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Data access for {@link Queue}. */
public interface QueueRepository extends JpaRepository<Queue, UUID> {

  /**
   * Loads a queue with its {@code queue} row locked until commit. The serialization point for
   * atomic daily token numbering and slot-booking occupancy checks — every writer must take this
   * lock before mutating {@code lastSeqNumber} or counting bookings.
   */
  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select q from Queue q where q.id = :id")
  Optional<Queue> findWithLockById(@Param("id") UUID id);

  /** Lists a business's queues in creation order. */
  List<Queue> findByBusinessIdOrderByCreatedAtAsc(UUID businessId);

  /** Lists a business's currently open queues. */
  List<Queue> findByBusinessIdAndOpenTrue(UUID businessId);

  /** Lists every queue belonging to the given businesses. */
  List<Queue> findByBusinessIdIn(Collection<UUID> businessIds);

  /** Reports whether a business already uses the given token prefix. */
  boolean existsByBusinessIdAndPrefix(UUID businessId, String prefix);
}