package com.queup.business.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.queup.api.model.BusinessDirectoryItem;
import com.queup.api.model.BusinessDirectoryPage;
import com.queup.api.model.BusinessPublic;
import com.queup.api.model.BusinessUpdateRequest;
import com.queup.api.model.QueueSummary;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.common.error.BadRequestException;
import com.queup.common.error.NotFoundException;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.TokenStatus;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.repository.QueueTokenRepository;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Sort;

/** Unit tests for the directory filtering, queue statistics, and owner update rules. */
@ExtendWith(MockitoExtension.class)
class BusinessServiceTest {

  private static final String OWNER_PHONE = "+601234567890";
  private static final String OWNER_EMAIL = "owner@example.com";

  @Mock private BusinessRepository businessRepository;
  @Mock private QueueRepository queueRepository;
  @Mock private QueueTokenRepository queueTokenRepository;

  private BusinessService businessService;

  @BeforeEach
  void setUp() {
    businessService =
        new BusinessService(businessRepository, queueRepository, queueTokenRepository);
  }

  @Test
  void searchDirectoryReturnsOnlyListedBusinesses() {
    Business listed = business("listed-shop", true);
    Business hidden = business("hidden-shop", false);
    when(businessRepository.findAll(any(Sort.class))).thenReturn(List.of(listed, hidden));

    BusinessDirectoryPage page =
        businessService.searchDirectory(null, null, true, 0, 20, null, null, null);

    assertThat(page.getTotal()).isEqualTo(1);
    assertThat(page.getPage()).isZero();
    assertThat(page.getItems())
        .extracting(BusinessDirectoryItem::getSlug)
        .containsExactly("listed-shop");
  }

  @Test
  void searchDirectoryPaginatesFilteredResults() {
    when(businessRepository.findAll(any(Sort.class)))
        .thenReturn(
            List.of(business("alpha-shop", true), business("bravo-shop", true),
                business("charlie-shop", true)));

    BusinessDirectoryPage page =
        businessService.searchDirectory(null, null, true, 1, 2, null, null, null);

    assertThat(page.getPage()).isEqualTo(1);
    assertThat(page.getTotal()).isEqualTo(3);
    assertThat(page.getItems())
        .extracting(BusinessDirectoryItem::getSlug)
        .containsExactly("charlie-shop");
  }

  @Test
  void searchDirectoryFiltersByCategoryAndNameQuery() {
    Business downtownClinic = business("downtown-clinic", true);
    downtownClinic.setCategory("Clinic");
    Business harborBank = business("harbor-bank", true);
    harborBank.setCategory("Bank");
    Business nightClinic = business("night-clinic", true);
    nightClinic.setCategory("Clinic");
    when(businessRepository.findAll(any(Sort.class)))
        .thenReturn(List.of(downtownClinic, harborBank, nightClinic));

    BusinessDirectoryPage page =
        businessService.searchDirectory("CLINIC", "clinic", true, 0, 20, null, null, null);

    assertThat(page.getTotal()).isEqualTo(2);
    assertThat(page.getItems())
        .extracting(BusinessDirectoryItem::getSlug)
        .containsExactly("downtown-clinic", "night-clinic");
  }

  @Test
  void searchDirectoryComputesDistanceAndFiltersByRadius() {
    Business nearby = business("nearby-shop", true, 0.0, 0.01);
    Business farAway = business("far-away-shop", true, 0.0, 1.0);
    Business unmapped = business("unmapped-shop", true, null, null);
    when(businessRepository.findAll(any(Sort.class)))
        .thenReturn(List.of(nearby, farAway, unmapped));

    BusinessDirectoryPage page =
        businessService.searchDirectory(null, null, true, 0, 20, 0.0, 0.0, 10.0);

    assertThat(page.getTotal()).isEqualTo(1);
    BusinessDirectoryItem item = page.getItems().get(0);
    assertThat(item.getSlug()).isEqualTo("nearby-shop");
    assertThat(item.getDistanceKm()).isCloseTo(1.11, within(0.1));
  }

  @Test
  void searchDirectoryReportsNullDistanceWhenCoordinatesAreUnavailable() {
    Business located = business("located-shop", true, 1.0, 1.0);
    Business unmapped = business("unmapped-shop", true, null, null);
    when(businessRepository.findAll(any(Sort.class)))
        .thenReturn(List.of(located, unmapped));

    BusinessDirectoryPage page =
        businessService.searchDirectory(null, null, true, 0, 20, 0.0, 0.0, null);

    assertThat(page.getTotal()).isEqualTo(2);
    assertThat(page.getItems().get(0).getDistanceKm()).isNotNull();
    assertThat(page.getItems().get(1).getDistanceKm()).isNull();
  }

  @Test
  void searchDirectoryRejectsRadiusWithoutCoordinates() {
    assertThatThrownBy(
            () -> businessService.searchDirectory(null, null, true, 0, 20, null, null, 5.0))
        .isInstanceOf(BadRequestException.class)
        .hasMessageContaining("radiusKm");
  }

  @Test
  void searchDirectoryRejectsNegativeRadius() {
    assertThatThrownBy(
            () -> businessService.searchDirectory(null, null, true, 0, 20, 0.0, 0.0, -1.0))
        .isInstanceOf(BadRequestException.class)
        .hasMessageContaining("radiusKm");
  }

  @Test
  void searchDirectorySummarizesLiveQueueStatistics() {
    Business busy = business("busy-shop", true);
    Business quiet = business("quiet-shop", true);
    Queue first = queue(busy, true, 60);
    Queue second = queue(busy, true, 30);
    Queue closed = queue(busy, false, 45);
    when(businessRepository.findAll(any(Sort.class))).thenReturn(List.of(busy, quiet));
    when(queueRepository.findByBusinessIdIn(any()))
        .thenReturn(List.of(first, second, closed));
    when(queueTokenRepository.countByQueueIdAndStatus(first.getId(), TokenStatus.WAITING))
        .thenReturn(3L);
    when(queueTokenRepository.countByQueueIdAndStatus(second.getId(), TokenStatus.WAITING))
        .thenReturn(2L);

    BusinessDirectoryPage page =
        businessService.searchDirectory(null, null, true, 0, 20, null, null, null);

    BusinessDirectoryItem busyItem = page.getItems().get(0);
    assertThat(busyItem.getQueuesOpen()).isEqualTo(2);
    assertThat(busyItem.getLiveWaiting()).isEqualTo(5);
    assertThat(busyItem.getEstimatedWaitSec()).isEqualTo(60);
    assertThat(busyItem.getGeoFenced()).isFalse();

    BusinessDirectoryItem quietItem = page.getItems().get(1);
    assertThat(quietItem.getQueuesOpen()).isZero();
    assertThat(quietItem.getLiveWaiting()).isZero();
    assertThat(quietItem.getEstimatedWaitSec()).isZero();

    verify(queueRepository, times(1)).findByBusinessIdIn(any());
    verify(queueTokenRepository, never())
        .countByQueueIdAndStatus(closed.getId(), TokenStatus.WAITING);
  }

  @Test
  void getPublicBySlugRejectsUnknownSlug() {
    when(businessRepository.findBySlug("missing-shop")).thenReturn(Optional.empty());

    assertThatThrownBy(() -> businessService.getPublicBySlug("missing-shop"))
        .isInstanceOf(NotFoundException.class)
        .hasMessage("Business not found.");
  }

  @Test
  void getPublicBySlugServesUnlistedBusinessViaDirectLink() {
    Business hidden = business("hidden-shop", false);
    when(businessRepository.findBySlug("hidden-shop")).thenReturn(Optional.of(hidden));
    when(queueRepository.findByBusinessIdOrderByCreatedAtAsc(hidden.getId()))
        .thenReturn(List.of());

    BusinessPublic profile = businessService.getPublicBySlug("hidden-shop");

    // Directory listing only controls search visibility; QR codes and shareable links must keep
    // resolving for unlisted shops.
    assertThat(profile.getBusinessId()).isEqualTo(hidden.getId());
    assertThat(profile.getSlug()).isEqualTo("hidden-shop");
  }

  @Test
  void getPublicBySlugReturnsQueueSummaries() {
    Business business = business("downtown-clinic", true, 12.97, 77.59);
    business.setGeofenceEnabled(true);
    business.setGeofenceRadiusM(250);
    Queue open = queue(business, true, 30);
    open.setNotifyAheadCount(1);
    Queue closed = queue(business, false, 45);
    when(businessRepository.findBySlug("downtown-clinic")).thenReturn(Optional.of(business));
    when(queueRepository.findByBusinessIdOrderByCreatedAtAsc(business.getId()))
        .thenReturn(List.of(open, closed));
    when(queueTokenRepository.countByQueueIdAndStatus(open.getId(), TokenStatus.WAITING))
        .thenReturn(4L);
    when(queueTokenRepository.countByQueueIdAndStatus(closed.getId(), TokenStatus.WAITING))
        .thenReturn(1L);

    BusinessPublic profile = businessService.getPublicBySlug("downtown-clinic");

    assertThat(profile.getBusinessId()).isEqualTo(business.getId());
    assertThat(profile.getSlug()).isEqualTo("downtown-clinic");
    assertThat(profile.getGeofenceEnabled()).isTrue();
    assertThat(profile.getGeofenceRadiusM()).isEqualTo(250);
    assertThat(profile.getQueues()).hasSize(2);

    QueueSummary openSummary = profile.getQueues().get(0);
    assertThat(openSummary.getPeopleWaiting()).isEqualTo(4);
    assertThat(openSummary.getEstimatedWaitSec()).isEqualTo(120);
    assertThat(openSummary.getIsOpen()).isTrue();
    assertThat(openSummary.getNotifyAheadCount()).isEqualTo(1);
    assertThat(openSummary.getAvgServiceSec()).isEqualTo(30);

    QueueSummary closedSummary = profile.getQueues().get(1);
    assertThat(closedSummary.getIsOpen()).isFalse();
    assertThat(closedSummary.getEstimatedWaitSec()).isEqualTo(45);
  }

  @Test
  void getMyBusinessReturnsOwnedProfileWithOrderedQueues() {
    Business business = business("downtown-clinic", true);
    Queue first = queue(business, true, 30);
    Queue second = queue(business, false, 45);
    when(businessRepository.findByIdAndOwnerPhone(business.getId(), OWNER_PHONE))
        .thenReturn(Optional.of(business));
    when(queueRepository.findByBusinessIdOrderByCreatedAtAsc(business.getId()))
        .thenReturn(List.of(first, second));

    com.queup.api.model.Business profile =
        businessService.getMyBusiness(business.getId(), OWNER_PHONE);

    assertThat(profile.getOwnerPhone()).isEqualTo(OWNER_PHONE);
    assertThat(profile.getOwnerEmail()).isEqualTo(OWNER_EMAIL);
    assertThat(profile.getQueues())
        .extracting(com.queup.api.model.Queue::getId)
        .containsExactly(first.getId(), second.getId());
  }

  @Test
  void getMyBusinessRejectsBusinessOwnedBySomeoneElse() {
    UUID businessId = UUID.randomUUID();
    when(businessRepository.findByIdAndOwnerPhone(businessId, OWNER_PHONE))
        .thenReturn(Optional.empty());

    assertThatThrownBy(() -> businessService.getMyBusiness(businessId, OWNER_PHONE))
        .isInstanceOf(NotFoundException.class);
  }

  @Test
  void updateMyBusinessAppliesOnlyProvidedFields() {
    Business business = business("downtown-clinic", true, 12.97, 77.59);
    business.setGeofenceRadiusM(250);
    when(businessRepository.findByIdAndOwnerPhone(business.getId(), OWNER_PHONE))
        .thenReturn(Optional.of(business));
    when(queueRepository.findByBusinessIdOrderByCreatedAtAsc(business.getId()))
        .thenReturn(List.of());
    BusinessUpdateRequest request =
        new BusinessUpdateRequest().name("Renamed Clinic").directoryListed(false);

    com.queup.api.model.Business updated =
        businessService.updateMyBusiness(business.getId(), OWNER_PHONE, request);

    assertThat(updated.getName()).isEqualTo("Renamed Clinic");
    assertThat(updated.getCategory()).isEqualTo("Clinic");
    assertThat(updated.getAddress()).isEqualTo("1 Main Street");
    assertThat(updated.getDirectoryListed()).isFalse();
    assertThat(updated.getGeofenceEnabled()).isFalse();
    verify(businessRepository).save(business);
  }

  @Test
  void updateMyBusinessRejectsEnabledGeofenceWithoutLocation() {
    Business business = business("unmapped-shop", true);
    when(businessRepository.findByIdAndOwnerPhone(business.getId(), OWNER_PHONE))
        .thenReturn(Optional.of(business));
    BusinessUpdateRequest request = new BusinessUpdateRequest().geofenceEnabled(true);

    assertThatThrownBy(
            () -> businessService.updateMyBusiness(business.getId(), OWNER_PHONE, request))
        .isInstanceOf(BadRequestException.class)
        .hasMessageContaining("geofenceEnabled requires");

    verify(businessRepository, never()).save(any());
    verifyNoInteractions(queueRepository, queueTokenRepository);
  }

  @Test
  void updateMyBusinessEnablesGeofenceWhenLocationAlreadyPresent() {
    Business business = business("downtown-clinic", true, 12.97, 77.59);
    business.setGeofenceRadiusM(250);
    when(businessRepository.findByIdAndOwnerPhone(business.getId(), OWNER_PHONE))
        .thenReturn(Optional.of(business));
    when(queueRepository.findByBusinessIdOrderByCreatedAtAsc(business.getId()))
        .thenReturn(List.of());
    BusinessUpdateRequest request = new BusinessUpdateRequest().geofenceEnabled(true);

    com.queup.api.model.Business updated =
        businessService.updateMyBusiness(business.getId(), OWNER_PHONE, request);

    assertThat(updated.getGeofenceEnabled()).isTrue();
    assertThat(updated.getGeofenceRadiusM()).isEqualTo(250);
  }

  @Test
  void updateMyBusinessAppliesNewGeofenceLocation() {
    Business business = business("unmapped-shop", true);
    when(businessRepository.findByIdAndOwnerPhone(business.getId(), OWNER_PHONE))
        .thenReturn(Optional.of(business));
    when(queueRepository.findByBusinessIdOrderByCreatedAtAsc(business.getId()))
        .thenReturn(List.of());
    BusinessUpdateRequest request =
        new BusinessUpdateRequest()
            .latitude(12.97)
            .longitude(77.59)
            .geofenceRadiusM(150)
            .geofenceEnabled(true);

    com.queup.api.model.Business updated =
        businessService.updateMyBusiness(business.getId(), OWNER_PHONE, request);

    assertThat(updated.getLatitude()).isEqualTo(12.97);
    assertThat(updated.getLongitude()).isEqualTo(77.59);
    assertThat(updated.getGeofenceRadiusM()).isEqualTo(150);
    assertThat(updated.getGeofenceEnabled()).isTrue();
  }

  private static Business business(String slug, boolean listed) {
    return business(slug, listed, null, null);
  }

  private static Business business(
      String slug, boolean listed, Double latitude, Double longitude) {
    Business business = new Business();
    business.setId(UUID.randomUUID());
    business.setOwnerPhone(OWNER_PHONE);
    business.setOwnerEmail(OWNER_EMAIL);
    business.setName(slug.replace('-', ' '));
    business.setCategory("Clinic");
    business.setSlug(slug);
    business.setAddress("1 Main Street");
    business.setLatitude(latitude);
    business.setLongitude(longitude);
    business.setDirectoryListed(listed);
    return business;
  }

  private static Queue queue(Business business, boolean open, int avgServiceSec) {
    Queue queue = new Queue();
    queue.setId(UUID.randomUUID());
    queue.setBusiness(business);
    queue.setName("Service");
    queue.setPrefix("A");
    queue.setOpen(open);
    queue.setAvgServiceSec(avgServiceSec);
    queue.setNotifyAheadCount(2);
    queue.setCurrentServiceDate(LocalDate.now());
    return queue;
  }
}
