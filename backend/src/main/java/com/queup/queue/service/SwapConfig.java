package com.queup.queue.service;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Registers the swap tunables and the {@code REQUIRES_NEW} transaction template used to finalize
 * expired swap requests outside the caller's transaction. Lazy expiry must commit even when the
 * surrounding request transaction rolls back (e.g. a 409 AFTER the deadline), and must not hold the
 * outer transaction's row locks while writing, so it runs in its own transaction.
 */
@Configuration
@EnableConfigurationProperties(SwapProperties.class)
public class SwapConfig {

  /** Creates the REQUIRES_NEW template used exclusively for lazy swap expiry. */
  @Bean
  public TransactionTemplate requiresNewTransactionTemplate(
      PlatformTransactionManager transactionManager) {
    TransactionTemplate template = new TransactionTemplate(transactionManager);
    template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    return template;
  }
}