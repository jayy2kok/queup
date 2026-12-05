package com.queup.queue.entity;

import com.queup.business.entity.Business;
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
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * A queue that customers join for one service day ({@code queue} table). A business owns many
 * queues; each queue numbers its tokens per {@code service_date} starting from 1.
 *
 * <p>When appointment booking is enabled for the queue, {@link #appointmentSlotMinutes} is set and
 * {@link #appointmentOpenTime}/{@link #appointmentCloseTime} bound the daily slot window. The
 * daily counter ({@code currentServiceDate}/{@code lastSeqNumber}) is mutated only under a
 * pessimistic row lock ({@code QueueRepository.findWithLockById}) so concurrent joins never mint
 * duplicate sequence numbers.
 */
@Entity
@Table(name = "queue")
public class Queue {

  @Id
  @GeneratedValue(strategy = GenerationType.UUID)
  @Column(name = "id", updatable = false, nullable = false)
  private UUID id;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "business_id", nullable = false)
  private Business business;

  @Column(name = "name", nullable = false)
  private String name;

  @Column(name = "prefix", nullable = false)
  private String prefix;

  @Column(name = "current_service_date", nullable = false)
  private LocalDate currentServiceDate;

  @Column(name = "last_seq_number", nullable = false)
  private int lastSeqNumber;

  @Column(name = "avg_service_sec", nullable = false)
  private int avgServiceSec;

  @Column(name = "notify_ahead_count", nullable = false)
  private int notifyAheadCount;

  @Column(name = "is_open", nullable = false)
  private boolean open;

  @Column(name = "appointment_slot_minutes")
  private Integer appointmentSlotMinutes;

  @Column(name = "appointment_open_time")
  private LocalTime appointmentOpenTime;

  @Column(name = "appointment_close_time")
  private LocalTime appointmentCloseTime;

  @Column(name = "appointment_capacity", nullable = false)
  private int appointmentCapacity;

  @Column(name = "created_at", nullable = false, updatable = false)
  private OffsetDateTime createdAt;

  @Column(name = "updated_at", nullable = false)
  private OffsetDateTime updatedAt;

  @PrePersist
  void onCreate() {
    OffsetDateTime now = OffsetDateTime.now();
    createdAt = now;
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

  public Business getBusiness() {
    return business;
  }

  public void setBusiness(Business business) {
    this.business = business;
  }

  public String getName() {
    return name;
  }

  public void setName(String name) {
    this.name = name;
  }

  public String getPrefix() {
    return prefix;
  }

  public void setPrefix(String prefix) {
    this.prefix = prefix;
  }

  public LocalDate getCurrentServiceDate() {
    return currentServiceDate;
  }

  public void setCurrentServiceDate(LocalDate currentServiceDate) {
    this.currentServiceDate = currentServiceDate;
  }

  public int getLastSeqNumber() {
    return lastSeqNumber;
  }

  public void setLastSeqNumber(int lastSeqNumber) {
    this.lastSeqNumber = lastSeqNumber;
  }

  public int getAvgServiceSec() {
    return avgServiceSec;
  }

  public void setAvgServiceSec(int avgServiceSec) {
    this.avgServiceSec = avgServiceSec;
  }

  public int getNotifyAheadCount() {
    return notifyAheadCount;
  }

  public void setNotifyAheadCount(int notifyAheadCount) {
    this.notifyAheadCount = notifyAheadCount;
  }

  public boolean isOpen() {
    return open;
  }

  public void setOpen(boolean open) {
    this.open = open;
  }

  public Integer getAppointmentSlotMinutes() {
    return appointmentSlotMinutes;
  }

  public void setAppointmentSlotMinutes(Integer appointmentSlotMinutes) {
    this.appointmentSlotMinutes = appointmentSlotMinutes;
  }

  public LocalTime getAppointmentOpenTime() {
    return appointmentOpenTime;
  }

  public void setAppointmentOpenTime(LocalTime appointmentOpenTime) {
    this.appointmentOpenTime = appointmentOpenTime;
  }

  public LocalTime getAppointmentCloseTime() {
    return appointmentCloseTime;
  }

  public void setAppointmentCloseTime(LocalTime appointmentCloseTime) {
    this.appointmentCloseTime = appointmentCloseTime;
  }

  public int getAppointmentCapacity() {
    return appointmentCapacity;
  }

  public void setAppointmentCapacity(int appointmentCapacity) {
    this.appointmentCapacity = appointmentCapacity;
  }

  public OffsetDateTime getCreatedAt() {
    return createdAt;
  }

  public OffsetDateTime getUpdatedAt() {
    return updatedAt;
  }

  /**
   * Reports whether appointment booking is configured for this queue.
   *
   * @return {@code true} when a positive slot duration is configured.
   */
  public boolean isAppointmentsEnabled() {
    return appointmentSlotMinutes != null && appointmentSlotMinutes > 0;
  }
}