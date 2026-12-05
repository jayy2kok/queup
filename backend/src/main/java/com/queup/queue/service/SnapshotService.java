package com.queup.queue.service;

import com.queup.api.model.PublicQueueToken;
import com.queup.api.model.QueueSnapshot;
import com.queup.api.model.TvSnapshot;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.common.error.NotFoundException;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.QueueToken;
import com.queup.queue.entity.TokenStatus;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.repository.QueueTokenRepository;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Builds the public, strictly PII-safe snapshots the SSE streams push.
 *
 * <p>Queue snapshots (customer stream) include the caller's own token so the client can render
 * "your place in line"; TV snapshots are fully anonymous (never include phone numbers, only masked
 * initials). Both are shared read-model builders used by the queue and TV modules.
 */
@Service
public class SnapshotService {

  private static final int NEXT_UP_CAP = 5;

  private final QueueRepository queueRepository;
  private final QueueTokenRepository tokenRepository;
  private final BusinessRepository businessRepository;

  /** Creates the service with its queue, token, and business repositories. */
  public SnapshotService(
      QueueRepository queueRepository,
      QueueTokenRepository tokenRepository,
      BusinessRepository businessRepository) {
    this.queueRepository = queueRepository;
    this.tokenRepository = tokenRepository;
    this.businessRepository = businessRepository;
  }

  /** Builds the current live snapshot of a queue, with the caller's position when known. */
  @Transactional(readOnly = true)
  public QueueSnapshot buildQueueSnapshot(UUID queueId, String customerPhone) {
    Queue queue =
        queueRepository
            .findById(queueId)
            .orElseThrow(() -> new NotFoundException("Queue not found."));
    List<QueueToken> tokens =
        tokenRepository.findByQueueIdAndServiceDateOrderBySeqNumberAsc(
            queueId, queue.getCurrentServiceDate());

    List<PublicQueueToken> nowServing = new ArrayList<>();
    List<PublicQueueToken> nextUp = new ArrayList<>();
    int waitingCounter = 0;
    for (QueueToken token : tokens) {
      if (token.getStatus() == TokenStatus.CALLED || token.getStatus() == TokenStatus.SERVING) {
        nowServing.add(toPublic(token));
      } else if (token.getStatus() == TokenStatus.WAITING && waitingCounter < NEXT_UP_CAP) {
        nextUp.add(toPublic(token));
        waitingCounter++;
      }
    }

    QueueSnapshot snapshot =
        new QueueSnapshot()
            .businessId(queue.getBusiness().getId())
            .queueId(queue.getId())
            .queueName(queue.getName())
            .nowServing(nowServing)
            .nextUp(nextUp)
            .updatedAt(OffsetDateTime.now());

    if (customerPhone != null) {
      tokenRepository
          .findFirstByQueueIdAndCustomerPhoneAndStatusInOrderBySeqNumberDesc(
              queueId, customerPhone, List.of(
                  TokenStatus.WAITING, TokenStatus.CALLED, TokenStatus.SERVING))
          .ifPresent(token -> {
            long peopleAhead =
                tokenRepository.countByQueueIdAndServiceDateAndStatusAndSeqNumberLessThan(
                    queueId, queue.getCurrentServiceDate(),
                    TokenStatus.WAITING, token.getSeqNumber());
            snapshot
                .myToken(toPublic(token))
                .peopleAhead((int) peopleAhead)
                .estimatedWaitSec((int) peopleAhead * queue.getAvgServiceSec());
          });
    }
    return snapshot;
  }

  /** Builds the fully-anonymous TV board snapshot for a business. */
  @Transactional(readOnly = true)
  public TvSnapshot buildTvSnapshot(String businessSlug) {
    Business business =
        businessRepository
            .findBySlug(businessSlug)
            .orElseThrow(() -> new NotFoundException("Business not found."));

    List<PublicQueueToken> nowServing = new ArrayList<>();
    List<PublicQueueToken> nextUp = new ArrayList<>();
    for (Queue queue : business.getQueues()) {
      List<QueueToken> tokens =
          tokenRepository.findByQueueIdAndServiceDateOrderBySeqNumberAsc(
              queue.getId(), queue.getCurrentServiceDate());
      boolean firstWaitingAdded = false;
      for (QueueToken token : tokens) {
        if (token.getStatus() == TokenStatus.CALLED || token.getStatus() == TokenStatus.SERVING) {
          nowServing.add(toPublic(token));
        } else if (token.getStatus() == TokenStatus.WAITING && !firstWaitingAdded) {
          nextUp.add(toPublic(token));
          firstWaitingAdded = true;
        }
      }
    }

    return new TvSnapshot()
        .businessId(business.getId())
        .businessName(business.getName())
        .nowServing(nowServing)
        .nextUp(nextUp)
        .updatedAt(OffsetDateTime.now());
  }

  private PublicQueueToken toPublic(QueueToken token) {
    return new PublicQueueToken()
        .tokenCode(token.getTokenCode())
        .queueName(token.getQueue().getName())
        .estimatedWaitSec(estimatedWaitSec(token))
        .maskedInitials(maskedInitials(token.getCustomerName()));
  }

  /**
   * Estimates the wait for a WAITING token exactly like {@link #buildQueueSnapshot}: the number of
   * WAITING tokens ahead in the same queue multiplied by the queue's average service time. Tokens
   * already being served have no remaining wait.
   */
  private Integer estimatedWaitSec(QueueToken token) {
    if (token.getStatus() != TokenStatus.WAITING) {
      return null;
    }
    long peopleAhead =
        tokenRepository.countByQueueIdAndServiceDateAndStatusAndSeqNumberLessThan(
            token.getQueue().getId(),
            token.getServiceDate(),
            TokenStatus.WAITING,
            token.getSeqNumber());
    return (int) peopleAhead * token.getQueue().getAvgServiceSec();
  }

  /** Renders "Rina Sharma" → {@code "R. S."}; anonymous/blank names stay `null`. */
  static String maskedInitials(String customerName) {
    if (customerName == null || customerName.isBlank()) {
      return null;
    }
    StringBuilder initials = new StringBuilder();
    for (String part : customerName.trim().split("\\s+")) {
      if (part.isEmpty()) {
        continue;
      }
      if (initials.length() > 0) {
        initials.append(' ');
      }
      initials.append(Character.toUpperCase(part.charAt(0))).append('.');
    }
    return initials.length() == 0 ? null : initials.toString();
  }
}