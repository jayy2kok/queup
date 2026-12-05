package com.queup.common.error;

import org.springframework.http.HttpStatus;

/** Thrown when an OTP has exceeded its maximum attempt count (429 {@code OTP_LOCKED}). */
public class OtpLockedException extends ApiException {

  /** Creates the exception for an OTP that exceeded its attempt limit. */
  public OtpLockedException(String message) {
    super(HttpStatus.TOO_MANY_REQUESTS, "OTP_LOCKED", message);
  }
}