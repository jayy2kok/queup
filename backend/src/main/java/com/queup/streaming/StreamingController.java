package com.queup.streaming;

import com.queup.api.model.TvSnapshot;
import com.queup.queue.service.SnapshotService;
import jakarta.annotation.PreDestroy;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Serves the public, PII-masked Now Serving TV board as a Server-Sent Events stream.
 *
 * <p>The payload is built by {@link SnapshotService#buildTvSnapshot(String)}, which never includes
 * a phone number or full customer name. On connect the current snapshot is emitted immediately;
 * later queue transitions are forwarded by the shared {@link SseBroadcaster} and a {@code ping}
 * heartbeat is emitted every 15 seconds so intermediaries keep the connection open.
 *
 * <p>This controller deliberately does not implement {@code StreamingApi}: that generated
 * interface declares {@code ResponseEntity<TvSnapshot>}, which cannot carry an {@link SseEmitter}.
 * The path, media type, and payload still match the OpenAPI operation.
 */
@RestController
public class StreamingController {

  private static final Logger log = LoggerFactory.getLogger(StreamingController.class);
  private static final long PING_INTERVAL_SECONDS = 15;

  private final SnapshotService snapshotService;
  private final SseBroadcaster sseBroadcaster;
  // A small pool rather than one thread: a slow TV socket write must not delay every other
  // board's heartbeat.
  private final ScheduledExecutorService heartbeats =
      Executors.newScheduledThreadPool(4, runnable -> {
        Thread thread = new Thread(runnable, "tv-heartbeat");
        thread.setDaemon(true);
        return thread;
      });
  private final Map<SseEmitter, ScheduledFuture<?>> heartbeatTasks = new ConcurrentHashMap<>();

  /**
   * Creates the controller.
   *
   * @param snapshotService builds the anonymous TV board snapshot.
   * @param sseBroadcaster registers and fans out live board updates.
   */
  public StreamingController(SnapshotService snapshotService, SseBroadcaster sseBroadcaster) {
    this.snapshotService = snapshotService;
    this.sseBroadcaster = sseBroadcaster;
  }

  /**
   * Opens the TV stream for a business slug.
   *
   * @param slug the business slug from the path.
   * @return an SSE emitter that first receives {@code tv.snapshot} and then live updates.
   * @throws com.queup.common.error.NotFoundException when the slug is unknown (mapped to 404).
   */
  @GetMapping(value = "/tv/{slug}/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
  public SseEmitter streamTvBoard(
      @PathVariable("slug") String slug, HttpServletResponse response) {
    // Ask reverse proxies not to buffer or transform the TV event stream.
    response.setHeader("X-Accel-Buffering", "no");
    response.setHeader("Cache-Control", "no-cache, no-transform");
    TvSnapshot snapshot = snapshotService.buildTvSnapshot(slug);
    SseEmitter emitter = sseBroadcaster.subscribeToBusiness(slug);
    // The broadcaster owns the emitter's callbacks; hook heartbeat cleanup into its close path.
    // A clean client disconnect never triggers a failed send, so the heartbeat would otherwise
    // keep pinging the completed emitter until an IO error.
    sseBroadcaster.onClose(emitter, () -> stopHeartbeat(emitter));
    if (!send(emitter, "tv.snapshot", snapshot)) {
      // The initial frame could not be delivered; never schedule a heartbeat on a dead stream.
      emitter.complete();
      return emitter;
    }
    heartbeatTasks.put(
        emitter,
        heartbeats.scheduleAtFixedRate(
            () -> ping(emitter),
            PING_INTERVAL_SECONDS,
            PING_INTERVAL_SECONDS,
            TimeUnit.SECONDS));
    return emitter;
  }

  private void ping(SseEmitter emitter) {
    if (!send(emitter, "ping", OffsetDateTime.now().toString())) {
      emitter.complete();
    }
  }

  private boolean send(SseEmitter emitter, String eventName, Object payload) {
    try {
      emitter.send(SseEmitter.event().name(eventName).data(payload));
      return true;
    } catch (IOException | IllegalStateException clientGone) {
      return false;
    }
  }

  private void stopHeartbeat(SseEmitter emitter) {
    ScheduledFuture<?> task = heartbeatTasks.remove(emitter);
    if (task != null) {
      task.cancel(false);
    }
  }

  /** Stops the heartbeat scheduler when the application context shuts down. */
  @PreDestroy
  void shutdownHeartbeats() {
    heartbeats.shutdownNow();
    log.debug("TV heartbeat scheduler stopped");
  }
}
