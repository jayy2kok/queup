package com.queup.notification;

import java.util.List;

/**
 * JSON payload encrypted and pushed to the customer's service worker.
 *
 * @param title notification headline.
 * @param body concise message body.
 * @param url deep-link path opened when the customer taps the notification.
 * @param tag deterministic tag so updates replace rather than stack duplicate alerts.
 * @param type alert category ({@code TOKEN_CALLED}, {@code TOKEN_RECALLED},
 *     {@code TURN_APPROACHING}, {@code SWAP_OFFER}, {@code SWAP_ACCEPTED}).
 * @param requireInteraction keeps urgent notifications visible until acknowledged where supported.
 * @param vibrate vibration cadence in milliseconds for Android notification channels.
 */
public record WebPushPayload(
    String title,
    String body,
    String url,
    String tag,
    String type,
    boolean requireInteraction,
    List<Integer> vibrate) {
}
