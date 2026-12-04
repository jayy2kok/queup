package com.queup.config.security;

import java.util.UUID;

/**
 * Authenticated customer principal installed by {@link QueUpAuthenticationFilter} for session
 * cookies and customer bearer JWTs.
 *
 * @param id the {@code customer_profile.id}.
 * @param phone the verified phone number (E.164).
 * @param displayName the stored display name, possibly {@code null}.
 */
public record CustomerPrincipal(UUID id, String phone, String displayName) {}