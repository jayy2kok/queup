package com.queup.notification;

/**
 * Pluggable vendor transport behind {@link SmsProvider}.
 *
 * <p>Implementations register a {@link #providerId()} (selected via
 * {@code queup.notification.sms.provider}) and deliver an already-formatted SMS body, returning a
 * provider reference id for {@code notification_log.provider_ref}.
 */
public interface SmsTransport {

  /** Returns the unique provider identifier (e.g. {@code android-gateway}, {@code twilio}). */
  String providerId();

  /**
   * Sends an SMS message and returns the provider's message reference id.
   *
   * @param recipientPhone the destination phone number in E.164 format.
   * @param messageBody the formatted message text.
   * @return a provider reference id stored on {@code notification_log.provider_ref}.
   * @throws IllegalStateException when the transport cannot deliver the message.
   */
  String sendSms(String recipientPhone, String messageBody);
}
