package com.queup.queue.stream;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * Enables the scheduler used for SSE heartbeats.
 *
 * <p>Kept off the application class so slice tests can start without a scheduler, per the project
 * test conventions.
 */
@Configuration
@EnableScheduling
public class QueueStreamConfig {}
