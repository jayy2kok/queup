package com.queup.notification;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * VAPID configuration for browser Web Push delivery.
 *
 * <p>Binding prefix {@code queup.push.vapid}. When either key is blank, Web Push stays cleanly
 * disabled so local development and test suites run without provisioning VAPID credentials.
 *
 * @param publicKey URL-safe Base64 ECDSA P-256 public key shared with browsers.
 * @param privateKey URL-safe Base64 ECDSA P-256 private key used to sign VAPID JWTs.
 * @param subject contact URI ({@code mailto:} or {@code https:}) sent in VAPID claims.
 */
@ConfigurationProperties(prefix = "queup.push.vapid")
public record WebPushProperties(String publicKey, String privateKey, String subject) {

  private static final String DEFAULT_SUBJECT = "mailto:alerts@queup.jm360.in";

  /** Normalizes whitespace and applies a fallback contact subject. */
  public WebPushProperties {
    publicKey = publicKey == null ? "" : publicKey.trim();
    privateKey = privateKey == null ? "" : privateKey.trim();
    subject = (subject == null || subject.isBlank()) ? DEFAULT_SUBJECT : subject.trim();
  }

  /** Whether both VAPID keys are configured and Web Push delivery is active. */
  public boolean isEnabled() {
    return !publicKey.isEmpty() && !privateKey.isEmpty();
  }
}
