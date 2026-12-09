package com.queup.config.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.queup.common.error.InvalidCredentialsException;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

class JwtServiceTest {

  private static final String SECRET = "queup-test-secret-0123456789abcdefghijklmnopqrstuv";
  private static final String DEV_DEFAULT_SECRET =
      "queup-dev-secret-0123456789abcdefghijklmnopqrstuv";
  private static final String LOCAL_DEV_DEFAULT_SECRET =
      "queup-local-dev-secret-0123456789abcdef";

  private final JwtService jwtService = new JwtService(SECRET, 30, 24);

  private static MockEnvironment productionEnvironment() {
    MockEnvironment environment = new MockEnvironment();
    environment.setActiveProfiles("prod");
    return environment;
  }

  @Test
  void customerTokenRoundTripsIntoCustomerPrincipalClaims() {
    UUID customerId = UUID.randomUUID();

    String token = jwtService.issueCustomerToken(customerId, "+601234567890", "Rina");

    JwtService.DecodedToken decoded = jwtService.parse(token);
    assertThat(decoded.subjectId()).isEqualTo(customerId);
    assertThat(decoded.isCustomer()).isTrue();
    assertThat(decoded.phone()).isEqualTo("+601234567890");
    assertThat(decoded.displayName()).isEqualTo("Rina");
  }

  @Test
  void businessTokenRoundTripsIntoBusinessPrincipalClaims() {
    UUID businessId = UUID.randomUUID();

    String token =
        jwtService.issueBusinessToken(businessId, "+601234567890", "owner@cafe.example");

    JwtService.DecodedToken decoded = jwtService.parse(token);
    assertThat(decoded.subjectId()).isEqualTo(businessId);
    assertThat(decoded.isBusiness()).isTrue();
    assertThat(decoded.phone()).isEqualTo("+601234567890");
    assertThat(decoded.email()).isEqualTo("owner@cafe.example");
  }

  @Test
  void tamperedTokenIsRejected() {
    String token = jwtService.issueCustomerToken(UUID.randomUUID(), "+601234567890", null);
    // Flip a character inside the signature, never the final one: the last base64url
    // character carries padding bits that decoders discard, so flipping it can leave
    // the decoded signature byte-identical and the token valid.
    int index = token.lastIndexOf('.') + 2;
    char original = token.charAt(index);
    char replacement = original == 'A' ? 'B' : 'A';
    String tampered = token.substring(0, index) + replacement + token.substring(index + 1);

    assertThatThrownBy(() -> jwtService.parse(tampered))
        .isInstanceOf(InvalidCredentialsException.class);
  }

  @Test
  void expiredTokenIsRejected() {
    JwtService expired = new JwtService(SECRET, 0, 0);
    String token = expired.issueCustomerToken(UUID.randomUUID(), "+601234567890", null);

    assertThatThrownBy(() -> jwtService.parse(token))
        .isInstanceOf(InvalidCredentialsException.class);
  }

  @Test
  void garbageTokenIsRejected() {
    assertThatThrownBy(() -> jwtService.parse("not-a-jwt.at.all"))
        .isInstanceOf(InvalidCredentialsException.class);
  }

  @Test
  void prodProfileRejectsKnownDevDefaultSecret() {
    MockEnvironment prod = productionEnvironment();

    assertThatThrownBy(() -> new JwtService(DEV_DEFAULT_SECRET, 30, 24, prod))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("production");
  }

  @Test
  void prodProfileRejectsSecondKnownDevDefaultSecret() {
    MockEnvironment prod = productionEnvironment();

    assertThatThrownBy(() -> new JwtService("dev-only-secret-change-me", 30, 24, prod))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("production");
  }

  @Test
  void prodProfileRejectsLocalDevEnvExampleDefaultSecret() {
    // The .env.example default must never boot a prod-profile API unchanged.
    MockEnvironment prod = productionEnvironment();

    assertThatThrownBy(() -> new JwtService(LOCAL_DEV_DEFAULT_SECRET, 30, 24, prod))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("production");
  }

  @Test
  void prodProfileRejectsTrimmedLocalDevEnvExampleDefaultSecret() {
    // Whitespace around the value must not smuggle the default past the production guard.
    MockEnvironment prod = productionEnvironment();

    assertThatThrownBy(() -> new JwtService("  " + LOCAL_DEV_DEFAULT_SECRET + "\n", 30, 24, prod))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("production");
  }

  @Test
  void prodProfileRejectsBlankSecret() {
    MockEnvironment prod = productionEnvironment();

    assertThatThrownBy(() -> new JwtService("  ", 30, 24, prod))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("production");
  }

  @Test
  void prodProfileAcceptsStrongNonDefaultSecret() {
    MockEnvironment prod = productionEnvironment();
    String strongSecret = "s3cure-prod-secret-0123456789abcdefghijklmnop";

    JwtService service = new JwtService(strongSecret, 30, 24, prod);

    assertThat(service.getCustomerTtl()).isEqualTo(jwtService.getCustomerTtl());
  }

  @Test
  void secretShorterThan32BytesIsRejectedEvenWithoutProdProfile() {
    // 31 ASCII characters: one byte short of the HS256 minimum.
    String shortSecret = "a".repeat(31);

    assertThatThrownBy(() -> new JwtService(shortSecret, 30, 24, new MockEnvironment()))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("32 bytes");
  }

  @Test
  void devDefaultSecretIsAcceptedOutsideProdProfile() {
    // Local dev and test runs keep using the built-in default without failing startup.
    JwtService service = new JwtService(DEV_DEFAULT_SECRET, 30, 24, new MockEnvironment());

    assertThat(service.getCustomerTtl()).isEqualTo(jwtService.getCustomerTtl());
  }
}