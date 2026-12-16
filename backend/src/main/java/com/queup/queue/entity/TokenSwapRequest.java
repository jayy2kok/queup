package com.queup.queue.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * A pending (or finalized) swap offer between two WAITING token holders of the same queue and
 * service day ({@code token_swap_request} table).
 *
 * <p>The requester holds the offer; the target decides on it. Acceptance atomically exchanges the
 * {@code seq_number} and {@code token_code} of both {@link QueueToken} rows under the queue row
 * lock (see {@code docs/plans/queue-position-swap.md} §8). At most one {@code PENDING} row may
 * exist per requester (partial unique index {@code uq_one_pending_swap_per_requester}).
 */
@Entity
@Table(name = "token_swap_request")
public class TokenSwapRequest {

  @Id
  @GeneratedValue(strategy = GenerationType.UUID)
  @Column(name = "id", updatable = false, nullable = false)
  private UUID id;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "queue_id", nullable = false)
  private Queue queue;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "requester_token_id", nullable = false)
  private QueueToken requesterToken;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "target_token_id", nullable = false)
  private QueueToken targetToken;

  @Enumerated(EnumType.STRING)
  @Column(name = "status", nullable = false)
  private TokenSwapStatus status;

  @Column(name = "expires_at", nullable = false)
  private OffsetDateTime expiresAt;

  @Column(name = "accepted_at")
  private OffsetDateTime acceptedAt;

  @Column(name = "decided_at")
  private OffsetDateTime decidedAt;

  @Column(name = "created_at", nullable = false, updatable = false)
  private OffsetDateTime createdAt;

  @Column(name = "updated_at", nullable = false)
  private OffsetDateTime updatedAt;

  @PrePersist
  void onCreate() {
    OffsetDateTime now = OffsetDateTime.now();
    if (createdAt == null) {
      createdAt = now;
    }
    updatedAt = now;
  }

  @PreUpdate
  void onUpdate() {
    updatedAt = OffsetDateTime.now();
  }

  public UUID getId() {
    return id;
  }

  public void setId(UUID id) {
    this.id = id;
  }

  public Queue getQueue() {
    return queue;
  }

  public void setQueue(Queue queue) {
    this.queue = queue;
  }

  public QueueToken getRequesterToken() {
    return requesterToken;
  }

  public void setRequesterToken(QueueToken requesterToken) {
    this.requesterToken = requesterToken;
  }

  public QueueToken getTargetToken() {
    return targetToken;
  }

  public void setTargetToken(QueueToken targetToken) {
    this.targetToken = targetToken;
  }

  public TokenSwapStatus getStatus() {
    return status;
  }

  public void setStatus(TokenSwapStatus status) {
    this.status = status;
  }

  public OffsetDateTime getExpiresAt() {
    return expiresAt;
  }

  public void setExpiresAt(OffsetDateTime expiresAt) {
    this.expiresAt = expiresAt;
  }

  public OffsetDateTime getAcceptedAt() {
    return acceptedAt;
  }

  public void setAcceptedAt(OffsetDateTime acceptedAt) {
    this.acceptedAt = acceptedAt;
  }

  public OffsetDateTime getDecidedAt() {
    return decidedAt;
  }

  public void setDecidedAt(OffsetDateTime decidedAt) {
    this.decidedAt = decidedAt;
  }

  public OffsetDateTime getCreatedAt() {
    return createdAt;
  }

  public void setCreatedAt(OffsetDateTime createdAt) {
    this.createdAt = createdAt;
  }

  public OffsetDateTime getUpdatedAt() {
    return updatedAt;
  }

  public void setUpdatedAt(OffsetDateTime updatedAt) {
    this.updatedAt = updatedAt;
  }

  /**
   * Reports whether the live offer can no longer be decided because its deadline passed.
   *
   * @param now the clock reading used to compare against {@code expires_at}
   * @return {@code true} when still {@code PENDING} and {@code expires_at} has passed
   */
  public boolean isExpired(OffsetDateTime now) {
    return status == TokenSwapStatus.PENDING && !expiresAt.isAfter(now);
  }
}