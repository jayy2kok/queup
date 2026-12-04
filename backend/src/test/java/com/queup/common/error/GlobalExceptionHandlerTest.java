package com.queup.common.error;

import static org.assertj.core.api.Assertions.assertThat;

import com.queup.api.model.GeofenceError;
import com.queup.api.model.GeofenceErrorAllOfDetails;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

class GlobalExceptionHandlerTest {

  private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

  @Test
  void geofenceExceptionProducesStructuredGeofenceError() {
    GeofenceOutOfRangeException e = new GeofenceOutOfRangeException(500, 812.4);

    ResponseEntity<GeofenceError> response = handler.handleGeofence(e);

    assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    GeofenceErrorAllOfDetails details = response.getBody().getDetails();
    assertThat(details.getRadiusM()).isEqualTo(500);
    assertThat(details.getDistanceM()).isEqualTo(812.4);
    assertThat(response.getBody().getCode()).isEqualTo("GEOFENCE_OUT_OF_RANGE");
  }

  @Test
  void badRequestParameterProducesContractValidationError() {
    MethodArgumentTypeMismatchException e =
        new MethodArgumentTypeMismatchException(
            "abc", Integer.class, "limit", null, new IllegalArgumentException("boom"));

    ResponseEntity<com.queup.api.model.ErrorResponse> response = handler.handleBadParameter(e);

    assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
    assertThat(response.getBody().getCode()).isEqualTo("VALIDATION_ERROR");
  }

  @Test
  void apiExceptionProducesGenericErrorResponse() {
    ApiException e = new NotFoundException("Queue not found.");

    ResponseEntity<com.queup.api.model.ErrorResponse> response = handler.handleApi(e);

    assertThat(response.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    assertThat(response.getBody().getCode()).isEqualTo("NOT_FOUND");
    assertThat(response.getBody().getMessage()).isEqualTo("Queue not found.");
  }

  @Test
  void unexpectedExceptionIsMaskedAsInternalError() {
    ResponseEntity<com.queup.api.model.ErrorResponse> response =
        handler.handleUnexpected(new IllegalStateException("boom"));

    assertThat(response.getStatusCode()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR);
    assertThat(response.getBody().getCode()).isEqualTo("INTERNAL_ERROR");
    assertThat(response.getBody().getMessage()).doesNotContain("boom");
  }
}