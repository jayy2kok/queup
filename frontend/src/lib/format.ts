/** Formatting helpers shared across QueUp surfaces. */

export const TOKEN_STATUS_LABELS = {
  WAITING: 'Waiting',
  CALLED: 'Your turn',
  SERVING: 'Serving',
  SERVED: 'Served',
  SKIPPED: 'Skipped',
  CANCELLED: 'Left queue',
} as const;

export type TokenStatus = keyof typeof TOKEN_STATUS_LABELS;

/**
 * Format a duration in seconds as a short human phrase, e.g. `~12 min` or `~45 sec`.
 * Monospace-friendly tabular output for live wait estimates.
 */
export function formatWait(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) {
    return '—';
  }
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  if (minutes === 0) {
    return `~${secs} sec`;
  }
  return `~${minutes} min${secs > 0 ? ` ${secs}s` : ''}`;
}

/** Format a JS Date as HH:MM in the device's local time. */
export function formatClockTime(date: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/** Mask a phone number to its last four digits, e.g. `••••4821`. */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) {
    return '';
  }
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) {
    return '••••';
  }
  return `••••${digits.slice(-4)}`;
}

/** Derive short display initials from a name, e.g. `Maya Patel` -> `M.`. */
export function initials(name: string | null | undefined): string {
  if (!name) {
    return '?';
  }
  const first = name.trim().split(/\s+/)[0] ?? '';
  return first ? `${first[0]?.toUpperCase() ?? '?'}.` : '?.';
}

/** Derive masked display initials for public cards, e.g. `M.`. */
export function maskedInitials(name: string | null | undefined): string | null {
  if (!name) {
    return null;
  }
  return initials(name);
}

export const BUSINESS_CATEGORIES = [
  'Clinic',
  'Bank',
  'Restaurant',
  'Gov Offices',
  'Other',
] as const;

/** Read a localStorage value safely (SSR / denied storage must not throw). */
export function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Write a localStorage value safely. Never throws in restricted contexts. */
export function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Storage unavailable — treat as a no-op.
  }
}
