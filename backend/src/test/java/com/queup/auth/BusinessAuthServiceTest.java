package com.queup.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.queup.api.model.BusinessOtpVerifyRequest;
import com.queup.api.model.BusinessRegisterRequest;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.common.error.BadRequestException;
import com.queup.common.error.InvalidOtpException;
import com.queup.common.error.NotFoundException;
import com.queup.config.security.JwtService;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;

class BusinessAuthServiceTest {

  private static final String PHONE = "+919876543210";
  private static final String EMAIL = "owner@cafe.example";
  private static final String OTP_CODE = "123456";

  private final BusinessRepository businessRepository = mock(BusinessRepository.class);
  private final OtpService otpService = mock(OtpService.class);
  private final JwtService jwtService = mock(JwtService.class);
  private final BusinessAuthService businessAuthService =
      new BusinessAuthService(businessRepository, otpService, jwtService);

  @Test
  void registerVerifiesOtpNormalizesSlugAndIssuesToken() {
    BusinessRegisterRequest request =
        new BusinessRegisterRequest()
            .ownerPhone(PHONE)
            .code(OTP_CODE)
            .ownerEmail("Owner@Cafe.example")
            .name("Boba Tea KL")
            .category("Cafe")
            .slug("Boba Tea KL")
            .address("1 Jalan Ampang");
    when(businessRepository.existsBySlug("boba-tea-kl")).thenReturn(false);
    when(businessRepository.existsByOwnerPhone(PHONE)).thenReturn(false);
    when(businessRepository.existsByOwnerEmail(EMAIL)).thenReturn(false);
    doNothing().when(otpService).verifyCode(PHONE, OTP_CODE);
    when(businessRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
    when(jwtService.issueBusinessToken(any(), any(), any())).thenReturn("jwt-token");

    BusinessAuthService.BusinessAccountResult result = businessAuthService.register(request);

    Business saved = result.business();
    assertThat(saved.getSlug()).isEqualTo("boba-tea-kl");
    assertThat(saved.getOwnerPhone()).isEqualTo(PHONE);
    assertThat(saved.getOwnerEmail()).isEqualTo(EMAIL);
    assertThat(saved.isDirectoryListed()).isTrue();
    assertThat(saved.isGeofenceEnabled()).isFalse();
    assertThat(result.accessToken()).isEqualTo("jwt-token");
    verify(otpService).verifyCode(PHONE, OTP_CODE);
  }

  @Test
  void registerRejectsTakenSlugWithoutConsumingOtp() {
    BusinessRegisterRequest request =
        new BusinessRegisterRequest()
            .ownerPhone(PHONE)
            .code(OTP_CODE)
            .name("Boba Tea KL")
            .category("Cafe")
            .slug("boba-tea-kl")
            .address("1 Jalan Ampang");
    when(businessRepository.existsBySlug("boba-tea-kl")).thenReturn(true);

    assertThatThrownBy(() -> businessAuthService.register(request))
        .isInstanceOf(BadRequestException.class);

    verify(otpService, never()).verifyCode(any(), any());
    verify(businessRepository, never()).save(any());
  }

  @Test
  void registerRejectsTakenOwnerPhoneWithoutConsumingOtp() {
    BusinessRegisterRequest request =
        new BusinessRegisterRequest()
            .ownerPhone(PHONE)
            .code(OTP_CODE)
            .name("Boba Tea KL")
            .category("Cafe")
            .slug("boba-tea-kl")
            .address("1 Jalan Ampang");
    when(businessRepository.existsBySlug("boba-tea-kl")).thenReturn(false);
    when(businessRepository.existsByOwnerPhone(PHONE)).thenReturn(true);

    assertThatThrownBy(() -> businessAuthService.register(request))
        .isInstanceOf(BadRequestException.class);

    verify(otpService, never()).verifyCode(any(), any());
    verify(businessRepository, never()).save(any());
  }

  @Test
  void registerRejectsTakenOwnerEmailWithoutConsumingOtp() {
    BusinessRegisterRequest request =
        new BusinessRegisterRequest()
            .ownerPhone(PHONE)
            .code(OTP_CODE)
            .ownerEmail(EMAIL)
            .name("Boba Tea KL")
            .category("Cafe")
            .slug("boba-tea-kl")
            .address("1 Jalan Ampang");
    when(businessRepository.existsBySlug("boba-tea-kl")).thenReturn(false);
    when(businessRepository.existsByOwnerPhone(PHONE)).thenReturn(false);
    when(businessRepository.existsByOwnerEmail(EMAIL)).thenReturn(true);

    assertThatThrownBy(() -> businessAuthService.register(request))
        .isInstanceOf(BadRequestException.class);

    verify(otpService, never()).verifyCode(any(), any());
    verify(businessRepository, never()).save(any());
  }

  @Test
  void registerRejectsGeofenceWithoutLocation() {
    BusinessRegisterRequest request =
        new BusinessRegisterRequest()
            .ownerPhone(PHONE)
            .code(OTP_CODE)
            .name("Boba Tea KL")
            .category("Cafe")
            .slug("boba-tea-kl")
            .address("1 Jalan Ampang")
            .geofenceEnabled(true);
    when(businessRepository.existsBySlug("boba-tea-kl")).thenReturn(false);
    when(businessRepository.existsByOwnerPhone(PHONE)).thenReturn(false);

    assertThatThrownBy(() -> businessAuthService.register(request))
        .isInstanceOf(BadRequestException.class)
        .hasMessageContaining("geofence");

    verify(otpService, never()).verifyCode(any(), any());
    verify(businessRepository, never()).save(any());
  }

  @Test
  void registerRaceOnUniqueConstraintsSurfacesAsBadRequest() {
    BusinessRegisterRequest request =
        new BusinessRegisterRequest()
            .ownerPhone(PHONE)
            .code(OTP_CODE)
            .name("Boba Tea KL")
            .category("Cafe")
            .slug("boba-tea-kl")
            .address("1 Jalan Ampang");
    when(businessRepository.existsBySlug("boba-tea-kl")).thenReturn(false);
    when(businessRepository.existsByOwnerPhone(PHONE)).thenReturn(false);
    doNothing().when(otpService).verifyCode(PHONE, OTP_CODE);
    when(businessRepository.save(any()))
        .thenThrow(new DataIntegrityViolationException("dup"));

    assertThatThrownBy(() -> businessAuthService.register(request))
        .isInstanceOf(BadRequestException.class);
  }

  @Test
  void verifyOtpReturnsAccessTokenForExistingBusiness() {
    Business business = businessAccount();
    doNothing().when(otpService).verifyCode(PHONE, OTP_CODE);
    when(businessRepository.findByOwnerPhone(PHONE)).thenReturn(Optional.of(business));
    when(jwtService.issueBusinessToken(business.getId(), PHONE, EMAIL)).thenReturn("jwt-token");

    BusinessAuthService.BusinessAccountResult result =
        businessAuthService.verifyOtp(new BusinessOtpVerifyRequest(PHONE, OTP_CODE));

    assertThat(result.accessToken()).isEqualTo("jwt-token");
    assertThat(result.business()).isSameAs(business);
  }

  @Test
  void verifyOtpPropagatesInvalidOtpWithoutIssuingToken() {
    doThrow(new InvalidOtpException("The OTP code is incorrect."))
        .when(otpService)
        .verifyCode(PHONE, "999999");

    assertThatThrownBy(
            () -> businessAuthService.verifyOtp(new BusinessOtpVerifyRequest(PHONE, "999999")))
        .isInstanceOf(InvalidOtpException.class);

    verify(jwtService, never()).issueBusinessToken(any(), any(), any());
  }

  @Test
  void verifyOtpThrowsNotFoundWhenNoBusinessRegisteredForPhone() {
    doNothing().when(otpService).verifyCode(PHONE, OTP_CODE);
    when(businessRepository.findByOwnerPhone(PHONE)).thenReturn(Optional.empty());

    assertThatThrownBy(
            () -> businessAuthService.verifyOtp(new BusinessOtpVerifyRequest(PHONE, OTP_CODE)))
        .isInstanceOf(NotFoundException.class);

    verify(jwtService, never()).issueBusinessToken(any(), any(), any());
  }

  private static Business businessAccount() {
    Business business = new Business();
    business.setId(UUID.randomUUID());
    business.setOwnerPhone(PHONE);
    business.setOwnerEmail(EMAIL);
    business.setSlug("boba-tea-kl");
    return business;
  }
}
