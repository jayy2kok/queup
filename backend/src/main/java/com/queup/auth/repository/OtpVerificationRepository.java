package com.queup.auth.repository;

import com.queup.auth.entity.OtpVerification;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

/** Data access for {@link OtpVerification}. */
public interface OtpVerificationRepository extends JpaRepository<OtpVerification, UUID> {

  Optional<OtpVerification> findTopByPhoneOrderByCreatedAtDesc(String phone);

  long countByPhoneAndCreatedAtAfter(String phone, OffsetDateTime after);
}