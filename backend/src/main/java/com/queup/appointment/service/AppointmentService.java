package com.queup.appointment.service;

import com.queup.api.model.AppointmentCheckInResponse;
import com.queup.api.model.AppointmentSlot;
import com.queup.api.model.BookAppointmentRequest;
import com.queup.appointment.entity.Appointment;
import com.queup.appointment.entity.AppointmentStatus;
import com.queup.appointment.repository.AppointmentRepository;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.common.error.BadRequestException;
import com.queup.common.error.InvalidTransitionException;
import com.queup.common.error.NotFoundException;
import com.queup.common.error.SlotTakenException;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.TokenSource;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.service.TokenService;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Appointment slot generation, capacity-safe booking, and check-in into the live queue.
 *
 * <p>Slots are derived from the queue's appointment window and slot length. Booking locks the
 * queue row before counting active bookings, so concurrent requests for the last place serialize
 * and the loser receives {@code SLOT_TAKEN}. Check-in converts a BOOKED appointment into a WAITING
 * queue token via the same atomic numbering path online joins use.
 */
@Service
public class AppointmentService {

  private static final List<AppointmentStatus> ACTIVE_STATUSES =
      List.of(AppointmentStatus.BOOKED, AppointmentStatus.CHECKED_IN);
  private static final LocalTime DEFAULT_OPEN_TIME = LocalTime.of(9, 0);
  private static final LocalTime DEFAULT_CLOSE_TIME = LocalTime.of(18, 0);
  private static final ZoneOffset SLOT_ZONE = ZoneOffset.UTC;
  private static final int MAX_SLOTS_PER_DAY = 288;

  private final AppointmentRepository appointmentRepository;
  private final QueueRepository queueRepository;
  private final BusinessRepository businessRepository;
  private final TokenService tokenService;

  /** Creates the service with its appointment, queue, business, and token collaborators. */
  public AppointmentService(
      AppointmentRepository appointmentRepository,
      QueueRepository queueRepository,
      BusinessRepository businessRepository,
      TokenService tokenService) {
    this.appointmentRepository = appointmentRepository;
    this.queueRepository = queueRepository;
    this.businessRepository = businessRepository;
    this.tokenService = tokenService;
  }

  /**
   * Lists the generated slots for a queue on a date, with live availability.
   *
   * @param slug the business slug from the path.
   * @param queueId the queue whose window config to use.
   * @param date the calendar date (UTC) to generate slots for.
   * @return every generated slot, including full ones (available {@code 0}).
   */
  @Transactional(readOnly = true)
  public List<AppointmentSlot> getAvailableSlots(String slug, UUID queueId, LocalDate date) {
    Business business =
        businessRepository
            .findBySlug(slug)
            .orElseThrow(() -> new NotFoundException("Business not found."));
    Queue queue =
        queueRepository
            .findById(queueId)
            .orElseThrow(() -> new NotFoundException("Queue not found."));
    if (!queue.getBusiness().getId().equals(business.getId())) {
      throw new NotFoundException("Queue not found.");
    }
    if (!queue.isAppointmentsEnabled()) {
      return List.of();
    }

    int capacity = queue.getAppointmentCapacity();
    List<AppointmentSlot> slots = new ArrayList<>();
    for (SlotWindow window : generateSlots(queue, date)) {
      // Same overlap definition as bookAppointment, so availability can never advertise a slot
      // that booking would reject after a slot-length/config change.
      long booked =
          appointmentRepository.countByQueueIdAndStatusInAndSlotStartLessThanAndSlotEndGreaterThan(
              queueId, ACTIVE_STATUSES, window.end(), window.start());
      int available = Math.max(0, capacity - (int) booked);
      slots.add(new AppointmentSlot(window.start(), window.end(), available, capacity));
    }
    return slots;
  }

  /**
   * Books an appointment slot for the authenticated customer.
   *
   * <p>The queue row is locked before occupancy is counted so two concurrent bookings cannot both
   * take the last place.
   *
   * @param customerPhone the verified customer phone.
   * @param request the queue, slot, and optional display name.
   * @return the BOOKED appointment.
   */
  @Transactional
  public com.queup.api.model.Appointment bookAppointment(
      String customerPhone, BookAppointmentRequest request) {
    if (request.getSlotStart() == null) {
      throw new BadRequestException("slotStart is required.");
    }
    Queue queue =
        queueRepository
            .findWithLockById(request.getQueueId())
            .orElseThrow(() -> new NotFoundException("Queue not found."));
    if (!queue.isAppointmentsEnabled()) {
      throw new BadRequestException("Appointment booking is not enabled for this queue.");
    }

    OffsetDateTime requestedStart = request.getSlotStart();
    LocalDate date = requestedStart.withOffsetSameInstant(SLOT_ZONE).toLocalDate();
    SlotWindow slot =
        generateSlots(queue, date).stream()
            .filter(window -> window.start().toInstant().equals(requestedStart.toInstant()))
            .findFirst()
            .orElseThrow(
                () -> new BadRequestException("slotStart does not match an available slot."));
    if (request.getSlotEnd() != null
        && !request.getSlotEnd().toInstant().equals(slot.end().toInstant())) {
      throw new BadRequestException("slotEnd does not match the configured slot.");
    }
    if (slot.start().isBefore(OffsetDateTime.now())) {
      throw new BadRequestException("slotStart must be in the future.");
    }

    long booked =
        appointmentRepository.countByQueueIdAndStatusInAndSlotStartLessThanAndSlotEndGreaterThan(
            queue.getId(), ACTIVE_STATUSES, slot.end(), slot.start());
    if (booked >= queue.getAppointmentCapacity()) {
      throw new SlotTakenException("This appointment slot is already full.");
    }

    Appointment appointment = new Appointment();
    appointment.setBusiness(queue.getBusiness());
    appointment.setQueue(queue);
    appointment.setCustomerPhone(customerPhone);
    appointment.setCustomerName(
        request.getCustomerName() == null || request.getCustomerName().isBlank()
            ? null
            : request.getCustomerName());
    appointment.setSlotStart(slot.start());
    appointment.setSlotEnd(slot.end());
    appointment.setBookingCode(newBookingCode());
    appointment.setStatus(AppointmentStatus.BOOKED);
    return AppointmentDtoMapper.toDto(appointmentRepository.save(appointment));
  }

  /**
   * Lists the authenticated business's appointments for one UTC calendar day, oldest slot first.
   *
   * @param businessId the authenticated business.
   * @param date the slot day; {@code null} defaults to today in UTC.
   * @return the business's appointments whose slot starts that day.
   */
  @Transactional(readOnly = true)
  public List<com.queup.api.model.Appointment> listMyAppointments(
      UUID businessId, LocalDate date) {
    LocalDate slotDate = date == null ? LocalDate.now(ZoneOffset.UTC) : date;
    OffsetDateTime dayStart = slotDate.atStartOfDay().atOffset(SLOT_ZONE);
    return appointmentRepository
        .findByBusinessIdAndSlotStartGreaterThanEqualAndSlotStartLessThan(
            businessId, dayStart, dayStart.plusDays(1))
        .stream()
        .map(AppointmentDtoMapper::toDto)
        .toList();
  }

  /**
   * Reads a booking for its owner (customer phone) or the business owner.
   *
   * @param id the appointment id.
   * @param customerPhone the caller's phone when a customer, else {@code null}.
   * @param businessId the caller's business id when staff, else {@code null}.
   * @return the appointment.
   */
  @Transactional(readOnly = true)
  public com.queup.api.model.Appointment getAppointment(
      UUID id, String customerPhone, UUID businessId) {
    Appointment appointment = requireAppointment(id);
    requireAccess(appointment, customerPhone, businessId);
    return AppointmentDtoMapper.toDto(appointment);
  }

  /**
   * Checks a BOOKED appointment in and mints its APPOINTMENT-sourced queue token in one
   * transaction.
   *
   * @param id the appointment id.
   * @param customerPhone the caller's phone when a customer, else {@code null}.
   * @param businessId the caller's business id when staff, else {@code null}.
   * @return the CHECKED_IN appointment and its new queue token.
   */
  @Transactional
  public AppointmentCheckInResponse checkIn(UUID id, String customerPhone, UUID businessId) {
    Appointment appointment =
        appointmentRepository
            .findWithLockById(id)
            .orElseThrow(() -> new NotFoundException("Appointment not found."));
    requireAccess(appointment, customerPhone, businessId);
    if (appointment.getStatus() != AppointmentStatus.BOOKED) {
      throw new InvalidTransitionException("Only a BOOKED appointment can be checked in.");
    }
    appointment.setStatus(AppointmentStatus.CHECKED_IN);
    appointmentRepository.save(appointment);

    com.queup.api.model.QueueToken token =
        tokenService.issueToken(
            appointment.getQueue().getId(),
            appointment.getCustomerPhone(),
            appointment.getCustomerName(),
            TokenSource.APPOINTMENT,
            appointment);
    return new AppointmentCheckInResponse(AppointmentDtoMapper.toDto(appointment), token);
  }

  private Appointment requireAppointment(UUID id) {
    return appointmentRepository
        .findById(id)
        .orElseThrow(() -> new NotFoundException("Appointment not found."));
  }

  private static void requireAccess(
      Appointment appointment, String customerPhone, UUID businessId) {
    if (customerPhone != null) {
      if (!customerPhone.equals(appointment.getCustomerPhone())) {
        throw new NotFoundException("Appointment not found.");
      }
      return;
    }
    if (businessId != null) {
      if (!businessId.equals(appointment.getBusiness().getId())) {
        throw new NotFoundException("Appointment not found.");
      }
      return;
    }
    throw new NotFoundException("Appointment not found.");
  }

  private static List<SlotWindow> generateSlots(Queue queue, LocalDate date) {
    Integer slotMinutes = queue.getAppointmentSlotMinutes();
    if (slotMinutes == null || slotMinutes <= 0) {
      return List.of();
    }
    LocalTime open =
        queue.getAppointmentOpenTime() == null
            ? DEFAULT_OPEN_TIME
            : queue.getAppointmentOpenTime();
    LocalTime close =
        queue.getAppointmentCloseTime() == null
            ? DEFAULT_CLOSE_TIME
            : queue.getAppointmentCloseTime();

    List<SlotWindow> slots = new ArrayList<>();
    LocalTime start = open;
    while (slots.size() < MAX_SLOTS_PER_DAY) {
      LocalTime end = start.plusMinutes(slotMinutes);
      if (end.isAfter(close) || !end.isAfter(start)) {
        break;
      }
      slots.add(
          new SlotWindow(
              date.atTime(start).atOffset(SLOT_ZONE),
              date.atTime(end).atOffset(SLOT_ZONE)));
      start = end;
    }
    return slots;
  }

  private static String newBookingCode() {
    String suffix =
        UUID.randomUUID()
            .toString()
            .replace("-", "")
            .substring(0, 6)
            .toUpperCase(Locale.ROOT);
    return "APT-" + suffix;
  }

  /** One generated slot window in UTC. */
  private record SlotWindow(OffsetDateTime start, OffsetDateTime end) {}
}
