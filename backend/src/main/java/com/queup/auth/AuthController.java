package com.queup.auth;

import com.queup.api.AuthApi;
import com.queup.api.model.AuthResponse;
import com.queup.api.model.BusinessAuthResponse;
import com.queup.api.model.BusinessOtpVerifyRequest;
import com.queup.api.model.BusinessRegisterRequest;
import com.queup.api.model.CustomerProfile;
import com.queup.api.model.CustomerProfileUpdateRequest;
import com.queup.api.model.OtpRequest;
import com.queup.api.model.OtpVerifyRequest;
import com.queup.auth.repository.CustomerProfileRepository;
import com.queup.common.error.NotFoundException;
import com.queup.config.security.CustomerPrincipal;
import com.queup.config.security.JwtService;
import com.queup.config.security.Principals;
import com.queup.config.security.SessionCookieService;
import com.queup.queue.repository.QueueRepository;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * Implements the {@code /auth} contract from {@code openapi.yaml}: customer OTP login, session
 * introspection, and business owner registration/login.
 */
@RestController
public class AuthController implements AuthApi {

  private final OtpService otpService;
  private final BusinessAuthService businessAuthService;
  private final CustomerProfileRepository customerProfileRepository;
  private final QueueRepository queueRepository;
  private final JwtService jwtService;
  private final SessionCookieService sessionCookieService;

  /**
   * Creates the auth controller.
   *
   * @param otpService customer OTP request/verify flow.
   * @param businessAuthService business register/login flow.
   * @param customerProfileRepository customer profile data access for {@code /auth/me}.
   * @param queueRepository queue data access for the owner business DTO.
   * @param jwtService token lifetime reporting.
   * @param sessionCookieService session cookie builder for login and logout.
   */
  public AuthController(
      OtpService otpService,
      BusinessAuthService businessAuthService,
      CustomerProfileRepository customerProfileRepository,
      QueueRepository queueRepository,
      JwtService jwtService,
      SessionCookieService sessionCookieService) {
    this.otpService = otpService;
    this.businessAuthService = businessAuthService;
    this.customerProfileRepository = customerProfileRepository;
    this.queueRepository = queueRepository;
    this.jwtService = jwtService;
    this.sessionCookieService = sessionCookieService;
  }

  @Override
  public ResponseEntity<Void> requestOtp(@Valid @RequestBody OtpRequest otpRequest) {
    otpService.requestOtp(otpRequest.getPhone(), clientIp());
    return ResponseEntity.status(HttpStatus.ACCEPTED).build();
  }

  @Override
  public ResponseEntity<AuthResponse> verifyOtp(
      @Valid @RequestBody OtpVerifyRequest otpVerifyRequest) {
    OtpService.OtpVerificationResult result =
        otpService.verifyOtp(
            otpVerifyRequest.getPhone(),
            otpVerifyRequest.getCode(),
            otpVerifyRequest.getDisplayName());
    return toCustomerAuthResponse(result);
  }

  @Override
  public ResponseEntity<CustomerProfile> getMe() {
    CustomerPrincipal principal = Principals.customer();
    com.queup.auth.entity.CustomerProfile customer =
        customerProfileRepository
            .findById(principal.id())
            .orElseThrow(() -> new NotFoundException("Customer profile not found."));
    return ResponseEntity.ok(AuthMappers.customerProfile(customer));
  }

  @Override
  public ResponseEntity<AuthResponse> updateMe(
      @Valid @RequestBody CustomerProfileUpdateRequest customerProfileUpdateRequest) {
    CustomerPrincipal principal = Principals.customer();
    OtpService.OtpVerificationResult result =
        otpService.updateDisplayName(
            principal.id(), customerProfileUpdateRequest.getDisplayName());
    return toCustomerAuthResponse(result);
  }

  private ResponseEntity<AuthResponse> toCustomerAuthResponse(
      OtpService.OtpVerificationResult result) {
    AuthResponse body =
        new AuthResponse()
            .accessToken(result.accessToken())
            .tokenType(AuthResponse.TokenTypeEnum.BEARER)
            .expiresIn(jwtService.getCustomerTtl().toSeconds())
            .customer(AuthMappers.customerProfile(result.customer()));
    return ResponseEntity.ok()
        .header(HttpHeaders.SET_COOKIE, result.sessionCookie().toString())
        .body(body);
  }

  @Override
  public ResponseEntity<Void> logout() {
    return ResponseEntity.noContent()
        .header(HttpHeaders.SET_COOKIE, sessionCookieService.clear().toString())
        .build();
  }

  @Override
  public ResponseEntity<Void> requestBusinessOtp(@Valid @RequestBody OtpRequest otpRequest) {
    otpService.requestOtp(otpRequest.getPhone(), clientIp());
    return ResponseEntity.status(HttpStatus.ACCEPTED).build();
  }

  @Override
  public ResponseEntity<BusinessAuthResponse> verifyBusinessOtp(
      @Valid @RequestBody BusinessOtpVerifyRequest businessOtpVerifyRequest) {
    BusinessAuthService.BusinessAccountResult result =
        businessAuthService.verifyOtp(businessOtpVerifyRequest);
    BusinessAuthResponse body =
        new BusinessAuthResponse()
            .accessToken(result.accessToken())
            .tokenType(BusinessAuthResponse.TokenTypeEnum.BEARER)
            .expiresIn(jwtService.getBusinessTtl().toSeconds())
            .business(businessDto(result.business()));
    return ResponseEntity.ok(body);
  }

  @Override
  public ResponseEntity<BusinessAuthResponse> registerBusiness(
      @Valid @RequestBody BusinessRegisterRequest businessRegisterRequest) {
    BusinessAuthService.BusinessAccountResult result =
        businessAuthService.register(businessRegisterRequest);
    BusinessAuthResponse body =
        new BusinessAuthResponse()
            .accessToken(result.accessToken())
            .tokenType(BusinessAuthResponse.TokenTypeEnum.BEARER)
            .expiresIn(jwtService.getBusinessTtl().toSeconds())
            .business(businessDto(result.business()));
    return ResponseEntity.status(HttpStatus.CREATED).body(body);
  }

  private com.queup.api.model.Business businessDto(com.queup.business.entity.Business business) {
    List<com.queup.queue.entity.Queue> queues =
        queueRepository.findByBusinessIdOrderByCreatedAtAsc(business.getId());
    return AuthMappers.business(business, queues);
  }

  private static String clientIp() {
    if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs) {
      return attrs.getRequest().getRemoteAddr();
    }
    return "unknown";
  }
}