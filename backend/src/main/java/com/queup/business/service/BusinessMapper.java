package com.queup.business.service;

import com.queup.api.model.BusinessPublic;
import com.queup.api.model.QueueSummary;
import com.queup.business.entity.Business;
import com.queup.queue.entity.Queue;
import java.util.List;

/**
 * Maps business entities to the OpenAPI-generated DTOs.
 *
 * <p>Public projections deliberately omit owner identity fields; only the owner projection
 * emits {@code ownerEmail} for authenticated self-service responses.
 */
public final class BusinessMapper {

  private BusinessMapper() {}

  /**
   * Builds the owner-only business response including its queues.
   *
   * @param business the owned business entity.
   * @param queues the business's queues ordered by creation time.
   * @return the generated owner DTO.
   */
  static com.queup.api.model.Business toOwnerDto(Business business, List<Queue> queues) {
    return new com.queup.api.model.Business()
        .id(business.getId())
        .ownerEmail(business.getOwnerEmail())
        .name(business.getName())
        .category(business.getCategory())
        .slug(business.getSlug())
        .address(business.getAddress())
        .latitude(business.getLatitude())
        .longitude(business.getLongitude())
        .geofenceEnabled(business.isGeofenceEnabled())
        .geofenceRadiusM(business.getGeofenceRadiusM())
        .directoryListed(business.isDirectoryListed())
        .createdAt(business.getCreatedAt())
        .updatedAt(business.getUpdatedAt())
        .queues(queues.stream().map(BusinessMapper::toQueueDto).toList());
  }

  /**
   * Builds the PII-safe public shop profile.
   *
   * @param business the listed business entity.
   * @param queues the business's public queue summaries.
   * @return the generated public DTO.
   */
  static BusinessPublic toPublic(Business business, List<QueueSummary> queues) {
    return new BusinessPublic()
        .businessId(business.getId())
        .name(business.getName())
        .category(business.getCategory())
        .slug(business.getSlug())
        .address(business.getAddress())
        .latitude(business.getLatitude())
        .longitude(business.getLongitude())
        .geofenceEnabled(business.isGeofenceEnabled())
        .geofenceRadiusM(business.getGeofenceRadiusM())
        .directoryListed(business.isDirectoryListed())
        .queues(queues);
  }

  static QueueSummary toQueueSummary(Queue queue, long peopleWaiting) {
    return new QueueSummary()
        .queueId(queue.getId())
        .name(queue.getName())
        .prefix(queue.getPrefix())
        .isOpen(queue.isOpen())
        .peopleWaiting((int) peopleWaiting)
        .estimatedWaitSec((int) peopleWaiting * queue.getAvgServiceSec())
        .notifyAheadCount(queue.getNotifyAheadCount())
        .avgServiceSec(queue.getAvgServiceSec());
  }

  static com.queup.api.model.Queue toQueueDto(Queue queue) {
    return new com.queup.api.model.Queue()
        .id(queue.getId())
        .businessId(queue.getBusiness().getId())
        .name(queue.getName())
        .prefix(queue.getPrefix())
        .isOpen(queue.isOpen())
        .avgServiceSec(queue.getAvgServiceSec())
        .notifyAheadCount(queue.getNotifyAheadCount())
        .createdAt(queue.getCreatedAt())
        .updatedAt(queue.getUpdatedAt());
  }
}
