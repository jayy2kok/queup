package com.queup.common.error;

import org.springframework.http.HttpStatus;

/**
 * Thrown when a rate-limit budget is exhausted, e.g. too many OTP requests per phone or per IP
 * (429 {@code TOO_MANY_REQUESTS}).
 */
public class RateLimitException extends ApiException {

  /** Creates the exception for an exhausted rate-limit budget. */
  public RateLimitException(String message) {
    super(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_REQUESTS", message);
  }
}