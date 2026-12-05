package com.queup.auth;

import com.queup.api.model.BusinessRegisterRequest;
import com.queup.api.model.LoginRequest;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.common.error.BadRequestException;
import com.queup.common.error.InvalidCredentialsException;
import com.queup.common.util.Slugger;
import com.queup.config.security.JwtService;
import java.util.Locale;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Business owner authentication: account registration and credential login.
 *
 * <p>Passwords are BCrypt-hashed only; login always throws the same
 * {@link InvalidCredentialsException} for an unknown email or a wrong password so the API never
 * discloses whether an email is registered. Registration rejects either a taken slug or a taken
 * email with a 400 so the contract's {@code /auth/business/register} responses stay 201/400.
 */
@Service
public class BusinessAuthService {

  private final BusinessRepository businessRepository;
  private final PasswordEncoder passwordEncoder;
  private final JwtService jwtService;

  /**
   * Creates the business authentication service.
   *
   * @param businessRepository business account data access.
   * @param passwordEncoder BCrypt encoder for owner passwords.
   * @param jwtService business token issuer.
   */
  public BusinessAuthService(
      BusinessRepository businessRepository,
      PasswordEncoder passwordEncoder,
      JwtService jwtService) {
    this.businessRepository = businessRepository;
    this.passwordEncoder = passwordEncoder;
    this.jwtService = jwtService;
  }

  /**
   * Registers a new business owner account.
   *
   * @param request the validated registration payload.
   * @return the issued access token and the created business.
   * @throws BadRequestException when the normalized slug or the owner email is already taken.
   */
  @Transactional
  public BusinessAccountResult register(BusinessRegisterRequest request) {
    String slug = Slugger.normalize(request.getSlug());
    String ownerEmail = normalizeEmail(request.getOwnerEmail());
    if (businessRepository.existsBySlug(slug)) {
      throw new BadRequestException("The business slug is already taken.");
    }
    if (businessRepository.existsByOwnerEmail(ownerEmail)) {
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
    Business business = new Business();
    business.setOwnerEmail(ownerEmail);
    business.setPasswordHash(passwordEncoder.encode(request.getPassword()));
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
    } catch (DataIntegrityViolationException duplicateSlugOrEmail) {
      // The existsBy* pre-checks handle the common case; a concurrent request that slips through
      // both hits the UNIQUE constraints here and must still surface as the contract's 400.
      throw new BadRequestException("The business slug or owner email is already taken.");
    }
    String accessToken = jwtService.issueBusinessToken(saved.getId(), saved.getOwnerEmail());
    return new BusinessAccountResult(accessToken, saved);
  }

  /**
   * Authenticates an owner by email and password.
   *
   * @param request the login credentials.
   * @return the issued access token and the authenticated business.
   * @throws InvalidCredentialsException when the email is unknown or the password is wrong.
   */
  @Transactional(readOnly = true)
  public BusinessAccountResult login(LoginRequest request) {
    Business business =
        businessRepository
            .findByOwnerEmail(normalizeEmail(request.getOwnerEmail()))
            .orElseThrow(() -> new InvalidCredentialsException("Invalid email or password."));
    if (!passwordEncoder.matches(request.getPassword(), business.getPasswordHash())) {
      throw new InvalidCredentialsException("Invalid email or password.");
    }
    String accessToken = jwtService.issueBusinessToken(business.getId(), business.getOwnerEmail());
    return new BusinessAccountResult(accessToken, business);
  }

  private static String normalizeEmail(String email) {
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