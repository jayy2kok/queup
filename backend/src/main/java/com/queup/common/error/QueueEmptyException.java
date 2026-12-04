package com.queup.common.error;

import org.springframework.http.HttpStatus;

/**
 * Thrown when a business staff member requests the next token but every waiting token has
 * already been called (409 {@code QUEUE_EMPTY}).
 */
public class QueueEmptyException extends ApiException {

  public QueueEmptyException(String message) {
    super(HttpStatus.CONFLICT, "QUEUE_EMPTY", message);
  }
}