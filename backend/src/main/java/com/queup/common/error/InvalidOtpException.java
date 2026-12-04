package com.queup.common.error;

import org.springframework.http.HttpStatus;

/** Thrown when an OTP code is missing, expired, or wrong (401 {@code INVALID_OTP}). */
public class InvalidOtpException extends ApiException {

  public InvalidOtpException(String message) {
    super(HttpStatus.UNAUTHORIZED, "INVALID_OTP", message);
  }
}