package com.queup.auth.repository;

import com.queup.auth.entity.CustomerProfile;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

/** Data access for {@link CustomerProfile}. */
public interface CustomerProfileRepository extends JpaRepository<CustomerProfile, UUID> {

  Optional<CustomerProfile> findByPhone(String phone);
}