package com.queup.notification;

import com.queup.api.model.PushConfigResponse;
import com.queup.api.model.PushSubscriptionRequest;
import com.queup.auth.repository.CustomerProfileRepository;
import com.queup.common.error.BadRequestException;
import com.queup.notification.entity.NotificationLog;
import com.queup.notification.entity.PushSubscription;
import com.queup.notification.repository.NotificationLogRepository;
import com.queup.notification.repository.PushSubscriptionRepository;
import com.queup.queue.repository.QueueTokenRepository;
import java.net.URI;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

/**
 * Manages customer browser push subscriptions and delivers encrypted Web Push alerts.
 *
 * <p>Each alert delivery checks {@link WebPushProperties#isEnabled()}, serializes the payload once,
 * dispatches across every subscription registered for the customer's verified phone, and
 * automatically deletes subscriptions whose push endpoint returns 404/410 Gone.
 */
@Service
public class WebPushService {

  static final String WEB_PUSH_CHANNEL = "web_push";
  private static final String STATUS_SENT = "SENT";
  private static final Logger log = LoggerFactory.getLogger(WebPushService.class);

  private final WebPushProperties properties;
  private final PushSubscriptionRepository subscriptionRepository;
  private final CustomerProfileRepository customerProfileRepository;
  private final NotificationLogRepository notificationLogRepository;
  private final QueueTokenRepository queueTokenRepository;
  private final WebPushTransport transport;
  private final ObjectMapper objectMapper;

  /** Creates the Web Push service. */
  public WebPushService(
      WebPushProperties properties,
      PushSubscriptionRepository subscriptionRepository,
      CustomerProfileRepository customerProfileRepository,
      NotificationLogRepository notificationLogRepository,
      QueueTokenRepository queueTokenRepository,
      WebPushTransport transport,
      ObjectMapper objectMapper) {
    this.properties = properties;
    this.subscriptionRepository = subscriptionRepository;
    this.customerProfileRepository = customerProfileRepository;
    this.notificationLogRepository = notificationLogRepository;
    this.queueTokenRepository = queueTokenRepository;
    this.transport = transport;
    this.objectMapper = objectMapper;
  }

  /** Returns whether Web Push is enabled and its public VAPID key when configured. */
  public PushConfigResponse getConfig() {
    PushConfigResponse response = new PushConfigResponse().enabled(properties.isEnabled());
    if (properties.isEnabled()) {
      response.setPublicKey(properties.publicKey());
    }
    return response;
  }

  /**
   * Registers or refreshes a browser PushManager subscription for the authenticated customer.
   *
   * @param customerId the authenticated customer profile id.
   * @param request the browser subscription endpoint and ECDH/auth secrets.
   */
  @Transactional
  public void register(UUID customerId, PushSubscriptionRequest request) {
    String endpoint = validateEndpoint(request.getEndpoint());
    String p256dh = requireTrimmed(request.getP256dh(), "p256dh");
    String auth = requireTrimmed(request.getAuth(), "auth");
    String userAgent = trimToNull(request.getUserAgent(), 512);

    PushSubscription subscription =
        subscriptionRepository.findByEndpoint(endpoint).orElseGet(PushSubscription::new);
    subscription.setCustomer(customerProfileRepository.getReferenceById(customerId));
    subscription.setEndpoint(endpoint);
    subscription.setP256dh(p256dh);
    subscription.setAuth(auth);
    subscription.setUserAgent(userAgent);
    subscriptionRepository.save(subscription);
  }

  /**
   * Removes the specified browser push subscription owned by the authenticated customer.
   *
   * @param customerId the authenticated customer profile id.
   * @param endpoint the push endpoint URL to remove.
   */
  @Transactional
  public void unregister(UUID customerId, String endpoint) {
    String validated = validateEndpoint(endpoint);
    subscriptionRepository.deleteByEndpointAndCustomerId(validated, customerId);
  }

  /**
   * Claims a deduplicated {@code notification_log} slot under {@code web_push} in its own
   * transaction so duplicate lifecycle events never trigger double notifications.
   *
   * @param tokenId the token that triggered the alert.
   * @param eventType the alert kind ({@code TURN_APPROACHING}, {@code TOKEN_CALLED}).
   */
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void claimAlert(UUID tokenId, String eventType) {
    NotificationLog entry = new NotificationLog();
    entry.setToken(queueTokenRepository.getReferenceById(tokenId));
    entry.setChannel(WEB_PUSH_CHANNEL);
    entry.setEventType(eventType);
    entry.setStatus(STATUS_SENT);
    entry.setSentAt(OffsetDateTime.now());
    notificationLogRepository.saveAndFlush(entry);
  }

  /**
   * Dispatches a Web Push notification to all subscriptions registered for a phone number.
   *
   * @param customerPhone the verified customer phone number.
   * @param payload the notification payload to serialize and encrypt.
   */
  public void sendToPhone(String customerPhone, WebPushPayload payload) {
    if (!properties.isEnabled() || customerPhone == null || customerPhone.isBlank()) {
      return;
    }
    List<PushSubscription> subscriptions =
        subscriptionRepository.findAllByCustomerPhone(customerPhone);
    if (subscriptions.isEmpty()) {
      return;
    }
    String json = serialize(payload);
    for (PushSubscription subscription : subscriptions) {
      try {
        transport.send(subscription, json);
      } catch (PushSubscriptionExpiredException expired) {
        log.info("Pruning expired Web Push subscription: {}", expired.getMessage());
        pruneSubscription(subscription.getId());
      } catch (RuntimeException failure) {
        log.warn("Web Push delivery failed for type={}: {}", payload.type(), failure.getMessage());
      }
    }
  }

  private void pruneSubscription(UUID subscriptionId) {
    try {
      subscriptionRepository.deleteById(subscriptionId);
    } catch (RuntimeException ex) {
      log.warn("Failed to prune expired push subscription {}", subscriptionId, ex);
    }
  }

  private String serialize(WebPushPayload payload) {
    try {
      return objectMapper.writeValueAsString(payload);
    } catch (JacksonException ex) {
      throw new IllegalStateException("Failed to serialize Web Push payload.", ex);
    }
  }

  private static String validateEndpoint(String rawEndpoint) {
    if (rawEndpoint == null || rawEndpoint.isBlank()) {
      throw new BadRequestException("Push subscription endpoint is required.");
    }
    String raw = rawEndpoint.trim();
    if (raw.length() > 2048) {
      throw new BadRequestException("Push subscription endpoint exceeds maximum length.");
    }
    URI endpoint;
    try {
      endpoint = URI.create(raw);
    } catch (IllegalArgumentException ex) {
      throw new BadRequestException("Push subscription endpoint must be a valid URL.");
    }
    String scheme = endpoint.getScheme();
    if (scheme == null || !scheme.toLowerCase(Locale.ROOT).equals("https")) {
      throw new BadRequestException("Push subscription endpoint must use HTTPS.");
    }
    if (endpoint.getHost() == null || endpoint.getHost().isBlank()) {
      throw new BadRequestException("Push subscription endpoint must include a valid host.");
    }
    return raw;
  }

  private static String requireTrimmed(String value, String field) {
    if (value == null || value.isBlank()) {
      throw new BadRequestException("Push subscription " + field + " is required.");
    }
    return value.trim();
  }

  private static String trimToNull(String value, int maxLen) {
    if (value == null) {
      return null;
    }
    String trimmed = value.trim();
    if (trimmed.isEmpty()) {
      return null;
    }
    return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
  }
}
