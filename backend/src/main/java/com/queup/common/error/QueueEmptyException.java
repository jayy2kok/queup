package com.queup.common.error;

import org.springframework.http.HttpStatus;

/**
 * Thrown when a business staff member requests the next token but every waiting token has
 * already been called (409 {@code QUEUE_EMPTY}).
 */
public class QueueEmptyException extends ApiException {

  /** Creates the exception for a call-next request with no waiting tokens. */
  public QueueEmptyException(String message) {
    super(HttpStatus.CONFLICT, "QUEUE_EMPTY", message);
  }
}