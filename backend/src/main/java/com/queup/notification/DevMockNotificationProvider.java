package com.queup.notification;

import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentLinkedDeque;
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

  /** Keep the most recent alerts only; an unbounded audit list would grow forever in a pilot. */
  private static final int MAX_RETAINED = 1_000;

  private final Deque<NotificationOutbound> sent = new ConcurrentLinkedDeque<>();

  @Override
  public String channel() {
    return "dev";
  }

  @Override
  public String send(NotificationOutbound outbound) {
    sent.addLast(outbound);
    while (sent.size() > MAX_RETAINED) {
      sent.pollFirst();
    }
    log.info("NOTIFICATION [dev] to {} type={} params={}",
        mask(outbound.recipient()), outbound.type(), redacted(outbound.params()));
    return "dev-" + UUID.randomUUID();
  }

  /**
   * Returns the most recent alerts delivered through this provider.
   *
   * @return an immutable snapshot of the delivered alerts.
   */
  public List<NotificationOutbound> sentMessages() {
    return List.copyOf(sent);
  }

  private static String mask(String recipient) {
    if (recipient == null || recipient.length() < 4) {
      return recipient == null ? "" : "***";
    }
    return recipient.substring(0, 2) + "***" + recipient.substring(recipient.length() - 2);
  }

  /** Masks OTP codes and phone numbers before they reach the logs. */
  private static Map<String, String> redacted(Map<String, String> params) {
    Map<String, String> safe = new LinkedHashMap<>(params);
    safe.replaceAll(
        (key, value) -> switch (key) {
          case "code", "phone" -> mask(value);
          default -> value;
        });
    return safe;
  }
}