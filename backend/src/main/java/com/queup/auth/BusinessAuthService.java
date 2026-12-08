package com.queup.auth;

import com.queup.api.model.BusinessOtpVerifyRequest;
import com.queup.api.model.BusinessRegisterRequest;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.common.error.BadRequestException;
import com.queup.common.error.InvalidOtpException;
import com.queup.common.error.NotFoundException;
import com.queup.common.error.OtpLockedException;
import com.queup.common.util.Slugger;
import com.queup.config.security.JwtService;
import java.util.Locale;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Business owner authentication: passwordless phone-OTP registration and login.
 *
 * <p>Registration validates uniqueness and geo-fence fields before consuming the OTP so an invalid
 * slug or duplicate phone never burns a verification code. Both registration and OTP login keep
 * failed OTP attempt counts persisted across thrown {@link InvalidOtpException} /
 * {@link OtpLockedException}.
 */
@Service
public class BusinessAuthService {

  private final BusinessRepository businessRepository;
  private final OtpService otpService;
  private final JwtService jwtService;

  /**
   * Creates the business authentication service.
   *
   * @param businessRepository business account data access.
   * @param otpService phone OTP verification service.
   * @param jwtService business token issuer.
   */
  public BusinessAuthService(
      BusinessRepository businessRepository,
      OtpService otpService,
      JwtService jwtService) {
    this.businessRepository = businessRepository;
    this.otpService = otpService;
    this.jwtService = jwtService;
  }

  /**
   * Registers a new business owner account after verifying their phone OTP.
   *
   * @param request the validated registration payload.
   * @return the issued access token and the created business.
   * @throws BadRequestException when the normalized slug, phone, or email is already taken.
   * @throws InvalidOtpException when no valid OTP matches the phone and code.
   * @throws OtpLockedException when wrong attempts reached the lock limit.
   */
  @Transactional(noRollbackFor = {InvalidOtpException.class, OtpLockedException.class})
  public BusinessAccountResult register(BusinessRegisterRequest request) {
    String slug = Slugger.normalize(request.getSlug());
    String ownerPhone = request.getOwnerPhone().trim();
    String ownerEmail = normalizeEmail(request.getOwnerEmail());
    if (businessRepository.existsBySlug(slug)) {
      throw new BadRequestException("The business slug is already taken.");
    }
    if (businessRepository.existsByOwnerPhone(ownerPhone)) {
      throw new BadRequestException("An account with this phone number already exists.");
    }
    if (ownerEmail != null && businessRepository.existsByOwnerEmail(ownerEmail)) {
      throw new BadRequestException("An account with this email already exists.");
    }
    boolean geofenceEnabled = Boolean.TRUE.equals(request.getGeofenceEnabled());
    if (geofenceEnabled
        && (request.getLatitude() == null
            || request.getLongitude() == null
            || request.getGeofenceRadiusM() == null
            || request.getGeofenceRadiusM() <= 0)) {
      throw new BadRequestException(
          "geofenceEnabled requires latitude, longitude and a positive geofenceRadiusM.");
    }
    otpService.verifyCode(ownerPhone, request.getCode());
    Business business = new Business();
    business.setOwnerPhone(ownerPhone);
    business.setOwnerEmail(ownerEmail);
    business.setName(request.getName());
    business.setCategory(request.getCategory());
    business.setSlug(slug);
    business.setAddress(request.getAddress());
    business.setLatitude(request.getLatitude());
    business.setLongitude(request.getLongitude());
    business.setGeofenceEnabled(geofenceEnabled);
    business.setGeofenceRadiusM(request.getGeofenceRadiusM());
    business.setDirectoryListed(
        request.getDirectoryListed() == null || request.getDirectoryListed());
    Business saved;
    try {
      saved = businessRepository.save(business);
    } catch (DataIntegrityViolationException duplicateConstraint) {
      // The existsBy* pre-checks handle the common case; a concurrent request that slips through
      // hits the UNIQUE constraints here and must still surface as the contract's 400.
      throw new BadRequestException("The business slug, phone, or email is already taken.");
    }
    String accessToken =
        jwtService.issueBusinessToken(saved.getId(), saved.getOwnerPhone(), saved.getOwnerEmail());
    return new BusinessAccountResult(accessToken, saved);
  }

  /**
   * Authenticates an existing business owner via phone OTP.
   *
   * @param request the phone and 6-digit OTP payload.
   * @return the issued access token and the authenticated business.
   * @throws InvalidOtpException when no valid OTP matches the phone and code.
   * @throws OtpLockedException when wrong attempts reached the lock limit.
   * @throws NotFoundException when no business account is registered for the verified phone.
   */
  @Transactional(noRollbackFor = {InvalidOtpException.class, OtpLockedException.class})
  public BusinessAccountResult verifyOtp(BusinessOtpVerifyRequest request) {
    String phone = request.getPhone().trim();
    otpService.verifyCode(phone, request.getCode());
    Business business =
        businessRepository
            .findByOwnerPhone(phone)
            .orElseThrow(
                () -> new NotFoundException("No business account found for this phone number."));
    String accessToken =
        jwtService.issueBusinessToken(
            business.getId(), business.getOwnerPhone(), business.getOwnerEmail());
    return new BusinessAccountResult(accessToken, business);
  }

  private static String normalizeEmail(String email) {
    if (email == null || email.isBlank()) {
      return null;
    }
    return email.trim().toLowerCase(Locale.ROOT);
  }

  /**
   * Successful business authentication evidence.
   *
   * @param accessToken the business bearer JWT.
   * @param business the registered or logged-in business entity.
   */
  public record BusinessAccountResult(String accessToken, Business business) {}
}