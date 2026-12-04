package com.queup.appointment.service;

import com.queup.api.model.Appointment;
import com.queup.api.model.AppointmentStatus;

/** Maps appointment persistence entities to the OpenAPI-generated response DTO. */
final class AppointmentDtoMapper {

  private AppointmentDtoMapper() {}

  static Appointment toDto(com.queup.appointment.entity.Appointment entity) {
    return new Appointment()
        .id(entity.getId())
        .businessId(entity.getBusiness().getId())
        .queueId(entity.getQueue().getId())
        .queueName(entity.getQueue().getName())
        .slotStart(entity.getSlotStart())
        .slotEnd(entity.getSlotEnd())
        .customerName(entity.getCustomerName())
        .customerPhone(entity.getCustomerPhone())
        .bookingCode(entity.getBookingCode())
        .status(AppointmentStatus.fromValue(entity.getStatus().name()))
        .createdAt(entity.getCreatedAt())
        .updatedAt(entity.getUpdatedAt());
  }
}
