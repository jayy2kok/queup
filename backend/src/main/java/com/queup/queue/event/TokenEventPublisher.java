package com.queup.queue.event;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;

/**
 * Publishes {@link TokenLifecycleEvent}s on the Spring application event bus so the
 * notification and streaming modules can react without the queue module knowing them.
 */
@Service
public class TokenEventPublisher {

  private final ApplicationEventPublisher publisher;

  public TokenEventPublisher(ApplicationEventPublisher publisher) {
    this.publisher = publisher;
  }

  /** Publishes an event; the publisher call is synchronous within the current transaction. */
  public void publish(TokenLifecycleEvent event) {
    publisher.publishEvent(event);
  }
}