package com.queup.analytics;

import com.queup.api.AnalyticsApi;
import com.queup.api.model.AnalyticsDaily;
import com.queup.config.security.BusinessPrincipal;
import com.queup.config.security.Principals;
import java.time.LocalDate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Implements the owner-facing daily analytics operation from {@code openapi.yaml}.
 *
 * <p>The business is always derived from the authenticated principal, never from a request
 * parameter, so an owner can only read their own metrics.
 */
@RestController
public class AnalyticsController implements AnalyticsApi {

  private final AnalyticsService analyticsService;

  /**
   * Creates the controller.
   *
   * @param analyticsService aggregates the requested service day.
   */
  public AnalyticsController(AnalyticsService analyticsService) {
    this.analyticsService = analyticsService;
  }

  @Override
  public ResponseEntity<AnalyticsDaily> getDailyAnalytics(
      @RequestParam(value = "date", required = false)
      @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
    BusinessPrincipal business = Principals.business();
    return ResponseEntity.ok(analyticsService.getDailyAnalytics(business.id(), date));
  }
}
