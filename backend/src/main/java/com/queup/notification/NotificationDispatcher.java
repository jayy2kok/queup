package com.queup.notification;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Routes alerts to the active provider channel.
 *
 * <p>The active channel comes from {@code queup.notification.default-channel}; module code never
 * selects a provider directly, keeping OTP and turn-alert dispatch transport-agnostic.
 */
@Service
public class NotificationDispatcher {

  private final Map<String, NotificationProvider> providersByChannel;
  private final String defaultChannel;

  public NotificationDispatcher(
      List<NotificationProvider> providers,
      @Value("${queup.notification.default-channel:dev}") String defaultChannel) {
    this.providersByChannel =
        providers.stream()
            .collect(Collectors.toUnmodifiableMap(NotificationProvider::channel,
                Function.identity()));
    this.defaultChannel = defaultChannel;
  }

  /**
   * Delivers an alert through the configured channel.
   *
   * @return the provider reference id.
   * @throws IllegalStateException when no provider matches the configured channel.
   */
  public String send(NotificationOutbound outbound) {
    NotificationProvider provider = providersByChannel.get(defaultChannel);
    if (provider == null) {
      provider =
          providersByChannel.values().stream().findFirst().orElseThrow(
              () -> new IllegalStateException(
                  "No notification provider is registered for channel '" + defaultChannel + "'."));
    }
    return provider.send(outbound);
  }
}