package com.queup.queue.entity;

import com.queup.appointment.entity.Appointment;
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
import jakarta.persistence.Table;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * One served unit of a queue on a service day — the token ledger ({@code queue_token} table).
 *
 * <p>Uniqueness guarantees (mirrored by the migration):
 * <ul>
 *   <li>(queueId, serviceDate, seqNumber) is unique — daily numbering never repeats.</li>
 *   <li>A partial unique index allows at most one WAITING/CALLED/SERVING token per
 *       (queue, phone) — enforced by the database, not just by service-layer checks.</li>
 * </ul>
 */
@Entity
@Table(name = "queue_token")
public class QueueToken {

  @Id
  @GeneratedValue(strategy = GenerationType.UUID)
  @Column(name = "id", updatable = false, nullable = false)
  private UUID id;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "queue_id", nullable = false)
  private Queue queue;

  @ManyToOne(fetch = FetchType.LAZY)
  @JoinColumn(name = "appointment_id")
  private Appointment appointment;

  @Column(name = "service_date", nullable = false)
  private LocalDate serviceDate;

  @Column(name = "seq_number", nullable = false)
  private int seqNumber;

  @Column(name = "token_code", nullable = false)
  private String tokenCode;

  @Column(name = "customer_phone")
  private String customerPhone;

  @Column(name = "customer_name")
  private String customerName;

  @Enumerated(EnumType.STRING)
  @Column(name = "source", nullable = false)
  private TokenSource source;

  @Enumerated(EnumType.STRING)
  @Column(name = "status", nullable = false)
  private TokenStatus status;

  @Column(name = "called_at")
  private OffsetDateTime calledAt;

  @Column(name = "serving_at")
  private OffsetDateTime servingAt;

  @Column(name = "served_at")
  private OffsetDateTime servedAt;

  @Column(name = "skipped_at")
  private OffsetDateTime skippedAt;

  @Column(name = "created_at", nullable = false, updatable = false)
  private OffsetDateTime createdAt;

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

  public Appointment getAppointment() {
    return appointment;
  }

  public void setAppointment(Appointment appointment) {
    this.appointment = appointment;
  }

  public LocalDate getServiceDate() {
    return serviceDate;
  }

  public void setServiceDate(LocalDate serviceDate) {
    this.serviceDate = serviceDate;
  }

  public int getSeqNumber() {
    return seqNumber;
  }

  public void setSeqNumber(int seqNumber) {
    this.seqNumber = seqNumber;
  }

  public String getTokenCode() {
    return tokenCode;
  }

  public void setTokenCode(String tokenCode) {
    this.tokenCode = tokenCode;
  }

  public String getCustomerPhone() {
    return customerPhone;
  }

  public void setCustomerPhone(String customerPhone) {
    this.customerPhone = customerPhone;
  }

  public String getCustomerName() {
    return customerName;
  }

  public void setCustomerName(String customerName) {
    this.customerName = customerName;
  }

  public TokenSource getSource() {
    return source;
  }

  public void setSource(TokenSource source) {
    this.source = source;
  }

  public TokenStatus getStatus() {
    return status;
  }

  public void setStatus(TokenStatus status) {
    this.status = status;
  }

  public OffsetDateTime getCalledAt() {
    return calledAt;
  }

  public void setCalledAt(OffsetDateTime calledAt) {
    this.calledAt = calledAt;
  }

  public OffsetDateTime getServingAt() {
    return servingAt;
  }

  public void setServingAt(OffsetDateTime servingAt) {
    this.servingAt = servingAt;
  }

  public OffsetDateTime getServedAt() {
    return servedAt;
  }

  public void setServedAt(OffsetDateTime servedAt) {
    this.servedAt = servedAt;
  }

  public OffsetDateTime getSkippedAt() {
    return skippedAt;
  }

  public void setSkippedAt(OffsetDateTime skippedAt) {
    this.skippedAt = skippedAt;
  }

  public OffsetDateTime getCreatedAt() {
    return createdAt;
  }

  public void setCreatedAt(OffsetDateTime createdAt) {
    this.createdAt = createdAt;
  }

  /**
   * Reports whether the token still participates in the live queue.
   *
   * @return {@code true} while the status is {@code WAITING}, {@code CALLED}, or {@code SERVING}.
   */
  public boolean isActive() {
    return status == TokenStatus.WAITING
        || status == TokenStatus.CALLED
        || status == TokenStatus.SERVING;
  }
}