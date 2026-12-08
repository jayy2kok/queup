package com.queup.notification;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class SmsProviderTest {

  private static final NotificationOutbound OTP_OUTBOUND =
      new NotificationOutbound("+601234567890", NotificationType.OTP, Map.of("code", "123456"));

  private final NotificationMessageFormatter formatter = new NotificationMessageFormatter();

  @Test
  void routesToTheTransportMatchingTheConfiguredProvider() {
    SmsTransport android = transport("android-gateway", "ref-1");
    SmsTransport twilio = transport("twilio", "ref-2");
    SmsProvider provider =
        new SmsProvider(List.of(android, twilio), formatter, "android-gateway");

    assertThat(provider.channel()).isEqualTo("sms");
    String reference = provider.send(OTP_OUTBOUND);

    assertThat(reference).isEqualTo("ref-1");
    verify(android)
        .sendSms("+601234567890",
            "Your QueUp verification code is 123456. Valid for 5 minutes.");
  }

  @Test
  void defaultNoneProviderFailsLoudlyInsteadOfDroppingTheAlert() {
    SmsProvider provider = new SmsProvider(List.of(), formatter, "none");

    assertThatThrownBy(() -> provider.send(OTP_OUTBOUND))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("none");
  }

  @Test
  void unknownConfiguredProviderFailsLoudly() {
    SmsProvider provider =
        new SmsProvider(List.of(transport("twilio", "ref-2")), formatter, "unknown-vendor");

    assertThatThrownBy(() -> provider.send(OTP_OUTBOUND))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("unknown-vendor");
  }

  private static SmsTransport transport(String providerId, String reference) {
    SmsTransport transport = mock(SmsTransport.class);
    when(transport.providerId()).thenReturn(providerId);
    when(transport.sendSms(anyString(), anyString())).thenReturn(reference);
    return transport;
  }
}
