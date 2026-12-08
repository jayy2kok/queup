package com.queup.notification;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import java.util.function.Function;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class AndroidSmsGatewayTransportTest {

  private static final JsonMapper MAPPER = new JsonMapper();

  /** Resolver that must never be consulted; used when the host is a literal or disallowed. */
  private static final Function<String, InetAddress[]> NO_LOOKUP = host -> {
    throw new AssertionError("resolver should not be called for host " + host);
  };

  // ---------- accepted Tailscale targets ----------

  @Test
  void acceptsTailscaleIpv4CgnatRange() {
    assertAccepted("http://100.64.0.1:8080", NO_LOOKUP);
    assertAccepted("http://100.100.100.100:8080", NO_LOOKUP);
    assertAccepted("http://100.127.255.255:8080", NO_LOOKUP);
  }

  @Test
  void acceptsTailscaleIpv6UlaPrefix() {
    assertAccepted("http://[fd7a:115c:a1e0::1]:8080", NO_LOOKUP);
    assertAccepted("http://[fd7a:115c:a1e0:abcd::42]:8080", NO_LOOKUP);
  }

  @Test
  void acceptsTsNetHostnameResolvingToTailscaleIpv4() {
    assertAccepted("https://phone.ts.net:8080", resolverReturning("100.64.0.5"));
  }

  @Test
  void acceptsTsNetHostnameResolvingToTailscaleIpv6() {
    assertAccepted("http://phone.ts.net", resolverReturning("fd7a:115c:a1e0::5"));
  }

  @Test
  void acceptsTsNetHostnameCaseInsensitively() {
    assertAccepted("http://PHONE.TS.NET", resolverReturning("100.64.0.5"));
  }

  // ---------- rejected targets ----------

  @Test
  void rejectsBlankOrMissingUrl() {
    assertRejected(null, NO_LOOKUP);
    assertRejected("", NO_LOOKUP);
    assertRejected("    ", NO_LOOKUP);
  }

  @Test
  void rejectsNonHttpSchemes() {
    assertRejected("ftp://100.64.0.1:8080", NO_LOOKUP);
    assertRejected("ws://100.64.0.1:8080", NO_LOOKUP);
  }

  @Test
  void rejectsLocalhostAndLoopback() {
    assertRejected("http://localhost:8080", NO_LOOKUP);
    assertRejected("http://127.0.0.1:8080", NO_LOOKUP);
    assertRejected("http://[::1]:8080", NO_LOOKUP);
  }

  @Test
  void rejectsLanAndPublicIpv4Addresses() {
    assertRejected("http://192.168.1.10:8080", NO_LOOKUP);
    assertRejected("http://10.0.0.5:8080", NO_LOOKUP);
    assertRejected("http://172.16.0.5:8080", NO_LOOKUP);
    assertRejected("http://8.8.8.8:8080", NO_LOOKUP);
  }

  @Test
  void rejectsAddressesJustOutsideTheTailscalePrefixes() {
    assertRejected("http://100.63.255.255:8080", NO_LOOKUP);
    assertRejected("http://100.128.0.0:8080", NO_LOOKUP);
    assertRejected("http://[fd7a:115c:a1e1::1]:8080", NO_LOOKUP);
    assertRejected("http://[fd00::1]:8080", NO_LOOKUP);
  }

  @Test
  void rejectsArbitraryDomainsEvenWhenTheyResolveToTailscale() {
    assertRejected("http://example.com:8080", NO_LOOKUP);
    assertRejected("http://phone.example.com:8080",
        host -> new InetAddress[] {address("100.64.0.5")});
  }

  @Test
  void rejectsBareTsNetWithoutSubdomain() {
    assertRejected("http://ts.net:8080", NO_LOOKUP);
  }

  @Test
  void rejectsTsNetResolvingToPublicAddress() {
    assertRejected("https://phone.ts.net", resolverReturning("8.8.8.8"));
  }

  @Test
  void rejectsTsNetResolvingToMixedTailscaleAndPublicAddresses() {
    assertRejected("https://phone.ts.net",
        host -> new InetAddress[] {address("100.64.0.5"), address("8.8.8.8")});
  }

  @Test
  void rejectsTsNetThatResolvesToNothing() {
    assertRejected("https://phone.ts.net", host -> new InetAddress[0]);
  }

  // ---------- startup validation ----------

  @Test
  void constructorFailsFastForNonTailscaleTarget() {
    assertThatThrownBy(() -> new AndroidSmsGatewayTransport(
        "http://192.168.1.5:8080", "user", "pass", MAPPER, HttpClient.newHttpClient(),
        url -> AndroidSmsGatewayTransport.validateTailscaleTarget(url, NO_LOOKUP)))
        .isInstanceOf(IllegalStateException.class);
  }

  @Test
  void constructorRejectsBlankUsername() {
    assertThatThrownBy(() -> new AndroidSmsGatewayTransport(
        "http://100.64.0.1:8080", " ", "pass", MAPPER, HttpClient.newHttpClient(),
        url -> { }))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("username");
  }

  @Test
  void constructorRejectsBlankPassword() {
    assertThatThrownBy(() -> new AndroidSmsGatewayTransport(
        "http://100.64.0.1:8080", "user", "", MAPPER, HttpClient.newHttpClient(),
        url -> { }))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("password");
  }

  @Test
  void constructorRejectsNullCredentials() {
    assertThatThrownBy(() -> new AndroidSmsGatewayTransport(
        "http://100.64.0.1:8080", null, "pass", MAPPER, HttpClient.newHttpClient(),
        url -> { }))
        .isInstanceOf(IllegalStateException.class);
    assertThatThrownBy(() -> new AndroidSmsGatewayTransport(
        "http://100.64.0.1:8080", "user", null, MAPPER, HttpClient.newHttpClient(),
        url -> { }))
        .isInstanceOf(IllegalStateException.class);
  }

  // ---------- base-url injection hardening ----------

  @Test
  void rejectsEmbeddedUserInfoInBaseUrl() {
    assertRejected("http://user:pass@100.64.0.1:8080", NO_LOOKUP);
    assertRejected("http://admin@100.64.0.1:8080", NO_LOOKUP);
  }

  @Test
  void embeddedCredentialsAreNeverEchoedInRejectionMessage() {
    // The credential substring must not leak into the exception text.
    assertThatThrownBy(() -> AndroidSmsGatewayTransport.validateTailscaleTarget(
        "http://hunter2:sup3rsecret@100.64.0.1:8080", NO_LOOKUP))
        .isInstanceOf(IllegalStateException.class)
        .satisfies(error -> {
          String message = error.getMessage();
          assertThat(message).doesNotContain("hunter2").doesNotContain("sup3rsecret");
        });
  }

  @Test
  void rejectsQueryInBaseUrl() {
    assertRejected("http://100.64.0.1:8080?next=1", NO_LOOKUP);
    assertRejected("https://phone.ts.net?x=y", resolverReturning("100.64.0.5"));
  }

  @Test
  void rejectsFragmentInBaseUrl() {
    assertRejected("http://100.64.0.1:8080#anchor", NO_LOOKUP);
    assertRejected("https://phone.ts.net#frag", resolverReturning("100.64.0.5"));
  }

  @Test
  void constructorAcceptsTailscaleTargetAndRevalidatesBeforeEachSend() throws IOException {
    AtomicReference<Captured> captured = new AtomicReference<>();
    HttpServer server = startGateway(201, "{\"id\":\"msg-1\"}", captured);
    AtomicInteger validations = new AtomicInteger();
    try {
      AndroidSmsGatewayTransport transport = new AndroidSmsGatewayTransport(
          "http://127.0.0.1:" + server.getAddress().getPort(), "user", "pass", MAPPER,
          HttpClient.newHttpClient(), url -> validations.incrementAndGet());
      // Constructor validates once; send validates again before hitting the network.
      assertThat(validations).hasValue(1);

      transport.sendSms("+601234567890", "hello");
      assertThat(validations).hasValue(2);
      assertThat(captured.get()).isNotNull();
    } finally {
      server.stop(0);
    }
  }

  // ---------- HTTP dispatch ----------

  @Test
  void postsFormattedMessageAndReturnsProviderId() throws IOException {
    AtomicReference<Captured> captured = new AtomicReference<>();
    HttpServer server = startGateway(201, "{\"id\":\"msg-123\"}", captured);
    try {
      AndroidSmsGatewayTransport transport = transportFor(server);

      String reference = transport.sendSms("+601234567890", "QueUp: Token A012 is called.");

      assertThat(reference).isEqualTo("msg-123");
      Captured request = captured.get();
      assertThat(request.method()).isEqualTo("POST");
      assertThat(request.path()).isEqualTo("/messages");
      assertThat(request.authorization())
          .isEqualTo("Basic " + Base64.getEncoder()
              .encodeToString("user:pass".getBytes(StandardCharsets.UTF_8)));
      JsonNode body = MAPPER.readTree(request.body());
      assertThat(body.get("textMessage").get("text").asText())
          .isEqualTo("QueUp: Token A012 is called.");
      assertThat(body.get("phoneNumbers").get(0).asText()).isEqualTo("+601234567890");
    } finally {
      server.stop(0);
    }
  }

  @Test
  void non2xxResponseIsReportedAsFailure() throws IOException {
    AtomicReference<Captured> captured = new AtomicReference<>();
    HttpServer server = startGateway(500, "{\"error\":\"boom\"}", captured);
    try {
      AndroidSmsGatewayTransport transport = transportFor(server);

      assertThatThrownBy(() -> transport.sendSms("+601234567890", "hello"))
          .isInstanceOf(IllegalStateException.class)
          .hasMessageContaining("500");
    } finally {
      server.stop(0);
    }
  }

  @Test
  void responseWithoutMessageIdIsReportedAsFailure() throws IOException {
    AtomicReference<Captured> captured = new AtomicReference<>();
    HttpServer server = startGateway(200, "{}", captured);
    try {
      AndroidSmsGatewayTransport transport = transportFor(server);

      assertThatThrownBy(() -> transport.sendSms("+601234567890", "hello"))
          .isInstanceOf(IllegalStateException.class)
          .hasMessageContaining("message id");
    } finally {
      server.stop(0);
    }
  }

  @Test
  void nonJson200ResponseIsReportedAsFailure() throws IOException {
    AtomicReference<Captured> captured = new AtomicReference<>();
    HttpServer server = startGateway(200, "<html>gateway oops</html>", captured);
    try {
      AndroidSmsGatewayTransport transport = transportFor(server);

      assertThatThrownBy(() -> transport.sendSms("+601234567890", "hello"))
          .isInstanceOf(IllegalStateException.class)
          .hasMessageContaining("non-JSON");
    } finally {
      server.stop(0);
    }
  }

  @Test
  void providerIdIsAndroidGateway() {
    assertThat(new AndroidSmsGatewayTransport(
        "http://100.64.0.1:8080", "user", "pass", MAPPER, HttpClient.newHttpClient(),
        url -> { }).providerId()).isEqualTo("android-gateway");
  }

  // ---------- helpers ----------

  private static AndroidSmsGatewayTransport transportFor(HttpServer server) {
    return new AndroidSmsGatewayTransport(
        "http://127.0.0.1:" + server.getAddress().getPort(), "user", "pass", MAPPER,
        HttpClient.newHttpClient(), url -> { });
  }

  private static void assertAccepted(String url, Function<String, InetAddress[]> resolver) {
    assertThatCode(() -> AndroidSmsGatewayTransport.validateTailscaleTarget(url, resolver))
        .doesNotThrowAnyException();
  }

  private static void assertRejected(String url, Function<String, InetAddress[]> resolver) {
    assertThatThrownBy(() -> AndroidSmsGatewayTransport.validateTailscaleTarget(url, resolver))
        .isInstanceOf(IllegalStateException.class);
  }

  private static Function<String, InetAddress[]> resolverReturning(String literal) {
    return host -> new InetAddress[] {address(literal)};
  }

  private static InetAddress address(String literal) {
    try {
      return InetAddress.getByName(literal);
    } catch (UnknownHostException e) {
      throw new IllegalStateException(e);
    }
  }

  private static HttpServer startGateway(
      int status, String responseBody, AtomicReference<Captured> captured) throws IOException {
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/messages", exchange -> {
      String body =
          new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
      String authorization = exchange.getRequestHeaders().getFirst("Authorization");
      captured.set(new Captured(exchange.getRequestMethod(),
          exchange.getRequestURI().getPath(), authorization, body));
      byte[] bytes = responseBody.getBytes(StandardCharsets.UTF_8);
      exchange.getResponseHeaders().add("Content-Type", "application/json");
      exchange.sendResponseHeaders(status, bytes.length);
      exchange.getResponseBody().write(bytes);
      exchange.close();
    });
    server.start();
    return server;
  }

  private record Captured(String method, String path, String authorization, String body) {}
}
