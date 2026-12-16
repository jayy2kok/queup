package com.queup.queue.stream;

import com.queup.api.model.QueueSnapshot;
import com.queup.config.security.BusinessPrincipal;
import com.queup.config.security.CustomerPrincipal;
import com.queup.config.security.Principals;
import com.queup.queue.event.TokenSwapEvent;
import com.queup.queue.service.QueueService;
import com.queup.queue.service.SnapshotService;
import com.queup.queue.service.TokenService;
import com.queup.queue.service.TokenSwapService;
import com.queup.streaming.SseBroadcaster;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * The authenticated queue SSE stream.
 *
 * <p>Separate from {@code QueuesController} because Spring cannot satisfy the generated
 * {@code streamQueue} signature ({@code ResponseEntity<QueueSnapshot>}) with an
 * {@link SseEmitter}. On subscribe it immediately pushes the current snapshot (so reconnects are
 * instantly consistent), replays the caller's own token status and active swap state when they
 * exist, and then forwards every subsequent snapshot plus {@code token.status}, {@code token.swap}
 * and {@code ping} events.
 */
@RestController
public class QueueStreamController {

  private final QueueService queueService;
  private final TokenService tokenService;
  private final SnapshotService snapshotService;
  private final SseBroadcaster sseBroadcaster;
  private final QueueStreamRegistry registry;
  private final TokenSwapService tokenSwapService;

  /** Creates the controller with its queue, token, snapshot, stream, and swap collaborators. */
  public QueueStreamController(
      QueueService queueService,
      TokenService tokenService,
      SnapshotService snapshotService,
      SseBroadcaster sseBroadcaster,
      QueueStreamRegistry registry,
      TokenSwapService tokenSwapService) {
    this.queueService = queueService;
    this.tokenService = tokenService;
    this.snapshotService = snapshotService;
    this.sseBroadcaster = sseBroadcaster;
    this.registry = registry;
    this.tokenSwapService = tokenSwapService;
  }

  /** Opens the live queue stream for a customer (own token) or the owning business (staff). */
  @GetMapping(path = "/queues/{queueId}/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
  public SseEmitter streamQueue(
      @PathVariable("queueId") UUID queueId, HttpServletResponse response) {
    // Ask reverse proxies (Coolify/Traefik/Caddy, nginx) not to buffer or transform the
    // event stream so each SSE frame reaches the client immediately.
    response.setHeader("X-Accel-Buffering", "no");
    response.setHeader("Cache-Control", "no-cache, no-transform");
    CustomerPrincipal customer = Principals.currentCustomer();
    String customerPhone = null;
    if (customer != null) {
      customerPhone = customer.phone();
      queueService.requireExistingQueue(queueId);
    } else {
      BusinessPrincipal business = Principals.business();
      queueService.requireOwnedQueueExists(queueId, business.id());
    }

    SseEmitter emitter = sseBroadcaster.subscribeToQueue(queueId);
    sseBroadcaster.onClose(emitter, () -> registry.unregister(queueId, emitter));
    try {
      QueueSnapshot snapshot = snapshotService.buildQueueSnapshot(queueId, customerPhone);
      emitter.send(SseEmitter.event().name("queue.snapshot").data(snapshot));
      if (customerPhone != null) {
        UUID tokenId = emitCurrentTokenStatus(emitter, queueId, customerPhone);
        emitSwapStateReplay(emitter, tokenId, customerPhone);
      }
    } catch (IOException e) {
      emitter.completeWithError(e);
      return emitter;
    }
    registry.register(queueId, customerPhone, emitter);
    return emitter;
  }

  private UUID emitCurrentTokenStatus(
      SseEmitter emitter, UUID queueId, String customerPhone) throws IOException {
    var activeToken = tokenService.findActiveToken(queueId, customerPhone);
    if (activeToken.isEmpty()) {
      return null;
    }
    com.queup.api.model.QueueToken token = activeToken.get();
    TokenStatusEvent payload =
        new TokenStatusEvent(
            token.getId(),
            token.getTokenCode(),
            token.getStatus().getValue(),
            token.getSeqNumber(),
            token.getPeopleAhead() == null ? 1 : token.getPeopleAhead() + 1,
            OffsetDateTime.now());
    emitter.send(SseEmitter.event().name("token.status").data(payload));
    return token.getId();
  }

  private void emitSwapStateReplay(
      SseEmitter emitter, UUID tokenId, String customerPhone) throws IOException {
    if (tokenId == null) {
      return;
    }
    List<TokenSwapEvent> active = tokenSwapService.replaySwapState(tokenId, customerPhone);
    for (TokenSwapEvent event : active) {
      emitter.send(
          SseEmitter.event()
              .name("token.swap")
              .data(QueueStreamRegistry.swapPayloadFor(event)));
    }
  }
}
