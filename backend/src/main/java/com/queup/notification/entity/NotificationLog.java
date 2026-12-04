package com.queup.notification.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import com.queup.queue.entity.QueueToken;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Durable record of an outbound notification ({@code notification_log} table).
 *
 * <p>The {@code UNIQUE(token_id, channel, event_type)} constraint is the dedup backstop: the
 * alert listener attempts one insert per (token, channel, event) and lets the constraint reject
 * duplicates instead of relying on a pre-check race.
 */
@Entity
@Table(name = "notification_log")
public class NotificationLog {

  @Id
  @GeneratedValue(strategy = GenerationType.UUID)
  @Column(name = "id", updatable = false, nullable = false)
  private UUID id;

  @ManyToOne(fetch = FetchType.LAZY)
  @JoinColumn(name = "token_id")
  private QueueToken token;

  @Column(name = "channel", nullable = false)
  private String channel;

  @Column(name = "event_type", nullable = false)
  private String eventType;

  @Column(name = "status", nullable = false)
  private String status;

  @Column(name = "provider_ref")
  private String providerRef;

  @Column(name = "sent_at", nullable = false)
  private OffsetDateTime sentAt;

  public UUID getId() {
    return id;
  }

  public void setId(UUID id) {
    this.id = id;
  }

  public QueueToken getToken() {
    return token;
  }

  public void setToken(QueueToken token) {
    this.token = token;
  }

  public String getChannel() {
    return channel;
  }

  public void setChannel(String channel) {
    this.channel = channel;
  }

  public String getEventType() {
    return eventType;
  }

  public void setEventType(String eventType) {
    this.eventType = eventType;
  }

  public String getStatus() {
    return status;
  }

  public void setStatus(String status) {
    this.status = status;
  }

  public String getProviderRef() {
    return providerRef;
  }

  public void setProviderRef(String providerRef) {
    this.providerRef = providerRef;
  }

  public OffsetDateTime getSentAt() {
    return sentAt;
  }

  public void setSentAt(OffsetDateTime sentAt) {
    this.sentAt = sentAt;
  }
}