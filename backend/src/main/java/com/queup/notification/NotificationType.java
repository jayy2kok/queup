package com.queup.notification;

/** Kinds of outbound alerts the platform dispatches. */
public enum NotificationType {
  /** One-time password for customer login. */
  OTP,
  /** The customer's turn is approaching (position &le; notifyAheadCount). */
  TURN_APPROACHING,
  /** The customer's token has been called to the counter. */
  TOKEN_CALLED,
  /** A previously skipped token has been recalled to the counter. */
  TOKEN_RECALLED
}
