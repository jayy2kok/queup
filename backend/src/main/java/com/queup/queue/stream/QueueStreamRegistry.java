package com.queup.queue.stream;

import com.queup.queue.event.TokenLifecycleEvent;
import com.queup.queue.event.TokenSwapEvent;
import java.io.IOException;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Tracks the per-customer sessions attached to the queue SSE stream.
 *
 * <p>The {@link com.queup.streaming.SseBroadcaster} owns the queue-snapshot fan-out; this registry
 * adds the two things a plain snapshot channel cannot express: a targeted {@code token.status}
 * event for the caller's own token on every lifecycle transition, and a 15-second {@code ping}
 * heartbeat that keeps proxies and browsers from dropping an idle stream.
 */
@Component
public class QueueStreamRegistry {

  private static final long HEARTBEAT_MILLIS = 15_000L;

  private final ConcurrentHashMap<UUID, CopyOnWriteArrayList<Session>> sessions =
      new ConcurrentHashMap<>();

  /**
   * Attaches a stream to a queue for an optional owning customer.
   *
   * <p>Cleanup callbacks are not set here: {@link com.queup.streaming.SseBroadcaster} owns the
   * emitter's single completion/timeout/error callback. The controller registers
   * {@code () -> unregister(queueId, emitter)} with the broadcaster's
   * {@code onClose} hook instead.
   */
  public void register(UUID queueId, String customerPhone, SseEmitter emitter) {
    sessions
        .computeIfAbsent(queueId, key -> new CopyOnWriteArrayList<>())
        .add(new Session(customerPhone, emitter));
  }

  /** Detaches a stream. */
  public void unregister(UUID queueId, SseEmitter emitter) {
    List<Session> queueSessions = sessions.get(queueId);
    if (queueSessions == null) {
      return;
    }
    queueSessions.removeIf(session -> session.emitter() == emitter);
    if (queueSessions.isEmpty()) {
      sessions.remove(queueId, queueSessions);
    }
  }

  /**
   * Pushes a {@code token.status} event to every session that owns the transitioned token, after
   * the publishing transaction commits so clients never observe an uncommitted transition.
   */
  @TransactionalEventListener(
      phase = TransactionPhase.AFTER_COMMIT,
      fallbackExecution = true)
  public void onTokenLifecycle(TokenLifecycleEvent event) {
    if (event.customerPhone() == null) {
      return;
    }
    List<Session> queueSessions = sessions.get(event.queueId());
    if (queueSessions == null) {
      return;
    }
    TokenStatusEvent payload =
        new TokenStatusEvent(
            event.tokenId(),
            event.tokenCode(),
            statusFor(event.type()),
            event.seqNumber(),
            event.position(),
            event.timestamp());
    for (Session session : queueSessions) {
      if (event.customerPhone().equals(session.customerPhone())
          && !send(session.emitter(), "token.status", payload)) {
        unregister(event.queueId(), session.emitter());
      }
    }
  }

  /**
   * Pushes a {@code token.swap} event to every session that owns the affected party's token,
   * after the publishing transaction commits. Each event is addressed to one recipient (the
   * requester or the target), so a session only ever sees its own swap transitions.
   */
  @TransactionalEventListener(
      phase = TransactionPhase.AFTER_COMMIT,
      fallbackExecution = true)
  public void onTokenSwap(TokenSwapEvent event) {
    if (event.customerPhone() == null) {
      return;
    }
    List<Session> queueSessions = sessions.get(event.queueId());
    if (queueSessions == null) {
      return;
    }
    TokenSwapStatusEvent payload = swapPayloadFor(event);
    for (Session session : queueSessions) {
      if (event.customerPhone().equals(session.customerPhone())
          && !send(session.emitter(), "token.swap", payload)) {
        unregister(event.queueId(), session.emitter());
      }
    }
  }

  /** Keeps every open stream alive with a named heartbeat. */
  @Scheduled(fixedRate = HEARTBEAT_MILLIS)
  public void sendHeartbeats() {
    sessions.forEach(
        (queueId, queueSessions) -> {
          for (Session session : queueSessions) {
            if (!send(session.emitter(), "ping", "ok")) {
              unregister(queueId, session.emitter());
            }
          }
        });
  }

  /** Maps a swap event to the wire payload the stream emits as {@code token.swap}. */
  static TokenSwapStatusEvent swapPayloadFor(TokenSwapEvent event) {
    return new TokenSwapStatusEvent(
        event.requestId(),
        event.tokenId(),
        event.tokenCode(),
        event.role().name(),
        event.status().name(),
        event.position(),
        event.estimatedWaitSec(),
        event.peerTokenCode(),
        event.expiresAt());
  }

  private static boolean send(SseEmitter emitter, String eventName, Object payload) {
    try {
      emitter.send(SseEmitter.event().name(eventName).data(payload));
      return true;
    } catch (IOException | IllegalStateException e) {
      completeQuietly(emitter);
      return false;
    }
  }

  private static void completeQuietly(SseEmitter emitter) {
    try {
      emitter.complete();
    } catch (RuntimeException ignored) {
      // The emitter is already broken; completion is best effort.
    }
  }

  private static String statusFor(TokenLifecycleEvent.Type type) {
    return switch (type) {
      case WAITING_ISSUED, POSITION_CHANGED -> "WAITING";
      case CALLED, RECALLED -> "CALLED";
      case SERVING -> "SERVING";
      case SERVED -> "SERVED";
      case SKIPPED -> "SKIPPED";
      case CANCELLED -> "CANCELLED";
    };
  }

  /** One customer-facing stream; the phone is {@code null} for anonymous (staff) viewers. */
  private record Session(String customerPhone, SseEmitter emitter) {}
}
