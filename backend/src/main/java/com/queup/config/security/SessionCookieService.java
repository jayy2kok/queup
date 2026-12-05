package com.queup.config.security;

import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

/**
 * Builds the HttpOnly session cookie that carries the customer JWT to the browser, and the
 * clearing cookie used at logout.
 */
@Component
public class SessionCookieService {

  private final String cookieName;
  private final boolean secure;
  private final Duration customerTtl;

  /** Creates the service from the configured cookie name, security flag, and session lifetime. */
  public SessionCookieService(
      @Value("${queup.session-cookie.name:queup_session}") String cookieName,
      @Value("${queup.session-cookie.secure:false}") boolean secure,
      @Value("${queup.security.jwt-customer-expiry-days:30}") long customerExpiryDays) {
    this.cookieName = cookieName;
    this.secure = secure;
    this.customerTtl = Duration.ofDays(customerExpiryDays);
  }

  /** Builds the login cookie holding {@code value} (the customer JWT). */
  public ResponseCookie create(String value) {
    return ResponseCookie.from(cookieName, value)
        .httpOnly(true)
        .secure(secure)
        .sameSite("Lax")
        .path("/")
        .maxAge(customerTtl.toSeconds())
        .build();
  }

  /** Builds an expired cookie that removes the session client-side. */
  public ResponseCookie clear() {
    return ResponseCookie.from(cookieName, "")
        .httpOnly(true)
        .secure(secure)
        .sameSite("Lax")
        .path("/")
        .maxAge(0)
        .build();
  }

  /** Returns the configured session cookie name. */
  public String cookieName() {
    return cookieName;
  }
}