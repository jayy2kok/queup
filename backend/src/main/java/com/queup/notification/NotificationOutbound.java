package com.queup.notification;

import java.util.Map;

/**
 * A channel-agnostic alert to be rendered by a {@link NotificationProvider}.
 *
 * @param recipient the destination handle (phone number for SMS/WhatsApp).
 * @param type the alert kind.
 * @param params template parameters the provider renders (e.g. {@code code} for OTP,
 *     {@code tokenCode}/{@code queueName} for turn alerts). Never {@code null}.
 */
public record NotificationOutbound(
    String recipient, NotificationType type, Map<String, String> params) {

  /** Normalizes a missing parameter map to an empty one. */
  public NotificationOutbound {
    params = params == null ? Map.of() : params;
  }
}