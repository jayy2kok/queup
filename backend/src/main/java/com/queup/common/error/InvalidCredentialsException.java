package com.queup.common.error;

import org.springframework.http.HttpStatus;

/**
 * Thrown when a business login fails because the email or password is wrong
 * (401 {@code INVALID_CREDENTIALS}). A single code for either failure so the API never
 * discloses whether an email is registered.
 */
public class InvalidCredentialsException extends ApiException {

  /** Creates the exception for a failed business login. */
  public InvalidCredentialsException(String message) {
    super(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", message);
  }
}