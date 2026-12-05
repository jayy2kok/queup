package com.queup.queue.service;

import com.queup.api.model.Queue;
import com.queup.api.model.QueueToken;
import com.queup.api.model.TokenSource;
import com.queup.api.model.TokenStatus;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;

/**
 * Maps queue persistence entities to the OpenAPI-generated response DTOs.
 *
 * <p>Shared by the queue, auth, and business modules so every {@code Queue} response carries the
 * same fields. The public {@code peopleAhead} and {@code estimatedWaitSec} fields are filled by
 * the caller, which owns the daily queue counters.
 */
public final class QueueDtoMapper {

  private QueueDtoMapper() {}

  /** Maps a queue entity to its public response DTO. */
  public static Queue toDto(com.queup.queue.entity.Queue entity) {
    return new Queue()
        .id(entity.getId())
        .businessId(entity.getBusiness().getId())
        .name(entity.getName())
        .prefix(entity.getPrefix())
        .isOpen(entity.isOpen())
        .avgServiceSec(entity.getAvgServiceSec())
        .notifyAheadCount(entity.getNotifyAheadCount())
        .appointmentSlotMinutes(entity.getAppointmentSlotMinutes())
        .appointmentOpenTime(formatTime(entity.getAppointmentOpenTime()))
        .appointmentCloseTime(formatTime(entity.getAppointmentCloseTime()))
        .appointmentCapacity(entity.getAppointmentCapacity())
        .createdAt(entity.getCreatedAt())
        .updatedAt(entity.getUpdatedAt());
  }

  /** Maps a token entity to its response DTO, including the caller's live position fields. */
  public static QueueToken toDto(
      com.queup.queue.entity.QueueToken entity,
      Integer peopleAhead,
      Integer estimatedWaitSec) {
    com.queup.queue.entity.Queue queue = entity.getQueue();
    return new QueueToken()
        .id(entity.getId())
        .queueId(queue.getId())
        .queueName(queue.getName())
        .queuePrefix(queue.getPrefix())
        .businessName(queue.getBusiness().getName())
        .businessSlug(queue.getBusiness().getSlug())
        .businessAddress(queue.getBusiness().getAddress())
        .seqNumber(entity.getSeqNumber())
        .tokenCode(entity.getTokenCode())
        .customerName(entity.getCustomerName())
        .customerPhone(entity.getCustomerPhone())
        .source(TokenSource.fromValue(entity.getSource().name()))
        .status(TokenStatus.fromValue(entity.getStatus().name()))
        .calledAt(entity.getCalledAt())
        .servingAt(entity.getServingAt())
        .servedAt(entity.getServedAt())
        .skippedAt(entity.getSkippedAt())
        .createdAt(entity.getCreatedAt())
        .peopleAhead(peopleAhead)
        .estimatedWaitSec(estimatedWaitSec);
  }

  private static String formatTime(LocalTime time) {
    return time == null ? null : time.format(DateTimeFormatter.ofPattern("HH:mm"));
  }
}
