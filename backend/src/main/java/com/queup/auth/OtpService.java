package com.queup.auth;

import com.queup.auth.entity.CustomerProfile;
import com.queup.auth.entity.OtpVerification;
import com.queup.auth.repository.CustomerProfileRepository;
import com.queup.auth.repository.OtpVerificationRepository;
import com.queup.common.error.BadRequestException;
import com.queup.common.error.InvalidOtpException;
import com.queup.common.error.NotFoundException;
import com.queup.common.error.OtpLockedException;
import com.queup.common.error.RateLimitException;
import com.queup.config.security.JwtService;
import com.queup.config.security.SessionCookieService;
import com.queup.notification.NotificationDispatcher;
import com.queup.notification.NotificationOutbound;
import com.queup.notification.NotificationType;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Customer OTP login flow: requests dispatch a 6-digit code, verification validates it and
 * establishes the 30-day session cookie and bearer JWT.
 *
 * <p>Per-phone rate limits read the {@code otp_verification} table (recent rows inside the window);
 * per-IP limits go through {@link OtpIpRateLimiter}. Each request inserts a fresh row, so the
 * newest row is the only active code while older unexpired rows still count toward the phone
 * budget.
 */
@Service
public class OtpService {

  /** Lifetime of a generated code. */
  public static final Duration OTP_TTL = Duration.ofMinutes(5);

  /** Maximum wrong codes before a verification locks. */
  public static final int MAX_ATTEMPTS = 5;

  /** Maximum OTP requests per phone inside {@link #RATE_LIMIT_WINDOW}. */
  public static final int MAX_REQUESTS_PER_PHONE = 3;

  /** Sliding window over which the phone request budget applies. */
  public static final Duration RATE_LIMIT_WINDOW = Duration.ofMinutes(10);

  /** Maximum length of a customer display name. */
  public static final int MAX_DISPLAY_NAME_LENGTH = 35;

  private static final Pattern VALID_DISPLAY_NAME = Pattern.compile("^[A-Za-z0-9 ]+$");
  private static final Pattern DIGITS_AND_SPACES_ONLY = Pattern.compile("^[0-9 ]+$");

  /** Profiles allowed to use the fixed {@code queup.otp.dev-code} test/demo code. */
  private static final Set<String> DEV_CODE_PROFILES = Set.of("dev", "e2e");

  /** A fixed test/demo code must be exactly six digits, like generated codes. */
  private static final Pattern VALID_DEV_CODE = Pattern.compile("^\\d{6}$");

  private static final Logger log = LoggerFactory.getLogger(OtpService.class);

  private static final SecureRandom RANDOM = new SecureRandom();

  private final OtpVerificationRepository otpVerificationRepository;
  private final CustomerProfileRepository customerProfileRepository;
  private final PasswordEncoder passwordEncoder;
  private final NotificationDispatcher notificationDispatcher;
  private final JwtService jwtService;
  private final SessionCookieService sessionCookieService;
  private final OtpIpRateLimiter ipRateLimiter;
  private final String devCode;
  private final String activeProfiles;
  private final boolean allowDevCodeInProd;

  /**
   * Creates the OTP service.
   *
   * @param otpVerificationRepository OTP row access.
   * @param customerProfileRepository verified-customer access.
   * @param passwordEncoder BCrypt encoder used to hash codes and codes only; never plaintext.
   * @param notificationDispatcher outbound alert routing.
   * @param jwtService customer token issuer.
   * @param sessionCookieService login cookie builder.
   * @param ipRateLimiter per-address OTP budget.
   * @param devCode a fixed code sent instead of a random one when set (a test/demo knob; blank
   *     and {@code null} keep the random 6-digit generator). Honored only while a non-default
   *     profile ({@code dev} or {@code e2e}) is active or a production {@code prod} deployment
   *     explicitly opts in via {@code allowDevCodeInProd}, so it can never silently become a
   *     production backdoor.
   * @param activeProfiles comma-separated {@code spring.profiles.active} list used to gate the
   *     fixed code above.
   * @param allowDevCodeInProd explicit opt-in ({@code queup.otp.allow-dev-code-in-prod}, default
   *     {@code false}) that lets the fixed code be honored even without a {@code dev}/{@code e2e}
   *     profile, for the temporary pre-SMS-provider live phase.
   */
  public OtpService(
      OtpVerificationRepository otpVerificationRepository,
      CustomerProfileRepository customerProfileRepository,
      PasswordEncoder passwordEncoder,
      NotificationDispatcher notificationDispatcher,
      JwtService jwtService,
      SessionCookieService sessionCookieService,
      OtpIpRateLimiter ipRateLimiter,
      @Value("${queup.otp.dev-code:}") String devCode,
      @Value("${spring.profiles.active:}") String activeProfiles,
      @Value("${queup.otp.allow-dev-code-in-prod:false}") boolean allowDevCodeInProd) {
    this.otpVerificationRepository = otpVerificationRepository;
    this.customerProfileRepository = customerProfileRepository;
    this.passwordEncoder = passwordEncoder;
    this.notificationDispatcher = notificationDispatcher;
    this.jwtService = jwtService;
    this.sessionCookieService = sessionCookieService;
    this.ipRateLimiter = ipRateLimiter;
    this.devCode = devCode;
    this.activeProfiles = activeProfiles;
    this.allowDevCodeInProd = allowDevCodeInProd;
    if (allowDevCodeInProd && devCode != null && !devCode.isBlank()) {
      log.warn(
          "FIXED OTP OVERRIDE ACTIVE (profiles={}): queup.otp.allow-dev-code-in-prod is set with "
              + "a fixed dev code. Temporary pre-SMS-provider phase only; remove "
              + "QUEUP_OTP_ALLOW_DEV_CODE_IN_PROD and QUEUP_OTP_DEV_CODE once live SMS delivery "
              + "is wired up.",
          activeProfiles);
    }
  }

  /**
   * Generates, persists (hashed), and dispatches a fresh 6-digit OTP for {@code phone}.
   *
   * @param phone the E.164 phone number requesting a code.
   * @param clientIp the remote address of the caller, used for the per-IP budget.
   * @throws RateLimitException when the phone or the IP exhausted its budget.
   */
  @Transactional
  public void requestOtp(String phone, String clientIp) {
    enforcePhoneRateLimit(phone);
    ipRateLimiter.check(clientIp);
    String code = usesDevCode() ? devCode : generateCode();
    OtpVerification verification = new OtpVerification();
    verification.setPhone(phone);
    verification.setOtpHash(passwordEncoder.encode(code));
    verification.setExpiresAt(OffsetDateTime.now().plus(OTP_TTL));
    verification.setAttempts(0);
    otpVerificationRepository.save(verification);
    notificationDispatcher.send(
        new NotificationOutbound(
            phone, NotificationType.OTP, Map.of("code", code, "phone", phone)));
  }

  /**
   * Validates the latest OTP for {@code phone} and, on success, upserts the customer profile and
   * issues the session evidence.
   *
   * <p>The {@code noRollbackFor} choice is deliberate: a wrong code persists its attempt increment
   * even though the method finishes by throwing, so the five-attempt lock stays effective across
   * requests. The only write on the failure paths is that increment; success commits atomically.
   *
   * @param phone the verified E.164 phone number.
   * @param code the 6-digit code submitted by the customer.
   * @param displayName optional display name to save on login.
   * @return the issued access token, session cookie, and the saved customer profile.
   * @throws InvalidOtpException when no code exists, the code expired, or the code is wrong.
   * @throws OtpLockedException when wrong attempts reached {@link #MAX_ATTEMPTS}.
   */
  @Transactional(noRollbackFor = {InvalidOtpException.class, OtpLockedException.class})
  public OtpVerificationResult verifyOtp(String phone, String code, String displayName) {
    String validatedName =
        displayName == null || displayName.isBlank()
            ? null
            : validateRequiredDisplayName(displayName);
    verifyCode(phone, code);
    CustomerProfile customer = upsertCustomer(phone, validatedName);
    return issueCustomerSession(customer);
  }

  /**
   * Updates the authenticated customer's display name and re-issues their session JWT/cookie so
   * subsequent joins reflect the updated name.
   *
   * @param customerId the authenticated customer id.
   * @param displayName the mandatory new display name (1-35 letters/numbers/spaces, not digits).
   * @return the refreshed access token, session cookie, and saved customer profile.
   * @throws BadRequestException when {@code displayName} violates the name rules.
   * @throws NotFoundException when the customer profile no longer exists.
   */
  @Transactional
  public OtpVerificationResult updateDisplayName(UUID customerId, String displayName) {
    String validated = validateRequiredDisplayName(displayName);
    CustomerProfile customer =
        customerProfileRepository
            .findById(customerId)
            .orElseThrow(() -> new NotFoundException("Customer profile not found."));
    customer.setDisplayName(validated);
    CustomerProfile saved = customerProfileRepository.save(customer);
    return issueCustomerSession(saved);
  }

  private static String validateRequiredDisplayName(String displayName) {
    String trimmed = displayName == null ? "" : displayName.trim();
    if (trimmed.isEmpty()) {
      throw new BadRequestException("Please enter your name.");
    }
    if (trimmed.length() > MAX_DISPLAY_NAME_LENGTH) {
      throw new BadRequestException("Name cannot be longer than 35 characters.");
    }
    if (!VALID_DISPLAY_NAME.matcher(trimmed).matches()) {
      throw new BadRequestException("Name can only contain letters, numbers, and spaces.");
    }
    if (DIGITS_AND_SPACES_ONLY.matcher(trimmed).matches()) {
      throw new BadRequestException("Name cannot contain only numbers.");
    }
    return trimmed;
  }

  private OtpVerificationResult issueCustomerSession(CustomerProfile customer) {
    String accessToken =
        jwtService.issueCustomerToken(
            customer.getId(), customer.getPhone(), customer.getDisplayName());
    ResponseCookie sessionCookie = sessionCookieService.create(accessToken);
    return new OtpVerificationResult(accessToken, sessionCookie, customer);
  }

  /**
   * Validates and consumes the latest OTP for {@code phone} without side effects on customer or
   * business profiles.
   *
   * <p>The {@code noRollbackFor} choice is deliberate: a wrong code persists its attempt increment
   * even though the method finishes by throwing, so the five-attempt lock stays effective across
   * requests.
   *
   * @param phone the E.164 phone number being verified.
   * @param code the 6-digit code submitted by the caller.
   * @throws InvalidOtpException when no code exists, the code expired, or the code is wrong.
   * @throws OtpLockedException when wrong attempts reached {@link #MAX_ATTEMPTS}.
   */
  @Transactional(noRollbackFor = {InvalidOtpException.class, OtpLockedException.class})
  public void verifyCode(String phone, String code) {
    OtpVerification otp =
        otpVerificationRepository
            .findTopByPhoneOrderByCreatedAtDesc(phone)
            .orElseThrow(() -> new InvalidOtpException("No OTP was requested for this phone."));
    if (otp.getVerifiedAt() != null) {
      throw new InvalidOtpException("This OTP has already been used.");
    }
    if (otp.getExpiresAt().isBefore(OffsetDateTime.now())) {
      throw new InvalidOtpException("The OTP has expired; request a new code.");
    }
    // The lock is checked before the hash comparison: once five attempts are spent, even the
    // correct code must not authenticate. The row was loaded FOR UPDATE, so concurrent verifiers
    // serialize and cannot both act on the same attempt count.
    if (otp.getAttempts() >= MAX_ATTEMPTS) {
      throw new OtpLockedException("Too many incorrect attempts; request a new OTP.");
    }
    if (!passwordEncoder.matches(code, otp.getOtpHash())) {
      int attempts = otp.getAttempts() + 1;
      otp.setAttempts(attempts);
      otpVerificationRepository.save(otp);
      if (attempts >= MAX_ATTEMPTS) {
        throw new OtpLockedException("Too many incorrect attempts; request a new OTP.");
      }
      throw new InvalidOtpException("The OTP code is incorrect.");
    }
    otp.setVerifiedAt(OffsetDateTime.now());
    otpVerificationRepository.save(otp);
  }

  /**
   * Whether the fixed {@code queup.otp.dev-code} may be used for this run: a non-blank code that
   * is a valid 6-digit number, and either a {@code dev}/{@code e2e} profile is active or the
   * deployment explicitly opted in via {@code queup.otp.allow-dev-code-in-prod} (e.g. for the
   * temporary pre-SMS-provider {@code prod} phase).
   */
  private boolean usesDevCode() {
    if (devCode == null || devCode.isBlank()) {
      return false;
    }
    boolean devProfileActive =
        Arrays.stream(activeProfiles.split(","))
            .map(String::trim)
            .anyMatch(DEV_CODE_PROFILES::contains);
    if (!devProfileActive && !allowDevCodeInProd) {
      return false;
    }
    if (!VALID_DEV_CODE.matcher(devCode).matches()) {
      log.warn(
          "Ignoring configured OTP dev code: a fixed code must be exactly six digits, so the "
              + "random 6-digit generator is used instead.");
      return false;
    }
    return true;
  }

  private void enforcePhoneRateLimit(String phone) {
    long recent =
        otpVerificationRepository.countByPhoneAndCreatedAtAfter(
            phone, OffsetDateTime.now().minus(RATE_LIMIT_WINDOW));
    if (recent >= MAX_REQUESTS_PER_PHONE) {
      throw new RateLimitException(
          "Too many OTP requests for this phone; please try again later.");
    }
  }

  private CustomerProfile upsertCustomer(String phone, String displayName) {
    CustomerProfile customer =
        customerProfileRepository
            .findByPhone(phone)
            .orElseGet(CustomerProfile::new);
    customer.setPhone(phone);
    if (displayName != null && !displayName.isBlank()) {
      customer.setDisplayName(displayName);
    }
    customer.setLastLoginAt(OffsetDateTime.now());
    return customerProfileRepository.save(customer);
  }

  private static String generateCode() {
    return Integer.toString(100_000 + RANDOM.nextInt(900_000));
  }

  /**
   * Successful OTP verification evidence.
   *
   * @param accessToken the customer bearer JWT.
   * @param sessionCookie the HttpOnly login cookie carrying the token.
   * @param customer the upserted customer profile.
   */
  public record OtpVerificationResult(
      String accessToken, ResponseCookie sessionCookie, CustomerProfile customer) {}
}