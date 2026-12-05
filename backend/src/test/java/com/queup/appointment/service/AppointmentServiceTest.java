package com.queup.appointment.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.queup.api.model.AppointmentCheckInResponse;
import com.queup.api.model.AppointmentSlot;
import com.queup.api.model.BookAppointmentRequest;
import com.queup.api.model.QueueToken;
import com.queup.api.model.TokenStatus;
import com.queup.appointment.entity.Appointment;
import com.queup.appointment.entity.AppointmentStatus;
import com.queup.appointment.repository.AppointmentRepository;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.common.error.BadRequestException;
import com.queup.common.error.InvalidTransitionException;
import com.queup.common.error.SlotTakenException;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.TokenSource;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.service.TokenService;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

/** Unit tests for slot generation, capacity guards, and check-in conversion. */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class AppointmentServiceTest {

  private static final UUID BUSINESS_ID = UUID.randomUUID();
  private static final UUID QUEUE_ID = UUID.randomUUID();
  private static final String SLUG = "test-shop";
  private static final String PHONE = "+60123456789";
  private static final LocalDate DATE = LocalDate.of(2026, 12, 10);

  @Mock private AppointmentRepository appointmentRepository;
  @Mock private QueueRepository queueRepository;
  @Mock private BusinessRepository businessRepository;
  @Mock private TokenService tokenService;
  @InjectMocks private AppointmentService appointmentService;

  @Test
  void aQueueWithoutAppointmentConfigExposesNoSlots() {
    Queue queue = queue(null);
    when(businessRepository.findBySlug(SLUG)).thenReturn(Optional.of(business()));
    when(queueRepository.findById(QUEUE_ID)).thenReturn(Optional.of(queue));

    assertThat(appointmentService.getAvailableSlots(SLUG, QUEUE_ID, DATE)).isEmpty();
  }

  @Test
  void slotsAreGeneratedAcrossTheWindowAndFullSlotsAreStillReturned() {
    Queue queue = queue(30);
    when(businessRepository.findBySlug(SLUG)).thenReturn(Optional.of(business()));
    when(queueRepository.findById(QUEUE_ID)).thenReturn(Optional.of(queue));
    when(appointmentRepository
        .countByQueueIdAndStatusInAndSlotStartLessThanAndSlotEndGreaterThan(
            eq(QUEUE_ID), any(), any(), any())).thenReturn(1L, 0L);

    List<AppointmentSlot> slots = appointmentService.getAvailableSlots(SLUG, QUEUE_ID, DATE);

    assertThat(slots).hasSize(2);
    assertThat(slots.get(0).getSlotStart())
        .isEqualTo(DATE.atTime(9, 0).atOffset(ZoneOffset.UTC));
    assertThat(slots.get(0).getAvailable()).isZero();
    assertThat(slots.get(1).getAvailable()).isEqualTo(1);
    assertThat(slots.get(1).getCapacity()).isEqualTo(1);
  }

  @Test
  void bookingAQueueWithoutAppointmentConfigIsRejected() {
    when(queueRepository.findWithLockById(QUEUE_ID)).thenReturn(Optional.of(queue(null)));

    assertThatThrownBy(
            () -> appointmentService.bookAppointment(PHONE, bookingRequest(DATE.atTime(9, 0))))
        .isInstanceOf(BadRequestException.class);
  }

  @Test
  void bookingAFullSlotIsRejected() {
    when(queueRepository.findWithLockById(QUEUE_ID))
        .thenReturn(Optional.of(queue(30)));
    when(appointmentRepository
        .countByQueueIdAndStatusInAndSlotStartLessThanAndSlotEndGreaterThan(
            eq(QUEUE_ID), any(), any(), any())).thenReturn(1L);

    assertThatThrownBy(
            () -> appointmentService.bookAppointment(PHONE, bookingRequest(DATE.atTime(9, 0))))
        .isInstanceOf(SlotTakenException.class);
  }

  @Test
  void bookingASlotNotOnTheGridIsRejected() {
    when(queueRepository.findWithLockById(QUEUE_ID))
        .thenReturn(Optional.of(queue(30)));

    assertThatThrownBy(
            () -> appointmentService.bookAppointment(PHONE, bookingRequest(DATE.atTime(9, 7))))
        .isInstanceOf(BadRequestException.class);
  }

  @Test
  void staffListingIsScopedToTheBusinessAndRequestedUtcDayInSlotOrder() {
    Appointment later = appointment(AppointmentStatus.BOOKED);
    later.setSlotStart(DATE.atTime(10, 0).atOffset(ZoneOffset.UTC));
    Appointment earlier = appointment(AppointmentStatus.BOOKED);
    earlier.setSlotStart(DATE.atTime(9, 0).atOffset(ZoneOffset.UTC));
    OffsetDateTime dayStart = DATE.atStartOfDay().atOffset(ZoneOffset.UTC);
    when(appointmentRepository
        .findByBusinessIdAndSlotStartGreaterThanEqualAndSlotStartLessThan(
            BUSINESS_ID, dayStart, dayStart.plusDays(1)))
        .thenReturn(List.of(earlier, later));

    List<com.queup.api.model.Appointment> listed =
        appointmentService.listMyAppointments(BUSINESS_ID, DATE);

    assertThat(listed)
        .extracting(com.queup.api.model.Appointment::getSlotStart)
        .containsExactly(earlier.getSlotStart(), later.getSlotStart());
    assertThat(listed).allSatisfy(dto -> {
      assertThat(dto.getBusinessId()).isEqualTo(BUSINESS_ID);
      assertThat(dto.getQueueName()).isEqualTo("Consultation");
    });
    verify(appointmentRepository)
        .findByBusinessIdAndSlotStartGreaterThanEqualAndSlotStartLessThan(
            BUSINESS_ID, dayStart, dayStart.plusDays(1));
  }

  @Test
  void staffListingDefaultsToTodayUtc() {
    LocalDate today = LocalDate.now(ZoneOffset.UTC);
    OffsetDateTime dayStart = today.atStartOfDay().atOffset(ZoneOffset.UTC);
    when(appointmentRepository
        .findByBusinessIdAndSlotStartGreaterThanEqualAndSlotStartLessThan(
            BUSINESS_ID, dayStart, dayStart.plusDays(1)))
        .thenReturn(List.of());

    assertThat(appointmentService.listMyAppointments(BUSINESS_ID, null)).isEmpty();

    verify(appointmentRepository)
        .findByBusinessIdAndSlotStartGreaterThanEqualAndSlotStartLessThan(
            BUSINESS_ID, dayStart, dayStart.plusDays(1));
  }

  @Test
  void checkingInABookedAppointmentMintsAnAppointmentToken() {
    Appointment appointment = appointment(AppointmentStatus.BOOKED);
    when(appointmentRepository.findWithLockById(appointment.getId()))
        .thenReturn(Optional.of(appointment));
    QueueToken token = new QueueToken().id(UUID.randomUUID()).status(TokenStatus.WAITING);
    when(tokenService.issueToken(any(), any(), any(), any(), any())).thenReturn(token);

    AppointmentCheckInResponse response =
        appointmentService.checkIn(appointment.getId(), PHONE, null);

    assertThat(appointment.getStatus()).isEqualTo(AppointmentStatus.CHECKED_IN);
    assertThat(response.getToken()).isSameAs(token);
    assertThat(response.getAppointment().getStatus().getValue()).isEqualTo("CHECKED_IN");
    verify(tokenService)
        .issueToken(
            eq(QUEUE_ID), eq(PHONE), eq("Rina Sharma"), eq(TokenSource.APPOINTMENT),
            eq(appointment));
  }

  @Test
  void checkingInANonBookedAppointmentIsRejected() {
    Appointment appointment = appointment(AppointmentStatus.CHECKED_IN);
    when(appointmentRepository.findWithLockById(appointment.getId()))
        .thenReturn(Optional.of(appointment));

    assertThatThrownBy(() -> appointmentService.checkIn(appointment.getId(), PHONE, null))
        .isInstanceOf(InvalidTransitionException.class);
  }

  private static BookAppointmentRequest bookingRequest(LocalDateTime start) {
    return new BookAppointmentRequest()
        .queueId(QUEUE_ID)
        .slotStart(start.atOffset(ZoneOffset.UTC));
  }

  private static Appointment appointment(AppointmentStatus status) {
    Queue queue = queue(30);
    Appointment appointment = new Appointment();
    appointment.setId(UUID.randomUUID());
    appointment.setBusiness(queue.getBusiness());
    appointment.setQueue(queue);
    appointment.setCustomerPhone(PHONE);
    appointment.setCustomerName("Rina Sharma");
    appointment.setSlotStart(DATE.atTime(9, 0).atOffset(ZoneOffset.UTC));
    appointment.setSlotEnd(DATE.atTime(9, 30).atOffset(ZoneOffset.UTC));
    appointment.setBookingCode("APT-ABC123");
    appointment.setStatus(status);
    return appointment;
  }

  private static Queue queue(Integer slotMinutes) {
    Queue queue = new Queue();
    queue.setId(QUEUE_ID);
    queue.setBusiness(business());
    queue.setName("Consultation");
    queue.setPrefix("A");
    queue.setCurrentServiceDate(LocalDate.now(ZoneOffset.UTC));
    queue.setAvgServiceSec(120);
    queue.setNotifyAheadCount(2);
    queue.setOpen(true);
    queue.setAppointmentCapacity(1);
    queue.setAppointmentSlotMinutes(slotMinutes);
    queue.setAppointmentOpenTime(LocalTime.of(9, 0));
    queue.setAppointmentCloseTime(LocalTime.of(10, 0));
    return queue;
  }

  private static Business business() {
    Business business = new Business();
    business.setId(BUSINESS_ID);
    business.setName("Test Shop");
    business.setSlug(SLUG);
    business.setOwnerEmail("owner@test.example");
    return business;
  }
}
