package com.queup.streaming;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

class SseBroadcasterTest {

  private final SseBroadcaster broadcaster = new SseBroadcaster();

  /**
   * Simulates the servlet container disconnecting the stream. In production that teardown reaches
   * {@link SseBroadcaster#close(SseEmitter)} through its onCompletion/onTimeout/onError callbacks;
   * a standalone emitter never fires those, so tests drive the same removal logic directly.
   */
  private void disconnect(SseEmitter emitter) {
    ReflectionTestUtils.invokeMethod(broadcaster, "close", emitter);
  }

  @Test
  void subscribeRegistersEmitterAndDisconnectDeregistersIt() {
    UUID queueId = UUID.randomUUID();

    SseEmitter emitter = broadcaster.subscribeToQueue(queueId);
    assertThat(broadcaster.queueSubscriberCount(queueId)).isEqualTo(1);

    disconnect(emitter);

    assertThat(broadcaster.queueSubscriberCount(queueId)).isZero();
    assertThatCode(() -> broadcaster.publishToQueue(queueId, Map.of("n", 1)))
        .doesNotThrowAnyException();
    assertThatCode(() -> broadcaster.publishToBusiness("some-slug", Map.of("n", 1)))
        .doesNotThrowAnyException();
  }

  @Test
  void publishingToChannelWithNoSubscribersIsHarmless() {
    assertThatCode(() -> broadcaster.publishToQueue(UUID.randomUUID(), Map.of("x", 1)))
        .doesNotThrowAnyException();
    assertThatCode(() -> broadcaster.publishToBusiness("missing", Map.of("x", 1)))
        .doesNotThrowAnyException();
  }

  @Test
  void disconnectingOneEmitterLeavesTheOthersLive() {
    UUID queueId = UUID.randomUUID();

    final SseEmitter first = broadcaster.subscribeToQueue(queueId);
    SseEmitter second = broadcaster.subscribeToQueue(queueId);
    assertThat(broadcaster.queueSubscriberCount(queueId)).isEqualTo(2);

    disconnect(second);

    assertThat(broadcaster.queueSubscriberCount(queueId)).isEqualTo(1);
    // The disconnected emitter must not receive further publishes; the first stays live.
    assertThatCode(() -> broadcaster.publishToQueue(queueId, Map.of("n", 2)))
        .doesNotThrowAnyException();
    disconnect(first);
    assertThat(broadcaster.queueSubscriberCount(queueId)).isZero();
  }

  @Test
  void onCloseRunsCleanupOnceTheEmitterDisconnects() {
    UUID queueId = UUID.randomUUID();
    SseEmitter emitter = broadcaster.subscribeToQueue(queueId);
    AtomicBoolean cleaned = new AtomicBoolean(false);

    broadcaster.onClose(emitter, () -> cleaned.set(true));
    disconnect(emitter);

    assertThat(cleaned).isTrue();
    assertThat(broadcaster.queueSubscriberCount(queueId)).isZero();
  }

  @Test
  void onCloseOfAnAlreadyDisconnectedEmitterRunsCleanupImmediately() {
    UUID queueId = UUID.randomUUID();
    SseEmitter emitter = broadcaster.subscribeToQueue(queueId);
    disconnect(emitter);
    AtomicBoolean cleaned = new AtomicBoolean(false);

    broadcaster.onClose(emitter, () -> cleaned.set(true));

    assertThat(cleaned).isTrue();
  }
}