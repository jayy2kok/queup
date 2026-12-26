import type { components } from './schema';
import { apiFetch, apiFetchAuthenticated } from './client';

type Schemas = components['schemas'];

/** Request an OTP for the given E.164 phone number. 202, no body. */
export function requestOtp(body: Schemas['OtpRequest']): Promise<void> {
  return apiFetch<void>(
    '/auth/otp/request',
    { method: 'POST', body: JSON.stringify(body) },
    { auth: 'none' },
  );
}

/** Verify an OTP and establish a 30-day session cookie. Returns access token + profile. */
export function verifyOtp(body: Schemas['OtpVerifyRequest']): Promise<Schemas['AuthResponse']> {
  return apiFetch<Schemas['AuthResponse']>(
    '/auth/otp/verify',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    { auth: 'none' },
  );
}

/** Current authenticated customer profile. */
export function fetchMe(): Promise<Schemas['CustomerProfile']> {
  return apiFetch<Schemas['CustomerProfile']>('/auth/me');
}

/** Update the authenticated customer's display name and refresh session evidence. */
export function updateMe(
  body: Schemas['CustomerProfileUpdateRequest'],
): Promise<Schemas['AuthResponse']> {
  return apiFetch<Schemas['AuthResponse']>('/auth/me', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

/** Revoke the current customer session and clear the cookie. */
export function logout(): Promise<void> {
  return apiFetch<void>('/auth/logout', { method: 'POST' });
}

/** Revoke the current business session (best-effort). */
export function logoutBusiness(): Promise<void> {
  return apiFetchAuthenticated<void>('/auth/logout', { method: 'POST' });
}

/** Request a passwordless OTP for business owner login or registration. 202, no body. */
export function requestBusinessOtp(body: Schemas['OtpRequest']): Promise<void> {
  return apiFetch<void>(
    '/auth/business/otp/request',
    { method: 'POST', body: JSON.stringify(body) },
    { auth: 'none' },
  );
}

/** Verify a business owner OTP and issue a Bearer JWT (200). */
export function verifyBusinessOtp(
  body: Schemas['BusinessOtpVerifyRequest'],
): Promise<Schemas['BusinessAuthResponse']> {
  return apiFetch<Schemas['BusinessAuthResponse']>(
    '/auth/business/otp/verify',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    { auth: 'none' },
  );
}

/** Register a new business owner account with verified phone OTP (201). */
export function registerBusiness(
  body: Schemas['BusinessRegisterRequest'],
): Promise<Schemas['BusinessAuthResponse']> {
  return apiFetch<Schemas['BusinessAuthResponse']>(
    '/auth/business/register',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    { auth: 'none' },
  );
}

export interface DirectoryQuery {
  q?: string;
  category?: string;
  page?: number;
  size?: number;
  lat?: number;
  lng?: number;
  radiusKm?: number;
}

/** Search the public business directory. */
export function searchBusinesses(
  query: DirectoryQuery = {},
): Promise<Schemas['BusinessDirectoryPage']> {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      params.set(key, String(value));
    }
  });
  const qs = params.toString();
  return apiFetch<Schemas['BusinessDirectoryPage']>(
    `/businesses${qs ? `?${qs}` : ''}`,
    {},
    { auth: 'none' },
  );
}

/** Public shop profile by slug. */
export function fetchBusinessBySlug(slug: string): Promise<Schemas['BusinessPublic']> {
  return apiFetch<Schemas['BusinessPublic']>(
    `/businesses/${encodeURIComponent(slug)}`,
    {},
    { auth: 'none' },
  );
}

/** Authenticated business (+ its queues); requires the business bearer token. */
export function fetchMyBusiness(): Promise<Schemas['Business']> {
  return apiFetchAuthenticated<Schemas['Business']>('/businesses/me');
}

/** Update business profile / geo-fence / directory visibility. */
export function updateMyBusiness(
  body: Schemas['BusinessUpdateRequest'],
): Promise<Schemas['Business']> {
  return apiFetchAuthenticated<Schemas['Business']>('/businesses/me', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

/** Daily analytics for the authenticated business. */
export function fetchDailyAnalytics(date?: string): Promise<Schemas['AnalyticsDaily']> {
  const qs = date ? `?date=${encodeURIComponent(date)}` : '';
  return apiFetchAuthenticated<Schemas['AnalyticsDaily']>(`/businesses/me/analytics/daily${qs}`);
}

/** List the signed-in business's appointments for a date, ordered by slot start; `date` is yyyy-MM-dd (defaults to today). */
export function listMyAppointments(date?: string): Promise<Schemas['Appointment'][]> {
  const qs = date ? `?date=${encodeURIComponent(date)}` : '';
  return apiFetchAuthenticated<Schemas['Appointment'][]>(`/businesses/me/appointments${qs}`);
}

/** Create a queue. */
export function createQueue(body: Schemas['QueueCreateRequest']): Promise<Schemas['Queue']> {
  return apiFetchAuthenticated<Schemas['Queue']>('/queues', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** Staff view of a queue with full token lists. Accepts cookie (customer) or bearer (owner). */
export function fetchQueue(queueId: string): Promise<Schemas['QueueDetail']> {
  return apiFetchAuthenticated<Schemas['QueueDetail']>(`/queues/${queueId}`);
}

/** Update queue settings (name, prefix, open/closed, timings). */
export function updateQueue(
  queueId: string,
  body: Schemas['QueueUpdateRequest'],
): Promise<Schemas['Queue']> {
  return apiFetchAuthenticated<Schemas['Queue']>(`/queues/${queueId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

/** Customer: join a queue (201). Enforces geo-fence + one-active-token rule. */
export function joinQueue(
  queueId: string,
  body: Schemas['JoinQueueRequest'],
): Promise<Schemas['QueueToken']> {
  return apiFetch<Schemas['QueueToken']>(`/queues/${queueId}/tokens`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** Staff: call the next waiting token. */
export function callNext(queueId: string): Promise<Schemas['QueueToken']> {
  return apiFetchAuthenticated<Schemas['QueueToken']>(`/queues/${queueId}/call-next`, {
    method: 'POST',
  });
}

/** Staff: add a walk-in token (bypasses the geo-fence). */
export function addWalkIn(
  queueId: string,
  body: Schemas['WalkInRequest'],
): Promise<Schemas['QueueToken']> {
  return apiFetchAuthenticated<Schemas['QueueToken']>(`/queues/${queueId}/walk-in`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** Customer: list the signed-in customer's active queue tokens across all businesses, newest first. */
export function fetchMyTokens(): Promise<Schemas['QueueToken'][]> {
  return apiFetch<Schemas['QueueToken'][]>('/tokens/me');
}

/** Customer: fetch a token with live position + estimate. */
export function fetchToken(tokenId: string): Promise<Schemas['QueueToken']> {
  return apiFetch<Schemas['QueueToken']>(`/tokens/${tokenId}`);
}

/** Customer: re-join the queue after being skipped (fresh WAITING token, 201). */
export function rejoinQueue(tokenId: string): Promise<Schemas['QueueToken']> {
  return apiFetch<Schemas['QueueToken']>(`/tokens/${tokenId}/rejoin`, { method: 'POST' });
}

/** Customer: leave the queue (cancel). */
export function leaveQueue(tokenId: string): Promise<Schemas['QueueToken']> {
  return apiFetch<Schemas['QueueToken']>(`/tokens/${tokenId}/leave`, { method: 'POST' });
}

/** Customer: list eligible WAITING tokens strictly behind the caller, ordered by position. */
export function getSwapOptions(tokenId: string): Promise<Schemas['SwapOption'][]> {
  return apiFetch<Schemas['SwapOption'][]>(`/tokens/${tokenId}/swap-options`);
}

/** Customer: create a PENDING swap request against a target token behind the caller. */
export function requestSwap(
  tokenId: string,
  body: Schemas['CreateSwapRequest'],
): Promise<Schemas['SwapRequest']> {
  return apiFetch<Schemas['SwapRequest']>(`/tokens/${tokenId}/swap-requests`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** Customer: fetch the caller's active PENDING outgoing swap request (null when none). */
export async function getSwapRequest(tokenId: string): Promise<Schemas['SwapRequest'] | null> {
  const request = await apiFetch<Schemas['SwapRequest'] | null>(`/tokens/${tokenId}/swap-request`);
  return request ?? null;
}

/** Customer: fetch the caller's incoming PENDING swap offers (newest first). */
export function getSwapOffers(tokenId: string): Promise<Schemas['SwapOffer'][]> {
  return apiFetch<Schemas['SwapOffer'][]>(`/tokens/${tokenId}/swap-offers`);
}

/** Target: accept an incoming swap offer, atomically exchanging positions and token codes. */
export function acceptSwap(
  tokenId: string,
  requestId: string,
): Promise<Schemas['SwapAcceptResponse']> {
  return apiFetch<Schemas['SwapAcceptResponse']>(
    `/tokens/${tokenId}/swap-requests/${requestId}/accept`,
    { method: 'POST' },
  );
}

/** Target: decline an incoming swap offer; the queue is unchanged. */
export function declineSwap(tokenId: string, requestId: string): Promise<Schemas['SwapRequest']> {
  return apiFetch<Schemas['SwapRequest']>(`/tokens/${tokenId}/swap-requests/${requestId}/decline`, {
    method: 'POST',
  });
}

/** Requester: cancel the caller's own PENDING swap request. */
export function cancelSwap(tokenId: string, requestId: string): Promise<Schemas['SwapRequest']> {
  return apiFetch<Schemas['SwapRequest']>(`/tokens/${tokenId}/swap-requests/${requestId}/cancel`, {
    method: 'POST',
  });
}

/** Staff: mark a called token as serving. */
export function serveToken(tokenId: string): Promise<Schemas['QueueToken']> {
  return apiFetchAuthenticated<Schemas['QueueToken']>(`/tokens/${tokenId}/serve`, {
    method: 'POST',
  });
}

/** Staff: skip a called token (no-show). */
export function skipToken(tokenId: string): Promise<Schemas['QueueToken']> {
  return apiFetchAuthenticated<Schemas['QueueToken']>(`/tokens/${tokenId}/skip`, {
    method: 'POST',
  });
}

/** Staff: recall a skipped token back to called. */
export function recallToken(tokenId: string): Promise<Schemas['QueueToken']> {
  return apiFetchAuthenticated<Schemas['QueueToken']>(`/tokens/${tokenId}/recall`, {
    method: 'POST',
  });
}

/** Staff: complete a serving token (terminal SERVED transition). */
export function completeToken(tokenId: string): Promise<Schemas['QueueToken']> {
  return apiFetchAuthenticated<Schemas['QueueToken']>(`/tokens/${tokenId}/complete`, {
    method: 'POST',
  });
}

/** Available appointment slots for a queue on a date. */
export function fetchAvailableSlots(
  slug: string,
  queueId: string,
  date: string,
): Promise<Schemas['AppointmentSlot'][]> {
  const qs = new URLSearchParams({ queueId, date }).toString();
  return apiFetch<Schemas['AppointmentSlot'][]>(
    `/businesses/${encodeURIComponent(slug)}/slots?${qs}`,
    {},
    { auth: 'none' },
  );
}

/** Book an appointment (201). */
export function bookAppointment(
  body: Schemas['BookAppointmentRequest'],
): Promise<Schemas['Appointment']> {
  return apiFetch<Schemas['Appointment']>('/appointments', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** Fetch an appointment booking detail. */
export function fetchAppointment(appointmentId: string): Promise<Schemas['Appointment']> {
  return apiFetch<Schemas['Appointment']>(`/appointments/${appointmentId}`);
}

/** Check in an appointment, converting it into a queue token. */
export function checkInAppointment(
  appointmentId: string,
): Promise<Schemas['AppointmentCheckInResponse']> {
  return apiFetch<Schemas['AppointmentCheckInResponse']>(
    `/appointments/${appointmentId}/check-in`,
    { method: 'POST' },
  );
}

/** Fetch Web Push availability and public VAPID key. */
export function fetchPushConfig(): Promise<Schemas['PushConfigResponse']> {
  return apiFetch<Schemas['PushConfigResponse']>('/push/vapid-public-key', {}, { auth: 'none' });
}

/** Register or refresh a browser Web Push subscription for the authenticated customer. */
export function registerPushSubscription(body: Schemas['PushSubscriptionRequest']): Promise<void> {
  return apiFetch<void>('/push/subscriptions', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** Unregister a browser Web Push subscription for the authenticated customer. */
export function unregisterPushSubscription(endpoint: string): Promise<void> {
  const qs = new URLSearchParams({ endpoint }).toString();
  return apiFetch<void>(`/push/subscriptions?${qs}`, {
    method: 'DELETE',
  });
}
