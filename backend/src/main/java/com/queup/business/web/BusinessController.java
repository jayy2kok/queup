package com.queup.business.web;

import com.queup.api.BusinessesApi;
import com.queup.api.model.Business;
import com.queup.api.model.BusinessDirectoryPage;
import com.queup.api.model.BusinessPublic;
import com.queup.api.model.BusinessUpdateRequest;
import com.queup.business.service.BusinessService;
import com.queup.config.security.BusinessPrincipal;
import com.queup.config.security.Principals;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

/**
 * REST endpoints for the public business directory and business owner self-management.
 *
 * <p>Delegates all domain work to {@link BusinessService} and obtains the owner identity from
 * the security context instead of trusting request parameters.
 */
@RestController
public class BusinessController implements BusinessesApi {

  private final BusinessService businessService;

  /**
   * Creates the controller.
   *
   * @param businessService the business domain service.
   */
  public BusinessController(BusinessService businessService) {
    this.businessService = businessService;
  }

  @Override
  public ResponseEntity<BusinessPublic> getBusinessBySlug(String slug) {
    return ResponseEntity.ok(businessService.getPublicBySlug(slug));
  }

  @Override
  public ResponseEntity<Business> getMyBusiness() {
    BusinessPrincipal principal = Principals.business();
    return ResponseEntity.ok(
        businessService.getMyBusiness(principal.id(), principal.ownerEmail()));
  }

  @Override
  public ResponseEntity<BusinessDirectoryPage> searchBusinesses(
      String q,
      String category,
      Boolean listedOnly,
      Integer page,
      Integer size,
      Double lat,
      Double lng,
      Double radiusKm) {
    BusinessDirectoryPage directoryPage =
        businessService.searchDirectory(
            q,
            category,
            listedOnly == null || listedOnly,
            page == null ? 0 : page,
            size == null ? 20 : size,
            lat,
            lng,
            radiusKm);
    return ResponseEntity.ok(directoryPage);
  }

  @Override
  public ResponseEntity<Business> updateMyBusiness(BusinessUpdateRequest businessUpdateRequest) {
    BusinessPrincipal principal = Principals.business();
    return ResponseEntity.ok(
        businessService.updateMyBusiness(
            principal.id(), principal.ownerEmail(), businessUpdateRequest));
  }
}
