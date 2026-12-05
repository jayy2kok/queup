package com.queup.queue.service;

import com.queup.api.model.JoinQueueRequest;
import com.queup.api.model.QueueCreateRequest;
import com.queup.api.model.QueueDetail;
import com.queup.api.model.QueueUpdateRequest;
import com.queup.api.model.WalkInRequest;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.common.error.BadRequestException;
import com.queup.common.error.GeofenceOutOfRangeException;
import com.queup.common.error.NotFoundException;
import com.queup.common.util.GeoDistance;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.QueueToken;
import com.queup.queue.entity.TokenSource;
import com.queup.queue.entity.TokenStatus;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.repository.QueueTokenRepository;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Queue configuration and staff/customer queue operations that are not token-lifecycle
 * transitions themselves (creation, settings, joining, walk-ins, calling the next token).
 *
 * <p>Every token is minted through {@link TokenService#issueToken} so daily numbering, the queue
 * row lock, lifecycle events, and SSE snapshots stay in one place.
 */
@Service
public class QueueService {

  private static final int DEFAULT_AVG_SERVICE_SEC = 120;
  private static final int DEFAULT_NOTIFY_AHEAD_COUNT = 2;

  private final QueueRepository queueRepository;
  private final QueueTokenRepository tokenRepository;
  private final BusinessRepository businessRepository;
  private final TokenService tokenService;

  /** Creates the service with its queue, token, business, and token-service collaborators. */
  public QueueService(
      QueueRepository queueRepository,
      QueueTokenRepository tokenRepository,
      BusinessRepository businessRepository,
      TokenService tokenService) {
    this.queueRepository = queueRepository;
    this.tokenRepository = tokenRepository;
    this.businessRepository = businessRepository;
    this.tokenService = tokenService;
  }

  /**
   * Creates a queue owned by the authenticated business.
   *
   * @param businessId the owner.
   * @param request the queue name, prefix, and optional service-time settings.
   * @return the created queue.
   */
  @Transactional
  public com.queup.api.model.Queue createQueue(UUID businessId, QueueCreateRequest request) {
    Business business =
        businessRepository
            .findById(businessId)
            .orElseThrow(() -> new NotFoundException("Business not found."));
    validateQueueLimits(request.getAvgServiceSec(), request.getNotifyAheadCount());
    requirePrefixAvailable(businessId, request.getPrefix());

    Queue queue = new Queue();
    queue.setBusiness(business);
    queue.setName(request.getName());
    queue.setPrefix(request.getPrefix());
    queue.setCurrentServiceDate(LocalDate.now(ZoneOffset.UTC));
    queue.setLastSeqNumber(0);
    queue.setAvgServiceSec(
        request.getAvgServiceSec() == null
            ? DEFAULT_AVG_SERVICE_SEC
            : request.getAvgServiceSec());
    queue.setNotifyAheadCount(
        request.getNotifyAheadCount() == null
            ? DEFAULT_NOTIFY_AHEAD_COUNT
            : request.getNotifyAheadCount());
    queue.setOpen(true);
    queue.setAppointmentCapacity(1);
    applyAppointmentSettings(
        queue,
        request.getAppointmentSlotMinutes(),
        request.getAppointmentOpenTime(),
        request.getAppointmentCloseTime(),
        request.getAppointmentCapacity());
    return QueueDtoMapper.toDto(queueRepository.save(queue));
  }

  /**
   * Returns the staff view of a queue: the queue plus its live token lists for the current
   * service date, ordered by sequence number.
   *
   * @param queueId the queue.
   * @param businessId the authenticated owner.
   * @return the queue and its WAITING/CALLED/SERVING/SKIPPED tokens.
   */
  @Transactional(readOnly = true)
  public QueueDetail getQueue(UUID queueId, UUID businessId) {
    Queue queue = requireOwnedQueue(queueId, businessId);
    List<QueueToken> tokens =
        tokenRepository.findByQueueIdAndServiceDateOrderBySeqNumberAsc(
            queueId, queue.getCurrentServiceDate());

    List<com.queup.api.model.QueueToken> waiting = new ArrayList<>();
    List<com.queup.api.model.QueueToken> called = new ArrayList<>();
    List<com.queup.api.model.QueueToken> serving = new ArrayList<>();
    List<com.queup.api.model.QueueToken> skipped = new ArrayList<>();
    for (QueueToken token : tokens) {
      switch (token.getStatus()) {
        case WAITING -> waiting.add(QueueDtoMapper.toDto(token, null, null));
        case CALLED -> called.add(QueueDtoMapper.toDto(token, null, null));
        case SERVING -> serving.add(QueueDtoMapper.toDto(token, null, null));
        case SKIPPED -> skipped.add(QueueDtoMapper.toDto(token, null, null));
        default -> {}
      }
    }

    return new QueueDetail(
        QueueDtoMapper.toDto(queue), waiting, called, serving, skipped);
  }

  /**
   * Applies the non-null fields of a queue update request.
   *
   * @param queueId the queue.
   * @param businessId the authenticated owner.
   * @param request the fields to change.
   * @return the updated queue.
   */
  @Transactional
  public com.queup.api.model.Queue updateQueue(
      UUID queueId, UUID businessId, QueueUpdateRequest request) {
    Queue queue = requireOwnedQueue(queueId, businessId);
    validateQueueLimits(request.getAvgServiceSec(), request.getNotifyAheadCount());

    if (request.getName() != null) {
      queue.setName(request.getName());
    }
    if (request.getPrefix() != null && !request.getPrefix().equals(queue.getPrefix())) {
      requirePrefixAvailable(businessId, request.getPrefix());
      queue.setPrefix(request.getPrefix());
    }
    if (request.getIsOpen() != null) {
      queue.setOpen(request.getIsOpen());
    }
    if (request.getAvgServiceSec() != null) {
      queue.setAvgServiceSec(request.getAvgServiceSec());
    }
    if (request.getNotifyAheadCount() != null) {
      queue.setNotifyAheadCount(request.getNotifyAheadCount());
    }
    applyAppointmentSettings(
        queue,
        request.getAppointmentSlotMinutes(),
        request.getAppointmentOpenTime(),
        request.getAppointmentCloseTime(),
        request.getAppointmentCapacity());
    return QueueDtoMapper.toDto(queue);
  }

  /**
   * Applies the non-null appointment settings and rejects an unusable window.
   *
   * <p>A slot length of zero (or {@code null}) disables booking; a positive value enables it. The
   * open/close defaults live in the appointment service, so only an explicitly supplied window is
   * validated here.
   */
  private static void applyAppointmentSettings(
      Queue queue,
      Integer slotMinutes,
      String openTime,
      String closeTime,
      Integer capacity) {
    if (slotMinutes != null) {
      if (slotMinutes < 0) {
        throw new BadRequestException("appointmentSlotMinutes must be zero or greater.");
      }
      queue.setAppointmentSlotMinutes(slotMinutes);
    }
    if (openTime != null) {
      queue.setAppointmentOpenTime(parseAppointmentTime("appointmentOpenTime", openTime));
    }
    if (closeTime != null) {
      queue.setAppointmentCloseTime(parseAppointmentTime("appointmentCloseTime", closeTime));
    }
    if (capacity != null) {
      if (capacity < 1) {
        throw new BadRequestException("appointmentCapacity must be at least 1.");
      }
      queue.setAppointmentCapacity(capacity);
    }
    LocalTime open = queue.getAppointmentOpenTime();
    LocalTime close = queue.getAppointmentCloseTime();
    if (open != null && close != null && !open.isBefore(close)) {
      throw new BadRequestException(
          "appointmentOpenTime must be before appointmentCloseTime.");
    }
  }

  private static void validateQueueLimits(Integer avgServiceSec, Integer notifyAheadCount) {
    if (avgServiceSec != null && avgServiceSec < 1) {
      throw new BadRequestException("avgServiceSec must be at least 1.");
    }
    if (notifyAheadCount != null && notifyAheadCount < 0) {
      throw new BadRequestException("notifyAheadCount must be zero or greater.");
    }
  }

  private static LocalTime parseAppointmentTime(String field, String value) {
    try {
      return LocalTime.parse(value, DateTimeFormatter.ofPattern("HH:mm"));
    } catch (DateTimeParseException invalidTime) {
      throw new BadRequestException(field + " must use HH:mm.");
    }
  }

  /**
   * Joins a queue as the authenticated customer.
   *
   * <p>The phone always comes from the verified principal, never the request body. Geofencing and
   * the one-active-token rule are enforced before a token is minted.
   *
   * @param queueId the queue to join.
   * @param customerPhone the verified customer phone.
   * @param displayName the customer's stored display name, used when the request omits one.
   * @param request optional display name and location.
   * @return the new WAITING token with its live position.
   */
  @Transactional
  public com.queup.api.model.QueueToken joinQueue(
      UUID queueId, String customerPhone, String displayName, JoinQueueRequest request) {
    Queue queue =
        queueRepository
            .findById(queueId)
            .orElseThrow(() -> new NotFoundException("Queue not found."));
    if (!queue.isOpen()) {
      throw new BadRequestException("This queue is currently closed.");
    }
    enforceGeofence(queue.getBusiness(), request);

    String customerName =
        request.getDisplayName() != null && !request.getDisplayName().isBlank()
            ? request.getDisplayName()
            : displayName;
    return tokenService.issueToken(queueId, customerPhone, customerName, TokenSource.ONLINE);
  }

  /** Calls the next waiting token for the authenticated owner. */
  @Transactional
  public com.queup.api.model.QueueToken callNext(UUID queueId, UUID businessId) {
    return tokenService.callNext(queueId, businessId);
  }

  /**
   * Adds a staff-created walk-in token. Walk-ins bypass the geo-fence; when a phone is supplied the
   * one-active-token rule still applies.
   *
   * @param queueId the queue.
   * @param businessId the authenticated owner.
   * @param request the optional name and phone.
   * @return the new WAITING token.
   */
  @Transactional
  public com.queup.api.model.QueueToken addWalkIn(
      UUID queueId, UUID businessId, WalkInRequest request) {
    requireOwnedQueue(queueId, businessId);
    String phone = request.getPhone();
    if (phone == null || phone.isBlank()) {
      phone = null;
    }
    return tokenService.issueToken(
        queueId, phone, request.getDisplayName(), TokenSource.WALK_IN);
  }

  /** Verifies a queue exists for a customer stream subscription. */
  @Transactional(readOnly = true)
  public void requireExistingQueue(UUID queueId) {
    if (!queueRepository.existsById(queueId)) {
      throw new NotFoundException("Queue not found.");
    }
  }

  /** Verifies a queue exists and belongs to the business. */
  @Transactional(readOnly = true)
  public void requireOwnedQueueExists(UUID queueId, UUID businessId) {
    requireOwnedQueue(queueId, businessId);
  }

  private Queue requireOwnedQueue(UUID queueId, UUID businessId) {
    Queue queue =
        queueRepository
            .findById(queueId)
            .orElseThrow(() -> new NotFoundException("Queue not found."));
    if (!queue.getBusiness().getId().equals(businessId)) {
      throw new NotFoundException("Queue not found.");
    }
    return queue;
  }

  private void requirePrefixAvailable(UUID businessId, String prefix) {
    if (queueRepository.existsByBusinessIdAndPrefix(businessId, prefix)) {
      throw new BadRequestException(
          "A queue with prefix '" + prefix + "' already exists for this business.");
    }
  }

  private static void enforceGeofence(Business business, JoinQueueRequest request) {
    if (!business.isGeofenceEnabled()) {
      return;
    }
    Integer radiusM = business.getGeofenceRadiusM();
    if (radiusM == null || business.getLatitude() == null || business.getLongitude() == null) {
      // Fence cannot be evaluated without its configuration; joining stays available.
      return;
    }
    if (request.getLatitude() == null || request.getLongitude() == null) {
      throw new BadRequestException(
          "Your location is required to join this queue.");
    }
    double distanceM =
        GeoDistance.distanceMeters(
            request.getLatitude(),
            request.getLongitude(),
            business.getLatitude(),
            business.getLongitude());
    if (distanceM > radiusM) {
      throw new GeofenceOutOfRangeException(radiusM, distanceM);
    }
  }
}
