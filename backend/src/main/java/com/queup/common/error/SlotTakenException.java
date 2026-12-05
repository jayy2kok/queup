package com.queup.common.error;

import org.springframework.http.HttpStatus;

/**
 * Thrown when an appointment slot is already at capacity when a booking is attempted
 * (409 {@code SLOT_TAKEN}). The slot-level equivalent of {@code ACTIVE_TOKEN_EXISTS}.
 */
public class SlotTakenException extends ApiException {

  /** Creates the exception for an appointment slot that is already full. */
  public SlotTakenException(String message) {
    super(HttpStatus.CONFLICT, "SLOT_TAKEN", message);
  }
}