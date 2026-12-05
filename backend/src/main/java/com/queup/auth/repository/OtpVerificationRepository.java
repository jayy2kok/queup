package com.queup.auth.repository;

import com.queup.auth.entity.OtpVerification;
import jakarta.persistence.LockModeType;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

/** Data access for {@link OtpVerification}. */
public interface OtpVerificationRepository extends JpaRepository<OtpVerification, UUID> {

  /**
   * The newest OTP row for a phone, locked until commit so concurrent verifications cannot both
   * read the same attempt count and bypass the five-attempt lock.
   */
  @Lock(LockModeType.PESSIMISTIC_WRITE)
  Optional<OtpVerification> findTopByPhoneOrderByCreatedAtDesc(String phone);

  /** Counts OTP requests for a phone created after the given instant. */
  long countByPhoneAndCreatedAtAfter(String phone, OffsetDateTime after);
}