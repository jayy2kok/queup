package com.queup.appointment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.queup.api.model.Appointment;
import com.queup.api.model.AppointmentCheckInResponse;
import com.queup.api.model.AppointmentSlot;
import com.queup.api.model.BookAppointmentRequest;
import com.queup.appointment.service.AppointmentService;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.common.error.SlotTakenException;
import com.queup.queue.entity.Queue;
import com.queup.queue.repository.QueueRepository;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * End-to-end appointment booking against PostgreSQL 17.
 *
 * <p>Verifies slot generation and availability, that two concurrent bookings for the last place
 * serialize on the queue row lock and only one wins, and that check-in converts a BOOKED
 * appointment into a WAITING queue token whose source is APPOINTMENT.
 */
@SpringBootTest
@Testcontainers(disabledWithoutDocker = true)
class AppointmentIntegrationTest {

  private static final LocalDate SLOT_DATE = LocalDate.now(ZoneOffset.UTC).plusDays(1);
  private static final OffsetDateTime FIRST_SLOT =
      SLOT_DATE.atTime(LocalTime.of(9, 0)).atOffset(ZoneOffset.UTC);
  private static final OffsetDateTime SECOND_SLOT =
      SLOT_DATE.atTime(LocalTime.of(9, 30)).atOffset(ZoneOffset.UTC);

  @Container
  static final PostgreSQLContainer<?> POSTGRES =
      new PostgreSQLContainer<>("postgres:17-alpine");

  @DynamicPropertySource
  static void datasourceProperties(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
    registry.add("spring.datasource.username", POSTGRES::getUsername);
    registry.add("spring.datasource.password", POSTGRES::getPassword);
  }

  @Autowired private AppointmentService appointmentService;
  @Autowired private com.queup.queue.service.TokenService tokenService;
  @Autowired private BusinessRepository businessRepository;
  @Autowired private QueueRepository queueRepository;
  @Autowired private JdbcTemplate jdbcTemplate;

  private String slug;
  private UUID businessId;
  private UUID queueId;

  @BeforeEach
  void setUp() {
    jdbcTemplate.execute(
        "truncate table notification_log, appointment, queue_token, queue, business cascade");

    Business business = new Business();
    business.setOwnerPhone("+6012" + String.format("%07d", System.nanoTime() % 10_000_000));
    business.setOwnerEmail("owner-" + UUID.randomUUID() + "@test.example");
    business.setName("Test Clinic");
    business.setCategory("clinic");
    slug = "test-clinic-" + UUID.randomUUID();
    business.setSlug(slug);
    business.setAddress("1 Test Street");
    businessId = businessRepository.saveAndFlush(business).getId();

    Queue queue = new Queue();
    queue.setBusiness(business);
    queue.setName("Consultation");
    queue.setPrefix("C");
    queue.setCurrentServiceDate(LocalDate.now(ZoneOffset.UTC));
    queue.setLastSeqNumber(0);
    queue.setAvgServiceSec(120);
    queue.setNotifyAheadCount(2);
    queue.setOpen(true);
    queue.setAppointmentSlotMinutes(30);
    queue.setAppointmentOpenTime(LocalTime.of(9, 0));
    queue.setAppointmentCloseTime(LocalTime.of(10, 0));
    queue.setAppointmentCapacity(1);
    queueId = queueRepository.saveAndFlush(queue).getId();
  }

  @Test
  void generatedSlotsExposeLiveAvailability() {
    List<AppointmentSlot> before =
        appointmentService.getAvailableSlots(slug, queueId, SLOT_DATE);
    assertThat(before).hasSize(2);
    assertThat(before).allSatisfy(slot -> {
      assertThat(slot.getCapacity()).isEqualTo(1);
      assertThat(slot.getAvailable()).isEqualTo(1);
    });

    appointmentService.bookAppointment("+60111111111", bookingRequest(FIRST_SLOT));

    List<AppointmentSlot> after =
        appointmentService.getAvailableSlots(slug, queueId, SLOT_DATE);
    assertThat(after.get(0).getAvailable()).isZero();
    assertThat(after.get(1).getAvailable()).isEqualTo(1);
  }

  @Test
  void twoConcurrentBookingsForTheLastPlaceLeaveExactlyOneWinner() throws Exception {
    ExecutorService pool = Executors.newFixedThreadPool(2);
    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch start = new CountDownLatch(1);
    try {
      Future<Appointment> first =
          pool.submit(() -> raceBooking("+60122222222", ready, start));
      Future<Appointment> second =
          pool.submit(() -> raceBooking("+60133333333", ready, start));
      assertThat(ready.await(10, TimeUnit.SECONDS)).isTrue();
      start.countDown();

      int successes = 0;
      int slotTaken = 0;
      for (Future<Appointment> future : List.of(first, second)) {
        try {
          future.get(30, TimeUnit.SECONDS);
          successes++;
        } catch (ExecutionException failure) {
          assertThat(failure.getCause()).isInstanceOf(SlotTakenException.class);
          slotTaken++;
        }
      }
      assertThat(successes).isEqualTo(1);
      assertThat(slotTaken).isEqualTo(1);
    } finally {
      pool.shutdownNow();
    }
  }

  @Test
  void checkingInBookedAppointmentMintsAppointmentSourcedWaitingToken() {
    Appointment booked =
        appointmentService.bookAppointment("+60144444444", bookingRequest(FIRST_SLOT));
    assertThat(booked.getStatus().getValue()).isEqualTo("BOOKED");

    AppointmentCheckInResponse response =
        appointmentService.checkIn(booked.getId(), "+60144444444", null);

    assertThat(response.getAppointment().getStatus().getValue()).isEqualTo("CHECKED_IN");
    assertThat(response.getToken().getStatus().getValue()).isEqualTo("WAITING");
    assertThat(response.getToken().getSource().getValue()).isEqualTo("APPOINTMENT");
    assertThat(response.getToken().getSeqNumber()).isEqualTo(1);

    Appointment reread = appointmentService.getAppointment(booked.getId(), "+60144444444", null);
    assertThat(reread.getStatus().getValue()).isEqualTo("CHECKED_IN");
  }

  @Test
  void fullSlotRejectsSequentialSecondBooking() {
    appointmentService.bookAppointment("+60155555555", bookingRequest(FIRST_SLOT));

    assertThatThrownBy(
            () ->
                appointmentService.bookAppointment(
                    "+60166666666", bookingRequest(FIRST_SLOT)))
        .isInstanceOf(SlotTakenException.class);
  }

  @Test
  void completingTheCheckedInTokenCompletesTheAppointmentAndFreesTheSlot() {
    Appointment booked =
        appointmentService.bookAppointment("+60188888888", bookingRequest(FIRST_SLOT));
    AppointmentCheckInResponse checkedIn =
        appointmentService.checkIn(booked.getId(), "+60188888888", null);
    UUID tokenId = checkedIn.getToken().getId();

    tokenService.callNext(queueId, businessId);
    tokenService.serveToken(tokenId, businessId);
    tokenService.completeToken(tokenId, businessId);

    Appointment completed =
        appointmentService.getAppointment(booked.getId(), "+60188888888", null);
    assertThat(completed.getStatus().getValue()).isEqualTo("COMPLETED");

    List<AppointmentSlot> slots =
        appointmentService.getAvailableSlots(slug, queueId, SLOT_DATE);
    assertThat(slots.get(0).getAvailable()).isEqualTo(1);
  }

  @Test
  void staffListingIsScopedToTheBusinessAndOrderedBySlotStart() {
    Appointment first =
        appointmentService.bookAppointment("+60111112222", bookingRequest(FIRST_SLOT));
    Appointment second =
        appointmentService.bookAppointment("+60111113333", bookingRequest(SECOND_SLOT));
    Queue otherQueue = queueForNewBusiness();
    Appointment otherBusinessAppointment =
        appointmentService.bookAppointment(
            "+60111114444", new BookAppointmentRequest()
                .queueId(otherQueue.getId())
                .slotStart(FIRST_SLOT));

    List<Appointment> listed = appointmentService.listMyAppointments(businessId, SLOT_DATE);

    assertThat(listed)
        .extracting(Appointment::getId)
        .containsExactly(first.getId(), second.getId());
    assertThat(listed)
        .extracting(Appointment::getBusinessId)
        .containsOnly(businessId);
    assertThat(otherBusinessAppointment.getBusinessId()).isNotEqualTo(businessId);
    assertThat(appointmentService.listMyAppointments(businessId, SLOT_DATE.plusDays(1)))
        .isEmpty();
  }

  @Test
  void slotOutsideGeneratedGridIsRejected() {
    assertThatThrownBy(
            () ->
                appointmentService.bookAppointment(
                    "+60177777777",
                    bookingRequest(FIRST_SLOT.plusMinutes(7))))
        .isInstanceOf(com.queup.common.error.BadRequestException.class);
  }

  private Queue queueForNewBusiness() {
    Business other = new Business();
    other.setOwnerPhone("+6013" + String.format("%07d", System.nanoTime() % 10_000_000));
    other.setOwnerEmail("owner-" + UUID.randomUUID() + "@test.example");
    other.setName("Other Clinic");
    other.setCategory("clinic");
    other.setSlug("other-clinic-" + UUID.randomUUID());
    other.setAddress("2 Other Street");
    businessRepository.saveAndFlush(other);

    Queue otherQueue = new Queue();
    otherQueue.setBusiness(other);
    otherQueue.setName("Other Consultation");
    otherQueue.setPrefix("O");
    otherQueue.setCurrentServiceDate(LocalDate.now(ZoneOffset.UTC));
    otherQueue.setLastSeqNumber(0);
    otherQueue.setAvgServiceSec(120);
    otherQueue.setNotifyAheadCount(2);
    otherQueue.setOpen(true);
    otherQueue.setAppointmentSlotMinutes(30);
    otherQueue.setAppointmentOpenTime(LocalTime.of(9, 0));
    otherQueue.setAppointmentCloseTime(LocalTime.of(10, 0));
    otherQueue.setAppointmentCapacity(1);
    return queueRepository.saveAndFlush(otherQueue);
  }

  private Appointment raceBooking(String phone, CountDownLatch ready, CountDownLatch start)
      throws InterruptedException {
    ready.countDown();
    start.await();
    return appointmentService.bookAppointment(phone, bookingRequest(FIRST_SLOT));
  }

  private BookAppointmentRequest bookingRequest(OffsetDateTime slotStart) {
    return new BookAppointmentRequest().queueId(queueId).slotStart(slotStart);
  }
}
