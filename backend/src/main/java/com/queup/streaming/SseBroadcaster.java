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
 */
@Component
public class SseBroadcaster {

  private static final String QUEUE_PREFIX = "queue:";
  private static final String BUSINESS_PREFIX = "business:";

  private final ConcurrentHashMap<String, CopyOnWriteArrayList<SseEmitter>> channels =
      new ConcurrentHashMap<>();

  /** Opens a queue-snapshot stream for a queue. */
  public SseEmitter subscribeToQueue(UUID queueId) {
    return subscribe(QUEUE_PREFIX + queueId);
  }

  /** Opens a TV board stream for a business slug. */
  public SseEmitter subscribeToBusiness(String slug) {
    return subscribe(BUSINESS_PREFIX + slug);
  }

  /** Publishes a queue snapshot update to every live subscriber. */
  public void publishToQueue(UUID queueId, Object payload) {
    publish(QUEUE_PREFIX + queueId, "queue.snapshot", payload);
  }

  /** Publishes a TV snapshot update to every live subscriber. */
  public void publishToBusiness(String slug, Object payload) {
    publish(BUSINESS_PREFIX + slug, "tv.snapshot", payload);
  }

  /** @return the number of live emitters on a queue channel (tests/diagnostics). */
  public int queueSubscriberCount(UUID queueId) {
    return subscriberCount(QUEUE_PREFIX + queueId);
  }

  private SseEmitter subscribe(String channel) {
    SseEmitter emitter = new SseEmitter(0L); // no server-side timeout
    channels.computeIfAbsent(channel, key -> new CopyOnWriteArrayList<>()).add(emitter);
    emitter.onCompletion(() -> remove(channel, emitter));
    emitter.onTimeout(() -> remove(channel, emitter));
    emitter.onError(error -> remove(channel, emitter));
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
        remove(channel, emitter);
      }
    }
  }

  private void remove(String channel, SseEmitter emitter) {
    boolean removed = false;
    List<SseEmitter> subscribers = channels.get(channel);
    if (subscribers != null) {
      removed = subscribers.remove(emitter);
      if (subscribers.isEmpty()) {
        channels.remove(channel, subscribers);
      }
    }
    if (removed) {
      emitter.complete();
    }
  }

  private int subscriberCount(String channel) {
    List<SseEmitter> subscribers = channels.get(channel);
    return subscribers == null ? 0 : subscribers.size();
  }
}