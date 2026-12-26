package com.queup.notification;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.queup.auth.entity.CustomerProfile;
import com.queup.auth.repository.CustomerProfileRepository;
import com.queup.business.entity.Business;
import com.queup.business.repository.BusinessRepository;
import com.queup.config.security.JwtService;
import com.queup.notification.entity.NotificationLog;
import com.queup.notification.repository.NotificationLogRepository;
import com.queup.notification.repository.PushSubscriptionRepository;
import com.queup.queue.entity.Queue;
import com.queup.queue.entity.QueueToken;
import com.queup.queue.entity.TokenSource;
import com.queup.queue.entity.TokenStatus;
import com.queup.queue.event.TokenLifecycleEvent;
import com.queup.queue.event.TokenSwapEvent;
import com.queup.queue.repository.QueueRepository;
import com.queup.queue.repository.QueueTokenRepository;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Verifies the {@code /push} OpenAPI contract, {@code push_subscription} persistence, {@code 410}
 * expired-endpoint pruning, and {@code web_push} deduplication against PostgreSQL 17.
 */
@Testcontainers(disabledWithoutDocker = true)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
class WebPushIntegrationTest {

  private static final String BASE_PATH = "/api/v1";
  private static final String TEST_PUBLIC_KEY =
      "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U";
  private static final String TEST_PRIVATE_KEY = "test-private-key-placeholder";

  @Container
  static final PostgreSQLContainer<?> POSTGRES =
      new PostgreSQLContainer<>("postgres:17-alpine");

  @DynamicPropertySource
  static void properties(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
    registry.add("spring.datasource.username", POSTGRES::getUsername);
    registry.add("spring.datasource.password", POSTGRES::getPassword);
    registry.add("queup.push.vapid.public-key", () -> TEST_PUBLIC_KEY);
    registry.add("queup.push.vapid.private-key", () -> TEST_PRIVATE_KEY);
  }

  @Autowired
  private WebApplicationContext context;

  @Autowired
  private JwtService jwtService;

  @Autowired
  private CustomerProfileRepository customerProfileRepository;

  @Autowired
  private PushSubscriptionRepository pushSubscriptionRepository;

  @Autowired
  private NotificationLogRepository notificationLogRepository;

  @Autowired
  private BusinessRepository businessRepository;

  @Autowired
  private QueueRepository queueRepository;

  @Autowired
  private QueueTokenRepository queueTokenRepository;

  @Autowired
  private WebPushAlertListener webPushAlertListener;

  @MockitoBean
  private WebPushTransport webPushTransport;

  private MockMvc mockMvc;

  @BeforeEach
  void setUp() {
    mockMvc =
        MockMvcBuilders.webAppContextSetup(context)
            .apply(SecurityMockMvcConfigurers.springSecurity())
            .build();
    pushSubscriptionRepository.deleteAll();
    notificationLogRepository.deleteAll();
  }

  @Test
  void vapidConfigIsPublicAndReturnsConfiguredKey() throws Exception {
    mockMvc.perform(get(BASE_PATH + "/push/vapid-public-key").contextPath(BASE_PATH))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.enabled").value(true))
        .andExpect(jsonPath("$.publicKey").value(TEST_PUBLIC_KEY));
  }

  @Test
  void subscriptionEndpointsEnforceCustomerAuthAndHttpsValidation() throws Exception {
    String endpoint = "https://push.example.test/sub/" + UUID.randomUUID();
    String body =
        """
        {
          "endpoint": "%s",
          "p256dh": "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFg",
          "auth": "auth-secret-123"
        }
        """
            .formatted(endpoint);

    mockMvc.perform(post(BASE_PATH + "/push/subscriptions").contextPath(BASE_PATH)
            .contentType(APPLICATION_JSON)
            .content(body))
        .andExpect(status().isUnauthorized());

    String businessJwt =
        jwtService.issueBusinessToken(UUID.randomUUID(), "+60120000001", "biz@test.example");
    mockMvc.perform(post(BASE_PATH + "/push/subscriptions").contextPath(BASE_PATH)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + businessJwt)
            .contentType(APPLICATION_JSON)
            .content(body))
        .andExpect(status().isForbidden());

    CustomerProfile customer = createCustomer("+919876500001");
    String customerJwt =
        jwtService.issueCustomerToken(customer.getId(), customer.getPhone(), "Asha");

    mockMvc.perform(post(BASE_PATH + "/push/subscriptions").contextPath(BASE_PATH)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + customerJwt)
            .contentType(APPLICATION_JSON)
            .content(
                """
                {"endpoint":"http://insecure.example/sub","p256dh":"key","auth":"auth"}
                """))
        .andExpect(status().isBadRequest());

    mockMvc.perform(post(BASE_PATH + "/push/subscriptions").contextPath(BASE_PATH)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + customerJwt)
            .contentType(APPLICATION_JSON)
            .content(body))
        .andExpect(status().isNoContent());

    assertThat(pushSubscriptionRepository.findAllByCustomerPhone(customer.getPhone())).hasSize(1);

    mockMvc.perform(delete(BASE_PATH + "/push/subscriptions").contextPath(BASE_PATH)
            .param("endpoint", endpoint)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + customerJwt))
        .andExpect(status().isNoContent());

    assertThat(pushSubscriptionRepository.findAllByCustomerPhone(customer.getPhone())).isEmpty();
  }

  @Test
  void calledAlertDeduplicatesAndPrunesExpiredSubscriptions() throws Exception {
    CustomerProfile customer = createCustomer("+919876500002");
    String customerJwt =
        jwtService.issueCustomerToken(customer.getId(), customer.getPhone(), "Ravi");
    String endpoint = "https://push.example.test/sub/" + UUID.randomUUID();

    mockMvc.perform(post(BASE_PATH + "/push/subscriptions").contextPath(BASE_PATH)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + customerJwt)
            .contentType(APPLICATION_JSON)
            .content(
                """
                {
                  "endpoint": "%s",
                  "p256dh": "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFg",
                  "auth": "auth-secret-456"
                }
                """
                    .formatted(endpoint)))
        .andExpect(status().isNoContent());

    QueueToken token = createTokenFixture(customer.getPhone());
    TokenLifecycleEvent calledEvent =
        new TokenLifecycleEvent(
            TokenLifecycleEvent.Type.CALLED,
            token.getQueue().getId(),
            token.getQueue().getBusiness().getId(),
            "push-cafe",
            token.getId(),
            token.getTokenCode(),
            customer.getPhone(),
            1,
            0,
            OffsetDateTime.now());

    webPushAlertListener.onTokenLifecycle(calledEvent);
    webPushAlertListener.onTokenLifecycle(calledEvent);

    verify(webPushTransport, times(1)).send(any(), any());
    List<NotificationLog> logs = notificationLogRepository.findByTokenId(token.getId());
    assertThat(logs).hasSize(1);
    assertThat(logs.getFirst().getChannel()).isEqualTo("web_push");
    assertThat(logs.getFirst().getEventType()).isEqualTo("TOKEN_CALLED");

    doThrow(new PushSubscriptionExpiredException("410 Gone"))
        .when(webPushTransport)
        .send(any(), any());

    webPushAlertListener.onTokenSwap(
        new TokenSwapEvent(
            TokenSwapEvent.Status.REQUESTING,
            TokenSwapEvent.Role.TARGET,
            UUID.randomUUID(),
            token.getQueue().getId(),
            token.getQueue().getBusiness().getId(),
            "push-cafe",
            token.getId(),
            token.getTokenCode(),
            customer.getPhone(),
            2,
            120,
            "A-002",
            OffsetDateTime.now().plusMinutes(2),
            OffsetDateTime.now()));

    assertThat(pushSubscriptionRepository.findByEndpoint(endpoint)).isEmpty();
  }

  private CustomerProfile createCustomer(String phone) {
    CustomerProfile profile = new CustomerProfile();
    profile.setPhone(phone);
    profile.setDisplayName("Customer");
    return customerProfileRepository.save(profile);
  }

  private QueueToken createTokenFixture(String customerPhone) {
    Business business = new Business();
    business.setOwnerPhone("+6012" + String.format("%07d", System.nanoTime() % 10_000_000));
    business.setOwnerEmail("push-owner-" + UUID.randomUUID() + "@test.example");
    business.setName("Push Cafe");
    business.setCategory("cafe");
    business.setSlug("push-cafe-" + UUID.randomUUID());
    business.setAddress("1 Push Ave");
    businessRepository.save(business);

    LocalDate today = LocalDate.now(ZoneOffset.UTC);
    Queue queue = new Queue();
    queue.setBusiness(business);
    queue.setName("Counter 1");
    queue.setPrefix("A");
    queue.setCurrentServiceDate(today);
    queue.setLastSeqNumber(1);
    queue.setAvgServiceSec(120);
    queue.setNotifyAheadCount(2);
    queue.setOpen(true);
    queue.setAppointmentCapacity(1);
    queueRepository.save(queue);

    QueueToken token = new QueueToken();
    token.setQueue(queue);
    token.setServiceDate(today);
    token.setSeqNumber(1);
    token.setTokenCode("A-001");
    token.setCustomerPhone(customerPhone);
    token.setSource(TokenSource.ONLINE);
    token.setStatus(TokenStatus.CALLED);
    token.setCreatedAt(OffsetDateTime.now());
    return queueTokenRepository.save(token);
  }
}
