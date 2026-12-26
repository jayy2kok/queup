package com.queup.notification;

import com.queup.api.PushApi;
import com.queup.api.model.PushConfigResponse;
import com.queup.api.model.PushSubscriptionRequest;
import com.queup.config.security.CustomerPrincipal;
import com.queup.queue.service.CustomerGuard;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

/**
 * REST endpoints for browser Web Push configuration and customer push subscription lifecycle.
 */
@RestController
public class PushController implements PushApi {

  private final WebPushService webPushService;

  /**
   * Creates the push controller.
   *
   * @param webPushService manages VAPID configuration and customer push subscriptions.
   */
  public PushController(WebPushService webPushService) {
    this.webPushService = webPushService;
  }

  @Override
  public ResponseEntity<PushConfigResponse> getVapidPublicKey() {
    return ResponseEntity.ok(webPushService.getConfig());
  }

  @Override
  public ResponseEntity<Void> registerPushSubscription(
      PushSubscriptionRequest pushSubscriptionRequest) {
    CustomerPrincipal customer = CustomerGuard.requireCustomer();
    webPushService.register(customer.id(), pushSubscriptionRequest);
    return ResponseEntity.noContent().build();
  }

  @Override
  public ResponseEntity<Void> unregisterPushSubscription(String endpoint) {
    CustomerPrincipal customer = CustomerGuard.requireCustomer();
    webPushService.unregister(customer.id(), endpoint);
    return ResponseEntity.noContent().build();
  }
}
