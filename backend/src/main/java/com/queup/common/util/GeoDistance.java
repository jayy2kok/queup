package com.queup.common.util;

/**
 * Great-circle (Haversine) distance between two WGS-84 coordinate pairs.
 *
 * <p>Used by the business module (directory radius filtering), the queue module (geo-fence on
 * join), and nowhere else — kept here so both modules share one implementation.
 */
public final class GeoDistance {

  private static final double EARTH_RADIUS_METERS = 6_371_008.8;

  private GeoDistance() {}

  /**
   * Computes the great-circle distance between two points.
   *
   * @param lat1 first point latitude in degrees.
   * @param lon1 first point longitude in degrees.
   * @param lat2 second point latitude in degrees.
   * @param lon2 second point longitude in degrees.
   * @return the distance in meters along the great-circle path.
   */
  public static double distanceMeters(double lat1, double lon1, double lat2, double lon2) {
    double deltaLat = Math.toRadians(lat2 - lat1);
    double deltaLon = Math.toRadians(lon2 - lon1);
    double a =
        Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2)
            + Math.cos(Math.toRadians(lat1))
                * Math.cos(Math.toRadians(lat2))
                * Math.sin(deltaLon / 2)
                * Math.sin(deltaLon / 2);
    double c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return EARTH_RADIUS_METERS * c;
  }
}