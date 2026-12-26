package com.queup.notification;

import com.queup.notification.entity.PushSubscription;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.Security;
import java.util.concurrent.ExecutionException;
import nl.martijndwars.webpush.Notification;
import nl.martijndwars.webpush.PushService;
import org.apache.http.HttpResponse;
import org.bouncycastle.jce.provider.BouncyCastleProvider;
import org.jose4j.lang.JoseException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * {@link WebPushTransport} backed by {@code nl.martijndwars:web-push} (RFC 8291 AES-128-GCM
 * payload encryption and VAPID ECDSA P-256 request signing).
 */
@Component
class HttpWebPushTransport implements WebPushTransport {

  private static final Logger log = LoggerFactory.getLogger(HttpWebPushTransport.class);
  private static final int HTTP_NOT_FOUND = 404;
  private static final int HTTP_GONE = 410;
  private static final int HTTP_ERROR_THRESHOLD = 400;

  static {
    if (Security.getProvider(BouncyCastleProvider.PROVIDER_NAME) == null) {
      Security.addProvider(new BouncyCastleProvider());
    }
  }

  private final PushService pushService;

  HttpWebPushTransport(WebPushProperties properties) {
    if (!properties.isEnabled()) {
      this.pushService = null;
      return;
    }
    try {
      this.pushService =
          new PushService(properties.publicKey(), properties.privateKey(), properties.subject());
      log.info("Web Push transport enabled (subject={})", properties.subject());
    } catch (GeneralSecurityException ex) {
      throw new IllegalStateException("Invalid VAPID key configuration for Web Push.", ex);
    }
  }

  @Override
  public void send(PushSubscription subscription, String payloadJson) {
    if (pushService == null) {
      throw new IllegalStateException("Web Push transport is not enabled (missing VAPID keys).");
    }
    try {
      Notification notification =
          new Notification(
              subscription.getEndpoint(),
              subscription.getP256dh(),
              subscription.getAuth(),
              payloadJson.getBytes(StandardCharsets.UTF_8));
      HttpResponse response = pushService.send(notification);
      int status = response.getStatusLine().getStatusCode();
      if (status == HTTP_NOT_FOUND || status == HTTP_GONE) {
        throw new PushSubscriptionExpiredException(
            "Push service returned HTTP " + status + " for expired endpoint.");
      }
      if (status >= HTTP_ERROR_THRESHOLD) {
        throw new IllegalStateException("Push service rejected notification with HTTP " + status);
      }
    } catch (GeneralSecurityException | IOException | JoseException | ExecutionException ex) {
      throw new IllegalStateException("Failed to deliver Web Push notification.", ex);
    } catch (InterruptedException ex) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException("Interrupted while delivering Web Push notification.", ex);
    }
  }
}
