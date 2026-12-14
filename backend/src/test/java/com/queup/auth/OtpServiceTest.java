package com.queup.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.queup.auth.entity.CustomerProfile;
import com.queup.auth.entity.OtpVerification;
import com.queup.auth.repository.CustomerProfileRepository;
import com.queup.auth.repository.OtpVerificationRepository;
import com.queup.common.error.BadRequestException;
import com.queup.common.error.InvalidOtpException;
import com.queup.common.error.OtpLockedException;
import com.queup.common.error.RateLimitException;
import com.queup.config.security.JwtService;
import com.queup.config.security.SessionCookieService;
import com.queup.notification.NotificationDispatcher;
import com.queup.notification.NotificationOutbound;
import com.queup.notification.NotificationType;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.ResponseCookie;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

class OtpServiceTest {

  private static final String PHONE = "+919876543210";
  private static final String CODE = "123456";
  private static final String DEV_CODE = "000000";
  private static final String PROD_DEV_CODE = "222222";

  private final OtpVerificationRepository otpVerificationRepository =
      mock(OtpVerificationRepository.class);
  private final CustomerProfileRepository customerProfileRepository =
      mock(CustomerProfileRepository.class);
  private final PasswordEncoder passwordEncoder = new BCryptPasswordEncoder();
  private final NotificationDispatcher notificationDispatcher = mock(NotificationDispatcher.class);
  private final JwtService jwtService = mock(JwtService.class);
  private final SessionCookieService sessionCookieService = mock(SessionCookieService.class);
  private final OtpIpRateLimiter ipRateLimiter = mock(OtpIpRateLimiter.class);
  private final OtpService otpService =
      new OtpService(
          otpVerificationRepository,
          customerProfileRepository,
          passwordEncoder,
          notificationDispatcher,
          jwtService,
          sessionCookieService,
          ipRateLimiter,
          "",
          "",
          false);

  @Test
  void correctCodeIssuesTokenAndCookie() {
    OtpVerification otp = unexpiredVerification();
    when(otpVerificationRepository.findTopByPhoneOrderByCreatedAtDesc(PHONE))
        .thenReturn(Optional.of(otp));
    when(otpVerificationRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
    CustomerProfile customer = new CustomerProfile();
    customer.setId(UUID.randomUUID());
    customer.setPhone(PHONE);
    customer.setDisplayName("Rina");
    when(customerProfileRepository.findByPhone(PHONE)).thenReturn(Optional.of(customer));
    when(customerProfileRepository.save(any()))
        .thenAnswer(invocation -> invocation.getArgument(0));
    when(jwtService.issueCustomerToken(customer.getId(), PHONE, "Rina")).thenReturn("jwt-token");
    when(sessionCookieService.create("jwt-token"))
        .thenReturn(ResponseCookie.from("queup_session", "jwt-token").build());

    OtpService.OtpVerificationResult result = otpService.verifyOtp(PHONE, CODE, null);

    assertThat(result.accessToken()).isEqualTo("jwt-token");
    assertThat(result.sessionCookie()).isNotNull();
    assertThat(result.customer()).isSameAs(customer);
    assertThat(otp.getVerifiedAt()).isNotNull();
    verify(otpVerificationRepository).save(otp);
  }

  @Test
  void providedDisplayNameOverridesStoredProfile() {
    OtpVerification otp = unexpiredVerification();
    when(otpVerificationRepository.findTopByPhoneOrderByCreatedAtDesc(PHONE))
        .thenReturn(Optional.of(otp));
    CustomerProfile customer = new CustomerProfile();
    customer.setId(UUID.randomUUID());
    customer.setPhone(PHONE);
    customer.setDisplayName("Old Name");
    when(customerProfileRepository.findByPhone(PHONE)).thenReturn(Optional.of(customer));
    when(customerProfileRepository.save(any()))
        .thenAnswer(invocation -> invocation.getArgument(0));

    otpService.verifyOtp(PHONE, CODE, "New Name");

    assertThat(customer.getDisplayName()).isEqualTo("New Name");
    assertThat(customer.getLastLoginAt()).isNotNull();
    verify(customerProfileRepository).save(customer);
  }

  @Test
  void wrongCodeIncrementsAttempts() {
    OtpVerification otp = unexpiredVerification();
    when(otpVerificationRepository.findTopByPhoneOrderByCreatedAtDesc(PHONE))
        .thenReturn(Optional.of(otp));
    when(otpVerificationRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

    assertThatThrownBy(() -> otpService.verifyOtp(PHONE, "000000", null))
        .isInstanceOf(InvalidOtpException.class);

    assertThat(otp.getAttempts()).isEqualTo(1);
    verify(otpVerificationRepository).save(otp);
  }

  @Test
  void fifthWrongAttemptLocksTheCode() {
    OtpVerification otp = unexpiredVerification();
    otp.setAttempts(4);
    when(otpVerificationRepository.findTopByPhoneOrderByCreatedAtDesc(PHONE))
        .thenReturn(Optional.of(otp));
    when(otpVerificationRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

    assertThatThrownBy(() -> otpService.verifyOtp(PHONE, "000000", null))
        .isInstanceOf(OtpLockedException.class);

    assertThat(otp.getAttempts()).isEqualTo(5);
  }

  @Test
  void correctCodeAfterFiveAttemptsStillLocks() {
    OtpVerification otp = unexpiredVerification();
    otp.setAttempts(5);
    when(otpVerificationRepository.findTopByPhoneOrderByCreatedAtDesc(PHONE))
        .thenReturn(Optional.of(otp));

    assertThatThrownBy(() -> otpService.verifyOtp(PHONE, CODE, null))
        .isInstanceOf(OtpLockedException.class);

    // The lock is checked before the hash comparison, so the correct code cannot authenticate and
    // no attempt increment or customer upsert happens for an already-locked row.
    verify(otpVerificationRepository, never()).save(any());
    verify(customerProfileRepository, never()).save(any());
    verify(jwtService, never()).issueCustomerToken(any(), any(), any());
  }

  @Test
  void expiredCodeIsRejectedWithoutRecordingAttempt() {
    OtpVerification otp = unexpiredVerification();
    otp.setExpiresAt(OffsetDateTime.now().minusSeconds(1));
    when(otpVerificationRepository.findTopByPhoneOrderByCreatedAtDesc(PHONE))
        .thenReturn(Optional.of(otp));

    assertThatThrownBy(() -> otpService.verifyOtp(PHONE, CODE, null))
        .isInstanceOf(InvalidOtpException.class);

    assertThat(otp.getAttempts()).isZero();
    verify(otpVerificationRepository, never()).save(any());
  }

  @Test
  void missingCodeIsRejected() {
    when(otpVerificationRepository.findTopByPhoneOrderByCreatedAtDesc(PHONE))
        .thenReturn(Optional.empty());

    assertThatThrownBy(() -> otpService.verifyOtp(PHONE, CODE, null))
        .isInstanceOf(InvalidOtpException.class);
  }

  @Test
  void fourthPhoneRequestInsideWindowIsRateLimited() {
    when(otpVerificationRepository.countByPhoneAndCreatedAtAfter(eq(PHONE), any()))
        .thenReturn(3L);

    assertThatThrownBy(() -> otpService.requestOtp(PHONE, "1.2.3.4"))
        .isInstanceOf(RateLimitException.class);

    verify(otpVerificationRepository, never()).save(any());
    verify(notificationDispatcher, never()).send(any());
  }

  @Test
  void requestOtpPersistsHashedCodeAndDispatchesItsPlaintext() {
    when(otpVerificationRepository.countByPhoneAndCreatedAtAfter(eq(PHONE), any()))
        .thenReturn(0L);
    when(otpVerificationRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

    otpService.requestOtp(PHONE, "1.2.3.4");

    ArgumentCaptor<OtpVerification> otpCaptor = ArgumentCaptor.forClass(OtpVerification.class);
    verify(otpVerificationRepository).save(otpCaptor.capture());
    OtpVerification saved = otpCaptor.getValue();
    assertThat(saved.getPhone()).isEqualTo(PHONE);
    assertThat(saved.getOtpHash()).startsWith("$2");
    assertThat(saved.getExpiresAt()).isAfter(OffsetDateTime.now());
    assertThat(saved.getAttempts()).isZero();

    ArgumentCaptor<NotificationOutbound> dispatchCaptor =
        ArgumentCaptor.forClass(NotificationOutbound.class);
    verify(notificationDispatcher).send(dispatchCaptor.capture());
    NotificationOutbound outbound = dispatchCaptor.getValue();
    assertThat(outbound.recipient()).isEqualTo(PHONE);
    assertThat(outbound.type()).isEqualTo(NotificationType.OTP);
    assertThat(outbound.params().get("code")).matches("\\d{6}");
    assertThat(outbound.params()).containsEntry("phone", PHONE);
    verify(ipRateLimiter).check("1.2.3.4");
  }

  @Test
  void fixedDevCodeIsIgnoredInProdWithoutExplicitOptIn() {
    allowRequests();
    OtpService prodService = serviceWith("prod", PROD_DEV_CODE, false);

    prodService.requestOtp(PHONE, "1.2.3.4");

    NotificationOutbound outbound = dispatchedOutbound();
    assertThat(outbound.params().get("code")).matches("\\d{6}");
    assertThat(outbound.params().get("code")).isNotEqualTo(PROD_DEV_CODE);
  }

  @Test
  void fixedDevCodeIsUsedUnderE2eProfile() {
    allowRequests();
    OtpService e2eService = serviceWith("e2e", DEV_CODE, false);

    e2eService.requestOtp(PHONE, "1.2.3.4");

    assertThat(dispatchedOutbound().params().get("code")).isEqualTo(DEV_CODE);
  }

  @Test
  void prodOptInDispatchesFixedDevCodeAndVerifiesIt() {
    allowRequests();
    OtpService prodService = serviceWith("prod", PROD_DEV_CODE, true);

    prodService.requestOtp(PHONE, "1.2.3.4");

    assertThat(dispatchedOutbound().params().get("code")).isEqualTo(PROD_DEV_CODE);

    // The fixed code is hashed like a generated one, so the dispatched code verifies cleanly.
    ArgumentCaptor<OtpVerification> otpCaptor = ArgumentCaptor.forClass(OtpVerification.class);
    verify(otpVerificationRepository).save(otpCaptor.capture());
    OtpVerification saved = otpCaptor.getValue();
    assertThat(passwordEncoder.matches(PROD_DEV_CODE, saved.getOtpHash())).isTrue();

    when(otpVerificationRepository.findTopByPhoneOrderByCreatedAtDesc(PHONE))
        .thenReturn(Optional.of(saved));

    prodService.verifyCode(PHONE, PROD_DEV_CODE);

    assertThat(saved.getVerifiedAt()).isNotNull();
  }

  @Test
  void blankDevCodeInProdOptInStillGeneratesRandomCode() {
    allowRequests();
    OtpService prodService = serviceWith("prod", "", true);

    prodService.requestOtp(PHONE, "1.2.3.4");

    assertThat(dispatchedOutbound().params().get("code")).matches("\\d{6}");
  }

  @Test
  void updateDisplayNameTrimsSavesAndReissuesSessionToken() {
    UUID customerId = UUID.randomUUID();
    CustomerProfile existing = new CustomerProfile();
    existing.setId(customerId);
    existing.setPhone(PHONE);
    existing.setDisplayName("Old Name");

    when(customerProfileRepository.findById(customerId)).thenReturn(Optional.of(existing));
    when(customerProfileRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
    when(jwtService.issueCustomerToken(customerId, PHONE, "Maya Patel")).thenReturn("fresh-jwt");
    when(sessionCookieService.create("fresh-jwt"))
        .thenReturn(ResponseCookie.from("queup_session", "fresh-jwt").build());

    OtpService.OtpVerificationResult result =
        otpService.updateDisplayName(customerId, "  Maya Patel  ");

    assertThat(result.customer().getDisplayName()).isEqualTo("Maya Patel");
    assertThat(result.accessToken()).isEqualTo("fresh-jwt");
    verify(jwtService).issueCustomerToken(customerId, PHONE, "Maya Patel");
  }

  @Test
  void updateDisplayNameRejectsBlankDigitsOnlySpecialCharsAndTooLongNames() {
    UUID customerId = UUID.randomUUID();

    assertThatThrownBy(() -> otpService.updateDisplayName(customerId, "   "))
        .isInstanceOf(BadRequestException.class);
    assertThatThrownBy(() -> otpService.updateDisplayName(customerId, "123456"))
        .isInstanceOf(BadRequestException.class);
    assertThatThrownBy(() -> otpService.updateDisplayName(customerId, "Maya@Patel"))
        .isInstanceOf(BadRequestException.class);
    assertThatThrownBy(() -> otpService.updateDisplayName(customerId, "A".repeat(36)))
        .isInstanceOf(BadRequestException.class);
    verify(customerProfileRepository, never()).save(any());
  }

  private void allowRequests() {
    when(otpVerificationRepository.countByPhoneAndCreatedAtAfter(eq(PHONE), any())).thenReturn(0L);
    when(otpVerificationRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
  }

  private NotificationOutbound dispatchedOutbound() {
    ArgumentCaptor<NotificationOutbound> dispatchCaptor =
        ArgumentCaptor.forClass(NotificationOutbound.class);
    verify(notificationDispatcher).send(dispatchCaptor.capture());
    return dispatchCaptor.getValue();
  }

  private OtpService serviceWith(
      String activeProfiles, String devCode, boolean allowDevCodeInProd) {
    return new OtpService(
        otpVerificationRepository,
        customerProfileRepository,
        passwordEncoder,
        notificationDispatcher,
        jwtService,
        sessionCookieService,
        ipRateLimiter,
        devCode,
        activeProfiles,
        allowDevCodeInProd);
  }

  private static OtpVerification unexpiredVerification() {
    OtpVerification otp = new OtpVerification();
    otp.setPhone(PHONE);
    otp.setOtpHash(new BCryptPasswordEncoder().encode(CODE));
    otp.setExpiresAt(OffsetDateTime.now().plusMinutes(5));
    otp.setAttempts(0);
    return otp;
  }
}