package com.queup.notification;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * SMS channel ({@code sms}) that routes to the configured {@link SmsTransport}.
 *
 * <p>The active transport is selected by {@code queup.notification.sms.provider}. When no matching
 * transport bean is registered (the default {@code none}, or an unknown id) dispatch fails loudly
 * instead of silently dropping a customer alert. Call sites only know this provider, so a future
 * vendor is plugged in by adding a transport bean and changing configuration alone.
 */
@Component
public class SmsProvider implements NotificationProvider {

  private final Map<String, SmsTransport> transportsById;
  private final NotificationMessageFormatter messageFormatter;
  private final String configuredProvider;

  /**
   * Creates the provider from every registered SMS transport and the configured provider id.
   *
   * @param transports the available vendor transports.
   * @param messageFormatter renders the alert text shared by all transports.
   * @param configuredProvider the {@code providerId} of the transport to use.
   */
  public SmsProvider(
      List<SmsTransport> transports,
      NotificationMessageFormatter messageFormatter,
      @Value("${queup.notification.sms.provider:none}") String configuredProvider) {
    this.transportsById =
        transports.stream()
            .collect(Collectors.toUnmodifiableMap(
                SmsTransport::providerId, Function.identity()));
    this.messageFormatter = messageFormatter;
    this.configuredProvider = configuredProvider;
  }

  @Override
  public String channel() {
    return "sms";
  }

  @Override
  public String send(NotificationOutbound outbound) {
    SmsTransport transport = transportsById.get(configuredProvider);
    if (transport == null) {
      throw new IllegalStateException(
          "No SMS transport configured for provider '" + configuredProvider + "'.");
    }
    return transport.sendSms(outbound.recipient(), messageFormatter.format(outbound));
  }
}
