package com.queup.queue.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

import com.queup.api.model.PublicQueueToken;
import com.queup.api.model.QueueSnapshot;
import com.queup.api.model.TvSnapshot;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.QueueToken;
import com.queup.queue.entity.TokenSource;
import com.queup.queue.entity.TokenStatus;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.repository.QueueTokenRepository;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

/** Unit tests for the public snapshot builders shared by the customer and TV streams. */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class SnapshotServiceTest {

  private static final UUID BUSINESS_ID = UUID.randomUUID();
  private static final String SLUG = "test-shop";
  private static final String PHONE = "+60123456789";

  @Mock private QueueRepository queueRepository;
  @Mock private QueueTokenRepository tokenRepository;
  @Mock private BusinessRepository businessRepository;
  @InjectMocks private SnapshotService snapshotService;

  @Test
  void publicTokensCarryQueueNameAndWaitEstimate() {
    Business business = business();
    Queue queue = queue(business);
    QueueToken called = token(queue, TokenStatus.CALLED, 1, "A-001");
    QueueToken second = token(queue, TokenStatus.WAITING, 2, "A-002");
    second.setCustomerPhone(PHONE);
    QueueToken third = token(queue, TokenStatus.WAITING, 3, "A-003");
    when(queueRepository.findById(queue.getId())).thenReturn(Optional.of(queue));
    when(tokenRepository.findByQueueIdAndServiceDateOrderBySeqNumberAsc(
        queue.getId(), queue.getCurrentServiceDate()))
        .thenReturn(List.of(called, second, third));
    when(tokenRepository.countByQueueIdAndServiceDateAndStatusAndSeqNumberLessThan(
        eq(queue.getId()), eq(queue.getCurrentServiceDate()), eq(TokenStatus.WAITING), anyInt()))
        .thenAnswer(invocation -> {
          int seqNumber = invocation.getArgument(3);
          return seqNumber == 3 ? 1L : 0L;
        });
    when(tokenRepository.findFirstByQueueIdAndCustomerPhoneAndStatusInOrderBySeqNumberDesc(
        eq(queue.getId()), eq(PHONE), any())).thenReturn(Optional.of(second));

    QueueSnapshot snapshot = snapshotService.buildQueueSnapshot(queue.getId(), PHONE);

    PublicQueueToken serving = snapshot.getNowServing().get(0);
    assertThat(serving.getQueueName()).isEqualTo("General");
    assertThat(serving.getEstimatedWaitSec()).isNull();

    PublicQueueToken firstWaiting = snapshot.getNextUp().get(0);
    assertThat(firstWaiting.getQueueName()).isEqualTo("General");
    assertThat(firstWaiting.getEstimatedWaitSec()).isZero();

    PublicQueueToken secondWaiting = snapshot.getNextUp().get(1);
    assertThat(secondWaiting.getQueueName()).isEqualTo("General");
    assertThat(secondWaiting.getEstimatedWaitSec()).isEqualTo(120);

    assertThat(snapshot.getMyToken().getQueueName()).isEqualTo("General");
    assertThat(snapshot.getMyToken().getEstimatedWaitSec()).isZero();
  }

  @Test
  void tvSnapshotPublicTokensCarryQueueNameAndWaitEstimate() {
    Business business = business();
    Queue queue = queue(business);
    QueueToken serving = token(queue, TokenStatus.SERVING, 1, "A-001");
    QueueToken waiting = token(queue, TokenStatus.WAITING, 2, "A-002");
    when(businessRepository.findBySlug(SLUG)).thenReturn(Optional.of(business));
    when(tokenRepository.findByQueueIdAndServiceDateOrderBySeqNumberAsc(
        queue.getId(), queue.getCurrentServiceDate()))
        .thenReturn(List.of(serving, waiting));
    when(tokenRepository.countByQueueIdAndServiceDateAndStatusAndSeqNumberLessThan(
        eq(queue.getId()), eq(queue.getCurrentServiceDate()), eq(TokenStatus.WAITING), anyInt()))
        .thenReturn(0L);

    TvSnapshot snapshot = snapshotService.buildTvSnapshot(SLUG);

    assertThat(snapshot.getNowServing().get(0).getQueueName()).isEqualTo("General");
    assertThat(snapshot.getNowServing().get(0).getEstimatedWaitSec()).isNull();
    assertThat(snapshot.getNextUp().get(0).getQueueName()).isEqualTo("General");
    assertThat(snapshot.getNextUp().get(0).getEstimatedWaitSec()).isZero();
  }

  private static Business business() {
    Business business = new Business();
    business.setId(BUSINESS_ID);
    business.setName("Test Shop");
    business.setSlug(SLUG);
    business.setAddress("1 Test Street");
    return business;
  }

  private static Queue queue(Business business) {
    Queue queue = new Queue();
    queue.setId(UUID.randomUUID());
    queue.setBusiness(business);
    queue.setName("General");
    queue.setPrefix("A");
    queue.setCurrentServiceDate(LocalDate.now(ZoneOffset.UTC));
    queue.setAvgServiceSec(120);
    queue.setNotifyAheadCount(2);
    queue.setOpen(true);
    business.addQueue(queue);
    return queue;
  }

  private static QueueToken token(
      Queue queue, TokenStatus status, int seqNumber, String tokenCode) {
    QueueToken token = new QueueToken();
    token.setId(UUID.randomUUID());
    token.setQueue(queue);
    token.setServiceDate(queue.getCurrentServiceDate());
    token.setSeqNumber(seqNumber);
    token.setTokenCode(tokenCode);
    token.setCustomerName("Rina Sharma");
    token.setSource(TokenSource.ONLINE);
    token.setStatus(status);
    return token;
  }
}
