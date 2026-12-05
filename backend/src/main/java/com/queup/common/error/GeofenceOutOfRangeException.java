package com.queup.common.error;

import org.springframework.http.HttpStatus;

/**
 * Thrown when a customer join attempt is outside the business's geo-fence
 * (403 {@code GEOFENCE_OUT_OF_RANGE}). Carries the fence radius and the measured distance so the
 * handler can build the {@code GeofenceError} contract body.
 */
public class GeofenceOutOfRangeException extends ApiException {

  private final int radiusM;
  private final double distanceM;

  /** Creates the exception from the configured fence radius and the measured distance. */
  public GeofenceOutOfRangeException(int radiusM, double distanceM) {
    super(HttpStatus.FORBIDDEN, "GEOFENCE_OUT_OF_RANGE",
        "You are outside the business's serve area (" + Math.round(distanceM) + "m away, "
            + "limit " + radiusM + "m).");
    this.radiusM = radiusM;
    this.distanceM = distanceM;
  }

  public int getRadiusM() {
    return radiusM;
  }

  public double getDistanceM() {
    return distanceM;
  }
}