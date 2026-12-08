package com.queup.db;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Verifies the Flyway V1 migration against a real PostgreSQL 17 instance: it applies cleanly,
 * creates every table, enforces the daily-sequence uniqueness, and enforces the partial
 * one-active-token-per-phone-per-queue index.
 */
@Testcontainers(disabledWithoutDocker = true)
class SchemaMigrationTest {

  @Container
  static final PostgreSQLContainer<?> POSTGRES =
      new PostgreSQLContainer<>("postgres:17-alpine");

  @Test
  void migrationAppliesAndCreatesSchemaGuarantees() throws Exception {
    Flyway flyway =
        Flyway.configure()
            .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
            .locations("classpath:db/migration")
            .load();
    flyway.migrate();

    try (Connection connection = POSTGRES.createConnection("");
        Statement statement = connection.createStatement()) {
      assertTablesExist(statement);
      assertPartialUniqueIndexEnforced(connection);
      assertDailySequenceUniqueEnforced(connection);
    }
  }

  private static void assertTablesExist(Statement statement) throws SQLException {
    String[] expectedTables = {
      "business", "queue", "queue_token", "customer_profile",
      "appointment", "otp_verification", "notification_log"
    };
    java.util.Set<String> present = new java.util.HashSet<>();
    try (ResultSet rs = statement.executeQuery(
        "select tablename from pg_tables where schemaname = 'public'")) {
      while (rs.next()) {
        present.add(rs.getString(1));
      }
    }
    assertThat(present).contains(expectedTables);
  }

  private static void assertPartialUniqueIndexEnforced(Connection connection)
      throws SQLException {
    UUID businessId = insertBusiness(connection);
    UUID queueId = insertQueue(connection, businessId);

    insertToken(connection, queueId, 1, "+601234567890", "WAITING");

    // A second active token for the same phone+queue must violate the partial unique index.
    assertThatThrownBy(() -> insertToken(connection, queueId, 2, "+601234567890", "CALLED"))
        .isInstanceOf(SQLException.class)
        .hasMessageContaining("uq_active_token_per_phone_queue");

    // A SKIPPED token may coexist with the WAITING one (re-join flow).
    insertToken(connection, queueId, 3, "+609999999999", "SKIPPED");
  }

  private static void assertDailySequenceUniqueEnforced(Connection connection)
      throws SQLException {
    UUID businessId = insertBusiness(connection);
    UUID queueId = insertQueue(connection, businessId);

    insertToken(connection, queueId, 1, "+601111111111", "WAITING");

    assertThatThrownBy(() -> insertToken(connection, queueId, 1, "+602222222222", "WAITING"))
        .isInstanceOf(SQLException.class)
        .hasMessageContaining("uq_queue_token_seq");
  }

  private static UUID insertBusiness(Connection connection) throws SQLException {
    try (PreparedStatement ps = connection.prepareStatement(
        "insert into business (owner_phone, owner_email, name, category, slug, address) "
            + "values (?, ?, ?, ?, ?, ?) returning id")) {
      ps.setString(1, "+6012" + String.format("%07d", System.nanoTime() % 10_000_000));
      ps.setString(2, "owner-" + System.nanoTime() + "@test.example");
      ps.setString(3, "Test Cafe");
      ps.setString(4, "cafe");
      ps.setString(5, "test-cafe-" + System.nanoTime());
      ps.setString(6, "1 Test St");
      try (ResultSet rs = ps.executeQuery()) {
        rs.next();
        return rs.getObject(1, UUID.class);
      }
    }
  }

  private static UUID insertQueue(Connection connection, UUID businessId) throws SQLException {
    try (PreparedStatement ps = connection.prepareStatement(
        "insert into queue (business_id, name, prefix, current_service_date) "
            + "values (?, 'Main', 'A', current_date) returning id")) {
      ps.setObject(1, businessId);
      try (ResultSet rs = ps.executeQuery()) {
        rs.next();
        return rs.getObject(1, UUID.class);
      }
    }
  }

  private static void insertToken(
      Connection connection, UUID queueId, int seqNumber, String phone, String status)
      throws SQLException {
    try (PreparedStatement ps = connection.prepareStatement(
        "insert into queue_token (queue_id, service_date, seq_number, token_code, "
            + "customer_phone, customer_name, source, status, created_at) "
            + "values (?, current_date, ?, ?, ?, ?, 'ONLINE', ?, now())")) {
      ps.setObject(1, queueId);
      ps.setInt(2, seqNumber);
      ps.setString(3, "A-" + String.format("%03d", seqNumber));
      ps.setString(4, phone);
      ps.setString(5, "Test Customer");
      ps.setString(6, status);
      ps.executeUpdate();
    }
  }
}