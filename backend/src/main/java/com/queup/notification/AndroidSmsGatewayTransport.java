package com.queup.notification;

import java.io.IOException;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Consumer;
import java.util.function.Function;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Test-phase {@link SmsTransport} backed by the {@code capcom6/android-sms-gateway} Local Server
 * REST API running on an Android phone.
 *
 * <p>Package-private and property-gated so it is invisible to the rest of the application and is
 * only created when {@code queup.notification.sms.provider=android-gateway}. Because the phone is
 * reachable only through a private tailnet, activation is strictly limited to Tailscale addresses
 * ({@code 100.64.0.0/10}, {@code fd7a:115c:a1e0::/48}, or a {@code *.ts.net} hostname that
 * resolves exclusively to those ranges). Any localhost, LAN, or public target fails fast at
 * startup, and {@code *.ts.net} resolution is re-checked before each send.
 */
@Component
@ConditionalOnProperty(
    name = "queup.notification.sms.provider", havingValue = "android-gateway")
class AndroidSmsGatewayTransport implements SmsTransport {

  private static final String PROVIDER_ID = "android-gateway";
  private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(5);
  private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(10);
  private static final Logger log = LoggerFactory.getLogger(AndroidSmsGatewayTransport.class);

  private final String baseUrl;
  private final URI messagesEndpoint;
  private final String authorizationHeader;
  private final ObjectMapper objectMapper;
  private final HttpClient httpClient;
  private final Consumer<String> targetValidator;

  /**
   * Creates the transport from the configured gateway settings, validating the target at startup.
   *
   * @param baseUrl the gateway base URL; must be a Tailscale-only address.
   * @param username the Local Server HTTP Basic username.
   * @param password the Local Server HTTP Basic password.
   * @param objectMapper the Jackson mapper used to encode and decode the gateway payload.
   */
  @Autowired
  AndroidSmsGatewayTransport(
      @Value("${queup.notification.android-sms-gateway.base-url:}") String baseUrl,
      @Value("${queup.notification.android-sms-gateway.username:}") String username,
      @Value("${queup.notification.android-sms-gateway.password:}") String password,
      ObjectMapper objectMapper) {
    this(baseUrl, username, password, objectMapper,
        HttpClient.newBuilder()
            .connectTimeout(CONNECT_TIMEOUT)
            // Never follow redirects: a gateway 3xx could bounce the send to a non-Tailscale host
            // that the validated base URL never sanctioned.
            .followRedirects(HttpClient.Redirect.NEVER)
            .build(),
        url -> validateTailscaleTarget(url, AndroidSmsGatewayTransport::resolveAll));
  }

  /** Package-private seam so tests can supply a local HTTP server and a permissive validator. */
  AndroidSmsGatewayTransport(
      String baseUrl,
      String username,
      String password,
      ObjectMapper objectMapper,
      HttpClient httpClient,
      Consumer<String> targetValidator) {
    this.baseUrl = normalize(baseUrl);
    requireCredentials(username, password);
    this.messagesEndpoint = URI.create(this.baseUrl + "/messages");
    this.authorizationHeader = basicAuth(username, password);
    this.objectMapper = objectMapper;
    this.httpClient = httpClient;
    this.targetValidator = targetValidator;
    // Fail fast: an invalid or non-Tailscale target must abort startup, not the first alert.
    targetValidator.accept(this.baseUrl);
    log.info("android-sms-gateway transport targeting {}", describeTarget(this.baseUrl));
  }

  private static void requireCredentials(String username, String password) {
    if (username == null || username.isBlank() || password == null || password.isBlank()) {
      throw new IllegalStateException(
          "queup.notification.android-sms-gateway.username and .password must both be set "
              + "to non-blank values.");
    }
  }

  /** Credentials-free scheme://host:port form safe for logs. */
  private static String describeTarget(String rawBaseUrl) {
    try {
      URI uri = URI.create(rawBaseUrl);
      int port = uri.getPort();
      String authority = uri.getHost() + (port >= 0 ? ":" + port : "");
      return uri.getScheme() + "://" + authority;
    } catch (IllegalArgumentException e) {
      return "<unparseable>";
    }
  }

  @Override
  public String providerId() {
    return PROVIDER_ID;
  }

  @Override
  public String sendSms(String recipientPhone, String messageBody) {
    // Re-resolve before every send so a DNS change cannot redirect the phone away from the tailnet.
    targetValidator.accept(baseUrl);
    String payload = serializePayload(recipientPhone, messageBody);
    HttpRequest request =
        HttpRequest.newBuilder(messagesEndpoint)
            .timeout(REQUEST_TIMEOUT)
            .header("Authorization", authorizationHeader)
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(payload, StandardCharsets.UTF_8))
            .build();
    HttpResponse<String> response = send(request);
    if (response.statusCode() < 200 || response.statusCode() >= 300) {
      throw new IllegalStateException(
          "android-sms-gateway rejected the message with HTTP " + response.statusCode() + ".");
    }
    return parseMessageId(response.body());
  }

  /**
   * Per {@link SmsTransport#sendSms}, transport failures surface as {@link IllegalStateException}.
   */
  private String serializePayload(String recipientPhone, String messageBody) {
    try {
      return objectMapper.writeValueAsString(
          Map.of(
              "textMessage", Map.of("text", messageBody),
              "phoneNumbers", List.of(recipientPhone)));
    } catch (JacksonException e) {
      throw new IllegalStateException(
          "Unable to encode the SMS payload for android-sms-gateway.", e);
    }
  }

  private HttpResponse<String> send(HttpRequest request) {
    try {
      return httpClient.send(request, HttpResponse.BodyHandlers.ofString());
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException(
          "Interrupted while sending SMS through android-sms-gateway.", e);
    } catch (IOException e) {
      throw new IllegalStateException("Unable to reach android-sms-gateway.", e);
    }
  }

  private String parseMessageId(String responseBody) {
    JsonNode root;
    try {
      root = objectMapper.readTree(responseBody);
    } catch (JacksonException e) {
      throw new IllegalStateException(
          "android-sms-gateway returned a non-JSON response body.", e);
    }
    JsonNode id = root == null ? null : root.get("id");
    if (id == null || id.isNull() || id.asText().isBlank()) {
      throw new IllegalStateException(
          "android-sms-gateway response did not include a message id.");
    }
    return id.asText();
  }

  private static String basicAuth(String username, String password) {
    String credentials = (username == null ? "" : username) + ":"
        + (password == null ? "" : password);
    String encoded =
        Base64.getEncoder().encodeToString(credentials.getBytes(StandardCharsets.UTF_8));
    return "Basic " + encoded;
  }

  private static String normalize(String baseUrl) {
    String trimmed = baseUrl == null ? "" : baseUrl.trim();
    while (trimmed.endsWith("/")) {
      trimmed = trimmed.substring(0, trimmed.length() - 1);
    }
    return trimmed;
  }

  private static InetAddress[] resolveAll(String host) {
    try {
      return InetAddress.getAllByName(host);
    } catch (UnknownHostException e) {
      throw new IllegalStateException(
          "Unable to resolve android-sms-gateway host '" + host + "'.", e);
    }
  }

  /**
   * Validates that a gateway base URL targets the tailnet only.
   *
   * <p>Accepted targets are a literal Tailscale IP or a {@code *.ts.net} MagicDNS hostname whose
   * resolution yields exclusively Tailscale addresses. Blank URLs, other schemes, localhost, LAN
   * ranges, public addresses, and arbitrary domains are rejected.
   *
   * @param rawBaseUrl the configured base URL.
   * @param resolver resolves a hostname to its addresses (injectable for tests).
   * @throws IllegalStateException when the target is not a Tailscale-only address.
   */
  static void validateTailscaleTarget(
      String rawBaseUrl, Function<String, InetAddress[]> resolver) {
    if (rawBaseUrl == null || rawBaseUrl.isBlank()) {
      throw new IllegalStateException(
          "queup.notification.android-sms-gateway.base-url must be set.");
    }
    URI uri;
    try {
      uri = URI.create(rawBaseUrl.trim());
    } catch (IllegalArgumentException e) {
      throw new IllegalStateException(
          "queup.notification.android-sms-gateway.base-url is not a valid URL: "
              + describeTarget(rawBaseUrl.trim()),
          e);
    }
    // Credentials embedded in the URL would bypass the Basic-auth header path and leak into
    // logs via exception messages; the config's username/password fields are the only source.
    if (uri.getRawUserInfo() != null) {
      throw new IllegalStateException(
          "android-sms-gateway base-url must not embed credentials (user:info@host); "
              + "configure queup.notification.android-sms-gateway.username and .password instead.");
    }
    if (uri.getRawQuery() != null || uri.getRawFragment() != null) {
      throw new IllegalStateException(
          "android-sms-gateway base-url must not contain a query string or fragment.");
    }
    String scheme = uri.getScheme();
    if (scheme == null
        || !(scheme.equalsIgnoreCase("http") || scheme.equalsIgnoreCase("https"))) {
      throw new IllegalStateException(
          "android-sms-gateway base-url must use http or https, was: "
              + describeTarget(rawBaseUrl.trim()));
    }
    String host = uri.getHost();
    if (host == null || host.isBlank()) {
      throw new IllegalStateException(
          "android-sms-gateway base-url must include a host: "
              + describeTarget(rawBaseUrl.trim()));
    }
    host = stripBrackets(host);
    if (isIpLiteral(host)) {
      InetAddress address = literalAddress(host, rawBaseUrl);
      if (!isTailscaleAddress(address)) {
        throw new IllegalStateException(
            "android-sms-gateway base-url must target a Tailscale address, but was "
                + address.getHostAddress());
      }
      return;
    }
    String lowerHost = host.toLowerCase(Locale.ROOT);
    if (!lowerHost.endsWith(".ts.net")) {
      throw new IllegalStateException(
          "android-sms-gateway base-url must be a Tailscale IP or *.ts.net hostname, was: " + host);
    }
    InetAddress[] resolved = resolver.apply(host);
    if (resolved == null || resolved.length == 0) {
      throw new IllegalStateException(
          "android-sms-gateway host '" + host + "' did not resolve to any address.");
    }
    for (InetAddress address : resolved) {
      if (!isTailscaleAddress(address)) {
        throw new IllegalStateException(
            "android-sms-gateway host '" + host + "' resolves to non-Tailscale address "
                + address.getHostAddress());
      }
    }
  }

  /**
   * Returns whether an address is inside the Tailscale CGNAT IPv4 or ULA IPv6 prefix.
   *
   * @param address the resolved address to test.
   * @return true for {@code 100.64.0.0/10} or {@code fd7a:115c:a1e0::/48}.
   */
  static boolean isTailscaleAddress(InetAddress address) {
    byte[] bytes = address.getAddress();
    if (bytes.length == 4) {
      int firstOctet = bytes[0] & 0xff;
      int secondOctet = bytes[1] & 0xff;
      return firstOctet == 100 && secondOctet >= 64 && secondOctet <= 127;
    }
    if (bytes.length == 16) {
      return (bytes[0] & 0xff) == 0xfd
          && (bytes[1] & 0xff) == 0x7a
          && (bytes[2] & 0xff) == 0x11
          && (bytes[3] & 0xff) == 0x5c
          && (bytes[4] & 0xff) == 0xa1
          && (bytes[5] & 0xff) == 0xe0;
    }
    return false;
  }

  private static InetAddress literalAddress(String host, String rawBaseUrl) {
    try {
      return InetAddress.getByName(host);
    } catch (UnknownHostException e) {
      throw new IllegalStateException(
          "android-sms-gateway base-url has an invalid IP address: "
              + describeTarget(rawBaseUrl.trim()),
          e);
    }
  }

  private static boolean isIpLiteral(String host) {
    if (host.indexOf(':') >= 0) {
      return true;
    }
    return host.matches("\\d{1,3}(\\.\\d{1,3}){3}");
  }

  private static String stripBrackets(String host) {
    if (host.startsWith("[") && host.endsWith("]")) {
      return host.substring(1, host.length() - 1);
    }
    return host;
  }
}
