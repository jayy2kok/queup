package com.queup.business.repository;

import com.queup.business.entity.Business;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

/** Data access for {@link Business}. */
public interface BusinessRepository extends JpaRepository<Business, UUID> {

  /** Finds a business by its public URL slug. */
  Optional<Business> findBySlug(String slug);

  /** Finds a business by its owner's phone number. */
  Optional<Business> findByOwnerPhone(String ownerPhone);

  /** Finds a business by its owner's login email. */
  Optional<Business> findByOwnerEmail(String ownerEmail);

  /** Reports whether a business already uses the given slug. */
  boolean existsBySlug(String slug);

  /** Reports whether a business already uses the given owner phone. */
  boolean existsByOwnerPhone(String ownerPhone);

  /** Reports whether a business already uses the given owner email. */
  boolean existsByOwnerEmail(String ownerEmail);

  /** Public directory base feed: listed businesses, alphabetical. */
  List<Business> findByDirectoryListedTrueOrderByNameAsc();

  /** Finds one of the owner's businesses, scoped by id and owner phone. */
  Optional<Business> findByIdAndOwnerPhone(UUID id, String ownerPhone);
}