package com.queup.streaming;

import java.io.IOException;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Fan-out bus for Server-Sent Events.
 *
 * <p>Emitters register against a channel key (a queue id or a business slug). Every publish
 * delivers the newest snapshot to all live emitters exactly once; a dead emitter is removed from
 * the set on send failure, completion, or timeout. Thread-safe: publishes may arrive from any
 * request thread.
 *
 * <p>Spring allows only one completion/timeout/error callback per {@link SseEmitter}, so the
 * broadcaster owns those callbacks and exposes {@link #onClose(SseEmitter, Runnable)} for callers
 * that also need cleanup (for example stopping a heartbeat). Calling {@code emitter.onCompletion}
 * directly would silently replace the broadcaster's removal callback.
 */
@Component
public class SseBroadcaster {

  private static final String QUEUE_PREFIX = "queue:";
  private static final String BUSINESS_PREFIX = "business:";

  private final ConcurrentHashMap<String, CopyOnWriteArrayList<SseEmitter>> channels =
      new ConcurrentHashMap<>();
  private final ConcurrentHashMap<SseEmitter, Registration> registrations =
      new ConcurrentHashMap<>();

  /** Opens a queue-snapshot stream for a queue. */
  public SseEmitter subscribeToQueue(UUID queueId) {
    return subscribe(QUEUE_PREFIX + queueId);
  }

  /** Opens a TV board stream for a business slug. */
  public SseEmitter subscribeToBusiness(String slug) {
    return subscribe(BUSINESS_PREFIX + slug);
  }

  /**
   * Registers extra cleanup that runs once when the emitter closes, after the broadcaster has
   * removed it from its channel. Call this during subscription setup; a later call on an emitter
   * that already closed runs the cleanup immediately.
   *
   * @param emitter the emitter returned by a {@code subscribeTo*} method.
   * @param cleanup the action to run on completion, timeout, or error.
   */
  public void onClose(SseEmitter emitter, Runnable cleanup) {
    Registration registration = registrations.get(emitter);
    if (registration == null) {
      cleanup.run();
      return;
    }
    registration.cleanups().add(cleanup);
  }

  /** Publishes a queue snapshot update to every live subscriber. */
  public void publishToQueue(UUID queueId, Object payload) {
    publish(QUEUE_PREFIX + queueId, "queue.snapshot", payload);
  }

  /** Publishes a TV snapshot update to every live subscriber. */
  public void publishToBusiness(String slug, Object payload) {
    publish(BUSINESS_PREFIX + slug, "tv.snapshot", payload);
  }

  /**
   * Returns the number of live emitters on a queue channel.
   *
   * @return the live subscriber count (tests/diagnostics).
   */
  public int queueSubscriberCount(UUID queueId) {
    return subscriberCount(QUEUE_PREFIX + queueId);
  }

  private SseEmitter subscribe(String channel) {
    SseEmitter emitter = new SseEmitter(0L); // no server-side timeout
    registrations.put(emitter, new Registration(channel, new CopyOnWriteArrayList<>()));
    channels.compute(
        channel,
        (key, subscribers) -> {
          CopyOnWriteArrayList<SseEmitter> updated =
              subscribers == null ? new CopyOnWriteArrayList<>() : subscribers;
          updated.add(emitter);
          return updated;
        });
    emitter.onCompletion(() -> close(emitter));
    emitter.onTimeout(() -> close(emitter));
    emitter.onError(error -> close(emitter));
    return emitter;
  }

  private void publish(String channel, String eventName, Object payload) {
    List<SseEmitter> subscribers = channels.get(channel);
    if (subscribers == null || subscribers.isEmpty()) {
      return;
    }
    for (SseEmitter emitter : subscribers) {
      try {
        emitter.send(SseEmitter.event().name(eventName).data(payload));
      } catch (IOException | IllegalStateException e) {
        close(emitter);
      }
    }
  }

  private void close(SseEmitter emitter) {
    Registration registration = registrations.remove(emitter);
    if (registration == null) {
      return; // already closed
    }
    channels.computeIfPresent(
        registration.channel(),
        (channel, subscribers) -> {
          subscribers.remove(emitter);
          return subscribers.isEmpty() ? null : subscribers;
        });
    registration.cleanups().forEach(Runnable::run);
    try {
      emitter.complete();
    } catch (RuntimeException ignored) {
      // The emitter is already broken; completion is best effort.
    }
  }

  private int subscriberCount(String channel) {
    List<SseEmitter> subscribers = channels.get(channel);
    return subscribers == null ? 0 : subscribers.size();
  }

  /** One subscribed emitter plus the callbacks owned by other components. */
  private record Registration(String channel, List<Runnable> cleanups) {}
}
