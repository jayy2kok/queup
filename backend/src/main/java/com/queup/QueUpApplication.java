package com.queup;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/** Application entry point for the QueUp queue management API. */
@SpringBootApplication
public class QueUpApplication {

  /**
   * Boots the Spring application context.
   *
   * @param args command-line arguments passed to the application
   */
  public static void main(String[] args) {
    SpringApplication.run(QueUpApplication.class, args);
  }
}
