package com.queup.queue;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.queup.api.model.JoinQueueRequest;
import com.queup.api.model.QueueToken;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.common.error.ActiveTokenExistsException;
import com.queup.common.error.InvalidTransitionException;
import com.queup.common.error.QueueEmptyException;
import com.queup.config.security.JwtService;
import com.queup.queue.entity.Queue;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.service.QueueService;
import com.queup.queue.service.TokenService;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.ObjectMapper;

/**
 * End-to-end queue lifecycle against PostgreSQL 17.
 *
 * <p>Covers the concurrency-critical atomic numbering (N parallel joins mint N distinct codes),
 * the full WAITING → CALLED → SERVING → SERVED path, skip/recall, re-join after a skip, the
 * one-active-token rule, rejection of illegal transitions with the real database constraints in
 * place, and the authenticated SSE stream's replay of the snapshot and the caller's token status.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers(disabledWithoutDocker = true)
class QueueLifecycleIntegrationTest {

  @Container
  static final PostgreSQLContainer<?> POSTGRES =
      new PostgreSQLContainer<>("postgres:17-alpine");

  @DynamicPropertySource
  static void datasourceProperties(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
    registry.add("spring.datasource.username", POSTGRES::getUsername);
    registry.add("spring.datasource.password", POSTGRES::getPassword);
  }

  @Autowired private QueueService queueService;
  @Autowired private TokenService tokenService;
  @Autowired private BusinessRepository businessRepository;
  @Autowired private QueueRepository queueRepository;
  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private JwtService jwtService;
  @Autowired private ObjectMapper objectMapper;
  @LocalServerPort private int port;

  private UUID businessId;
  private UUID queueId;

  @BeforeEach
  void setUp() {
    jdbcTemplate.execute(
        "truncate table token_swap_request, notification_log, appointment, queue_token, queue, "
            + "business cascade");

    Business business = new Business();
    business.setOwnerPhone("+6012" + String.format("%07d", System.nanoTime() % 10_000_000));
    business.setOwnerEmail("owner-" + UUID.randomUUID() + "@test.example");
    business.setName("Test Cafe");
    business.setCategory("cafe");
    business.setSlug("test-cafe-" + UUID.randomUUID());
    business.setAddress("1 Test Street");
    businessId = businessRepository.saveAndFlush(business).getId();

    Queue queue = new Queue();
    queue.setBusiness(business);
    queue.setName("Main");
    queue.setPrefix("A");
    queue.setCurrentServiceDate(LocalDate.now(ZoneOffset.UTC));
    queue.setLastSeqNumber(0);
    queue.setAvgServiceSec(120);
    queue.setNotifyAheadCount(2);
    queue.setOpen(true);
    queue.setAppointmentCapacity(1);
    queueId = queueRepository.saveAndFlush(queue).getId();
  }

  @Test
  void concurrentJoinsMintDistinctSequentialCodesUnderTheRowLock() throws Exception {
    int joiners = 8;
    List<QueueToken> tokens = joinConcurrently(joiners);

    Set<String> codes = tokens.stream().map(QueueToken::getTokenCode).collect(Collectors.toSet());
    Set<Integer> sequenceNumbers =
        tokens.stream().map(QueueToken::getSeqNumber).collect(Collectors.toSet());
    assertThat(codes).hasSize(joiners);
    assertThat(sequenceNumbers)
        .containsExactlyInAnyOrder(1, 2, 3, 4, 5, 6, 7, 8);
    assertThat(tokens).allSatisfy(token -> {
      assertThat(token.getStatus().getValue()).isEqualTo("WAITING");
      assertThat(token.getSource().getValue()).isEqualTo("ONLINE");
    });
  }

  @Test
  void fullLifecycleMovesWaitingThroughCalledServingServed() {
    QueueToken waiting = join("+60111111111", "Rina");

    QueueToken called = queueService.callNext(queueId, businessId);
    assertThat(called.getId()).isEqualTo(waiting.getId());
    assertThat(called.getStatus().getValue()).isEqualTo("CALLED");
    assertThat(called.getCalledAt()).isNotNull();

    QueueToken serving = tokenService.serveToken(waiting.getId(), businessId);
    assertThat(serving.getStatus().getValue()).isEqualTo("SERVING");
    assertThat(serving.getServingAt()).isNotNull();

    QueueToken served = tokenService.completeToken(waiting.getId(), businessId);
    assertThat(served.getStatus().getValue()).isEqualTo("SERVED");
    assertThat(served.getServedAt()).isNotNull();
  }

  @Test
  void skippedTokenCanBeRecalledBackToCalled() {
    QueueToken waiting = join("+60122222222", "Rina");
    queueService.callNext(queueId, businessId);

    QueueToken skipped = tokenService.skipToken(waiting.getId(), businessId);
    assertThat(skipped.getStatus().getValue()).isEqualTo("SKIPPED");
    assertThat(skipped.getSkippedAt()).isNotNull();

    QueueToken recalled = tokenService.recallToken(waiting.getId(), businessId);
    assertThat(recalled.getStatus().getValue()).isEqualTo("CALLED");
  }

  @Test
  void rejoinAfterSkipKeepsOldTokenSkippedAndIssuesFreshWaitingToken() {
    QueueToken first = join("+60133333333", "Rina");
    queueService.callNext(queueId, businessId);
    tokenService.skipToken(first.getId(), businessId);

    QueueToken rejoined = tokenService.rejoinQueue(first.getId(), "+60133333333", "Rina");

    assertThat(rejoined.getId()).isNotEqualTo(first.getId());
    assertThat(rejoined.getStatus().getValue()).isEqualTo("WAITING");
    assertThat(rejoined.getSeqNumber()).isEqualTo(2);
    assertThat(rejoined.getTokenCode()).isEqualTo("A-002");

    QueueToken old = tokenService.getToken(first.getId(), "+60133333333", null);
    assertThat(old.getStatus().getValue()).isEqualTo("SKIPPED");
  }

  @Test
  void secondJoinIsRejectedWhileFirstIsActive() {
    join("+60144444444", "Rina");

    assertThatThrownBy(
            () ->
                queueService.joinQueue(
                    queueId, "+60144444444", "Rina", new JoinQueueRequest()))
        .isInstanceOf(ActiveTokenExistsException.class);
  }

  @Test
  void joiningAgainSucceedsOnceTheActiveTokenIsSkipped() {
    QueueToken first = join("+60155555555", "Rina");
    queueService.callNext(queueId, businessId);
    tokenService.skipToken(first.getId(), businessId);

    QueueToken second =
        queueService.joinQueue(queueId, "+60155555555", "Rina", new JoinQueueRequest());

    assertThat(second.getId()).isNotEqualTo(first.getId());
    assertThat(second.getStatus().getValue()).isEqualTo("WAITING");
  }

  @Test
  void illegalTransitionIsRejectedAndLeavesTheTokenUnchanged() {
    QueueToken waiting = join("+60166666666", "Rina");

    assertThatThrownBy(() -> tokenService.completeToken(waiting.getId(), businessId))
        .isInstanceOf(InvalidTransitionException.class);

    QueueToken unchanged = tokenService.getToken(waiting.getId(), "+60166666666", null);
    assertThat(unchanged.getStatus().getValue()).isEqualTo("WAITING");
  }

  @Test
  void callingNextOnAnEmptyQueueIsRejected() {
    assertThatThrownBy(() -> queueService.callNext(queueId, businessId))
        .isInstanceOf(QueueEmptyException.class);
  }

  @Test
  void streamEmitsTheCurrentSnapshotAndTheCallersTokenStatus() throws Exception {
    String phone = "+60188888888";
    join(phone, "Rina");
    String jwt = jwtService.issueCustomerToken(UUID.randomUUID(), phone, "Rina");

    HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    HttpRequest request =
        HttpRequest.newBuilder()
            .uri(
                URI.create(
                    "http://localhost:" + port + "/api/v1/queues/" + queueId + "/stream"))
            .header("Authorization", "Bearer " + jwt)
            .header("Accept", "text/event-stream")
            .GET()
            .build();

    HttpResponse<java.io.InputStream> response =
        client.send(request, HttpResponse.BodyHandlers.ofInputStream());
    assertThat(response.statusCode()).isEqualTo(200);
    assertThat(response.headers().firstValue("content-type").orElse(""))
        .contains("text/event-stream");

    List<String> lines = java.util.Collections.synchronizedList(new ArrayList<>());
    CompletableFuture<Void> read =
        CompletableFuture.runAsync(
            () -> {
              try (BufferedReader reader =
                  new BufferedReader(
                      new InputStreamReader(response.body(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                  lines.add(line);
                  if (lines.contains("event:queue.snapshot")
                      && lines.contains("event:token.status")) {
                    return;
                  }
                }
              } catch (java.io.IOException ignored) {
                // The stream is closed once the expected events have been observed.
              }
            });
    read.get(10, TimeUnit.SECONDS);

    assertThat(lines).contains("event:queue.snapshot", "event:token.status");
  }

  @Test
  void getMyTokensReturnsActiveTokensAcrossTwoBusinesses() throws Exception {
    String phone = "+60102020202";
    join(phone, "Rina");
    QueueToken called = queueService.callNext(queueId, businessId);
    assertThat(called.getStatus().getValue()).isEqualTo("CALLED");

    SecondQueue second = createSecondQueue();
    QueueToken secondToken = joinAt(second.queueId(), phone, "Rina");
    assertThat(secondToken.getTokenCode()).isEqualTo("B-001");

    // Force a deterministic newest-first order; the default now() timestamps can tie.
    jdbcTemplate.update(
        "update queue_token set created_at = ? where id = ?",
        OffsetDateTime.now().minusHours(1), called.getId());
    jdbcTemplate.update(
        "update queue_token set created_at = ? where id = ?",
        OffsetDateTime.now(), secondToken.getId());

    String jwt = jwtService.issueCustomerToken(UUID.randomUUID(), phone, "Rina");
    HttpResponse<String> response = getTokensMe(jwt);

    assertThat(response.statusCode()).isEqualTo(200);
    QueueToken[] tokens = objectMapper.readValue(response.body(), QueueToken[].class);
    assertThat(tokens).hasSize(2);
    assertThat(tokens[0].getTokenCode()).isEqualTo("B-001");
    assertThat(tokens[0].getStatus().getValue()).isEqualTo("WAITING");
    assertThat(tokens[0].getQueueName()).isEqualTo("Priority");
    assertThat(tokens[0].getBusinessSlug()).isEqualTo(second.businessSlug());
    assertThat(tokens[0].getPeopleAhead()).isZero();
    assertThat(tokens[1].getTokenCode()).isEqualTo("A-001");
    assertThat(tokens[1].getStatus().getValue()).isEqualTo("CALLED");
    assertThat(tokens[1].getQueueName()).isEqualTo("Main");
    assertThat(tokens[1].getPeopleAhead()).isZero();
  }

  @Test
  void getMyTokensReturnsEmptyArrayWhenTheCustomerHasNoActiveTokens() throws Exception {
    String jwt = jwtService.issueCustomerToken(UUID.randomUUID(), "+60104040404", "Rina");

    HttpResponse<String> response = getTokensMe(jwt);

    assertThat(response.statusCode()).isEqualTo(200);
    assertThat(response.body().trim()).isEqualTo("[]");
  }

  @Test
  void getMyTokensRejectsAnonymousAndBusinessCallers() throws Exception {
    HttpResponse<String> anonymous = getTokensMe(null);
    assertThat(anonymous.statusCode()).isEqualTo(401);

    String businessJwt =
        jwtService.issueBusinessToken(businessId, "+60120000000", "owner@cafe.example");
    HttpResponse<String> business = getTokensMe(businessJwt);
    // A business owner token is authenticated but not a customer, so CustomerGuard answers 403.
    assertThat(business.statusCode()).isEqualTo(403);
  }

  @Test
  void getMyTokensExcludesTerminalAndPriorDayTokens() throws Exception {
    String phone = "+60103030303";
    // Today's terminal token: WAITING -> CALLED -> SERVING -> SERVED.
    QueueToken waiting = join(phone, "Rina");
    queueService.callNext(queueId, businessId);
    QueueToken serving = tokenService.serveToken(waiting.getId(), businessId);
    tokenService.completeToken(serving.getId(), businessId);
    // A prior-day WAITING token for the same phone that must stay invisible.
    jdbcTemplate.update(
        "insert into queue_token "
            + "(id, queue_id, service_date, seq_number, token_code, customer_phone, "
            + "customer_name, source, status, created_at) "
            + "values (?, ?, ?, ?, ?, ?, ?, 'ONLINE', 'WAITING', now())",
        UUID.randomUUID(),
        queueId,
        LocalDate.now(ZoneOffset.UTC).minusDays(1),
        98,
        "A-098",
        phone,
        "Rina");

    SecondQueue second = createSecondQueue();
    joinAt(second.queueId(), phone, "Rina");

    String jwt = jwtService.issueCustomerToken(UUID.randomUUID(), phone, "Rina");
    HttpResponse<String> response = getTokensMe(jwt);

    assertThat(response.statusCode()).isEqualTo(200);
    QueueToken[] tokens = objectMapper.readValue(response.body(), QueueToken[].class);
    assertThat(tokens).hasSize(1);
    assertThat(tokens[0].getTokenCode()).isEqualTo("B-001");
    assertThat(tokens[0].getStatus().getValue()).isEqualTo("WAITING");
    assertThat(response.body()).doesNotContain("A-001", "A-098");
  }

  private QueueToken join(String phone, String name) {
    return queueService.joinQueue(queueId, phone, name, new JoinQueueRequest());
  }

  private QueueToken joinAt(UUID targetQueueId, String phone, String name) {
    return queueService.joinQueue(targetQueueId, phone, name, new JoinQueueRequest());
  }

  private HttpResponse<String> getTokensMe(String jwt) throws Exception {
    HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    HttpRequest.Builder builder =
        HttpRequest.newBuilder()
            .uri(URI.create("http://localhost:" + port + "/api/v1/tokens/me"))
            .header("Accept", "application/json")
            .GET();
    if (jwt != null) {
      builder.header("Authorization", "Bearer " + jwt);
    }
    return client.send(builder.build(), HttpResponse.BodyHandlers.ofString());
  }

  private SecondQueue createSecondQueue() {
    Business business = new Business();
    business.setOwnerPhone("+6013" + String.format("%07d", System.nanoTime() % 10_000_000));
    business.setOwnerEmail("owner2-" + UUID.randomUUID() + "@test.example");
    business.setName("Second Shop");
    business.setCategory("cafe");
    business.setSlug("second-shop-" + UUID.randomUUID());
    business.setAddress("2 Test Street");
    businessRepository.saveAndFlush(business);

    Queue queue = new Queue();
    queue.setBusiness(business);
    queue.setName("Priority");
    queue.setPrefix("B");
    queue.setCurrentServiceDate(LocalDate.now(ZoneOffset.UTC));
    queue.setLastSeqNumber(0);
    queue.setAvgServiceSec(90);
    queue.setNotifyAheadCount(2);
    queue.setOpen(true);
    queue.setAppointmentCapacity(1);
    return new SecondQueue(queueRepository.saveAndFlush(queue).getId(), business.getSlug());
  }

  private record SecondQueue(UUID queueId, String businessSlug) {}

  private List<QueueToken> joinConcurrently(int joiners) throws Exception {
    ExecutorService pool = Executors.newFixedThreadPool(joiners);
    CountDownLatch ready = new CountDownLatch(joiners);
    CountDownLatch start = new CountDownLatch(1);
    List<Future<QueueToken>> futures = new ArrayList<>();
    try {
      for (int i = 0; i < joiners; i++) {
        String phone = String.format("+601000000%02d", i);
        futures.add(
            pool.submit(
                () -> {
                  ready.countDown();
                  start.await();
                  return join(phone, "Customer " + phone);
                }));
      }
      assertThat(ready.await(10, TimeUnit.SECONDS)).isTrue();
      start.countDown();

      List<QueueToken> tokens = new ArrayList<>();
      for (Future<QueueToken> future : futures) {
        tokens.add(future.get(30, TimeUnit.SECONDS));
      }
      return tokens;
    } finally {
      pool.shutdownNow();
    }
  }
}
