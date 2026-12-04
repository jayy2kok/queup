package com.queup.queue.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.queup.api.model.JoinQueueRequest;
import com.queup.api.model.QueueCreateRequest;
import com.queup.api.model.QueueToken;
import com.queup.api.model.QueueUpdateRequest;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.common.error.BadRequestException;
import com.queup.common.error.GeofenceOutOfRangeException;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.TokenSource;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.repository.QueueTokenRepository;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

/** Unit tests for queue creation rules, join preconditions, and update validation. */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class QueueServiceTest {

  private static final UUID BUSINESS_ID = UUID.randomUUID();
  private static final UUID QUEUE_ID = UUID.randomUUID();
  private static final String PHONE = "+60123456789";

  @Mock private QueueRepository queueRepository;
  @Mock private QueueTokenRepository tokenRepository;
  @Mock private BusinessRepository businessRepository;
  @Mock private TokenService tokenService;
  @InjectMocks private QueueService queueService;

  @Test
  void duplicatePrefixIsRejected() {
    when(businessRepository.findById(BUSINESS_ID)).thenReturn(Optional.of(business(false)));
    when(queueRepository.existsByBusinessIdAndPrefix(BUSINESS_ID, "A")).thenReturn(true);

    assertThatThrownBy(
            () -> queueService.createQueue(BUSINESS_ID, new QueueCreateRequest("General", "A")))
        .isInstanceOf(BadRequestException.class)
        .hasMessageContaining("prefix");
  }

  @Test
  void joiningAClosedQueueIsRejected() {
    Queue queue = queue(false);
    queue.setOpen(false);
    when(queueRepository.findById(QUEUE_ID)).thenReturn(Optional.of(queue));

    assertThatThrownBy(
            () -> queueService.joinQueue(QUEUE_ID, PHONE, "Rina", new JoinQueueRequest()))
        .isInstanceOf(BadRequestException.class)
        .hasMessageContaining("closed");
  }

  @Test
  void joiningOutsideTheGeofenceIsRejected() {
    Queue queue = queue(true);
    when(queueRepository.findById(QUEUE_ID)).thenReturn(Optional.of(queue));
    JoinQueueRequest request =
        new JoinQueueRequest().latitude(3.2000).longitude(101.7000);

    assertThatThrownBy(() -> queueService.joinQueue(QUEUE_ID, PHONE, "Rina", request))
        .isInstanceOf(GeofenceOutOfRangeException.class);
  }

  @Test
  void joiningInsideTheGeofenceIssuesAnOnlineTokenWithThePrincipalPhone() {
    Queue queue = queue(true);
    when(queueRepository.findById(QUEUE_ID)).thenReturn(Optional.of(queue));
    JoinQueueRequest request =
        new JoinQueueRequest().latitude(3.1390).longitude(101.6869);
    QueueToken issued = new QueueToken().id(UUID.randomUUID());
    when(tokenService.issueToken(any(), any(), any(), any())).thenReturn(issued);

    queueService.joinQueue(QUEUE_ID, PHONE, "Rina", request);

    verify(tokenService).issueToken(eq(QUEUE_ID), eq(PHONE), eq("Rina"), eq(TokenSource.ONLINE));
  }

  @Test
  void creatingAQueueWithAppointmentConfigEnablesBooking() {
    when(businessRepository.findById(BUSINESS_ID)).thenReturn(Optional.of(business(false)));
    when(queueRepository.save(any(Queue.class)))
        .thenAnswer(invocation -> invocation.getArgument(0));
    QueueCreateRequest request =
        new QueueCreateRequest("General", "A")
            .appointmentSlotMinutes(30)
            .appointmentOpenTime("09:00")
            .appointmentCloseTime("12:00")
            .appointmentCapacity(2);

    queueService.createQueue(BUSINESS_ID, request);

    ArgumentCaptor<Queue> saved = ArgumentCaptor.forClass(Queue.class);
    verify(queueRepository).save(saved.capture());
    Queue queue = saved.getValue();
    assertThat(queue.isAppointmentsEnabled()).isTrue();
    assertThat(queue.getAppointmentSlotMinutes()).isEqualTo(30);
    assertThat(queue.getAppointmentOpenTime()).isEqualTo(LocalTime.of(9, 0));
    assertThat(queue.getAppointmentCloseTime()).isEqualTo(LocalTime.of(12, 0));
    assertThat(queue.getAppointmentCapacity()).isEqualTo(2);
  }

  @Test
  void updatingToAnInvalidAppointmentWindowIsRejected() {
    Queue queue = queue(false);
    when(queueRepository.findById(QUEUE_ID)).thenReturn(Optional.of(queue));
    QueueUpdateRequest request =
        new QueueUpdateRequest().appointmentOpenTime("12:00").appointmentCloseTime("09:00");

    assertThatThrownBy(() -> queueService.updateQueue(QUEUE_ID, BUSINESS_ID, request))
        .isInstanceOf(BadRequestException.class)
        .hasMessageContaining("before");
  }

  @Test
  void changingToAnAlreadyUsedPrefixIsRejected() {
    Queue queue = queue(false);
    when(queueRepository.findById(QUEUE_ID)).thenReturn(Optional.of(queue));
    when(queueRepository.existsByBusinessIdAndPrefix(BUSINESS_ID, "B")).thenReturn(true);
    QueueUpdateRequest request = new QueueUpdateRequest().prefix("B");

    assertThatThrownBy(() -> queueService.updateQueue(QUEUE_ID, BUSINESS_ID, request))
        .isInstanceOf(BadRequestException.class);
  }

  @Test
  void creatingAQueueWithSubSecondAverageServiceTimeIsRejected() {
    when(businessRepository.findById(BUSINESS_ID)).thenReturn(Optional.of(business(false)));

    assertThatThrownBy(() -> queueService.createQueue(
            BUSINESS_ID, new QueueCreateRequest("General", "A").avgServiceSec(0)))
        .isInstanceOf(BadRequestException.class)
        .hasMessageContaining("avgServiceSec");
  }

  @Test
  void creatingAQueueWithNegativeNotifyAheadCountIsRejected() {
    when(businessRepository.findById(BUSINESS_ID)).thenReturn(Optional.of(business(false)));

    assertThatThrownBy(() -> queueService.createQueue(
            BUSINESS_ID, new QueueCreateRequest("General", "A").notifyAheadCount(-1)))
        .isInstanceOf(BadRequestException.class)
        .hasMessageContaining("notifyAheadCount");
  }

  @Test
  void updatingAQueueWithInvalidServiceLimitsIsRejected() {
    Queue queue = queue(false);
    when(queueRepository.findById(QUEUE_ID)).thenReturn(Optional.of(queue));

    assertThatThrownBy(() -> queueService.updateQueue(
            QUEUE_ID, BUSINESS_ID, new QueueUpdateRequest().avgServiceSec(0)))
        .isInstanceOf(BadRequestException.class)
        .hasMessageContaining("avgServiceSec");
  }

  private static Queue queue(boolean geofenceEnabled) {
    Business business = business(geofenceEnabled);
    Queue queue = new Queue();
    queue.setId(QUEUE_ID);
    queue.setBusiness(business);
    queue.setName("General");
    queue.setPrefix("A");
    queue.setCurrentServiceDate(LocalDate.now(ZoneOffset.UTC));
    queue.setLastSeqNumber(0);
    queue.setAvgServiceSec(120);
    queue.setNotifyAheadCount(2);
    queue.setOpen(true);
    queue.setAppointmentCapacity(1);
    return queue;
  }

  private static Business business(boolean geofenceEnabled) {
    Business business = new Business();
    business.setId(BUSINESS_ID);
    business.setName("Test Shop");
    business.setSlug("test-shop");
    business.setOwnerEmail("owner@test.example");
    business.setGeofenceEnabled(geofenceEnabled);
    if (geofenceEnabled) {
      business.setLatitude(3.1390);
      business.setLongitude(101.6869);
      business.setGeofenceRadiusM(100);
    }
    return business;
  }
}
