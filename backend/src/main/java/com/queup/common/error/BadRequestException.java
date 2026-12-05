package com.queup.common.error;

import org.springframework.http.HttpStatus;

/**
 * Thrown when a request is well-formed but violates a business rule with no finer-grained
 * error code (400 {@code VALIDATION_ERROR}).
 */
public class BadRequestException extends ApiException {

  /** Creates the exception for a 400 validation failure. */
  public BadRequestException(String message) {
    super(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", message);
  }
}