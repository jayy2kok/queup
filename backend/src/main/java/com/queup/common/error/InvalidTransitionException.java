package com.queup.common.error;

import org.springframework.http.HttpStatus;

/**
 * Thrown when a token cannot move to the requested lifecycle state, e.g. calling
 * {@code /serve} on a token that is not {@code CALLED} (409 {@code INVALID_TRANSITION}).
 */
public class InvalidTransitionException extends ApiException {

  /** Creates the exception for an illegal token lifecycle transition. */
  public InvalidTransitionException(String message) {
    super(HttpStatus.CONFLICT, "INVALID_TRANSITION", message);
  }
}