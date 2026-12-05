package com.queup.common.error;

import org.springframework.http.HttpStatus;

/**
 * Thrown when an authenticated principal lacks the role required by an endpoint
 * (403 {@code FORBIDDEN}).
 */
public class ForbiddenException extends ApiException {

  /** Creates the exception for a 403 authorization failure. */
  public ForbiddenException(String message) {
    super(HttpStatus.FORBIDDEN, "FORBIDDEN", message);
  }
}