package com.queup.queue.controller;

import com.queup.api.model.JoinQueueRequest;
import com.queup.api.model.Queue;
import com.queup.api.model.QueueCreateRequest;
import com.queup.api.model.QueueDetail;
import com.queup.api.model.QueueToken;
import com.queup.api.model.QueueUpdateRequest;
import com.queup.api.model.WalkInRequest;
import com.queup.config.security.BusinessPrincipal;
import com.queup.config.security.CustomerPrincipal;
import com.queup.config.security.Principals;
import com.queup.queue.service.CustomerGuard;
import com.queup.queue.service.QueueService;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Queue configuration and staff/customer queue operations.
 *
 * <p>The SSE stream lives in {@code QueueStreamController}: the generated {@code QueuesApi}
 * interface declares {@code streamQueue} as returning a single {@code QueueSnapshot}, which cannot
 * be implemented with Spring's {@code SseEmitter}. The mappings below mirror the contract exactly.
 */
@RestController
public class QueuesController {

  private final QueueService queueService;

  /** Creates the controller with its queue service. */
  public QueuesController(QueueService queueService) {
    this.queueService = queueService;
  }

  /** Creates a queue for the authenticated business (contract operation {@code createQueue}). */
  @PostMapping(
      path = "/queues",
      consumes = MediaType.APPLICATION_JSON_VALUE,
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<Queue> createQueue(
      @Valid @RequestBody QueueCreateRequest queueCreateRequest) {
    BusinessPrincipal business = Principals.business();
    Queue created = queueService.createQueue(business.id(), queueCreateRequest);
    return ResponseEntity.status(HttpStatus.CREATED).body(created);
  }

  /** Returns the staff view of a queue and its live token lists. */
  @GetMapping(path = "/queues/{queueId}", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<QueueDetail> getQueue(@PathVariable("queueId") UUID queueId) {
    BusinessPrincipal business = Principals.business();
    return ResponseEntity.ok(queueService.getQueue(queueId, business.id()));
  }

  /** Applies non-null queue settings changes. */
  @PatchMapping(
      path = "/queues/{queueId}",
      consumes = MediaType.APPLICATION_JSON_VALUE,
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<Queue> updateQueue(
      @PathVariable("queueId") UUID queueId,
      @Valid @RequestBody QueueUpdateRequest queueUpdateRequest) {
    BusinessPrincipal business = Principals.business();
    return ResponseEntity.ok(
        queueService.updateQueue(queueId, business.id(), queueUpdateRequest));
  }

  /** Joins a queue as the authenticated customer. */
  @PostMapping(
      path = "/queues/{queueId}/tokens",
      consumes = MediaType.APPLICATION_JSON_VALUE,
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<QueueToken> joinQueue(
      @PathVariable("queueId") UUID queueId,
      @Valid @RequestBody JoinQueueRequest joinQueueRequest) {
    CustomerPrincipal customer = CustomerGuard.requireCustomer();
    QueueToken token =
        queueService.joinQueue(
            queueId, customer.phone(), customer.displayName(), joinQueueRequest);
    return ResponseEntity.status(HttpStatus.CREATED).body(token);
  }

  /** Calls the next waiting token (staff). */
  @PostMapping(
      path = "/queues/{queueId}/call-next",
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<QueueToken> callNext(@PathVariable("queueId") UUID queueId) {
    BusinessPrincipal business = Principals.business();
    return ResponseEntity.ok(queueService.callNext(queueId, business.id()));
  }

  /** Adds a staff-created walk-in token. */
  @PostMapping(
      path = "/queues/{queueId}/walk-in",
      consumes = MediaType.APPLICATION_JSON_VALUE,
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<QueueToken> addWalkIn(
      @PathVariable("queueId") UUID queueId,
      @Valid @RequestBody WalkInRequest walkInRequest) {
    BusinessPrincipal business = Principals.business();
    QueueToken token = queueService.addWalkIn(queueId, business.id(), walkInRequest);
    return ResponseEntity.status(HttpStatus.CREATED).body(token);
  }
}
