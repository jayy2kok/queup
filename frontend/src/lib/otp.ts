/** Shared phone-OTP helpers for customer and business owner authentication (+91 only). */

export const INDIA_COUNTRY_CODE = '+91';

/** Seconds the resend link stays disabled after an OTP request (mockup: 00:42). */
export const OTP_RESEND_SECONDS = 42;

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
