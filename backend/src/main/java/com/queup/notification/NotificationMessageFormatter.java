package com.queup.notification;

import org.springframework.stereotype.Component;

/**
 * Renders the customer-facing text for each {@link NotificationType} so every {@link SmsTransport}
 * receives the same message and templates never diverge between providers.
 *
 * <p>Package-private on purpose: it is an internal detail of {@link SmsProvider}, not part of the
 * notification module's public surface.
 */
@Component
class NotificationMessageFormatter {

  /**
   * Renders an alert into a concise SMS body.
   *
   * @param outbound the alert, including the template parameters for its type.
   * @return the message text delivered to the recipient.
   */
  String format(NotificationOutbound outbound) {
    return switch (outbound.type()) {
      case OTP -> "Your QueUp verification code is " + param(outbound, "code")
          + ". Valid for 5 minutes.";
      case TURN_APPROACHING -> "QueUp: Token " + param(outbound, "tokenCode")
          + " is coming up (" + param(outbound, "position") + " ahead).";
      case TOKEN_CALLED -> "QueUp: Token " + param(outbound, "tokenCode")
          + " is now being called at the counter.";
      case TOKEN_RECALLED -> "QueUp: Token " + param(outbound, "tokenCode")
          + " is being recalled to the counter.";
    };
  }

  private static String param(NotificationOutbound outbound, String key) {
    String value = outbound.params().get(key);
    return value == null ? "" : value;
  }
}
