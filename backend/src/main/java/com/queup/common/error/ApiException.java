package com.queup.common.error;

import org.springframework.http.HttpStatus;

/**
 * Base class for every application-level (domain) error thrown by QueUp services.
 *
 * <p>Subclasses carry an HTTP status and a stable machine-readable {@code code} matching the
 * {@code openapi.yaml} error model keys. {@link GlobalExceptionHandler} maps subclasses to the
 * generated error responses (never a {@code Throwable} leaking past the controller boundary).
 */
public class ApiException extends RuntimeException {

  private final HttpStatus status;
  private final String code;

  /**
   * Creates an {@link ApiException}.
   *
   * @param status the HTTP status to return.
   * @param code the stable error code from the OpenAPI contract
   * @param message a human-readable description of the failure
   */
  public ApiException(HttpStatus status, String code, String message) {
    super(message);
    this.status = status;
    this.code = code;
  }

  public HttpStatus getStatus() {
    return status;
  }

  public String getCode() {
    return code;
  }
}