package com.queup.notification;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** Registers {@link WebPushProperties} for the notification module. */
@Configuration
@EnableConfigurationProperties(WebPushProperties.class)
public class WebPushConfig {
}
