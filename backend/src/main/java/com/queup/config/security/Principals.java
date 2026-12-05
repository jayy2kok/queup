package com.queup.config.security;

import com.queup.common.error.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.lang.Nullable;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

/**
 * Typed access to the authenticated principal installed by {@link QueUpAuthenticationFilter}.
 *
 * <p>Controllers call {@link #customer()} or {@link #business()} instead of reaching into the
 * security context, and receive the correctly typed principal or a contract-conformant error.
 */
public final class Principals {

  private Principals() {}

  /**
   * Returns the current customer principal.
   *
   * @return the current customer principal.
   * @throws ApiException 401 when the request is anonymous.
   */
  public static CustomerPrincipal customer() {
    CustomerPrincipal principal = currentCustomer();
    if (principal == null) {
      throw new ApiException(
          HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "Customer authentication required.");
    }
    return principal;
  }

  /**
   * Returns the current customer principal when one is authenticated.
   *
   * @return the current customer principal, or {@code null} when anonymous or not a customer.
   */
  public static @Nullable CustomerPrincipal currentCustomer() {
    Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
    if (authentication != null && authentication.getPrincipal() instanceof CustomerPrincipal c) {
      return c;
    }
    return null;
  }

  /**
   * Returns the current business-owner principal.
   *
   * @return the current business-owner principal.
   * @throws ApiException 403 when a customer principal is present, 401 when anonymous.
   */
  public static BusinessPrincipal business() {
    Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
    if (authentication != null && authentication.getPrincipal() instanceof BusinessPrincipal b) {
      return b;
    }
    if (currentCustomer() != null) {
      throw new ApiException(
          HttpStatus.FORBIDDEN, "FORBIDDEN", "Business owner access required.");
    }
    throw new ApiException(
        HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "Business owner authentication required.");
  }
}