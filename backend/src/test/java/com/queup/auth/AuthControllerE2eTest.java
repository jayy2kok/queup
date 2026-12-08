package com.queup.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.queup.config.security.JwtService;
import com.queup.config.security.SessionCookieService;
import com.queup.notification.DevMockNotificationProvider;
import com.queup.notification.NotificationOutbound;
import com.queup.notification.NotificationType;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * End-to-end verification of the {@code /auth} contract against PostgreSQL 17 and the dev
 * notification provider: OTP request/verify with the real session cookie and JWT, business
 * register/login, and the documented 401/429 error codes.
 */
@Testcontainers(disabledWithoutDocker = true)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
class AuthControllerE2eTest {

  private static final String BASE_PATH = "/api/v1";

  @Container
  static final PostgreSQLContainer<?> POSTGRES =
      new PostgreSQLContainer<>("postgres:17-alpine");

  @DynamicPropertySource
  static void datasourceProperties(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
    registry.add("spring.datasource.username", POSTGRES::getUsername);
    registry.add("spring.datasource.password", POSTGRES::getPassword);
  }

  @Autowired
  private WebApplicationContext context;

  @Autowired
  private DevMockNotificationProvider notificationProvider;

  @Autowired
  private JwtService jwtService;

  @Autowired
  private SessionCookieService sessionCookieService;

  private MockMvc mockMvc;

  @BeforeEach
  void setUp() {
    // Boot 4 keeps MockMvc auto-configuration in a separate artifact that is not on the test
    // classpath, so build the harness manually. The Security filter chain is not registered as a
    // plain bean, so wire it explicitly through spring-security-test.
    mockMvc =
        MockMvcBuilders.webAppContextSetup(context)
            .apply(SecurityMockMvcConfigurers.springSecurity())
            .build();
  }

  @Test
  void customerOtpLoginSetsCookieAttributesAndServesMe() throws Exception {
    String phone = "+919876543210";

    mockMvc.perform(post(BASE_PATH + "/auth/otp/request").contextPath(BASE_PATH)
            .contentType(APPLICATION_JSON)
            .content("{\"phone\":\"" + phone + "\"}"))
        .andExpect(status().isAccepted());

    String code = dispatchedOtpCode(phone);
    MvcResult verifyResult =
        mockMvc.perform(post(BASE_PATH + "/auth/otp/verify").contextPath(BASE_PATH)
                .contentType(APPLICATION_JSON)
                .content("{\"phone\":\"" + phone + "\",\"code\":\"" + code
                    + "\",\"displayName\":\"Rina\"}"))
            .andExpect(status().isOk())
            .andExpect(header().exists(HttpHeaders.SET_COOKIE))
            .andExpect(jsonPath("$.tokenType").value("Bearer"))
            .andExpect(jsonPath("$.expiresIn").value(jwtService.getCustomerTtl().toSeconds()))
            .andExpect(jsonPath("$.accessToken").isNotEmpty())
            .andExpect(jsonPath("$.customer.phone").value(phone))
            .andExpect(jsonPath("$.customer.displayName").value("Rina"))
            .andReturn();

    String responseBody = verifyResult.getResponse().getContentAsString();
    String accessToken = JsonPath.read(responseBody, "$.accessToken");
    assertThat(verifyResult.getResponse().getHeader(HttpHeaders.SET_COOKIE))
        .contains(sessionCookieService.cookieName() + "=");

    mockMvc.perform(get(BASE_PATH + "/auth/me").contextPath(BASE_PATH)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.phone").value(phone))
        .andExpect(jsonPath("$.displayName").value("Rina"));

    MvcResult updatedResult =
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                .put(BASE_PATH + "/auth/me").contextPath(BASE_PATH)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken)
                .contentType(APPLICATION_JSON)
                .content("{\"displayName\":\"Rina Sharma\"}"))
            .andExpect(status().isOk())
            .andExpect(header().exists(HttpHeaders.SET_COOKIE))
            .andExpect(jsonPath("$.accessToken").isNotEmpty())
            .andExpect(jsonPath("$.customer.displayName").value("Rina Sharma"))
            .andReturn();
    String updatedToken = JsonPath.read(
        updatedResult.getResponse().getContentAsString(), "$.accessToken");

    mockMvc.perform(get(BASE_PATH + "/auth/me").contextPath(BASE_PATH)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + updatedToken))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.displayName").value("Rina Sharma"));

    mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
            .put(BASE_PATH + "/auth/me").contextPath(BASE_PATH)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + updatedToken)
            .contentType(APPLICATION_JSON)
            .content("{\"displayName\":\"12345\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));

    mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
            .put(BASE_PATH + "/auth/me").contextPath(BASE_PATH)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + updatedToken)
            .contentType(APPLICATION_JSON)
            .content("{\"displayName\":\"Maya@Patel\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));

    mockMvc.perform(post(BASE_PATH + "/auth/logout").contextPath(BASE_PATH)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + updatedToken))
        .andExpect(status().isNoContent())
        .andExpect(header().exists(HttpHeaders.SET_COOKIE));
  }

  @Test
  void wrongOtpCodeReturnsUnauthorizedThenLocksAfterFifthAttempt() throws Exception {
    String phone = "+919111111111";

    mockMvc.perform(post(BASE_PATH + "/auth/otp/request").contextPath(BASE_PATH)
            .contentType(APPLICATION_JSON)
            .content("{\"phone\":\"" + phone + "\"}"))
        .andExpect(status().isAccepted());
    // The dispatched code is valid but we deliberately always submit a wrong one.
    dispatchedOtpCode(phone);

    for (int attempt = 1; attempt <= 4; attempt++) {
      mockMvc.perform(post(BASE_PATH + "/auth/otp/verify").contextPath(BASE_PATH)
              .contentType(APPLICATION_JSON)
              .content("{\"phone\":\"" + phone + "\",\"code\":\"000000\"}"))
          .andExpect(status().isUnauthorized())
          .andExpect(jsonPath("$.code").value("INVALID_OTP"));
    }

    mockMvc.perform(post(BASE_PATH + "/auth/otp/verify").contextPath(BASE_PATH)
            .contentType(APPLICATION_JSON)
            .content("{\"phone\":\"" + phone + "\",\"code\":\"000000\"}"))
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.code").value("OTP_LOCKED"));
  }

  @Test
  void businessRegisterAndOtpLoginFlow() throws Exception {
    String phone = "+919888777766";
    String email = "owner-" + System.nanoTime() + "@cafe.example";

    mockMvc.perform(post(BASE_PATH + "/auth/business/otp/request").contextPath(BASE_PATH)
            .contentType(APPLICATION_JSON)
            .content("{\"phone\":\"" + phone + "\"}"))
        .andExpect(status().isAccepted());
    String registerCode = dispatchedOtpCode(phone);

    String requestBody =
        "{\"ownerPhone\":\"" + phone + "\",\"code\":\"" + registerCode + "\","
            + "\"ownerEmail\":\"" + email + "\","
            + "\"name\":\"Boba Tea KL\",\"category\":\"Cafe\",\"slug\":\"boba-tea-kl\","
            + "\"address\":\"1 Jalan Ampang\"}";

    MvcResult registerResult =
        mockMvc.perform(post(BASE_PATH + "/auth/business/register").contextPath(BASE_PATH)
                .contentType(APPLICATION_JSON)
                .content(requestBody))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.tokenType").value("Bearer"))
            .andExpect(jsonPath("$.expiresIn").value(jwtService.getBusinessTtl().toSeconds()))
            .andExpect(jsonPath("$.accessToken").isNotEmpty())
            .andExpect(jsonPath("$.business.ownerPhone").value(phone))
            .andExpect(jsonPath("$.business.ownerEmail").value(email))
            .andExpect(jsonPath("$.business.slug").value("boba-tea-kl"))
            .andExpect(jsonPath("$.business.directoryListed").value(true))
            .andExpect(jsonPath("$.business.queues").isArray())
            .andReturn();
    assertThat(JsonPath.<List<?>>read(registerResult.getResponse().getContentAsString(),
        "$.business.queues")).isEmpty();

    mockMvc.perform(post(BASE_PATH + "/auth/business/otp/request").contextPath(BASE_PATH)
            .contentType(APPLICATION_JSON)
            .content("{\"phone\":\"" + phone + "\"}"))
        .andExpect(status().isAccepted());
    String loginCode = dispatchedOtpCode(phone);

    mockMvc.perform(post(BASE_PATH + "/auth/business/otp/verify").contextPath(BASE_PATH)
            .contentType(APPLICATION_JSON)
            .content("{\"phone\":\"" + phone + "\",\"code\":\"000000\"}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("INVALID_OTP"));

    mockMvc.perform(post(BASE_PATH + "/auth/business/otp/verify").contextPath(BASE_PATH)
            .contentType(APPLICATION_JSON)
            .content("{\"phone\":\"" + phone + "\",\"code\":\"" + loginCode + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.accessToken").isNotEmpty())
        .andExpect(jsonPath("$.business.ownerPhone").value(phone))
        .andExpect(jsonPath("$.business.ownerEmail").value(email));

    String unknownPhone = "+919000111122";
    mockMvc.perform(post(BASE_PATH + "/auth/business/otp/request").contextPath(BASE_PATH)
            .contentType(APPLICATION_JSON)
            .content("{\"phone\":\"" + unknownPhone + "\"}"))
        .andExpect(status().isAccepted());
    String unknownCode = dispatchedOtpCode(unknownPhone);

    mockMvc.perform(post(BASE_PATH + "/auth/business/otp/verify").contextPath(BASE_PATH)
            .contentType(APPLICATION_JSON)
            .content("{\"phone\":\"" + unknownPhone + "\",\"code\":\"" + unknownCode + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("NOT_FOUND"));
  }

  @Test
  void nonIndiaPhonePrefixIsRejectedAsBadRequest() throws Exception {
    mockMvc.perform(post(BASE_PATH + "/auth/otp/request").contextPath(BASE_PATH)
            .contentType(APPLICATION_JSON)
            .content("{\"phone\":\"+14155550192\"}"))
        .andExpect(status().isBadRequest());

    mockMvc.perform(post(BASE_PATH + "/auth/business/otp/request").contextPath(BASE_PATH)
            .contentType(APPLICATION_JSON)
            .content("{\"phone\":\"+447911123456\"}"))
        .andExpect(status().isBadRequest());
  }

  @Test
  void meWithoutAuthenticationReturnsContractUnauthorized() throws Exception {
    mockMvc.perform(get(BASE_PATH + "/auth/me").contextPath(BASE_PATH))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.status").value(401))
        .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
  }

  private String dispatchedOtpCode(String phone) {
    List<NotificationOutbound> messages = notificationProvider.sentMessages();
    for (int i = messages.size() - 1; i >= 0; i--) {
      NotificationOutbound message = messages.get(i);
      if (message.type() == NotificationType.OTP && phone.equals(message.recipient())) {
        return message.params().get("code");
      }
    }
    throw new AssertionError("No OTP dispatched to " + phone + "; sent messages: " + messages);
  }
}