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
            // Public live streams for customer tickets and TV displays.
            .requestMatchers(HttpMethod.GET, "/queues/*/stream", "/tv/*/stream").permitAll()
            // OTP login and business credential endpoints.
            .requestMatchers("/auth/**").permitAll()
            // Public shop directory and shop details.
            .requestMatchers("/businesses", "/businesses/*").permitAll()
            // Public appointment slot availability.
            .requestMatchers("/businesses/*/slots").permitAll()
            // Liveness and readiness probes used by Docker health checks.
            .requestMatchers("/actuator/health", "/actuator/info").permitAll()
            // Interactive API documentation served under the context path.
            .requestMatchers("/v3/api-docs/**", "/swagger-ui.html", "/swagger-ui/**").permitAll()
            // The repo-root OpenAPI contract bundled as a static resource (/openapi.yaml).
            .requestMatchers("/openapi.yaml").permitAll()
            // Everything else (staff queue control, bookings, analytics) needs a session.
            .anyRequest().authenticated());
    return http.build();
  }
}
