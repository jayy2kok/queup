package com.queup.common.error;

import org.springframework.http.HttpStatus;

/** Thrown when a request conflicts with the current state of the resource (409 {@code CONFLICT}). */
public class ConflictException extends ApiException {

  public ConflictException(String message) {
    super(HttpStatus.CONFLICT, "CONFLICT", message);
  }
}