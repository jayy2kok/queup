package com.queup.common.error;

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
import com.queup.api.model.ActiveTokenError;
import com.queup.api.model.ErrorResponse;
import com.queup.api.model.GeofenceError;
import com.queup.api.model.GeofenceErrorAllOfDetails;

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

  @ExceptionHandler(MethodArgumentNotValidException.class)
  public ResponseEntity<ErrorResponse> handleValidation(MethodArgumentNotValidException e) {
    String message =
        e.getBindingResult().getFieldErrors().stream()
            .map(error -> error.getField() + ": " + error.getDefaultMessage())
            .collect(Collectors.joining("; "));
    return badRequest(message);
  }

  @ExceptionHandler(ConstraintViolationException.class)
  public ResponseEntity<ErrorResponse> handleConstraint(ConstraintViolationException e) {
    return badRequest(e.getMessage() == null ? "Invalid request" : e.getMessage());
  }

  @ExceptionHandler(HttpMessageNotReadableException.class)
  public ResponseEntity<ErrorResponse> handleNotReadable(HttpMessageNotReadableException e) {
    return badRequest("Malformed request body.");
  }

  @ExceptionHandler({
      MissingServletRequestParameterException.class,
      MethodArgumentTypeMismatchException.class
  })
  public ResponseEntity<ErrorResponse> handleBadParameter(Exception e) {
    return badRequest(e.getMessage() == null ? "Invalid request parameters." : e.getMessage());
  }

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