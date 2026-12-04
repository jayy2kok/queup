package com.queup.business.repository;

import com.queup.business.entity.Business;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

/** Data access for {@link Business}. */
public interface BusinessRepository extends JpaRepository<Business, UUID> {

  Optional<Business> findBySlug(String slug);

  Optional<Business> findByOwnerEmail(String ownerEmail);

  boolean existsBySlug(String slug);

  boolean existsByOwnerEmail(String ownerEmail);

  /** Public directory base feed: listed businesses, alphabetical. */
  List<Business> findByDirectoryListedTrueOrderByNameAsc();

  Optional<Business> findByIdAndOwnerEmail(UUID id, String ownerEmail);
}