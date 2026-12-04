package com.queup.common.error;

import org.springframework.http.HttpStatus;

/**
 * Thrown when a request is well-formed but violates a business rule with no finer-grained
 * error code (400 {@code BAD_REQUEST}).
 */
public class BadRequestException extends ApiException {

  public BadRequestException(String message) {
    super(HttpStatus.BAD_REQUEST, "BAD_REQUEST", message);
  }
}