package com.queup.notification;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * SMS transport placeholder ({@code sms} channel).
 *
 * <p>Milestone 2 ships no SMS gateway credentials, so dispatch fails loudly instead of silently
 * dropping a customer alert. Selecting this channel proves the pluggable provider seam without
 * changing the OTP or turn-alert call sites.
 */
@Component
public class SmsProvider implements NotificationProvider {

  private static final Logger log = LoggerFactory.getLogger(SmsProvider.class);

  @Override
  public String channel() {
    return "sms";
  }

  @Override
  public String send(NotificationOutbound outbound) {
    log.warn("SMS alert {} not delivered: gateway credentials not configured in M2",
        outbound.type());
    throw new UnsupportedOperationException("SMS credentials not configured in M2");
  }
}
