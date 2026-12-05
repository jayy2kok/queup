package com.queup.business.entity;

import com.queup.queue.entity.Queue;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * A shop / business owner account ({@code business} table).
 *
 * <p>Owner-only identity fields live here (email + BCrypt password hash); every field that is
 * safe for the public directory is exposed through {@code BusinessPublic} /
 * {@code BusinessDirectoryItem} DTOs built by the business module.
 */
@Entity
@Table(name = "business")
public class Business {

  @Id
  @GeneratedValue(strategy = GenerationType.UUID)
  @Column(name = "id", updatable = false, nullable = false)
  private UUID id;

  @Column(name = "owner_email", nullable = false, unique = true)
  private String ownerEmail;

  @Column(name = "password_hash", nullable = false)
  private String passwordHash;

  @Column(name = "name", nullable = false)
  private String name;

  @Column(name = "category", nullable = false)
  private String category;

  @Column(name = "slug", nullable = false, unique = true)
  private String slug;

  @Column(name = "address", nullable = false)
  private String address;

  @Column(name = "latitude")
  private Double latitude;

  @Column(name = "longitude")
  private Double longitude;

  @Column(name = "geofence_enabled", nullable = false)
  private boolean geofenceEnabled;

  @Column(name = "geofence_radius_m")
  private Integer geofenceRadiusM;

  @Column(name = "directory_listed", nullable = false)
  private boolean directoryListed;

  @Column(name = "created_at", nullable = false, updatable = false)
  private OffsetDateTime createdAt;

  @Column(name = "updated_at", nullable = false)
  private OffsetDateTime updatedAt;

  @OneToMany(mappedBy = "business", cascade = CascadeType.ALL, orphanRemoval = true)
  private List<Queue> queues = new ArrayList<>();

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

  /** Adds a queue to this business and back-fills the owning side of the association. */
  public void addQueue(Queue queue) {
    queues.add(queue);
    queue.setBusiness(this);
  }

  public UUID getId() {
    return id;
  }

  public void setId(UUID id) {
    this.id = id;
  }

  public String getOwnerEmail() {
    return ownerEmail;
  }

  public void setOwnerEmail(String ownerEmail) {
    this.ownerEmail = ownerEmail;
  }

  public String getPasswordHash() {
    return passwordHash;
  }

  public void setPasswordHash(String passwordHash) {
    this.passwordHash = passwordHash;
  }

  public String getName() {
    return name;
  }

  public void setName(String name) {
    this.name = name;
  }

  public String getCategory() {
    return category;
  }

  public void setCategory(String category) {
    this.category = category;
  }

  public String getSlug() {
    return slug;
  }

  public void setSlug(String slug) {
    this.slug = slug;
  }

  public String getAddress() {
    return address;
  }

  public void setAddress(String address) {
    this.address = address;
  }

  public Double getLatitude() {
    return latitude;
  }

  public void setLatitude(Double latitude) {
    this.latitude = latitude;
  }

  public Double getLongitude() {
    return longitude;
  }

  public void setLongitude(Double longitude) {
    this.longitude = longitude;
  }

  public boolean isGeofenceEnabled() {
    return geofenceEnabled;
  }

  public void setGeofenceEnabled(boolean geofenceEnabled) {
    this.geofenceEnabled = geofenceEnabled;
  }

  public Integer getGeofenceRadiusM() {
    return geofenceRadiusM;
  }

  public void setGeofenceRadiusM(Integer geofenceRadiusM) {
    this.geofenceRadiusM = geofenceRadiusM;
  }

  public boolean isDirectoryListed() {
    return directoryListed;
  }

  public void setDirectoryListed(boolean directoryListed) {
    this.directoryListed = directoryListed;
  }

  public OffsetDateTime getCreatedAt() {
    return createdAt;
  }

  public OffsetDateTime getUpdatedAt() {
    return updatedAt;
  }

  public List<Queue> getQueues() {
    return queues;
  }

  public void setQueues(List<Queue> queues) {
    this.queues = queues;
  }
}