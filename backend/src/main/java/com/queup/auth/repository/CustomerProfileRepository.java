package com.queup.auth.repository;

import com.queup.auth.entity.CustomerProfile;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

/** Data access for {@link CustomerProfile}. */
public interface CustomerProfileRepository extends JpaRepository<CustomerProfile, UUID> {

  /** Finds the customer profile registered for a phone number. */
  Optional<CustomerProfile> findByPhone(String phone);
}