package com.queup.config.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseCookie;

class SessionCookieServiceTest {

  @Test
  void sameSiteNoneWithoutSecureIsRejected() {
    assertThatThrownBy(() -> new SessionCookieService("queup_session", false, "None", 30))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("SameSite=None");
  }

  @Test
  void sameSiteNoneWithSecureIsAcceptedAndCanonicalized() {
    SessionCookieService service = new SessionCookieService("queup_session", true, "none", 30);

    ResponseCookie cookie = service.create("token");
    assertThat(service.sameSite()).isEqualTo("None");
    assertThat(cookie.getSameSite()).isEqualTo("None");
    assertThat(cookie.isSecure()).isTrue();
  }

  @Test
  void sameSiteValuesAreCaseInsensitiveAndCanonical() {
    assertThat(new SessionCookieService("c", false, "strict", 30).sameSite())
        .isEqualTo("Strict");
    assertThat(new SessionCookieService("c", false, "LAX", 30).sameSite())
        .isEqualTo("Lax");
    assertThat(new SessionCookieService("c", false, "Lax", 30).sameSite())
        .isEqualTo("Lax");
  }

  @Test
  void clearingCookieUsesTheConfiguredSameSitePolicy() {
    SessionCookieService service = new SessionCookieService("queup_session", true, "None", 30);

    ResponseCookie cleared = service.clear();
    assertThat(cleared.getSameSite()).isEqualTo("None");
    assertThat(cleared.getMaxAge().isZero()).isTrue();
    assertThat(cleared.getValue()).isEmpty();
  }

  @Test
  void unknownSameSiteValueIsRejected() {
    assertThatThrownBy(() -> new SessionCookieService("queup_session", false, "sometimes", 30))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("Strict, Lax, None");
  }

  @Test
  void blankSameSiteValueIsRejected() {
    assertThatThrownBy(() -> new SessionCookieService("queup_session", false, " ", 30))
        .isInstanceOf(IllegalStateException.class);
  }
}
