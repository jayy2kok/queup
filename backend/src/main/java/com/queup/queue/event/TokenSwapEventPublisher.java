package com.queup.queue.event;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;

/**
 * Publishes {@link TokenSwapEvent}s on the Spring application event bus so the streaming module can
 * route them to the affected customers' SSE sessions.
 */
@Service
public class TokenSwapEventPublisher {

  private final ApplicationEventPublisher publisher;

  /** Creates the publisher backed by the Spring application event bus. */
  public TokenSwapEventPublisher(ApplicationEventPublisher publisher) {
    this.publisher = publisher;
  }

  /** Publishes an event; the publisher call is synchronous within the current transaction. */
  public void publish(TokenSwapEvent event) {
    publisher.publishEvent(event);
  }
}