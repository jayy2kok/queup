package com.queup.config.security;

import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.JWSVerifier;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jose.crypto.MACVerifier;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.queup.common.error.InvalidCredentialsException;
import java.nio.charset.StandardCharsets;
import java.text.ParseException;
import java.time.Duration;
import java.time.Instant;
import java.util.Date;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;

/**
 * Issues and verifies the HS256-signed session JWTs used across every authenticated endpoint.
 *
 * <p>Two principal types share one keystore: customer tokens (issued after OTP verification,
 * honored from the {@code queup_session} cookie or a bearer header) and business tokens (issued at
 * business register/login, bearer only). Claims carry the minimal identity the filter needs
 * ({@code type}, {@code phone}/{@code email}, {@code name}); the controllers re-read the profile
 * from the database when they need fresh state.
 */
@Service
public class JwtService {

  public static final String CUSTOMER_TYPE = "CUSTOMER";
  public static final String BUSINESS_TYPE = "BUSINESS";
  private static final String HMAC_ALGORITHM = "HmacSHA256";

  /** Minimum HS256 key length; shorter keys are rejected at construction, not at signing. */
  private static final int MIN_SECRET_BYTES = 32;

  /** Local-only defaults that must never be used when the {@code prod} profile is active. */
  private static final Set<String> DEV_DEFAULT_SECRETS = Set.of(
      "queup-dev-secret-0123456789abcdefghijklmnopqrstuv",
      "queup-local-dev-secret-0123456789abcdef",
      "dev-only-secret-change-me");

  private final SecretKey key;
  private final Duration customerTtl;
  private final Duration businessTtl;

  /**
   * Creates the JWT service without profile awareness.
   *
   * <p>Retained for direct construction in unit tests and non-Spring callers; the production
   * guard is only meaningful when the active profiles are known, so this path never treats the
   * secret as production.
   *
   * @param jwtSecret the shared HS256 signing secret (at least 32 bytes).
   * @param customerExpiryDays customer session lifetime in days.
   * @param businessExpiryHours business session lifetime in hours.
   */
  public JwtService(String jwtSecret, long customerExpiryDays, long businessExpiryHours) {
    this(jwtSecret, customerExpiryDays, businessExpiryHours, null);
  }

  /**
   * Creates the JWT service from the configured secret and session lifetimes.
   *
   * <p>Fails fast at startup when the secret is too short to sign HS256 safely, and — under the
   * {@code prod} profile — when it is blank or still one of the known local development
   * defaults. This turns a silent misconfiguration into an immediate boot failure.
   *
   * @param jwtSecret the shared HS256 signing secret (at least 32 bytes).
   * @param customerExpiryDays customer session lifetime in days.
   * @param businessExpiryHours business session lifetime in hours.
   * @param environment the active Spring environment, or {@code null} for direct construction.
   */
  @Autowired
  public JwtService(
      @Value("${queup.security.jwt-secret}") String jwtSecret,
      @Value("${queup.security.jwt-customer-expiry-days:30}") long customerExpiryDays,
      @Value("${queup.security.jwt-business-expiry-hours:24}") long businessExpiryHours,
      Environment environment) {
    validateSecret(jwtSecret, environment);
    String trimmedSecret = jwtSecret.trim();
    this.key =
        new SecretKeySpec(trimmedSecret.getBytes(StandardCharsets.UTF_8), HMAC_ALGORITHM);
    this.customerTtl = Duration.ofDays(customerExpiryDays);
    this.businessTtl = Duration.ofHours(businessExpiryHours);
  }

  private static void validateSecret(String jwtSecret, Environment environment) {
    boolean production = environment != null && environment.matchesProfiles("prod");
    // Trim first so a stray newline in an environment variable cannot smuggle a dev default in.
    String trimmed = jwtSecret == null ? "" : jwtSecret.trim();
    if (production && (trimmed.isEmpty() || DEV_DEFAULT_SECRETS.contains(trimmed))) {
      throw new IllegalStateException(
          "queup.security.jwt-secret must be set to a strong, non-default value in production.");
    }
    if (trimmed.isEmpty()
        || trimmed.getBytes(StandardCharsets.UTF_8).length < MIN_SECRET_BYTES) {
      throw new IllegalStateException(
          "queup.security.jwt-secret must be at least " + MIN_SECRET_BYTES + " bytes.");
    }
  }

  /** Issues a customer JWT with {@code customerTtl} lifetime. */
  public String issueCustomerToken(UUID customerId, String phone, String displayName) {
    Map<String, String> claims = Map.of(
        "phone", phone, "name", displayName == null ? "" : displayName);
    return issue(customerId, CUSTOMER_TYPE, customerTtl, claims);
  }

  /** Issues a business-owner JWT with {@code businessTtl} lifetime. */
  public String issueBusinessToken(UUID businessId, String ownerPhone, String ownerEmail) {
    Map<String, String> claims = new java.util.HashMap<>();
    if (ownerPhone != null && !ownerPhone.isBlank()) {
      claims.put("phone", ownerPhone);
    }
    if (ownerEmail != null && !ownerEmail.isBlank()) {
      claims.put("email", ownerEmail);
    }
    return issue(businessId, BUSINESS_TYPE, businessTtl, claims);
  }

  private String issue(UUID subject, String type, Duration ttl, Map<String, String> claims) {
    Instant now = Instant.now();
    JWTClaimsSet.Builder builder =
        new JWTClaimsSet.Builder()
            .subject(subject.toString())
            .claim("type", type)
            .issueTime(Date.from(now))
            .expirationTime(Date.from(now.plus(ttl)));
    claims.forEach(builder::claim);
    try {
      SignedJWT jwt =
          new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), builder.build());
      jwt.sign(new MACSigner(key));
      return jwt.serialize();
    } catch (JOSEException e) {
      throw new IllegalStateException("Unable to sign token", e);
    }
  }

  /**
   * Parses and verifies a token.
   *
   * @param token the raw JWT.
   * @return the decoded claims, or throws when the token is malformed, expired, or signed with a
   *     different key.
   * @throws InvalidCredentialsException always (callers never leak token details).
   */
  public DecodedToken parse(String token) {
    try {
      SignedJWT jwt = SignedJWT.parse(token);
      JWSVerifier verifier = new MACVerifier(key);
      if (!jwt.verify(verifier)) {
        throw new InvalidCredentialsException("Invalid or malformed token.");
      }
      JWTClaimsSet claims = jwt.getJWTClaimsSet();
      Date expiration = claims.getExpirationTime();
      if (expiration == null || expiration.toInstant().isBefore(Instant.now())) {
        throw new InvalidCredentialsException("Token has expired.");
      }
      String type = claims.getStringClaim("type");
      UUID subject = UUID.fromString(claims.getSubject());
      return new DecodedToken(
          subject,
          type,
          claims.getStringClaim("phone"),
          claims.getStringClaim("email"),
          claims.getStringClaim("name"));
    } catch (ParseException | JOSEException | IllegalArgumentException e) {
      throw new InvalidCredentialsException("Invalid or malformed token.");
    }
  }

  public Duration getCustomerTtl() {
    return customerTtl;
  }

  public Duration getBusinessTtl() {
    return businessTtl;
  }

  /**
   * Decoded, verified JWT claims.
   *
   * @param subjectId the principal id ({@code customer_profile.id} or {@code business.id}).
   * @param type one of {@link #CUSTOMER_TYPE} / {@link #BUSINESS_TYPE}.
   * @param phone verified phone number (customer or business owner).
   * @param email optional owner email, present only for business tokens.
   * @param displayName customer display name, present only for customer tokens.
   */
  public record DecodedToken(
      UUID subjectId, String type, String phone, String email, String displayName) {

    public boolean isCustomer() {
      return CUSTOMER_TYPE.equals(type);
    }

    public boolean isBusiness() {
      return BUSINESS_TYPE.equals(type);
    }
  }
}