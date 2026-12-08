package com.queup.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import com.queup.config.security.QueUpAuthenticationFilter;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import tools.jackson.databind.json.JsonMapper;

class SecurityConfigTest {

  private static SecurityConfig configWithOrigins(String origins) {
    return new SecurityConfig(
        mock(QueUpAuthenticationFilter.class), new JsonMapper(), origins, true);
  }

  private static CorsConfiguration corsFor(SecurityConfig config, String path) {
    CorsConfigurationSource source = config.corsConfigurationSource();
    return source.getCorsConfiguration(new MockHttpServletRequest("GET", path));
  }

  @Test
  void configuredOriginsEnableCredentialedCrossOriginRequests() {
    SecurityConfig config =
        configWithOrigins("https://app.example.com, https://preview.example.com ");

    CorsConfiguration cors = corsFor(config, "/queues/123/stream");

    assertThat(cors.getAllowedOriginPatterns())
        .containsExactly("https://app.example.com", "https://preview.example.com");
    assertThat(cors.getAllowCredentials()).isTrue();
    assertThat(cors.getAllowedMethods())
        .containsExactly("GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS");
    assertThat(cors.getAllowedHeaders())
        .containsExactly("Authorization", "Content-Type", "Accept", "Last-Event-ID");
    assertThat(cors.getMaxAge()).isEqualTo(3600L);
  }

  @Test
  void corsPolicyAppliesToEveryPath() {
    SecurityConfig config = configWithOrigins("https://app.example.com");

    assertThat(corsFor(config, "/auth/otp/request").getAllowCredentials()).isTrue();
    assertThat(corsFor(config, "/tv/cafe/stream").getAllowCredentials()).isTrue();
  }

  @Test
  void blankOriginsAllowNoCrossOriginRequests() {
    CorsConfiguration cors = corsFor(configWithOrigins("  "), "/queues");

    assertThat(cors).isNull();
  }

  @Test
  void trailingAndLeadingWhitespaceAroundOriginsIsTrimmed() {
    SecurityConfig config = configWithOrigins("  https://one.example.com ,, https://two.example.com");

    assertThat(corsFor(config, "/x").getAllowedOriginPatterns())
        .containsExactly("https://one.example.com", "https://two.example.com");
  }

  @Test
  void bareWildcardOriginIsRejected() {
    assertThatThrownBy(() -> configWithOrigins("*"))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("wildcard");
  }

  @Test
  void schemeWildcardOriginsAreRejected() {
    assertThatThrownBy(() -> configWithOrigins("http://*"))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("http://*");
    assertThatThrownBy(() -> configWithOrigins("https://*"))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("https://*");
  }

  @Test
  void wildcardAmongExplicitOriginsIsRejected() {
    assertThatThrownBy(() ->
            configWithOrigins("https://app.example.com, https://*"))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("wildcard");
  }
}
