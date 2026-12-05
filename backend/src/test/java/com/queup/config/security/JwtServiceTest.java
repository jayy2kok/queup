package com.queup.config.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.queup.common.error.InvalidCredentialsException;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class JwtServiceTest {

  private static final String SECRET = "queup-test-secret-0123456789abcdefghijklmnopqrstuv";

  private final JwtService jwtService = new JwtService(SECRET, 30, 24);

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

    String token = jwtService.issueBusinessToken(businessId, "owner@cafe.example");

    JwtService.DecodedToken decoded = jwtService.parse(token);
    assertThat(decoded.subjectId()).isEqualTo(businessId);
    assertThat(decoded.isBusiness()).isTrue();
    assertThat(decoded.email()).isEqualTo("owner@cafe.example");
  }

  @Test
  void tamperedTokenIsRejected() {
    String token = jwtService.issueCustomerToken(UUID.randomUUID(), "+601234567890", null);
    char last = token.charAt(token.length() - 1);
    // Flip the final signature character; replacing it with a fixed suffix could be a no-op.
    String tampered = token.substring(0, token.length() - 1) + (last == 'A' ? 'B' : 'A');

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
}