package com.queup.notification;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Default Milestone 2 provider: logs the alert and keeps an in-memory audit list, so developers
 * can verify dispatch without a real SMS gateway. This is the {@code dev} channel.
 */
@Component
public class DevMockNotificationProvider implements NotificationProvider {

  private static final Logger log = LoggerFactory.getLogger(DevMockNotificationProvider.class);

  private final List<NotificationOutbound> sent = new CopyOnWriteArrayList<>();

  @Override
  public String channel() {
    return "dev";
  }

  @Override
  public String send(NotificationOutbound outbound) {
    sent.add(outbound);
    log.info("NOTIFICATION [dev] to {} type={} params={}",
        mask(outbound.recipient()), outbound.type(), outbound.params());
    return "dev-" + UUID.randomUUID();
  }

  /** @return an immutable snapshot of every alert delivered through this provider. */
  public List<NotificationOutbound> sentMessages() {
    return List.copyOf(sent);
  }

  private static String mask(String recipient) {
    if (recipient == null || recipient.length() < 4) {
      return recipient == null ? "" : "***";
    }
    return recipient.substring(0, 2) + "***" + recipient.substring(recipient.length() - 2);
  }
}