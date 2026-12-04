package com.queup.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;

/**
 * Scaffolding-only security configuration.
 *
 * <p>The servlet context path ({@code /api/v1}) is stripped before request matching, so the
 * patterns below are relative to the API root. JWT issuing, OTP authentication filters, and
 * role-based rules arrive with the auth module in Milestone 2.
 */
@Configuration
@EnableWebSecurity
public class SecurityConfig {

  /**
   * Permits the public API surface and authenticates everything else.
   *
   * <p>The rules mirror {@code openapi.yaml}: only the operations the contract declares
   * unauthenticated are permitted; every endpoint with a {@code security} requirement
   * falls through to {@code anyRequest().authenticated()}. {@code /businesses/me} and its
   * descendants are declared before the public directory matcher so an owner "me" route can
   * never be captured by the {@code /businesses/*} wildcard.
   *
   * @param http the security builder supplied by Spring Security
   * @return the configured stateless filter chain
   * @throws Exception when the filter chain cannot be built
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
            .requestMatchers(HttpMethod.POST,
                "/auth/otp/request", "/auth/otp/verify",
                "/auth/business/register", "/auth/business/login").permitAll()
            // Owner-only business endpoints. Kept ahead of the public /businesses wildcard
            // so /businesses/me and /businesses/me/analytics/daily are never served publicly.
            .requestMatchers("/businesses/me", "/businesses/me/**").authenticated()
            // Public shop directory, public shop profile by slug, and appointment slot
            // availability (GET only, matching the contract's read-only intent).
            .requestMatchers(HttpMethod.GET,
                "/businesses", "/businesses/*", "/businesses/*/slots").permitAll()
            // Public, PII-masked Now Serving TV board. The customer queue stream
            // (/queues/*/stream) requires a session per the contract and is not listed here.
            .requestMatchers(HttpMethod.GET, "/tv/*/stream").permitAll()
            // Everything else (business self-service, queues, tokens, appointments,
            // analytics, customer SSE stream) needs a session or bearer token.
            .anyRequest().authenticated());
    return http.build();
  }
}
