package com.queup.common.util;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import org.junit.jupiter.api.Test;

class GeoDistanceTest {

  @Test
  void oneDegreeOfLongitudeAtTheEquatorIsAboutOneHundredElevenKilometers() {
    double distance = GeoDistance.distanceMeters(0.0, 0.0, 0.0, 1.0);
    assertThat(distance).isCloseTo(111_195.0, within(250.0));
  }

  @Test
  void zeroDistanceForIdenticalPoints() {
    assertThat(GeoDistance.distanceMeters(3.1390, 101.6869, 3.1390, 101.6869)).isZero();
  }

  @Test
  void newYorkCityKnownPair() {
    // NYC City Hall -> Empire State Building, approx. 4.3 km.
    double distance = GeoDistance.distanceMeters(40.7128, -74.0060, 40.7484, -73.9857);
    assertThat(distance).isBetween(3_900.0, 4_800.0);
  }
}