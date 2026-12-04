package com.queup.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.queup.api.model.BusinessRegisterRequest;
import com.queup.api.model.LoginRequest;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.common.error.BadRequestException;
import com.queup.common.error.InvalidCredentialsException;
import com.queup.config.security.JwtService;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

class BusinessAuthServiceTest {

  private static final String EMAIL = "owner@cafe.example";
  private static final String RAW_PASSWORD = "password123";

  private final BusinessRepository businessRepository = mock(BusinessRepository.class);
  private final PasswordEncoder passwordEncoder = new BCryptPasswordEncoder();
  private final JwtService jwtService = mock(JwtService.class);
  private final BusinessAuthService businessAuthService =
      new BusinessAuthService(businessRepository, passwordEncoder, jwtService);

  @Test
  void registerHashesPasswordAndNormalizesSlug() {
    BusinessRegisterRequest request =
        new BusinessRegisterRequest()
            .ownerEmail("Owner@Cafe.example")
            .password(RAW_PASSWORD)
            .name("Boba Tea KL")
            .category("Cafe")
            .slug("Boba Tea KL")
            .address("1 Jalan Ampang");
    when(businessRepository.existsBySlug("boba-tea-kl")).thenReturn(false);
    when(businessRepository.existsByOwnerEmail("owner@cafe.example")).thenReturn(false);
    when(businessRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
    when(jwtService.issueBusinessToken(any(), eq("owner@cafe.example"))).thenReturn("jwt-token");

    BusinessAuthService.BusinessAccountResult result = businessAuthService.register(request);

    Business saved = result.business();
    assertThat(saved.getSlug()).isEqualTo("boba-tea-kl");
    assertThat(saved.getOwnerEmail()).isEqualTo("owner@cafe.example");
    assertThat(saved.getPasswordHash()).isNotEqualTo(RAW_PASSWORD);
    assertThat(passwordEncoder.matches(RAW_PASSWORD, saved.getPasswordHash())).isTrue();
    assertThat(saved.isDirectoryListed()).isTrue();
    assertThat(saved.isGeofenceEnabled()).isFalse();
    assertThat(result.accessToken()).isEqualTo("jwt-token");
  }

  @Test
  void registerRejectsTakenSlug() {
    BusinessRegisterRequest request =
        new BusinessRegisterRequest()
            .ownerEmail(EMAIL)
            .password(RAW_PASSWORD)
            .name("Boba Tea KL")
            .category("Cafe")
            .slug("boba-tea-kl")
            .address("1 Jalan Ampang");
    when(businessRepository.existsBySlug("boba-tea-kl")).thenReturn(true);

    assertThatThrownBy(() -> businessAuthService.register(request))
        .isInstanceOf(BadRequestException.class);

    verify(businessRepository, never()).save(any());
  }

  @Test
  void registerRejectsTakenOwnerEmail() {
    BusinessRegisterRequest request =
        new BusinessRegisterRequest()
            .ownerEmail(EMAIL)
            .password(RAW_PASSWORD)
            .name("Boba Tea KL")
            .category("Cafe")
            .slug("boba-tea-kl")
            .address("1 Jalan Ampang");
    when(businessRepository.existsBySlug("boba-tea-kl")).thenReturn(false);
    when(businessRepository.existsByOwnerEmail(EMAIL)).thenReturn(true);

    assertThatThrownBy(() -> businessAuthService.register(request))
        .isInstanceOf(BadRequestException.class);

    verify(businessRepository, never()).save(any());
  }

  @Test
  void registerRejectsGeofenceWithoutLocation() {
    BusinessRegisterRequest request =
        new BusinessRegisterRequest()
            .ownerEmail(EMAIL)
            .password(RAW_PASSWORD)
            .name("Boba Tea KL")
            .category("Cafe")
            .slug("boba-tea-kl")
            .address("1 Jalan Ampang")
            .geofenceEnabled(true);
    when(businessRepository.existsBySlug("boba-tea-kl")).thenReturn(false);
    when(businessRepository.existsByOwnerEmail(EMAIL)).thenReturn(false);

    assertThatThrownBy(() -> businessAuthService.register(request))
        .isInstanceOf(BadRequestException.class)
        .hasMessageContaining("geofence");

    verify(businessRepository, never()).save(any());
  }

  @Test
  void registerRaceOnUniqueConstraintsSurfacesAsBadRequest() {
    BusinessRegisterRequest request =
        new BusinessRegisterRequest()
            .ownerEmail(EMAIL)
            .password(RAW_PASSWORD)
            .name("Boba Tea KL")
            .category("Cafe")
            .slug("boba-tea-kl")
            .address("1 Jalan Ampang");
    when(businessRepository.existsBySlug("boba-tea-kl")).thenReturn(false);
    when(businessRepository.existsByOwnerEmail(EMAIL)).thenReturn(false);
    when(businessRepository.save(any()))
        .thenThrow(new org.springframework.dao.DataIntegrityViolationException("dup"));

    assertThatThrownBy(() -> businessAuthService.register(request))
        .isInstanceOf(BadRequestException.class);
  }

  @Test
  void loginSuccessReturnsAccessTokenForTheAccount() {
    Business business = businessWithPassword(RAW_PASSWORD);
    when(businessRepository.findByOwnerEmail(EMAIL)).thenReturn(Optional.of(business));
    when(jwtService.issueBusinessToken(business.getId(), EMAIL)).thenReturn("jwt-token");

    BusinessAuthService.BusinessAccountResult result =
        businessAuthService.login(new LoginRequest(EMAIL, RAW_PASSWORD));

    assertThat(result.accessToken()).isEqualTo("jwt-token");
    assertThat(result.business()).isSameAs(business);
  }

  @Test
  void wrongPasswordThrowsInvalidCredentialsWithoutIssuingToken() {
    Business business = businessWithPassword(RAW_PASSWORD);
    when(businessRepository.findByOwnerEmail(EMAIL)).thenReturn(Optional.of(business));

    assertThatThrownBy(
            () -> businessAuthService.login(new LoginRequest(EMAIL, "wrong-password")))
        .isInstanceOf(InvalidCredentialsException.class);

    verify(jwtService, never()).issueBusinessToken(any(), any());
  }

  @Test
  void unknownEmailThrowsInvalidCredentials() {
    when(businessRepository.findByOwnerEmail(EMAIL)).thenReturn(Optional.empty());

    assertThatThrownBy(() -> businessAuthService.login(new LoginRequest(EMAIL, RAW_PASSWORD)))
        .isInstanceOf(InvalidCredentialsException.class);
  }

  private Business businessWithPassword(String rawPassword) {
    Business business = new Business();
    business.setId(UUID.randomUUID());
    business.setOwnerEmail(EMAIL);
    business.setPasswordHash(passwordEncoder.encode(rawPassword));
    business.setSlug("boba-tea-kl");
    return business;
  }
}