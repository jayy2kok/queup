package com.queup.business.service;

import com.queup.api.model.BusinessDirectoryItem;
import com.queup.api.model.BusinessDirectoryPage;
import com.queup.api.model.BusinessPublic;
import com.queup.api.model.BusinessUpdateRequest;
import com.queup.api.model.QueueSummary;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.common.error.BadRequestException;
import com.queup.common.error.NotFoundException;
import com.queup.common.util.GeoDistance;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.TokenStatus;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.repository.QueueTokenRepository;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Business domain service: public directory search, public shop profiles, and owner
 * self-management.
 *
 * <p>Every read model built here is PII-safe unless it is the owner projection: public DTOs
 * never carry the owner email or password hash.
 */
@Service
public class BusinessService {

  private static final int DEFAULT_PAGE_SIZE = 20;
  private static final int MAX_PAGE_SIZE = 100;
  private static final double METERS_PER_KILOMETER = 1_000.0;

  private final BusinessRepository businessRepository;
  private final QueueRepository queueRepository;
  private final QueueTokenRepository queueTokenRepository;

  /**
   * Creates the business service.
   *
   * @param businessRepository business data access.
   * @param queueRepository queue data access.
   * @param queueTokenRepository queue token data access.
   */
  public BusinessService(
      BusinessRepository businessRepository,
      QueueRepository queueRepository,
      QueueTokenRepository queueTokenRepository) {
    this.businessRepository = businessRepository;
    this.queueRepository = queueRepository;
    this.queueTokenRepository = queueTokenRepository;
  }

  /**
   * Searches the public business directory.
   *
   * <p>Results are filtered in memory and paginated. When both {@code latitude} and
   * {@code longitude} are supplied, results are ordered by Haversine distance (nearest first,
   * businesses without coordinates last) and each item carries its {@code distanceKm}; otherwise
   * they are ordered by business name. When {@code radiusKm} is also supplied, businesses farther
   * away (or without coordinates) are excluded. Queue stats for the current page are loaded with
   * one batched queue query.
   *
   * @param query free-text match against the business name; blank or {@code null} matches all.
   * @param category exact, case-insensitive category match; blank or {@code null} matches all.
   * @param listedOnly when {@code true}, only directory-listed businesses are returned.
   * @param page zero-based page index; negative values are treated as page zero.
   * @param size page size clamped to {@code 1..100}; values below one fall back to the default.
   * @param latitude customer latitude for distance calculation; optional.
   * @param longitude customer longitude for distance calculation; optional.
   * @param radiusKm maximum distance in kilometres; optional.
   * @return the requested directory page.
   */
  @Transactional(readOnly = true)
  public BusinessDirectoryPage searchDirectory(
      String query,
      String category,
      boolean listedOnly,
      int page,
      int size,
      Double latitude,
      Double longitude,
      Double radiusKm) {
    validateRadiusFilter(latitude, longitude, radiusKm);
    int safePage = Math.max(page, 0);
    int safeSize = size < 1 ? DEFAULT_PAGE_SIZE : Math.min(size, MAX_PAGE_SIZE);

    List<Business> matches =
        businessRepository.findAll(Sort.by(Sort.Direction.ASC, "name")).stream()
            .filter(business -> !listedOnly || business.isDirectoryListed())
            .filter(business -> matchesCategory(business, category))
            .filter(business -> matchesQuery(business, query))
            .filter(business -> withinRadius(business, latitude, longitude, radiusKm))
            .toList();
    if (latitude != null && longitude != null) {
      matches = new ArrayList<>(matches);
      matches.sort(
          Comparator.comparing(
              (Business business) -> distanceKm(business, latitude, longitude),
              Comparator.nullsLast(Comparator.naturalOrder())));
    }

    int fromIndex = (int) Math.min((long) safePage * safeSize, matches.size());
    int toIndex = Math.min(fromIndex + safeSize, matches.size());
    List<Business> pageBusinesses = matches.subList(fromIndex, toIndex);

    Map<UUID, List<Queue>> queuesByBusiness = loadQueuesByBusiness(pageBusinesses);
    List<BusinessDirectoryItem> items = new ArrayList<>(pageBusinesses.size());
    for (Business business : pageBusinesses) {
      List<Queue> queues = queuesByBusiness.getOrDefault(business.getId(), List.of());
      items.add(toDirectoryItem(business, queues, latitude, longitude));
    }

    return new BusinessDirectoryPage().items(items).page(safePage).total(matches.size());
  }

  /**
   * Returns the PII-safe public shop profile for a business slug.
   *
   * <p>Directory listing only controls search visibility; QR codes and direct shareable links
   * must keep working for unlisted shops (FR-1.2).
   *
   * @param slug the unique business slug.
   * @return the public profile with live queue summaries.
   * @throws NotFoundException when no business owns the slug.
   */
  @Transactional(readOnly = true)
  public BusinessPublic getPublicBySlug(String slug) {
    Business business =
        businessRepository
            .findBySlug(slug)
            .orElseThrow(() -> new NotFoundException("Business not found."));
    return BusinessMapper.toPublic(business, queueSummaries(business.getId()));
  }

  /**
   * Returns the authenticated owner's business including its queues.
   *
   * @param businessId the authenticated business id.
   * @param ownerPhone the authenticated owner phone.
   * @return the owner business DTO with queues ordered by creation time.
   * @throws NotFoundException when the business does not belong to the owner.
   */
  @Transactional(readOnly = true)
  public com.queup.api.model.Business getMyBusiness(UUID businessId, String ownerPhone) {
    Business business = requireOwnedBusiness(businessId, ownerPhone);
    return BusinessMapper.toOwnerDto(
        business, queueRepository.findByBusinessIdOrderByCreatedAtAsc(business.getId()));
  }

  /**
   * Applies the non-null fields of the update request to the owner's business.
   *
   * <p>Enabling the geo-fence requires a complete location (latitude, longitude, and radius);
   * the request is rejected before any entity is mutated otherwise.
   *
   * @param businessId the authenticated business id.
   * @param ownerPhone the authenticated owner phone.
   * @param request the partial profile update.
   * @return the updated owner business DTO.
   * @throws NotFoundException when the business does not belong to the owner.
   * @throws BadRequestException when the geo-fence would be enabled without a full location.
   */
  @Transactional
  public com.queup.api.model.Business updateMyBusiness(
      UUID businessId, String ownerPhone, BusinessUpdateRequest request) {
    Business business = requireOwnedBusiness(businessId, ownerPhone);
    validateGeofence(business, request);
    applyUpdates(business, request);
    businessRepository.save(business);
    return BusinessMapper.toOwnerDto(
        business, queueRepository.findByBusinessIdOrderByCreatedAtAsc(business.getId()));
  }

  private Business requireOwnedBusiness(UUID businessId, String ownerPhone) {
    if (ownerPhone != null && !ownerPhone.isBlank()) {
      return businessRepository
          .findByIdAndOwnerPhone(businessId, ownerPhone)
          .orElseThrow(() -> new NotFoundException("Business not found."));
    }
    return businessRepository
        .findById(businessId)
        .orElseThrow(() -> new NotFoundException("Business not found."));
  }

  private static void validateGeofence(Business business, BusinessUpdateRequest request) {
    boolean geofenceEnabled =
        request.getGeofenceEnabled() != null
            ? request.getGeofenceEnabled()
            : business.isGeofenceEnabled();
    if (!geofenceEnabled) {
      return;
    }
    Double latitude =
        request.getLatitude() != null ? request.getLatitude() : business.getLatitude();
    Double longitude =
        request.getLongitude() != null ? request.getLongitude() : business.getLongitude();
    Integer radiusM =
        request.getGeofenceRadiusM() != null
            ? request.getGeofenceRadiusM()
            : business.getGeofenceRadiusM();
    if (latitude == null || longitude == null) {
      throw new BadRequestException(
          "geofenceEnabled requires latitude, longitude and geofenceRadiusM.");
    }
    if (radiusM == null || radiusM <= 0) {
      throw new BadRequestException("geofenceRadiusM must be greater than zero.");
    }
  }

  private static void validateRadiusFilter(
      Double latitude, Double longitude, Double radiusKm) {
    if (radiusKm != null && (latitude == null || longitude == null)) {
      throw new BadRequestException("radiusKm requires both latitude and longitude.");
    }
    if (radiusKm != null && radiusKm < 0) {
      throw new BadRequestException("radiusKm must be zero or greater.");
    }
  }

  private static void applyUpdates(Business business, BusinessUpdateRequest request) {
    if (request.getName() != null) {
      business.setName(request.getName());
    }
    if (request.getCategory() != null) {
      business.setCategory(request.getCategory());
    }
    if (request.getAddress() != null) {
      business.setAddress(request.getAddress());
    }
    if (request.getLatitude() != null) {
      business.setLatitude(request.getLatitude());
    }
    if (request.getLongitude() != null) {
      business.setLongitude(request.getLongitude());
    }
    if (request.getGeofenceEnabled() != null) {
      business.setGeofenceEnabled(request.getGeofenceEnabled());
    }
    if (request.getGeofenceRadiusM() != null) {
      business.setGeofenceRadiusM(request.getGeofenceRadiusM());
    }
    if (request.getDirectoryListed() != null) {
      business.setDirectoryListed(request.getDirectoryListed());
    }
  }

  private List<QueueSummary> queueSummaries(UUID businessId) {
    return queueRepository.findByBusinessIdOrderByCreatedAtAsc(businessId).stream()
        .map(this::toQueueSummary)
        .toList();
  }

  private QueueSummary toQueueSummary(Queue queue) {
    long peopleWaiting =
        queueTokenRepository.countByQueueIdAndStatus(queue.getId(), TokenStatus.WAITING);
    return BusinessMapper.toQueueSummary(queue, peopleWaiting);
  }

  private Map<UUID, List<Queue>> loadQueuesByBusiness(List<Business> businesses) {
    if (businesses.isEmpty()) {
      return Map.of();
    }
    List<UUID> businessIds = businesses.stream().map(Business::getId).toList();
    return queueRepository.findByBusinessIdIn(businessIds).stream()
        .collect(Collectors.groupingBy(queue -> queue.getBusiness().getId()));
  }

  private BusinessDirectoryItem toDirectoryItem(
      Business business, List<Queue> queues, Double latitude, Double longitude) {
    List<Queue> openQueues = queues.stream().filter(Queue::isOpen).toList();
    Map<UUID, Long> waitingByQueue = new HashMap<>();
    for (Queue queue : openQueues) {
      waitingByQueue.put(
          queue.getId(),
          queueTokenRepository.countByQueueIdAndStatus(queue.getId(), TokenStatus.WAITING));
    }
    int liveWaiting = waitingByQueue.values().stream().mapToInt(Long::intValue).sum();
    int estimatedWaitSec =
        openQueues.stream()
            .mapToInt(
                queue -> (int) (waitingByQueue.get(queue.getId()) * queue.getAvgServiceSec()))
            .min()
            .orElse(0);

    return new BusinessDirectoryItem()
        .businessId(business.getId())
        .name(business.getName())
        .category(business.getCategory())
        .slug(business.getSlug())
        .address(business.getAddress())
        .distanceKm(distanceKm(business, latitude, longitude))
        .geoFenced(business.isGeofenceEnabled())
        .queuesOpen(openQueues.size())
        .estimatedWaitSec(estimatedWaitSec)
        .liveWaiting(liveWaiting);
  }

  private static boolean matchesQuery(Business business, String query) {
    if (query == null || query.isBlank()) {
      return true;
    }
    String needle = query.trim().toLowerCase(Locale.ROOT);
    return business.getName().toLowerCase(Locale.ROOT).contains(needle);
  }

  private static boolean matchesCategory(Business business, String category) {
    return category == null
        || category.isBlank()
        || category.trim().equalsIgnoreCase(business.getCategory());
  }

  private static boolean withinRadius(
      Business business, Double latitude, Double longitude, Double radiusKm) {
    if (radiusKm == null || latitude == null || longitude == null) {
      return true;
    }
    Double distance = distanceKm(business, latitude, longitude);
    return distance != null && distance <= radiusKm;
  }

  private static Double distanceKm(Business business, Double latitude, Double longitude) {
    if (latitude == null
        || longitude == null
        || business.getLatitude() == null
        || business.getLongitude() == null) {
      return null;
    }
    return GeoDistance.distanceMeters(
            latitude, longitude, business.getLatitude(), business.getLongitude())
        / METERS_PER_KILOMETER;
  }
}
