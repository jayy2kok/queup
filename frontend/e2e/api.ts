/**
 * Raw HTTP helpers for the QueUp E2E suite.
 *
 * Browser specs should assert UI behaviour; the deterministic setup (registering a
 * shop, creating a queue, joining a customer, staff call/serve/skip) goes through
 * this Node-side client so specs stay focused and re-runnable. The fixed OTP code
 * "000000" comes from the e2e compose overlay (QUEUP_OTP_DEV_CODE).
 */
export interface E2EBusiness {
  id: string;
  slug: string;
  ownerPhone: string;
  ownerEmail?: string;
  ownerToken: string;
}

export interface E2EQueue {
  id: string;
  name: string;
}

export interface E2EToken {
  id: string;
  tokenCode: string;
  status: string;
}

export interface E2EAppointment {
  id: string;
  status: string;
  bookingCode: string;
  slotStart: string;
  queueName: string;
}

const API = 'http://localhost:5173/api/v1';
const OTP_CODE = '000000';

export class E2EApiError extends Error {
  readonly status: number;

  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = 'E2EApiError';
  }
}

interface CallOptions {
  method?: string;
  token?: string;
  body?: unknown;
}

async function call<T>(path: string, options: CallOptions = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      Accept: 'application/json',
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new E2EApiError(
      response.status,
      data?.code ?? `HTTP_${response.status}`,
      data?.message ?? text,
    );
  }
  return data as T;
}

/** Requests a business owner OTP (202, no body). */
export async function requestBusinessOtp(phone: string): Promise<void> {
  await call<null>('/auth/business/otp/request', {
    method: 'POST',
    body: { phone },
  });
}

/** Registers a business via verified phone OTP and returns the owner bearer + profile. */
export async function registerBusiness(input: {
  ownerPhone: string;
  code: string;
  ownerEmail?: string;
  name: string;
  category: string;
  slug: string;
  address: string;
  latitude?: number;
  longitude?: number;
  geofenceEnabled?: boolean;
  geofenceRadiusM?: number;
}): Promise<{ accessToken: string; business: { id: string } }> {
  return call('/auth/business/register', { method: 'POST', body: input });
}

/** Logs a business owner in via phone OTP and returns the bearer + profile. */
export async function loginBusinessOtp(
  phone: string,
  code: string,
): Promise<{ accessToken: string; business: { id: string } }> {
  return call('/auth/business/otp/verify', { method: 'POST', body: { phone, code } });
}

/** Creates a queue as the owner. */
export async function createQueue(
  ownerToken: string,
  body: {
    name: string;
    prefix: string;
    avgServiceSec?: number;
    notifyAheadCount?: number;
    appointmentSlotMinutes?: number;
    appointmentOpenTime?: string;
    appointmentCloseTime?: string;
    appointmentCapacity?: number;
  },
): Promise<E2EQueue> {
  const created: { id: string; name: string } = await call('/queues', {
    method: 'POST',
    token: ownerToken,
    body,
  });
  return { id: created.id, name: created.name };
}

/** Seeds a business + its first queue; returns what every web spec needs. */
export async function seedShopAndQueue(
  stamp: string,
  options: {
    lat?: number;
    lng?: number;
    geofenceRadiusM?: number;
    appointment?: boolean;
  } = {},
): Promise<{ shop: E2EBusiness; queue: E2EQueue }> {
  const ownerPhone = `+918${String(
    [...stamp].reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) % 1_000_000_000, 7),
  ).padStart(9, '0')}`;
  const ownerEmail = `owner-${stamp}@queup.test`;
  const slug = `cafe-${stamp}`;
  const geofenceEnabled = options.geofenceRadiusM !== undefined;
  await requestBusinessOtp(ownerPhone);
  const auth = await registerBusiness({
    ownerPhone,
    code: OTP_CODE,
    ownerEmail,
    name: `Cafe ${stamp}`,
    category: 'Restaurant',
    slug,
    address: '1 Main Street',
    latitude: options.lat ?? 40.7128,
    longitude: options.lng ?? -74.006,
    geofenceEnabled,
    geofenceRadiusM: options.geofenceRadiusM,
  });
  const queue = await createQueue(auth.accessToken, {
    name: 'Walk-in',
    prefix: 'A',
    avgServiceSec: 60,
    notifyAheadCount: 2,
    appointmentSlotMinutes: options.appointment ? 30 : undefined,
    appointmentOpenTime: options.appointment ? '08:00' : undefined,
    appointmentCloseTime: options.appointment ? '18:00' : undefined,
    appointmentCapacity: options.appointment ? 2 : undefined,
  });
  return {
    shop: { id: auth.business.id, slug, ownerPhone, ownerEmail, ownerToken: auth.accessToken },
    queue: { id: queue.id, name: queue.name },
  };
}

/** Requests + verifies an OTP, returning the customer bearer (or null on failure). */
export async function customerSession(phone: string, displayName: string): Promise<string> {
  // The request endpoint answers 202 Accepted with an empty body; `call` already
  // throws on a non-2xx, so reaching here means the code was issued.
  await call<null>('/auth/otp/request', {
    method: 'POST',
    body: { phone },
  });
  const verify = await call<{ accessToken: string }>('/auth/otp/verify', {
    method: 'POST',
    body: { phone, code: OTP_CODE, displayName },
  });
  return verify.accessToken;
}

/** Joins a queue as a customer. */
export async function joinQueue(
  customerToken: string,
  queueId: string,
  displayName: string,
): Promise<E2EToken> {
  return call(`/queues/${queueId}/tokens`, {
    method: 'POST',
    token: customerToken,
    body: { displayName },
  });
}

/** Staff actions driven over the owner bearer. */
export async function callNext(ownerToken: string, queueId: string): Promise<E2EToken> {
  return call(`/queues/${queueId}/call-next`, { method: 'POST', token: ownerToken });
}

export async function staffAction(
  ownerToken: string,
  tokenId: string,
  action: 'serve' | 'skip' | 'recall' | 'complete',
): Promise<E2EToken> {
  return call(`/tokens/${tokenId}/${action}`, { method: 'POST', token: ownerToken });
}

/** Tomorrow's local calendar date (yyyy-mm-dd), when appointment slots exist. */
export function tomorrowIso(): string {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface E2EQueueToken {
  id: string;
  tokenCode: string;
  status: string;
  seqNumber: number;
}

/** Staff view of a queue: the WAITING tokens, ordered by sequence number. */
export async function fetchQueueDetail(
  queueId: string,
  ownerToken: string,
): Promise<{ waiting: E2EQueueToken[] }> {
  return call(`/queues/${queueId}`, { token: ownerToken });
}

/** A customer's incoming PENDING swap offers (empty when none). */
export async function fetchSwapOffers(tokenId: string, customerToken: string): Promise<unknown[]> {
  return call(`/tokens/${tokenId}/swap-offers`, { token: customerToken });
}

/** Books the first available appointment slot for a queue. */
export async function bookFirstAppointment(
  customerToken: string,
  slug: string,
  queueId: string,
  customerName: string,
): Promise<E2EAppointment> {
  // Local calendar day (matches the slots endpoint + booking page date strip).
  const bookingDate = tomorrowIso();
  const slots: { slotStart: string }[] = await call(
    `/businesses/${slug}/slots?queueId=${queueId}&date=${bookingDate}`,
  );
  const slotStart = slots[0]?.slotStart;
  if (!slotStart) {
    throw new Error('No appointment slots were generated.');
  }
  const appointment: E2EAppointment = await call('/appointments', {
    method: 'POST',
    token: customerToken,
    body: { queueId, slotStart, customerName },
  });
  return appointment;
}
