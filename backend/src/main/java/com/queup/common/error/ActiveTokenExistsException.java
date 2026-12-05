package com.queup.common.error;

import com.queup.api.model.QueueToken;
import org.springframework.http.HttpStatus;

/**
 * Thrown when a customer already holds an active token (WAITING/CALLED/SERVING) for the queue
 * (409 {@code ACTIVE_TOKEN_EXISTS}). Carries the existing token DTO so the handler can build the
 * {@code ActiveTokenError} contract body.
 */
public class ActiveTokenExistsException extends ApiException {

  private final QueueToken token;

  /** Creates the exception with the conflicting token included in the error payload. */
  public ActiveTokenExistsException(String message, QueueToken token) {
    super(HttpStatus.CONFLICT, "ACTIVE_TOKEN_EXISTS", message);
    this.token = token;
  }

  /**
   * Returns the customer's existing active token.
   *
   * @return the token formatted for the error payload.
   */
  public QueueToken getToken() {
    return token;
  }
}