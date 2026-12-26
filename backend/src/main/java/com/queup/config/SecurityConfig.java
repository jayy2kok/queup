package com.queup.config;

import com.queup.api.model.ErrorResponse;
import com.queup.config.security.QueUpAuthenticationFilter;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.MediaType;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import tools.jackson.databind.ObjectMapper;

/**
 * Security configuration.
 *
 * <p>The servlet context path ({@code /api/v1}) is stripped before request matching, so the
 * patterns below are relative to the API root. The permit list mirrors the operations the
 * {@code openapi.yaml} contract declares unauthenticated; everything else requires a session
 * cookie or bearer JWT installed by {@link QueUpAuthenticationFilter}.
 *
 * <p>Cross-origin browsers are admitted only for the origins configured in
 * {@code queup.cors.allowed-origins}; the API-docs surface is only public while
 * {@code queup.api-docs.enabled} is true (disabled by the prod profile).
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

  private final QueUpAuthenticationFilter queUpAuthenticationFilter;
  private final ObjectMapper objectMapper;
  private final List<String> allowedOrigins;
  private final boolean apiDocsEnabled;

  /**
   * Creates the security configuration with its JWT filter and cross-origin/API-docs tunables.
   *
   * @param queUpAuthenticationFilter installs the session/bearer principal before authorization.
   * @param objectMapper serializes the contract's JSON error responses.
   * @param allowedOrigins comma-separated allowed CORS origins (blank disables cross-origin).
   * @param apiDocsEnabled whether the Swagger UI / OpenAPI endpoints are publicly reachable.
   */
  public SecurityConfig(
      QueUpAuthenticationFilter queUpAuthenticationFilter,
      ObjectMapper objectMapper,
      @Value("${queup.cors.allowed-origins:}") String allowedOrigins,
      @Value("${queup.api-docs.enabled:true}") boolean apiDocsEnabled) {
    this.queUpAuthenticationFilter = queUpAuthenticationFilter;
    this.objectMapper = objectMapper;
    this.allowedOrigins = parseOrigins(allowedOrigins);
    this.apiDocsEnabled = apiDocsEnabled;
  }

  /** BCrypt hashes business owner passwords and the OTP codes stored by the auth module. */
  @Bean
  PasswordEncoder passwordEncoder() {
    return new BCryptPasswordEncoder();
  }

  /**
   * Builds the cross-origin policy for the API.
   *
   * <p>When {@code queup.cors.allowed-origins} is blank no configuration is registered at all, so
   * {@link CorsConfigurationSource#getCorsConfiguration} returns {@code null} for every path: no
   * {@code Access-Control-Allow-Origin} headers are emitted to cross-origin browsers, while
   * same-origin reverse-proxied requests are never treated as a CORS preflight/rejection and thus
   * cannot fail with {@code 403 Invalid CORS request}. When origins are configured, credentials
   * (the session cookie) are allowed so a cross-site frontend can authenticate.
   *
   * @return the servlet CORS configuration source consumed by Spring Security.
   */
  @Bean
  CorsConfigurationSource corsConfigurationSource() {
    UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
    if (!allowedOrigins.isEmpty()) {
      CorsConfiguration configuration = new CorsConfiguration();
      configuration.setAllowedOriginPatterns(allowedOrigins);
      configuration.setAllowCredentials(true);
      configuration.setAllowedMethods(
          List.of("GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"));
      configuration.setAllowedHeaders(
          List.of("Authorization", "Content-Type", "Accept", "Last-Event-ID"));
      configuration.setMaxAge(3600L);
      source.registerCorsConfiguration("/**", configuration);
    }
    return source;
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
        // Apply the CORS policy above to every request before authorization.
        .cors(Customizer.withDefaults())
        .sessionManagement(session ->
            session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .authorizeHttpRequests(requests -> {
          // Liveness and readiness probes used by Docker health checks.
          requests.requestMatchers("/actuator/health", "/actuator/info").permitAll();
          // The interactive API documentation surface is only public when enabled; the
          // prod profile turns it off so the contract is never exposed to the internet.
          if (apiDocsEnabled) {
            requests
                .requestMatchers("/v3/api-docs/**", "/swagger-ui.html", "/swagger-ui/**",
                    "/openapi.yaml")
                .permitAll();
          } else {
            // Deny explicitly (instead of falling through to anyRequest().authenticated())
            // so even an authenticated session can never fetch the API contract in prod.
            requests
                .requestMatchers("/v3/api-docs/**", "/swagger-ui.html", "/swagger-ui/**",
                    "/openapi.yaml")
                .denyAll();
          }
          requests
              // The error dispatch used for unhandled paths, so anonymous callers to
              // non-existent endpoints get a clean 404 rather than a misleading 403.
              .requestMatchers("/error").permitAll()
              // Public auth entry points: customer and business OTP flows. /auth/me and
              // /auth/logout are authenticated (they carry no matcher) and stay protected.
              .requestMatchers(org.springframework.http.HttpMethod.POST,
                  "/auth/otp/request", "/auth/otp/verify",
                  "/auth/business/otp/request", "/auth/business/otp/verify",
                  "/auth/business/register").permitAll()
              // Owner-only business endpoints. Kept ahead of the public /businesses wildcard
              // so /businesses/me and /businesses/me/analytics/daily are never served publicly.
              .requestMatchers("/businesses/me", "/businesses/me/**").authenticated()
              // Public shop directory, public shop profile by slug, and appointment slot
              // availability (GET only, matching the contract's read-only intent).
              .requestMatchers(org.springframework.http.HttpMethod.GET,
                  "/businesses", "/businesses/*", "/businesses/*/slots").permitAll()
              // Public Web Push VAPID public key config (non-secret metadata).
              .requestMatchers(org.springframework.http.HttpMethod.GET,
                  "/push/vapid-public-key").permitAll()
              // Public, PII-masked Now Serving TV board. The customer queue stream
              // (/queues/*/stream) requires a session per the contract and is not listed here.
              .requestMatchers(org.springframework.http.HttpMethod.GET, "/tv/*/stream").permitAll()
              // Everything else (business self-service, queues, tokens, appointments,
              // analytics, customer SSE stream) needs a session or bearer token.
              .anyRequest().authenticated();
        })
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

  private static List<String> parseOrigins(String raw) {
    if (raw == null || raw.isBlank()) {
      return List.of();
    }
    List<String> origins = Arrays.stream(raw.split(","))
        .map(String::trim)
        .filter(origin -> !origin.isEmpty())
        .toList();
    // With credentials enabled a wildcard origin reflects any attacker-controlled Origin header,
    // so a bare "*" or scheme wildcard must fail startup rather than weaken the policy silently.
    for (String origin : origins) {
      if (origin.equals("*") || origin.equals("http://*") || origin.equals("https://*")) {
        throw new IllegalStateException(
            "queup.cors.allowed-origins must not contain wildcard origins ('" + origin
                + "') because credentials are allowed; list explicit origins instead.");
      }
    }
    return origins;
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
