package com.queup.common.error;

import org.springframework.http.HttpStatus;

/** Thrown when a request conflicts with the resource's current state (409 {@code CONFLICT}). */
public class ConflictException extends ApiException {

  /** Creates the exception for a 409 state conflict. */
  public ConflictException(String message) {
    super(HttpStatus.CONFLICT, "CONFLICT", message);
  }
}