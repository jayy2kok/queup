package com.queup.notification;

import com.queup.notification.entity.PushSubscription;

/**
 * Low-level transport seam for delivering encrypted Web Push messages.
 *
 * <p>Kept as an interface so tests can verify alert routing and 410-Gone subscription pruning
 * without contacting external browser push services.
 */
public interface WebPushTransport {

  /**
   * Sends a JSON notification payload to one browser push subscription.
   *
   * @param subscription the stored browser subscription keys and endpoint.
   * @param payloadJson serialized {@link WebPushPayload} JSON string.
   * @throws PushSubscriptionExpiredException when the push service returns HTTP 404 or 410.
   */
  void send(PushSubscription subscription, String payloadJson);
}
