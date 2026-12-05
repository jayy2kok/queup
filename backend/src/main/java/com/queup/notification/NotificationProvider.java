package com.queup.notification;

/**
 * Pluggable transport for outbound alerts (dev console, SMS, WhatsApp, push…).
 *
 * <p>Each provider registers under a unique {@link #channel()} key and the
 * {@code queup.notification.default-channel} property selects the active one. Real transports
 * (Twilio, MessageBird…) implement this interface; Milestone 2 ships only the dev provider plus
 * credential-gated placeholders.
 */
public interface NotificationProvider {

  /**
   * Returns the provider's channel key.
   *
   * @return the channel key ({@code dev}, {@code sms}, {@code whatsapp}).
   */
  String channel();

  /**
   * Delivers an alert.
   *
   * @param outbound the alert to deliver.
   * @return a provider-specific reference id (stored on {@code notification_log.provider_ref}).
   * @throws IllegalStateException when the transport is not configured (placeholder providers).
   */
  String send(NotificationOutbound outbound);
}