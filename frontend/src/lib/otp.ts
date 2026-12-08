/** Shared phone-OTP helpers for customer and business owner authentication (+91 only). */

export const INDIA_COUNTRY_CODE = '+91';

/** Seconds the resend link stays disabled after an OTP request (mockup: 00:42). */
export const OTP_RESEND_SECONDS = 42;

/**
 * Keeps only digits (max 10) for the `+91` phone input. When multiple
 * characters are pasted or autofilled at once, a leading `+91`/`91` (12 digits)
 * or `0` (11 digits) prefix is stripped first.
 */
export function sanitizeIndiaDigits(raw: string, previous = ''): string {
  const digits = raw.replace(/\D/g, '');
  const isBulkInput = raw.length - previous.length > 1;
  if (isBulkInput && digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (isBulkInput && digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits.slice(0, 10);
}

/**
 * Normalizes a +91 phone input into `+91XXXXXXXXXX`, returning `null` if the
 * input uses another country code or does not contain 10 local digits.
 */
export function parseIndiaPhone(phone: string): string | null {
  const compact = phone.trim().replace(/[\s()-]/g, '');
  if (!compact) {
    return null;
  }
  if (compact.startsWith('+')) {
    return /^\+91\d{10}$/.test(compact) ? compact : null;
  }
  const withoutLeadingZero = compact.startsWith('0') ? compact.slice(1) : compact;
  return /^\d{10}$/.test(withoutLeadingZero) ? `${INDIA_COUNTRY_CODE}${withoutLeadingZero}` : null;
}

/** True when the user explicitly entered a non-`+91` international prefix. */
export function hasUnsupportedCountryPrefix(phone: string): boolean {
  const compact = phone.trim().replace(/[\s()-]/g, '');
  return compact.startsWith('+') && !compact.startsWith(INDIA_COUNTRY_CODE);
}

/** Formats remaining OTP cooldown seconds as `MM:SS`. */
export function formatOtpCountdown(totalSeconds: number): string {
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

/** Maximum allowed length for a customer display name. */
export const MAX_DISPLAY_NAME_LENGTH = 35;

/**
 * Validates a customer display name: required, max 35 chars, letters/numbers/spaces only,
 * and not digits-only. Returns a user-facing error message or `null` when valid.
 */
export function validateDisplayName(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return 'Please enter your name.';
  }
  if (trimmed.length > MAX_DISPLAY_NAME_LENGTH) {
    return 'Name cannot be longer than 35 characters.';
  }
  if (!/^[A-Za-z0-9 ]+$/.test(trimmed)) {
    return 'Name can only contain letters, numbers, and spaces.';
  }
  if (/^[0-9 ]+$/.test(trimmed)) {
    return 'Name cannot contain only numbers.';
  }
  return null;
}
