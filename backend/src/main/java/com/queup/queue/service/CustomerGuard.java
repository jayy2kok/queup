package com.queup.queue.service;

import com.queup.common.error.ApiException;
import com.queup.common.error.ForbiddenException;
import com.queup.config.security.CustomerPrincipal;
import com.queup.config.security.Principals;

/**
 * Resolves the authenticated customer for customer-only endpoints.
 *
 * <p>Commits the house rule that a verified business token hitting a customer-only operation is a
 * 403, not a 401: the caller is authenticated, just not as a customer.
 */
public final class CustomerGuard {

  private CustomerGuard() {}

  /**
   * Resolves the authenticated customer principal.
   *
   * @return the authenticated customer principal.
   * @throws ApiException 401 when anonymous, 403 when authenticated as a business owner.
   */
  public static CustomerPrincipal requireCustomer() {
    CustomerPrincipal customer = Principals.currentCustomer();
    if (customer != null) {
      return customer;
    }
    // business() throws 401 when anonymous and returns a principal for a business token.
    Principals.business();
    throw new ForbiddenException("Customer access required.");
  }
}
