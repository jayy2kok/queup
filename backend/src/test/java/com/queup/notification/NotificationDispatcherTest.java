package com.queup.notification;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Tests that the dispatcher routes to the configured channel and never silently falls back. */
class NotificationDispatcherTest {

  private static final NotificationOutbound OTP_OUTBOUND =
      new NotificationOutbound(
          "+60120000000", NotificationType.OTP, Map.of("code", "123456"));

  @Test
  void sendRoutesToTheConfiguredChannel() {
    NotificationProvider dev = provider("dev", "dev-ref-1");
    NotificationProvider sms = provider("sms", "sms-ref-1");
    NotificationDispatcher dispatcher = new NotificationDispatcher(List.of(dev, sms), "sms");

    String reference = dispatcher.send(OTP_OUTBOUND);

    assertThat(reference).isEqualTo("sms-ref-1");
    verify(sms).send(any(NotificationOutbound.class));
  }

  @Test
  void unknownConfiguredChannelThrowsInsteadOfUsingAnArbitraryProvider() {
    NotificationProvider dev = provider("dev", "dev-ref-1");
    NotificationDispatcher dispatcher = new NotificationDispatcher(List.of(dev), "smsx");

    assertThatThrownBy(() -> dispatcher.send(OTP_OUTBOUND))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("smsx");
  }

  private static NotificationProvider provider(String channel, String reference) {
    NotificationProvider provider = mock(NotificationProvider.class);
    when(provider.channel()).thenReturn(channel);
    when(provider.send(any(NotificationOutbound.class))).thenReturn(reference);
    return provider;
  }
}