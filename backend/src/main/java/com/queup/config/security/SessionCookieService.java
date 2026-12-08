package com.queup.config.security;

import java.time.Duration;
import java.util.Locale;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

/**
 * Builds the HttpOnly session cookie that carries the customer JWT to the browser, and the
 * clearing cookie used at logout.
 *
 * <p>The {@code SameSite} policy is configurable because the production frontend and API are
 * cross-site (Vercel UI, Coolify API), which requires {@code SameSite=None; Secure}. Local dev
 * and the same-origin Docker Compose stack keep the safe {@code Lax} default.
 */
@Component
public class SessionCookieService {

  private final String cookieName;
  private final boolean secure;
  private final String sameSite;
  private final Duration customerTtl;

  /** Creates the service from the configured cookie name, security flag, and session lifetime. */
  public SessionCookieService(
      @Value("${queup.session-cookie.name:queup_session}") String cookieName,
      @Value("${queup.session-cookie.secure:false}") boolean secure,
      @Value("${queup.session-cookie.same-site:Lax}") String sameSite,
      @Value("${queup.security.jwt-customer-expiry-days:30}") long customerExpiryDays) {
    this.cookieName = cookieName;
    this.secure = secure;
    this.sameSite = canonicalSameSite(sameSite);
    if ("None".equals(this.sameSite) && !secure) {
      throw new IllegalStateException(
          "queup.session-cookie.same-site=None requires queup.session-cookie.secure=true;"
              + " browsers reject insecure SameSite=None cookies.");
    }
    this.customerTtl = Duration.ofDays(customerExpiryDays);
  }

  /** Builds the login cookie holding {@code value} (the customer JWT). */
  public ResponseCookie create(String value) {
    return ResponseCookie.from(cookieName, value)
        .httpOnly(true)
        .secure(secure)
        .sameSite(sameSite)
        .path("/")
        .maxAge(customerTtl.toSeconds())
        .build();
  }

  /** Builds an expired cookie that removes the session client-side. */
  public ResponseCookie clear() {
    return ResponseCookie.from(cookieName, "")
        .httpOnly(true)
        .secure(secure)
        .sameSite(sameSite)
        .path("/")
        .maxAge(0)
        .build();
  }

  /** Returns the configured session cookie name. */
  public String cookieName() {
    return cookieName;
  }

  /** Returns the configured {@code SameSite} policy in canonical form. */
  public String sameSite() {
    return sameSite;
  }

  private static String canonicalSameSite(String value) {
    String normalized = value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
    return switch (normalized) {
      case "strict" -> "Strict";
      case "lax" -> "Lax";
      case "none" -> "None";
      default -> throw new IllegalStateException(
          "queup.session-cookie.same-site must be one of Strict, Lax, None but was '"
              + value + "'.");
    };
  }
}
