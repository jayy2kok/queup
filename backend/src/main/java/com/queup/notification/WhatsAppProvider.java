package com.queup.notification;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * WhatsApp transport placeholder ({@code whatsapp} channel).
 *
 * <p>Milestone 2 ships no WhatsApp Business API credentials, so dispatch fails loudly instead of
 * silently dropping a customer alert. The bean exists so the channel can be enabled by
 * configuration alone once credentials are provisioned.
 */
@Component
public class WhatsAppProvider implements NotificationProvider {

  private static final Logger log = LoggerFactory.getLogger(WhatsAppProvider.class);

  @Override
  public String channel() {
    return "whatsapp";
  }

  @Override
  public String send(NotificationOutbound outbound) {
    log.warn("WhatsApp alert {} not delivered: gateway credentials not configured in M2",
        outbound.type());
    throw new UnsupportedOperationException("WhatsApp credentials not configured in M2");
  }
}
