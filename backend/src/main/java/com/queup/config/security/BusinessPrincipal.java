package com.queup.config.security;

import java.util.UUID;

/**
 * Authenticated business owner principal installed by {@link QueUpAuthenticationFilter} for
 * business bearer JWTs.
 *
 * @param id the {@code business.id}.
 * @param ownerPhone the verified owner phone number.
 * @param ownerEmail the optional owner contact email address.
 */
public record BusinessPrincipal(UUID id, String ownerPhone, String ownerEmail) {}