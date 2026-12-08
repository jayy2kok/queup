package com.queup.config.security;

import com.queup.common.error.ApiException;
import com.queup.config.security.JwtService.DecodedToken;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Reads the session JWT from the {@code Authorization: Bearer} header or the {@code queup_session}
 * cookie and installs the matching principal (customer or business) into the security context.
 *
 * <p>The filter never rejects the request: an invalid or expired token just leaves the request
 * anonymous and the authorization rules then return 401/403.
 */
@Component
public class QueUpAuthenticationFilter extends OncePerRequestFilter {

  private static final String BEARER_PREFIX = "Bearer ";

  private final JwtService jwtService;
  private final String cookieName;

  /** Creates the filter from the JWT service and the configured session cookie name. */
  public QueUpAuthenticationFilter(
      JwtService jwtService,
      @Value("${queup.session-cookie.name:queup_session}") String cookieName) {
    this.jwtService = jwtService;
    this.cookieName = cookieName;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
      throws ServletException, IOException {
    String token = extractToken(request);
    if (token != null) {
      try {
        DecodedToken decoded = jwtService.parse(token);
        if (decoded.isCustomer() && decoded.phone() != null) {
          CustomerPrincipal principal =
              new CustomerPrincipal(decoded.subjectId(), decoded.phone(), decoded.displayName());
          authenticate(principal, "ROLE_CUSTOMER");
        } else if (decoded.isBusiness()) {
          BusinessPrincipal principal =
              new BusinessPrincipal(decoded.subjectId(), decoded.phone(), decoded.email());
          authenticate(principal, "ROLE_BUSINESS");
        }
      } catch (ApiException | IllegalArgumentException ignored) {
        // Invalid or expired token: proceed anonymous; the authorization rules decide the outcome.
      }
    }
    filterChain.doFilter(request, response);
  }

  private String extractToken(HttpServletRequest request) {
    HttpServletRequest requestToUse = request;
    String header = requestToUse.getHeader(HttpHeaders.AUTHORIZATION);
    if (header != null && header.startsWith(BEARER_PREFIX)) {
      return header.substring(BEARER_PREFIX.length());
    }
    Cookie[] cookies = requestToUse.getCookies();
    if (cookies != null) {
      for (Cookie cookie : cookies) {
        if (cookieName.equals(cookie.getName()) && cookie.getValue() != null
            && !cookie.getValue().isBlank()) {
          return cookie.getValue();
        }
      }
    }
    return null;
  }

  private static void authenticate(Object principal, String role) {
    UsernamePasswordAuthenticationToken authentication =
        new UsernamePasswordAuthenticationToken(
            principal, null, List.of(new SimpleGrantedAuthority(role)));
    SecurityContextHolder.getContext().setAuthentication(authentication);
  }
}