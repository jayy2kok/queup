package com.queup.config;

import com.queup.api.model.ErrorResponse;
import com.queup.config.security.QueUpAuthenticationFilter;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.OffsetDateTime;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import tools.jackson.databind.ObjectMapper;

/**
 * Security configuration.
 *
 * <p>The servlet context path ({@code /api/v1}) is stripped before request matching, so the
 * patterns below are relative to the API root. The permit list mirrors the operations the
 * {@code openapi.yaml} contract declares unauthenticated; everything else requires a session
 * cookie or bearer JWT installed by {@link QueUpAuthenticationFilter}.
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

  private final QueUpAuthenticationFilter queUpAuthenticationFilter;
  private final ObjectMapper objectMapper;

  /** Creates the security configuration with its JWT filter and JSON error mapper. */
  public SecurityConfig(
      QueUpAuthenticationFilter queUpAuthenticationFilter, ObjectMapper objectMapper) {
    this.queUpAuthenticationFilter = queUpAuthenticationFilter;
    this.objectMapper = objectMapper;
  }

  /** BCrypt hashes business owner passwords and the OTP codes stored by the auth module. */
  @Bean
  PasswordEncoder passwordEncoder() {
    return new BCryptPasswordEncoder();
  }

  /**
   * Permits the public API surface and authenticates everything else.
   *
   * <p>{@code /businesses/me} and its descendants are declared before the public directory
   * matcher so an owner "me" route can never be captured by the {@code /businesses/*} wildcard.
   *
   * @param http the security builder supplied by Spring Security.
   * @return the configured stateless filter chain.
   * @throws Exception when the filter chain cannot be built.
   */
  @Bean
  SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
    http
        // CSRF protection is unnecessary for a stateless, token-based API.
        .csrf(AbstractHttpConfigurer::disable)
        .sessionManagement(session ->
            session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .authorizeHttpRequests(requests -> requests
            // Liveness and readiness probes used by Docker health checks, plus the
            // interactive API documentation surface (dev/pilot; revisit in production).
            .requestMatchers("/actuator/health", "/actuator/info").permitAll()
            .requestMatchers("/v3/api-docs/**", "/swagger-ui.html", "/swagger-ui/**",
                "/openapi.yaml").permitAll()
            // The error dispatch used for unhandled paths, so anonymous callers to
            // non-existent endpoints get a clean 404 rather than a misleading 403.
            .requestMatchers("/error").permitAll()
            // Public auth entry points: OTP login and business credentials. /auth/me and
            // /auth/logout are authenticated (they carry no matcher) and stay protected.
            .requestMatchers(org.springframework.http.HttpMethod.POST,
                "/auth/otp/request", "/auth/otp/verify",
                "/auth/business/register", "/auth/business/login").permitAll()
            // Owner-only business endpoints. Kept ahead of the public /businesses wildcard
            // so /businesses/me and /businesses/me/analytics/daily are never served publicly.
            .requestMatchers("/businesses/me", "/businesses/me/**").authenticated()
            // Public shop directory, public shop profile by slug, and appointment slot
            // availability (GET only, matching the contract's read-only intent).
            .requestMatchers(org.springframework.http.HttpMethod.GET,
                "/businesses", "/businesses/*", "/businesses/*/slots").permitAll()
            // Public, PII-masked Now Serving TV board. The customer queue stream
            // (/queues/*/stream) requires a session per the contract and is not listed here.
            .requestMatchers(org.springframework.http.HttpMethod.GET, "/tv/*/stream").permitAll()
            // Everything else (business self-service, queues, tokens, appointments,
            // analytics, customer SSE stream) needs a session or bearer token.
            .anyRequest().authenticated())
        // Emit the contract's JSON ErrorResponse instead of Spring's default HTML 403.
        .exceptionHandling(exceptions -> exceptions
            .authenticationEntryPoint((request, response, authFailure) ->
                writeError(response, HttpServletResponse.SC_UNAUTHORIZED,
                    "UNAUTHENTICATED", "Authentication is required."))
            .accessDeniedHandler((request, response, denied) ->
                writeError(response, HttpServletResponse.SC_FORBIDDEN,
                    "FORBIDDEN", "You do not have access to this resource.")))
        // Install the JWT/session reader ahead of the standard authentication entry point.
        .addFilterBefore(queUpAuthenticationFilter, UsernamePasswordAuthenticationFilter.class);
    return http.build();
  }

  private void writeError(
      HttpServletResponse response, int status, String code, String message) throws IOException {
    response.setStatus(status);
    response.setContentType(MediaType.APPLICATION_JSON_VALUE);
    ErrorResponse body =
        new ErrorResponse()
            .timestamp(OffsetDateTime.now())
            .status(status)
            .code(code)
            .message(message);
    objectMapper.writeValue(response.getWriter(), body);
  }
}