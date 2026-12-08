package com.queup.config;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.queup.config.security.JwtService;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Verifies the production hardening of the security filter chain: with API docs disabled the
 * documentation endpoints are not public, and CORS admits only the configured origins.
 */
@Testcontainers(disabledWithoutDocker = true)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@TestPropertySource(properties = {
    "queup.api-docs.enabled=false",
    "queup.cors.allowed-origins=https://app.example.com"
})
class SecurityCorsIntegrationTest {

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
  private JwtService jwtService;

  private MockMvc mockMvc;

  @BeforeEach
  void setUp() {
    mockMvc =
        MockMvcBuilders.webAppContextSetup(context)
            .apply(SecurityMockMvcConfigurers.springSecurity())
            .build();
  }

  @Test
  void apiDocsAreNotPublicWhenDisabled() throws Exception {
    mockMvc.perform(get(BASE_PATH + "/v3/api-docs").contextPath(BASE_PATH))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void swaggerUiIsNotPublicWhenDisabled() throws Exception {
    mockMvc.perform(get(BASE_PATH + "/swagger-ui/index.html").contextPath(BASE_PATH))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void openApiYamlIsDeniedEvenForAuthenticatedCallersWhenDisabled() throws Exception {
    // denyAll, not anyRequest().authenticated(): a logged-in caller must get 403, not the contract.
    String jwt = jwtService.issueCustomerToken(UUID.randomUUID(), "+601234567890", "Rina");

    mockMvc.perform(get(BASE_PATH + "/openapi.yaml").contextPath(BASE_PATH)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + jwt))
        .andExpect(status().isForbidden());
  }

  @Test
  void corsPreflightFromAllowedOriginIsAcceptedWithCredentials() throws Exception {
    mockMvc.perform(options(BASE_PATH + "/auth/otp/request").contextPath(BASE_PATH)
            .header(HttpHeaders.ORIGIN, "https://app.example.com")
            .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "POST")
            .header(HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS, "Content-Type"))
        .andExpect(status().isOk())
        .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN,
            "https://app.example.com"))
        .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_CREDENTIALS, "true"));
  }

  @Test
  void corsPreflightFromDisallowedOriginIsRejected() throws Exception {
    mockMvc.perform(options(BASE_PATH + "/auth/otp/request").contextPath(BASE_PATH)
            .header(HttpHeaders.ORIGIN, "https://evil.example.com")
            .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "POST"))
        .andExpect(status().isForbidden());
  }
}
