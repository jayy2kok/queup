package com.queup.notification;

/**
 * Signals that a browser push service returned HTTP 404 or 410 Gone, indicating the subscription
 * is no longer valid and should be deleted.
 */
public class PushSubscriptionExpiredException extends RuntimeException {

  /** Creates the exception with a diagnostic status message. */
  public PushSubscriptionExpiredException(String message) {
    super(message);
  }
}
