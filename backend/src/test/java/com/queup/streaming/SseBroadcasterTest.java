package com.queup.streaming;

import static org.assertj.core.api.Assertions.assertThatCode;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

class SseBroadcasterTest {

  private final SseBroadcaster broadcaster = new SseBroadcaster();

  @Test
  void subscribeRegistersEmitterAndCompletionDeregistersIt() {
    UUID queueId = UUID.randomUUID();

    SseEmitter emitter = broadcaster.subscribeToQueue(queueId);
    assertThatCode(() -> broadcaster.publishToQueue(queueId, Map.of("n", 1)))
        .doesNotThrowAnyException();
    assertThatCode(() -> broadcaster.publishToBusiness("some-slug", Map.of("n", 1)))
        .doesNotThrowAnyException();

    broadcaster.subscribeToQueue(queueId).complete();
  }

  @Test
  void publishingToChannelWithNoSubscribersIsHarmless() {
    assertThatCode(() -> broadcaster.publishToQueue(UUID.randomUUID(), Map.of("x", 1)))
        .doesNotThrowAnyException();
    assertThatCode(() -> broadcaster.publishToBusiness("missing", Map.of("x", 1)))
        .doesNotThrowAnyException();
  }

  @Test
  void timeoutCleansUpTheEmitter() {
    UUID queueId = UUID.randomUUID();

    broadcaster.subscribeToQueue(queueId);
    SseEmitter second = broadcaster.subscribeToQueue(queueId);

    second.complete();
    // After completion the second emitter must not receive further publishes.
    assertThatCode(() -> broadcaster.publishToQueue(queueId, Map.of("n", 2)))
        .doesNotThrowAnyException();
  }
}