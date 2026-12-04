package com.queup.auth;

import com.queup.api.model.Business;
import com.queup.api.model.Queue;
import java.util.List;

/**
 * Static mappers between the auth entities and the OpenAPI-generated DTOs.
 *
 * <p>Methods are package-private because only the auth controller and services need them; the
 * business module keeps its own projections for the public directory and owner self-service.
 */
final class AuthMappers {

  private AuthMappers() {}

  /**
   * Builds the generated customer profile DTO from the entity.
   *
   * @param customer the persisted customer entity.
   * @return the contract-conformant DTO.
   */
  static com.queup.api.model.CustomerProfile customerProfile(
      com.queup.auth.entity.CustomerProfile customer) {
    return new com.queup.api.model.CustomerProfile()
        .id(customer.getId())
        .phone(customer.getPhone())
        .displayName(customer.getDisplayName())
        .lastLoginAt(customer.getLastLoginAt())
        .createdAt(customer.getCreatedAt())
        .updatedAt(customer.getUpdatedAt());
  }

  /**
   * Builds the generated owner business DTO including its queues.
   *
   * @param business the owned business entity.
   * @param queues the business's queues ordered by creation time.
   * @return the generated owner DTO.
   */
  static Business business(com.queup.business.entity.Business business, List<com.queup.queue.entity.Queue> queues) {
    return new Business()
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
        .queues(queues.stream().map(AuthMappers::queue).toList());
  }

  private static Queue queue(com.queup.queue.entity.Queue queue) {
    return new Queue()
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