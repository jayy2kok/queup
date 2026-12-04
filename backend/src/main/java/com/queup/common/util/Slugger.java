package com.queup.common.util;

import com.queup.common.error.BadRequestException;
import java.util.Locale;

/**
 * Normalizes free-text slugs ("Boba Tea KL" → {@code boba-tea-kl}).
 *
 * <p>Slugs are derived from the business name at registration and are permanent identifiers in
 * public URLs ({@code /businesses/{slug}}), so normalization is conservative and rejects the
 * reserved {@code me} segment used by owner routes.
 */
public final class Slugger {

  private Slugger() {}

  /** Reserved slug prefix that would shadow owner self-service routes. */
  private static final int MAX_LENGTH = 120;

  /**
   * Normalizes and validates a raw slug candidate.
   *
   * @param raw the raw name or slug supplied by the client.
   * @return the normalized slug.
   * @throws BadRequestException when the normalized slug is empty, reserved, or too long.
   */
  public static String normalize(String raw) {
    String slug =
        raw.toLowerCase(Locale.ROOT)
            .trim()
            .replaceAll("[^a-z0-9]+", "-")
            .replaceAll("(^-+|-+$)", "");
    if (slug.isEmpty() || "me".equals(slug) || slug.length() > MAX_LENGTH) {
      throw new BadRequestException("Invalid slug: '" + raw + "'.");
    }
    return slug;
  }
}