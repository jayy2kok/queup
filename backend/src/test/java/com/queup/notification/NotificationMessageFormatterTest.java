package com.queup.notification;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

class NotificationMessageFormatterTest {

  private final NotificationMessageFormatter formatter = new NotificationMessageFormatter();

  @Test
  void rendersOtpCode() {
    NotificationOutbound outbound = new NotificationOutbound(
        "+601234567890", NotificationType.OTP, Map.of("code", "123456"));

    assertThat(formatter.format(outbound))
        .isEqualTo("Your QueUp verification code is 123456. Valid for 5 minutes.");
  }

  @Test
  void rendersApproachingTurnWithPosition() {
    NotificationOutbound outbound = new NotificationOutbound(
        "+601234567890", NotificationType.TURN_APPROACHING,
        Map.of("tokenCode", "A012", "position", "2"));

    assertThat(formatter.format(outbound))
        .isEqualTo("QueUp: Token A012 is coming up (2 ahead).");
  }

  @Test
  void rendersCalledToken() {
    NotificationOutbound outbound = new NotificationOutbound(
        "+601234567890", NotificationType.TOKEN_CALLED, Map.of("tokenCode", "A012"));

    assertThat(formatter.format(outbound))
        .isEqualTo("QueUp: Token A012 is now being called at the counter.");
  }

  @Test
  void rendersRecalledToken() {
    NotificationOutbound outbound = new NotificationOutbound(
        "+601234567890", NotificationType.TOKEN_RECALLED, Map.of("tokenCode", "A012"));

    assertThat(formatter.format(outbound))
        .isEqualTo("QueUp: Token A012 is being recalled to the counter.");
  }

  @Test
  void missingTemplateParameterRendersEmptyRatherThanNull() {
    NotificationOutbound outbound = new NotificationOutbound(
        "+601234567890", NotificationType.TOKEN_CALLED, Map.of());

    assertThat(formatter.format(outbound)).doesNotContain("null");
    assertThat(formatter.format(outbound))
        .isEqualTo("QueUp: Token  is now being called at the counter.");
  }
}
