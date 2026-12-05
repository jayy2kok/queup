package com.queup.common.error;

import com.queup.api.model.ActiveTokenError;
import com.queup.api.model.ErrorResponse;
import com.queup.api.model.GeofenceError;
import com.queup.api.model.GeofenceErrorAllOfDetails;
import jakarta.validation.ConstraintViolationException;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/**
 * Maps application exceptions to the {@code openapi.yaml} error contract.
 *
 * <p>Specialized subclasses of {@link ApiException} produce their structured error bodies
 * ({@code GeofenceError}, {@code ActiveTokenError}); everything else falls back to the generic
 * {@code ErrorResponse}. Unknown exceptions are logged at ERROR and masked as a 500 so internal
 * details never reach clients.
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

  private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

  /** Maps a geofence rejection to the structured {@code GeofenceError} body. */
  @ExceptionHandler(GeofenceOutOfRangeException.class)
  public ResponseEntity<GeofenceError> handleGeofence(GeofenceOutOfRangeException e) {
    GeofenceError body =
        new GeofenceError()
            .timestamp(java.time.OffsetDateTime.now())
            .status(e.getStatus().value())
            .code(e.getCode())
            .message(e.getMessage())
            .details(
                new GeofenceErrorAllOfDetails()
                    .radiusM(e.getRadiusM())
                    .distanceM(e.getDistanceM()));
    return ResponseEntity.status(e.getStatus()).body(body);
  }

  /** Maps a duplicate active-token rejection to the structured {@code ActiveTokenError} body. */
  @ExceptionHandler(ActiveTokenExistsException.class)
  public ResponseEntity<ActiveTokenError> handleActiveToken(ActiveTokenExistsException e) {
    ActiveTokenError body =
        new ActiveTokenError()
            .timestamp(java.time.OffsetDateTime.now())
            .status(e.getStatus().value())
            .code(e.getCode())
            .message(e.getMessage())
            .token(e.getToken());
    return ResponseEntity.status(e.getStatus()).body(body);
  }

  /** Maps any other {@link ApiException} to the generic {@code ErrorResponse} body. */
  @ExceptionHandler(ApiException.class)
  public ResponseEntity<ErrorResponse> handleApi(ApiException e) {
    ErrorResponse body =
        new ErrorResponse()
            .timestamp(java.time.OffsetDateTime.now())
            .status(e.getStatus().value())
            .code(e.getCode())
            .message(e.getMessage());
    return ResponseEntity.status(e.getStatus()).body(body);
  }

  /** Maps bean-validation failures to a 400 with each field error included. */
  @ExceptionHandler(MethodArgumentNotValidException.class)
  public ResponseEntity<ErrorResponse> handleValidation(MethodArgumentNotValidException e) {
    String message =
        e.getBindingResult().getFieldErrors().stream()
            .map(error -> error.getField() + ": " + error.getDefaultMessage())
            .collect(Collectors.joining("; "));
    return badRequest(message);
  }

  /** Maps constraint violations to a 400 validation error. */
  @ExceptionHandler(ConstraintViolationException.class)
  public ResponseEntity<ErrorResponse> handleConstraint(ConstraintViolationException e) {
    return badRequest(e.getMessage() == null ? "Invalid request" : e.getMessage());
  }

  /** Maps an unreadable request body to a 400 validation error. */
  @ExceptionHandler(HttpMessageNotReadableException.class)
  public ResponseEntity<ErrorResponse> handleNotReadable(HttpMessageNotReadableException e) {
    return badRequest("Malformed request body.");
  }

  /** Maps missing or mistyped request parameters to a 400 validation error. */
  @ExceptionHandler({
      MissingServletRequestParameterException.class,
      MethodArgumentTypeMismatchException.class
  })
  public ResponseEntity<ErrorResponse> handleBadParameter(Exception e) {
    return badRequest(e.getMessage() == null ? "Invalid request parameters." : e.getMessage());
  }

  /** Logs an unexpected exception and masks it as a generic 500 response. */
  @ExceptionHandler(Exception.class)
  public ResponseEntity<ErrorResponse> handleUnexpected(Exception e) {
    log.error("Unhandled exception", e);
    ErrorResponse body =
        new ErrorResponse()
            .timestamp(java.time.OffsetDateTime.now())
            .status(HttpStatus.INTERNAL_SERVER_ERROR.value())
            .code("INTERNAL_ERROR")
            .message("An unexpected error occurred.");
    return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(body);
  }

  private static ResponseEntity<ErrorResponse> badRequest(String message) {
    ErrorResponse body =
        new ErrorResponse()
            .timestamp(java.time.OffsetDateTime.now())
            .status(400)
            .code("VALIDATION_ERROR")
            .message(message);
    return ResponseEntity.badRequest().body(body);
  }
}