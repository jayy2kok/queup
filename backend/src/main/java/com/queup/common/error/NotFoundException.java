package com.queup.common.error;

import org.springframework.http.HttpStatus;

/** Thrown when a requested resource does not exist (404 {@code NOT_FOUND}). */
public class NotFoundException extends ApiException {

  public NotFoundException(String message) {
    super(HttpStatus.NOT_FOUND, "NOT_FOUND", message);
  }
}