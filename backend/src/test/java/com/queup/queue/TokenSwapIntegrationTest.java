package com.queup.queue;

import static org.assertj.core.api.Assertions.assertThat;

import com.queup.api.model.CreateSwapRequest;
import com.queup.api.model.JoinQueueRequest;
import com.queup.api.model.SwapAcceptResponse;
import com.queup.api.model.SwapRequest;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.common.error.ApiException;
import com.queup.config.security.JwtService;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.QueueToken;
import com.queup.queue.entity.TokenStatus;
import com.queup.queue.entity.TokenSwapRequest;
import com.queup.queue.entity.TokenSwapStatus;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.repository.QueueTokenRepository;
import com.queup.queue.repository.TokenSwapRequestRepository;
import com.queup.queue.service.QueueService;
import com.queup.queue.service.TokenService;
import com.queup.queue.service.TokenSwapService;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * End-to-end position swap against PostgreSQL 17.
 *
 * <p>Covers the atomic 3-step sentinel exchange (both {@code seq_number} and {@code token_code}
 * swap without tripping {@code uq_queue_token_seq}), sibling-offer finalization on accept, swap
 * cancellation when a party leaves the WAITING pool, the lazy expiry that commits EXPIRED from
 * outside a failing transaction, the one-swap-per-lifetime rule, and per-phone SSE replay and
 * filtering for the {@code token.swap} event.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers(disabledWithoutDocker = true)
class TokenSwapIntegrationTest {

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
  @Autowired private TokenSwapService tokenSwapService;
  @Autowired private BusinessRepository businessRepository;
  @Autowired private QueueRepository queueRepository;
  @Autowired private QueueTokenRepository tokenRepository;
  @Autowired private TokenSwapRequestRepository swapRequestRepository;
  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private JwtService jwtService;
  @LocalServerPort private int port;

  private UUID businessId;
  private UUID queueId;

  @BeforeEach
  void setUp() {
    jdbcTemplate.execute(
        "truncate table token_swap_request, notification_log, appointment, queue_token, queue, "
            + "business cascade");

    Business business = new Business();
    business.setOwnerPhone("+6017" + String.format("%07d", System.nanoTime() % 10_000_000));
    business.setOwnerEmail("owner-" + UUID.randomUUID() + "@test.example");
    business.setName("Swap Cafe");
    business.setCategory("cafe");
    business.setSlug("swap-cafe-" + UUID.randomUUID());
    business.setAddress("1 Swap Street");
    businessId = businessRepository.saveAndFlush(business).getId();

    Queue queue = new Queue();
    queue.setBusiness(business);
    queue.setName("Main");
    queue.setPrefix("A");
    queue.setCurrentServiceDate(LocalDate.now(ZoneOffset.UTC));
    queue.setLastSeqNumber(0);
    queue.setAvgServiceSec(120);
    // Zero keeps every joiner outside the TURN_APPROACHING alert window, so swap eligibility is
    // driven purely by the swap rules under test (the alert rule itself is unit-tested).
    queue.setNotifyAheadCount(0);
    queue.setOpen(true);
    queue.setAppointmentCapacity(1);
    queueId = queueRepository.saveAndFlush(queue).getId();
  }

  @Test
  void acceptSwapAtomicallyExchangesSeqAndCodeAndFinalizesSiblings() {
    UUID a = join("+60111111111");
    UUID b = join("+60112222222");
    UUID c = join("+60113333333");
    UUID d = join("+60114444444");

    SwapRequest offerA = tokenSwapService.requestSwap(a, "+60111111111", new CreateSwapRequest(c));
    SwapRequest offerB =
        tokenSwapService.requestSwap(b, "+60112222222", new CreateSwapRequest(c));
    SwapRequest offerCtoD =
        tokenSwapService.requestSwap(c, "+60113333333", new CreateSwapRequest(d));

    SwapAcceptResponse response = tokenSwapService.acceptSwap(c, "+60113333333", offerA.getId());

    assertThat(response.getMyNewTokenCode()).isEqualTo("A-001");
    assertThat(response.getNewPosition()).isEqualTo(1);
    assertThat(response.getPeerNewPosition()).isEqualTo(3);

    QueueToken movedA = entity(a);
    QueueToken movedC = entity(c);
    assertThat(movedA.getSeqNumber()).isEqualTo(3);
    assertThat(movedA.getTokenCode()).isEqualTo("A-003");
    assertThat(movedA.getStatus()).isEqualTo(TokenStatus.WAITING);
    assertThat(movedC.getSeqNumber()).isEqualTo(1);
    assertThat(movedC.getTokenCode()).isEqualTo("A-001");
    assertThat(movedC.getStatus()).isEqualTo(TokenStatus.WAITING);
    QueueToken untouchedB = entity(b);
    QueueToken untouchedD = entity(d);
    assertThat(untouchedB.getSeqNumber()).isEqualTo(2);
    assertThat(untouchedB.getTokenCode()).isEqualTo("A-002");
    assertThat(untouchedD.getSeqNumber()).isEqualTo(4);
    assertThat(untouchedD.getTokenCode()).isEqualTo("A-004");

    assertThat(statusOf(offerA.getId())).isEqualTo(TokenSwapStatus.ACCEPTED);
    assertThat(statusOf(offerB.getId())).isEqualTo(TokenSwapStatus.DECLINED);
    assertThat(statusOf(offerCtoD.getId())).isEqualTo(TokenSwapStatus.CANCELLED);
    assertThat(countAcceptedRows()).isEqualTo(1);
  }

  @Test
  void swappedPartyIsRejectedFromFutureSwaps() {
    UUID a = join("+60121111111");
    UUID b = join("+60122222222");
    SwapRequest offer =
        tokenSwapService.requestSwap(a, "+60121111111", new CreateSwapRequest(b));
    tokenSwapService.acceptSwap(b, "+60122222222", offer.getId());

    assertSwapError(
        () -> tokenSwapService.getSwapOptions(a, "+60121111111"),
        HttpStatus.CONFLICT,
        "SWAP_LIMIT_REACHED");
    UUID c = join("+60123333333");
    assertSwapError(
        () -> tokenSwapService.requestSwap(b, "+60122222222", new CreateSwapRequest(c)),
        HttpStatus.CONFLICT,
        "SWAP_LIMIT_REACHED");
  }

  @Test
  void leaveQueueCancelsEveryPendingSwapTouchingTheToken() {
    UUID a = join("+60132222222");
    UUID b = join("+60133333333");
    UUID d = join("+60135555555");
    SwapRequest outgoing =
        tokenSwapService.requestSwap(b, "+60133333333", new CreateSwapRequest(d));
    SwapRequest incoming =
        tokenSwapService.requestSwap(a, "+60132222222", new CreateSwapRequest(b));

    tokenService.leaveQueue(b, "+60133333333");

    assertThat(statusOf(outgoing.getId())).isEqualTo(TokenSwapStatus.CANCELLED);
    assertThat(statusOf(incoming.getId())).isEqualTo(TokenSwapStatus.CANCELLED);
    assertThat(decidedAt(outgoing.getId())).isNotNull();
  }

  @Test
  void callNextCancelsPendingSwapForTheCalledToken() {
    UUID a = join("+60142222222");
    UUID b = join("+60143333333");
    SwapRequest offer = tokenSwapService.requestSwap(a, "+60142222222", new CreateSwapRequest(b));

    queueService.callNext(queueId, businessId);

    assertThat(statusOf(offer.getId())).isEqualTo(TokenSwapStatus.CANCELLED);
  }

  @Test
  void expiredRequestCommitsOutsideTheFailingOuterTransaction() {
    UUID a = join("+60152222222");
    UUID b = join("+60153333333");
    SwapRequest offer = tokenSwapService.requestSwap(a, "+60152222222", new CreateSwapRequest(b));
    jdbcTemplate.update(
        "update token_swap_request set expires_at = now() - interval '1 minute' where id = ?",
        offer.getId());

    assertSwapError(
        () -> tokenSwapService.acceptSwap(b, "+60153333333", offer.getId()),
        HttpStatus.CONFLICT,
        "SWAP_REQUEST_EXPIRED");
    // The REQUIRES_NEW lazy expiry committed EXPIRED even though acceptSwap threw.
    assertThat(statusOf(offer.getId())).isEqualTo(TokenSwapStatus.EXPIRED);
    assertThat(
            tokenSwapService
                .getSwapRequest(a, "+60152222222")
                .isEmpty())
        .isTrue();
  }

  @Test
  void streamReplaysSwapStateForTargetAndSkipsUnrelatedPhones() throws Exception {
    UUID a = join("+60162222222");
    UUID b = join("+60163333333");
    UUID c = join("+60164444444");
    tokenSwapService.requestSwap(a, "+60162222222", new CreateSwapRequest(b));

    List<String> unrelated = readStream(queueId, "+60164444444", null, 1500);
    assertThat(unrelated).doesNotContain("event:token.swap");

    List<String> target = readStream(queueId, "+60163333333", "event:token.swap", 10_000);
    assertThat(target).contains("event:token.swap");
    assertThat(String.join("\n", target))
        .contains("\"role\":\"TARGET\"", "\"status\":\"REQUESTING\"", "\"tokenCode\":\"A-002\"");
  }

  private UUID join(String phone) {
    return queueService.joinQueue(queueId, phone, "Tester " + phone, new JoinQueueRequest())
        .getId();
  }

  private QueueToken entity(UUID tokenId) {
    return tokenRepository.findById(tokenId).orElseThrow();
  }

  private TokenSwapStatus statusOf(UUID requestId) {
    return swapRequestRepository.findById(requestId).orElseThrow().getStatus();
  }

  private java.sql.Timestamp decidedAt(UUID requestId) {
    return jdbcTemplate.queryForObject(
        "select decided_at from token_swap_request where id = ?",
        java.sql.Timestamp.class,
        requestId);
  }

  private long countAcceptedRows() {
    return swapRequestRepository
        .findAll()
        .stream()
        .map(TokenSwapRequest::getStatus)
        .filter(status -> status == TokenSwapStatus.ACCEPTED)
        .count();
  }

  private static void assertSwapError(Runnable call, HttpStatus status, String code) {
    try {
      call.run();
      throw new AssertionError("Expected " + code + " but the call succeeded.");
    } catch (ApiException e) {
      assertThat(e.getStatus()).isEqualTo(status);
      assertThat(e.getCode()).isEqualTo(code);
    }
  }

  private List<String> readStream(
      UUID queueId, String phone, String marker, long windowMillis) throws Exception {
    HttpResponse<java.io.InputStream> response = openStream(queueId, phone);
    List<String> lines = Collections.synchronizedList(new ArrayList<>());
    CompletableFuture<Void> read =
        CompletableFuture.runAsync(
            () -> {
              long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(windowMillis);
              boolean afterMarker = false;
              try (BufferedReader reader =
                  new BufferedReader(
                      new InputStreamReader(response.body(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null && System.nanoTime() < deadline) {
                  lines.add(line);
                  if (afterMarker) {
                    break;
                  }
                  afterMarker = marker != null && lines.contains(marker);
                }
              } catch (IOException ignored) {
                // The stream is closed once the deadline or the expected event is reached.
              }
            });
    read.get(15, TimeUnit.SECONDS);
    response.body().close();
    return lines;
  }

  private HttpResponse<java.io.InputStream> openStream(UUID queueId, String phone)
      throws Exception {
    String jwt = jwtService.issueCustomerToken(UUID.randomUUID(), phone, "Tester");
    HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    HttpRequest request =
        HttpRequest.newBuilder()
            .uri(URI.create("http://localhost:" + port + "/api/v1/queues/" + queueId + "/stream"))
            .header("Authorization", "Bearer " + jwt)
            .header("Accept", "text/event-stream")
            .GET()
            .build();
    return client.send(request, HttpResponse.BodyHandlers.ofInputStream());
  }
}