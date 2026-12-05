package com.queup.common.error;

import org.springframework.http.HttpStatus;

/** Thrown when an OTP code is missing, expired, or wrong (401 {@code INVALID_OTP}). */
public class InvalidOtpException extends ApiException {

  /** Creates the exception for a missing, expired, or incorrect OTP code. */
  public InvalidOtpException(String message) {
    super(HttpStatus.UNAUTHORIZED, "INVALID_OTP", message);
  }
}