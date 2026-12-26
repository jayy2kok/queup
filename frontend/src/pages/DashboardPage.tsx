import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Icon from '@/components/Icon';
import Logo from '@/components/Logo';
import AppHeader from '@/components/layout/AppHeader';
import BrandFooter from '@/components/layout/BrandFooter';
import Button from '@/components/Button';
import EmptyState from '@/components/EmptyState';
import Modal from '@/components/Modal';
import OtpInput from '@/components/OtpInput';
import QrCode from '@/components/QrCode';
import SegmentedTabs, { type SegmentOption } from '@/components/SegmentedTabs';
import Spinner from '@/components/Spinner';
import StatusPill from '@/components/StatusPill';
import Switch from '@/components/Switch';
import {
  INDIA_COUNTRY_CODE,
  OTP_RESEND_SECONDS,
  formatOtpCountdown,
  parseIndiaPhone,
  sanitizeIndiaDigits,
} from '@/lib/otp';
import { apiFetchAuthenticated, getBusinessToken } from '@/lib/api/client';
import {
  addWalkIn,
  callNext,
  completeToken,
  createQueue,
  fetchDailyAnalytics,
  fetchMyBusiness,
  fetchQueue,
  listMyAppointments,
  recallToken,
  serveToken,
  skipToken,
  updateMyBusiness,
  updateQueue,
} from '@/lib/api/endpoints';
import type { components } from '@/lib/api/schema';
import { BUSINESS_CATEGORIES, formatClockTime, maskPhone } from '@/lib/format';
import { downloadQrPosterPdf } from '@/lib/posterPdf';
import { useBusinessAuth } from '@/hooks/useBusinessAuth';
import { useQueueStream } from '@/hooks/useQueueStream';
import styles from './DashboardPage.module.css';

type BusinessAuth = ReturnType<typeof useBusinessAuth>;
type Business = components['schemas']['Business'];
type BusinessRegisterRequest = components['schemas']['BusinessRegisterRequest'];
type BusinessUpdateRequest = components['schemas']['BusinessUpdateRequest'];
type Queue = components['schemas']['Queue'];
type QueueDetail = components['schemas']['QueueDetail'];
type QueueToken = components['schemas']['QueueToken'];
type WalkInRequest = components['schemas']['WalkInRequest'];
type Appointment = components['schemas']['Appointment'];
type AppointmentStatus = components['schemas']['AppointmentStatus'];
type AppointmentCheckInResponse = components['schemas']['AppointmentCheckInResponse'];
type AnalyticsDaily = components['schemas']['AnalyticsDaily'];
type TokenSource = components['schemas']['TokenSource'];

type AnalyticsShop = AnalyticsDaily['shop'];
type HourlyPoint = { hour: number; served: number; skipped: number };

type AuthMode = 'login' | 'register';
type ViewKey = 'deck' | 'appointments' | 'settings';
type ListKey = 'waiting' | 'called' | 'skipped';
type AppointmentFilter = 'ALL' | 'BOOKED' | 'CHECKED_IN';

const viewOptions: SegmentOption<ViewKey>[] = [
  { value: 'deck', label: 'Live Deck' },
  { value: 'appointments', label: 'Appointments & Analytics' },
  { value: 'settings', label: 'Settings' },
];

const authModeOptions: SegmentOption<AuthMode>[] = [
  { value: 'login', label: 'Sign in' },
  { value: 'register', label: 'Create account' },
];

const appointmentFilterOptions: SegmentOption<AppointmentFilter>[] = [
  { value: 'ALL', label: 'All' },
  { value: 'BOOKED', label: 'Booked' },
  { value: 'CHECKED_IN', label: 'Checked In' },
];

const SOURCE_LABELS: Record<TokenSource, string> = {
  ONLINE: 'Web QR',
  WALK_IN: 'Walk-in',
  APPOINTMENT: 'Appointment',
};

const APPOINTMENT_STATUS_LABEL: Record<AppointmentStatus, string> = {
  BOOKED: 'Booked',
  CHECKED_IN: 'Checked in',
  CANCELLED: 'Cancelled',
  COMPLETED: 'Completed',
};

const APPOINTMENT_STATUS_TONE: Record<AppointmentStatus, string> = {
  BOOKED: styles.apptBooked,
  CHECKED_IN: styles.apptCheckedIn,
  CANCELLED: styles.apptCancelled,
  COMPLETED: styles.apptCompleted,
};

const RADIUS_OPTIONS: { label: string; value: number }[] = [
  { label: '100m', value: 100 },
  { label: '250m', value: 250 },
  { label: '500m', value: 500 },
  { label: '1 km', value: 1000 },
];

/** UTC calendar date as `YYYY-MM-DD` — analytics are bucketed by UTC day. */
function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** Re-render on an interval so live timers tick. */
function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Seconds elapsed between an ISO timestamp and "now", or null when absent. */
function secondsSince(iso: string | null | undefined, nowMs: number): number | null {
  if (!iso) {
    return null;
  }
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) {
    return null;
  }
  return Math.max(0, Math.floor((nowMs - parsed) / 1000));
}

/** Short wait duration, e.g. `18m 12s` or `42s`. */
function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) {
    return '—';
  }
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  if (minutes === 0) {
    return `${secs}s`;
  }
  return `${minutes}m ${String(secs).padStart(2, '0')}s`;
}

/** Session stopwatch, `MM:SS`. */
function formatSession(seconds: number | null | undefined): string {
  const total = Math.max(0, Math.floor(seconds ?? 0));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Short stated wait in minutes, e.g. `12m`. */
function formatMinutesShort(seconds: number): string {
  return `${Math.max(0, Math.round(seconds / 60))}m`;
}

/** Staff-facing short customer name, e.g. "J. Patel". */
function shortCustomerName(name: string | null | undefined): string {
  if (!name || name.trim() === '') {
    return 'Guest';
  }
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) {
    return parts[0];
  }
  return `${parts[0].charAt(0).toUpperCase()}. ${parts.slice(1).join(' ')}`;
}

/** 12-hour clock for appointments, e.g. "11:15 AM". */
function formatAppointmentTime(iso: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** Read the hourly breakdown defensively — the field lands via a parallel backend change. */
function readHourly(data: AnalyticsDaily | null): HourlyPoint[] {
  if (!data) {
    return [];
  }
  return (data as AnalyticsDaily & { hourly?: HourlyPoint[] }).hourly ?? [];
}

/** Compute the hour buckets to display so active UTC hours are always visible. */
function selectChartHours(hourly: HourlyPoint[]): number[] {
  const activeHours = hourly
    .filter((point) => point.served > 0 || point.skipped > 0)
    .map((point) => point.hour);

  if (activeHours.length === 0) {
    const nowUtcHour = new Date().getUTCHours();
    const start = Math.max(0, Math.min(17, nowUtcHour - 3));
    return Array.from({ length: 7 }, (_, index) => start + index);
  }

  const minHour = Math.min(...activeHours);
  const maxHour = Math.max(...activeHours);
  const span = maxHour - minHour + 1;

  if (span > 13) {
    return Array.from({ length: 24 }, (_, index) => index);
  }

  let start = minHour;
  let end = maxHour;
  if (span < 7) {
    const padBefore = Math.floor((7 - span) / 2);
    start = Math.max(0, minHour - padBefore);
    end = Math.min(23, start + 6);
    start = Math.max(0, end - 6);
  }

  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

/** Format lat/lng with N/S and E/W indicators, e.g. `37.7897° N, 122.4014° W`. */
function formatCoordinates(
  latitude: number | null | undefined,
  longitude: number | null | undefined,
): string {
  if (
    latitude === null ||
    latitude === undefined ||
    longitude === null ||
    longitude === undefined
  ) {
    return 'Not set';
  }
  const latDir = latitude >= 0 ? 'N' : 'S';
  const lngDir = longitude >= 0 ? 'E' : 'W';
  return `${Math.abs(latitude).toFixed(4)}° ${latDir}, ${Math.abs(longitude).toFixed(4)}° ${lngDir}`;
}

/** Parse a coordinate input, returning null when blank, non-numeric or out of range. */
function parseCoordinate(value: string, min: number, max: number): number | null {
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return null;
  }
  return parsed;
}

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'email' | 'password' | 'number' | 'date' | 'tel' | 'time';
  placeholder?: string;
  required?: boolean;
  inputMode?: 'text' | 'numeric' | 'decimal' | 'tel' | 'email';
  min?: number;
  step?: number;
  autoComplete?: string;
}

/** Labelled input row shared by every dashboard form. */
function TextField({
  id,
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  required = false,
  inputMode,
  min,
  step,
  autoComplete,
}: TextFieldProps) {
  return (
    <label className={styles.field} htmlFor={id}>
      <span className={styles.label}>{label}</span>
      <input
        id={id}
        className={styles.input}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        required={required}
        inputMode={inputMode}
        min={min}
        step={step}
        autoComplete={autoComplete}
      />
    </label>
  );
}

function AuthView({
  auth,
  signedOutNotice,
  onClearNotice,
}: {
  auth: BusinessAuth;
  signedOutNotice: boolean;
  onClearNotice: () => void;
}) {
  const { sendOtp, verifyOtp, register, error, clearError } = auth;
  const otpInputRef = useRef<HTMLInputElement>(null);
  const sendOtpPromiseRef = useRef<Promise<{ ok: boolean; error?: string }> | null>(null);
  const [mode, setMode] = useState<AuthMode>('login');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [resending, setResending] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);

  const [ownerEmail, setOwnerEmail] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>(BUSINESS_CATEGORIES[0]);
  const [slug, setSlug] = useState('');
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [geofenceEnabled, setGeofenceEnabled] = useState(false);
  const [geofenceRadiusM, setGeofenceRadiusM] = useState('');
  const [directoryListed, setDirectoryListed] = useState(true);

  const requestPhone = parseIndiaPhone(phone);
  const activeError = localError ?? error;

  useEffect(() => {
    if (!sent || secondsLeft === 0) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setSecondsLeft((previous) => previous - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [sent, secondsLeft]);

  const handleModeChange = (nextMode: AuthMode) => {
    setMode(nextMode);
    setCode('');
    setSent(false);
    setSecondsLeft(0);
    setLocalError(null);
    clearError();
    onClearNotice();
  };

  const handleSendOtp = async () => {
    if (!requestPhone) {
      return;
    }
    onClearNotice();
    setLocalError(null);
    clearError();
    setCode('');
    setSendingOtp(true);
    const pending = sendOtp(requestPhone);
    sendOtpPromiseRef.current = pending;
    const result = await pending;
    if (sendOtpPromiseRef.current === pending) {
      sendOtpPromiseRef.current = null;
    }
    setSendingOtp(false);
    if (result.ok) {
      setSent(true);
      setSecondsLeft(OTP_RESEND_SECONDS);
      window.setTimeout(() => {
        if (!document.activeElement || document.activeElement === document.body) {
          otpInputRef.current?.focus();
        }
      }, 0);
    } else {
      setLocalError(result.error);
    }
  };

  const handleResend = async () => {
    if (!requestPhone) {
      return;
    }
    setLocalError(null);
    clearError();
    setCode('');
    setResending(true);
    const pending = sendOtp(requestPhone);
    sendOtpPromiseRef.current = pending;
    const result = await pending;
    if (sendOtpPromiseRef.current === pending) {
      sendOtpPromiseRef.current = null;
    }
    setResending(false);
    if (result.ok) {
      setSecondsLeft(OTP_RESEND_SECONDS);
      window.setTimeout(() => otpInputRef.current?.focus(), 0);
    } else {
      setLocalError(result.error);
    }
  };

  const awaitPendingOtp = async (): Promise<boolean> => {
    if (!sendOtpPromiseRef.current) {
      return true;
    }
    const otpResult = await sendOtpPromiseRef.current;
    if (!otpResult.ok) {
      setLocalError(otpResult.error ?? 'Failed to send verification code');
      return false;
    }
    return true;
  };

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    if (!requestPhone) {
      return;
    }
    if (code.length !== 6) {
      if (!sent && !sendingOtp) {
        await handleSendOtp();
      }
      return;
    }
    onClearNotice();
    setLocalError(null);
    setSubmitting(true);
    const ready = await awaitPendingOtp();
    if (!ready) {
      setSubmitting(false);
      return;
    }
    await verifyOtp(requestPhone, code);
    setSubmitting(false);
  };

  const handleRegister = async (event: FormEvent) => {
    event.preventDefault();
    if (!requestPhone) {
      return;
    }
    if (code.length !== 6) {
      if (!sent && !sendingOtp) {
        await handleSendOtp();
      }
      return;
    }
    if (geofenceEnabled && geofenceRadiusM.trim() === '') {
      return;
    }
    onClearNotice();
    setLocalError(null);
    setSubmitting(true);
    const ready = await awaitPendingOtp();
    if (!ready) {
      setSubmitting(false);
      return;
    }
    const body: BusinessRegisterRequest = {
      ownerPhone: requestPhone,
      code,
      name: name.trim(),
      category,
      slug: slug.trim(),
      address: address.trim(),
      geofenceEnabled,
      directoryListed,
    };
    if (ownerEmail.trim() !== '') {
      body.ownerEmail = ownerEmail.trim();
    }
    if (latitude.trim() !== '') {
      body.latitude = Number(latitude);
    }
    if (longitude.trim() !== '') {
      body.longitude = Number(longitude);
    }
    if (geofenceEnabled) {
      body.geofenceRadiusM = Number(geofenceRadiusM);
    }
    await register(body);
    setSubmitting(false);
  };

  const loginDisabled = !requestPhone || code.length !== 6 || submitting;
  const registerDisabled =
    !requestPhone ||
    code.length !== 6 ||
    name.trim() === '' ||
    slug.trim() === '' ||
    address.trim() === '' ||
    (geofenceEnabled && geofenceRadiusM.trim() === '') ||
    submitting;

  const phoneAndOtpFields = (
    <>
      <div className={styles.field}>
        <span id="owner-phone-label" className={styles.label}>
          Owner phone
        </span>
        <div className={styles.phoneRow}>
          <span id="owner-country-code" className={styles.countryCode} aria-label="Country code">
            {INDIA_COUNTRY_CODE}
          </span>
          <input
            id={mode === 'login' ? 'login-phone' : 'register-phone'}
            className={styles.phoneInput}
            type="tel"
            inputMode="numeric"
            pattern="\d{10}"
            autoComplete="tel-national"
            aria-labelledby="owner-phone-label"
            placeholder="9876543210"
            value={phone}
            onChange={(event) => setPhone(sanitizeIndiaDigits(event.target.value, phone))}
          />
          <button
            type="button"
            className={styles.sendOtpButton}
            onClick={handleSendOtp}
            disabled={!requestPhone || sendingOtp || submitting}
          >
            {sendingOtp ? 'Sending…' : 'Send OTP'}
          </button>
        </div>
      </div>

      <div className={styles.field}>
        <div className={styles.otpHeader}>
          <span id="owner-otp-label" className={styles.label}>
            Verification Code
          </span>
          {sent && secondsLeft > 0 ? (
            <span className={styles.otpTimer}>
              Resend code in {formatOtpCountdown(secondsLeft)}
            </span>
          ) : null}
          {sent && secondsLeft === 0 ? (
            <button
              type="button"
              className={styles.resendOtpButton}
              onClick={handleResend}
              disabled={resending || sendingOtp}
            >
              {resending ? 'Sending…' : 'Resend code'}
            </button>
          ) : null}
        </div>
        <OtpInput
          id={mode === 'login' ? 'login-otp-code' : 'register-otp-code'}
          labelledBy="owner-otp-label"
          inputRef={otpInputRef}
          value={code}
          onChange={setCode}
          disabled={submitting}
        />
      </div>
    </>
  );

  return (
    <div className={styles.authCard}>
      {signedOutNotice ? (
        <p className={styles.success} role="status">
          You have been signed out.
        </p>
      ) : null}
      <SegmentedTabs
        value={mode}
        onChange={handleModeChange}
        options={authModeOptions}
        aria-label="Account access"
      />
      {mode === 'login' ? (
        <form className={styles.form} onSubmit={handleLogin}>
          <h1>Sign in to your business</h1>
          <p className={styles.meta}>
            Verify your owner phone with a one-time code to manage queues, appointments and daily
            analytics.
          </p>
          {phoneAndOtpFields}
          {activeError ? (
            <p className={styles.error} role="alert">
              {activeError}
            </p>
          ) : null}
          <Button type="submit" block loading={submitting} disabled={loginDisabled}>
            Sign in
          </Button>
        </form>
      ) : (
        <form className={styles.form} onSubmit={handleRegister}>
          <h1>Create a business account</h1>
          <p className={styles.meta}>
            Verify your owner phone with OTP and set up your shop, queues and geo-fence location.
          </p>
          {phoneAndOtpFields}
          <div className={styles.formGrid}>
            <TextField
              id="register-name"
              label="Business name"
              value={name}
              onChange={setName}
              required
            />
            <label className={styles.field} htmlFor="register-category">
              <span className={styles.label}>Category</span>
              <select
                id="register-category"
                className={styles.input}
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                {BUSINESS_CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <TextField
              id="register-slug"
              label="URL slug"
              value={slug}
              onChange={setSlug}
              placeholder="my-shop"
              required
            />
            <TextField
              id="register-address"
              label="Address"
              value={address}
              onChange={setAddress}
              required
            />
            <TextField
              id="register-email"
              label="Owner email (optional)"
              type="email"
              autoComplete="email"
              value={ownerEmail}
              onChange={setOwnerEmail}
            />
            <TextField
              id="register-latitude"
              label="Latitude (optional)"
              type="number"
              step={0.000001}
              value={latitude}
              onChange={setLatitude}
            />
            <TextField
              id="register-longitude"
              label="Longitude (optional)"
              type="number"
              step={0.000001}
              value={longitude}
              onChange={setLongitude}
            />
          </div>
          <label className={styles.checkboxRow} htmlFor="register-geofence">
            <input
              id="register-geofence"
              type="checkbox"
              checked={geofenceEnabled}
              onChange={(event) => setGeofenceEnabled(event.target.checked)}
            />
            <span>Enforce a geo-fence</span>
          </label>
          {geofenceEnabled ? (
            <TextField
              id="register-radius"
              label="Geo-fence radius (m)"
              type="number"
              min={1}
              value={geofenceRadiusM}
              onChange={setGeofenceRadiusM}
              required
            />
          ) : null}
          <label className={styles.checkboxRow} htmlFor="register-directory">
            <input
              id="register-directory"
              type="checkbox"
              checked={directoryListed}
              onChange={(event) => setDirectoryListed(event.target.checked)}
            />
            <span>List this shop in the public directory</span>
          </label>
          {activeError ? (
            <p className={styles.error} role="alert">
              {activeError}
            </p>
          ) : null}
          <Button type="submit" block loading={submitting} disabled={registerDisabled}>
            Create account
          </Button>
        </form>
      )}
    </div>
  );
}

interface QueueSettingsFormProps {
  queue: Queue;
  onSaved: () => Promise<unknown>;
}

export function QueueSettingsForm({ queue, onSaved }: QueueSettingsFormProps) {
  const [name, setName] = useState(queue.name);
  const [prefix, setPrefix] = useState(queue.prefix);
  const [isOpen, setIsOpen] = useState(queue.isOpen);
  const [avgServiceSec, setAvgServiceSec] = useState(String(queue.avgServiceSec));
  const [notifyAheadCount, setNotifyAheadCount] = useState(String(queue.notifyAheadCount));
  const [appointmentSlotMinutes, setAppointmentSlotMinutes] = useState(
    queue.appointmentSlotMinutes && queue.appointmentSlotMinutes > 0
      ? String(queue.appointmentSlotMinutes)
      : '',
  );
  const [appointmentOpenTime, setAppointmentOpenTime] = useState(
    queue.appointmentOpenTime ?? '09:00',
  );
  const [appointmentCloseTime, setAppointmentCloseTime] = useState(
    queue.appointmentCloseTime ?? '18:00',
  );
  const [appointmentCapacity, setAppointmentCapacity] = useState(
    String(queue.appointmentCapacity ?? 1),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const appointmentsEnabled = Number(appointmentSlotMinutes) > 0;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    // The edit modal is nested in the Settings profile form; keep this save local.
    event.stopPropagation();
    const avg = Number(avgServiceSec);
    const notify = Number(notifyAheadCount);
    const slotMinutes =
      appointmentSlotMinutes.trim() === '' ? 0 : Math.round(Number(appointmentSlotMinutes));
    const capacity =
      appointmentCapacity.trim() === '' ? 1 : Math.round(Number(appointmentCapacity));
    if (
      name.trim() === '' ||
      prefix.trim() === '' ||
      !Number.isFinite(avg) ||
      !Number.isFinite(notify) ||
      !Number.isFinite(slotMinutes) ||
      slotMinutes < 0
    ) {
      setError('Enter a name, a prefix and valid timing values.');
      return;
    }
    if (slotMinutes > 0) {
      if (!Number.isFinite(capacity) || capacity < 1) {
        setError('Bookings per slot must be at least 1.');
        return;
      }
      if (appointmentOpenTime >= appointmentCloseTime) {
        setError('Appointment open time must be before close time.');
        return;
      }
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await updateQueue(queue.id, {
        name: name.trim(),
        prefix: prefix.trim().toUpperCase(),
        isOpen,
        avgServiceSec: Math.round(avg),
        notifyAheadCount: Math.round(notify),
        appointmentSlotMinutes: slotMinutes,
        ...(slotMinutes > 0
          ? {
              appointmentOpenTime,
              appointmentCloseTime,
              appointmentCapacity: capacity,
            }
          : {}),
      });
      await onSaved();
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err, 'Could not save this queue.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className={styles.subForm} onSubmit={handleSubmit}>
      <div className={styles.formGrid}>
        <TextField
          id={`queue-name-${queue.id}`}
          label="Queue name"
          value={name}
          onChange={setName}
          required
        />
        <TextField
          id={`queue-prefix-${queue.id}`}
          label="Prefix"
          value={prefix}
          onChange={setPrefix}
          required
        />
        <TextField
          id={`queue-avg-${queue.id}`}
          label="Avg service (sec)"
          type="number"
          min={0}
          value={avgServiceSec}
          onChange={setAvgServiceSec}
        />
        <TextField
          id={`queue-notify-${queue.id}`}
          label="Notify ahead count"
          type="number"
          min={0}
          value={notifyAheadCount}
          onChange={setNotifyAheadCount}
        />
        <TextField
          id={`queue-appt-slot-${queue.id}`}
          label="Appointment slot (min)"
          type="number"
          min={0}
          value={appointmentSlotMinutes}
          onChange={setAppointmentSlotMinutes}
          placeholder="0 = off"
        />
        {appointmentsEnabled ? (
          <>
            <TextField
              id={`queue-appt-open-${queue.id}`}
              label="Open time"
              type="time"
              value={appointmentOpenTime}
              onChange={setAppointmentOpenTime}
            />
            <TextField
              id={`queue-appt-close-${queue.id}`}
              label="Close time"
              type="time"
              value={appointmentCloseTime}
              onChange={setAppointmentCloseTime}
            />
            <TextField
              id={`queue-appt-capacity-${queue.id}`}
              label="Bookings / slot"
              type="number"
              min={1}
              value={appointmentCapacity}
              onChange={setAppointmentCapacity}
            />
          </>
        ) : null}
      </div>
      <label className={styles.checkboxRow} htmlFor={`queue-open-${queue.id}`}>
        <input
          id={`queue-open-${queue.id}`}
          type="checkbox"
          checked={isOpen}
          onChange={(event) => setIsOpen(event.target.checked)}
        />
        <span>Queue is open</span>
      </label>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {saved ? (
        <p className={styles.success} role="status">
          Queue settings saved.
        </p>
      ) : null}
      <Button type="submit" variant="secondary" loading={saving}>
        Save queue
      </Button>
    </form>
  );
}

export function QueueCreateForm({ onCreated }: { onCreated: (queue: Queue) => Promise<void> }) {
  const [name, setName] = useState('');
  const [prefix, setPrefix] = useState('');
  const [avg, setAvg] = useState('');
  const [notify, setNotify] = useState('');
  const [appointmentSlotMinutes, setAppointmentSlotMinutes] = useState('');
  const [appointmentOpenTime, setAppointmentOpenTime] = useState('09:00');
  const [appointmentCloseTime, setAppointmentCloseTime] = useState('18:00');
  const [appointmentCapacity, setAppointmentCapacity] = useState('1');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const appointmentsEnabled = Number(appointmentSlotMinutes) > 0;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    // The create modal is nested in the Settings profile form; keep this save local.
    event.stopPropagation();
    if (name.trim() === '' || prefix.trim() === '') {
      return;
    }
    const slotMinutes =
      appointmentSlotMinutes.trim() === '' ? null : Math.round(Number(appointmentSlotMinutes));
    const capacity =
      appointmentCapacity.trim() === '' ? 1 : Math.round(Number(appointmentCapacity));
    if (slotMinutes !== null && (!Number.isFinite(slotMinutes) || slotMinutes < 0)) {
      setError('Appointment slot minutes must be zero or greater.');
      return;
    }
    if (slotMinutes !== null && slotMinutes > 0) {
      if (!Number.isFinite(capacity) || capacity < 1) {
        setError('Bookings per slot must be at least 1.');
        return;
      }
      if (appointmentOpenTime >= appointmentCloseTime) {
        setError('Appointment open time must be before close time.');
        return;
      }
    }
    setCreating(true);
    setError(null);
    try {
      const created = await createQueue({
        name: name.trim(),
        prefix: prefix.trim().toUpperCase(),
        ...(avg.trim() !== '' ? { avgServiceSec: Math.round(Number(avg)) } : {}),
        ...(notify.trim() !== '' ? { notifyAheadCount: Math.round(Number(notify)) } : {}),
        ...(slotMinutes !== null ? { appointmentSlotMinutes: slotMinutes } : {}),
        ...(slotMinutes !== null && slotMinutes > 0
          ? {
              appointmentOpenTime,
              appointmentCloseTime,
              appointmentCapacity: capacity,
            }
          : {}),
      });
      await onCreated(created);
    } catch (err) {
      setError(errorMessage(err, 'Could not create this queue.'));
    } finally {
      setCreating(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <div className={styles.formGrid}>
        <TextField
          id="new-queue-name"
          label="Queue name"
          value={name}
          onChange={setName}
          required
        />
        <TextField
          id="new-queue-prefix"
          label="Prefix"
          value={prefix}
          onChange={setPrefix}
          placeholder="A"
          required
        />
        <TextField
          id="new-queue-avg"
          label="Avg service (sec)"
          type="number"
          min={0}
          value={avg}
          onChange={setAvg}
        />
        <TextField
          id="new-queue-notify"
          label="Notify ahead count"
          type="number"
          min={0}
          value={notify}
          onChange={setNotify}
        />
        <TextField
          id="new-queue-appt-slot"
          label="Appointment slot (min)"
          type="number"
          min={0}
          value={appointmentSlotMinutes}
          onChange={setAppointmentSlotMinutes}
          placeholder="0 = off"
        />
        {appointmentsEnabled ? (
          <>
            <TextField
              id="new-queue-appt-open"
              label="Open time"
              type="time"
              value={appointmentOpenTime}
              onChange={setAppointmentOpenTime}
            />
            <TextField
              id="new-queue-appt-close"
              label="Close time"
              type="time"
              value={appointmentCloseTime}
              onChange={setAppointmentCloseTime}
            />
            <TextField
              id="new-queue-appt-capacity"
              label="Bookings / slot"
              type="number"
              min={1}
              value={appointmentCapacity}
              onChange={setAppointmentCapacity}
            />
          </>
        ) : null}
      </div>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <Button
        type="submit"
        block
        loading={creating}
        disabled={name.trim() === '' || prefix.trim() === ''}
      >
        Create queue
      </Button>
    </form>
  );
}

interface QueueRailProps {
  queues: Queue[];
  details: Record<string, QueueDetail>;
  activeQueueId: string | null;
  connected: boolean;
  busyAction: string | null;
  onSelect: (queueId: string) => void;
  onToggleOpen: (queue: Queue) => void;
}

function QueueRail({
  queues,
  details,
  activeQueueId,
  connected,
  busyAction,
  onSelect,
  onToggleOpen,
}: QueueRailProps) {
  const openCount = queues.filter((queue) => queue.isOpen).length;

  return (
    <aside className={styles.rail} aria-label="Active queues">
      <div className={styles.railHeader}>
        <h2 className={styles.railTitle}>Active Queues</h2>
        <span className={styles.railCount}>{openCount} OPEN</span>
      </div>
      {queues.length === 0 ? (
        <p className={styles.railEmpty}>No queues yet. Create one in Settings.</p>
      ) : (
        <ul className={styles.railList}>
          {queues.map((queue) => {
            const selected = queue.id === activeQueueId;
            const waiting = details[queue.id]?.waiting.length;
            return (
              <li
                key={queue.id}
                className={[styles.railItem, selected ? styles.railItemSelected : '']
                  .filter(Boolean)
                  .join(' ')}
              >
                <button
                  type="button"
                  className={styles.railSelect}
                  aria-pressed={selected}
                  onClick={() => onSelect(queue.id)}
                >
                  <span className={styles.railName}>{queue.name}</span>
                  <span className={styles.railWaiting}>
                    {waiting === undefined ? '— waiting' : `${waiting} waiting`}
                  </span>
                </button>
                <Switch
                  variant="pill"
                  checked={queue.isOpen}
                  onChange={() => onToggleOpen(queue)}
                  label={`Toggle ${queue.name} queue open or closed`}
                  onLabel="OPEN"
                  offLabel="CLOSED"
                  disabled={busyAction === `toggle-${queue.id}`}
                />
              </li>
            );
          })}
        </ul>
      )}
      <span
        className={[styles.connectionPill, connected ? styles.live : ''].filter(Boolean).join(' ')}
      >
        {connected ? 'LIVE' : 'Reconnecting…'}
      </span>
    </aside>
  );
}

interface CallNextCardProps {
  nextToken: QueueToken | null;
  busy: boolean;
  onCallNext: () => void;
}

function CallNextCard({ nextToken, busy, onCallNext }: CallNextCardProps) {
  const nextCode = nextToken?.tokenCode ?? '—';
  const hint = nextToken
    ? `Alerts ${nextToken.tokenCode} on TV board & SMS`
    : 'No one is waiting right now';

  return (
    <button
      type="button"
      className={[styles.callNext, !nextToken ? styles.callNextEmpty : '']
        .filter(Boolean)
        .join(' ')}
      onClick={onCallNext}
      disabled={!nextToken || busy}
    >
      <span className={styles.callNextTop}>
        <span className={styles.callNextKicker}>NEXT UP: {nextCode}</span>
        <Icon name="campaign" size="1.5rem" />
      </span>
      <span className={styles.callNextBody}>
        <span className={styles.callNextTitle}>{busy ? 'Calling…' : 'Call Next Customer'}</span>
        <span className={styles.callNextHint}>{hint}</span>
      </span>
    </button>
  );
}

interface ServingCardProps {
  token: QueueToken | null;
  now: number;
  busyAction: string | null;
  onMarkServed: () => void;
  onSkip: () => void;
}

function ServingCard({ token, now, busyAction, onMarkServed, onSkip }: ServingCardProps) {
  if (!token) {
    return (
      <article className={styles.servingCard}>
        <div className={styles.servingEmpty}>
          <span className={styles.servingLabel}>CURRENTLY SERVING</span>
          <p className={styles.servingEmptyText}>
            No one is being served. Call the next customer to begin.
          </p>
        </div>
      </article>
    );
  }

  const isCalled = token.status === 'CALLED';
  const sessionSeconds = secondsSince(token.servingAt ?? token.calledAt, now);
  const waitedBeforeCallSeconds = token.calledAt
    ? Math.max(0, Math.floor((Date.parse(token.calledAt) - Date.parse(token.createdAt)) / 1000))
    : null;
  const busy = busyAction === `serve-${token.id}` || busyAction === `complete-${token.id}`;
  const skipBusy = busyAction === `skip-${token.id}`;

  return (
    <article className={styles.servingCard}>
      <div className={styles.servingTop}>
        <div className={styles.servingIdentity}>
          <span className={styles.servingLabelRow}>
            <span className={styles.liveDot} aria-hidden="true" />
            <span className={styles.servingLabel}>
              {isCalled ? 'AWAITING CUSTOMER' : 'CURRENTLY SERVING'}
            </span>
          </span>
          <p className={styles.servingToken}>{token.tokenCode}</p>
          <p className={styles.servingCustomer}>
            {shortCustomerName(token.customerName)}
            {token.customerPhone ? ` · ${maskPhone(token.customerPhone)}` : ''}
          </p>
        </div>
        <div className={styles.servingMetrics}>
          <span className={styles.sessionPill}>Session: {formatSession(sessionSeconds)}</span>
          <span className={styles.waitedLine}>
            {waitedBeforeCallSeconds === null
              ? 'Just called'
              : `Waited ${formatMinutesShort(waitedBeforeCallSeconds)} before call`}
          </span>
        </div>
      </div>
      <div className={styles.servingActions}>
        <Button
          variant="primary"
          className={styles.markServed}
          onClick={onMarkServed}
          loading={busy}
        >
          <Icon name="check_circle" size="1.125rem" />
          {isCalled ? 'Mark Served' : 'Complete Service'}
        </Button>
        <Button
          variant="secondary"
          className={styles.skipNoShow}
          onClick={onSkip}
          loading={skipBusy}
          disabled={!isCalled}
          aria-label={isCalled ? 'Skip / No-Show' : 'Only a called customer can be skipped'}
        >
          <Icon name="person_off" size="1.125rem" />
          Skip / No-Show
        </Button>
      </div>
    </article>
  );
}

interface TokenListsProps {
  detail: QueueDetail;
  now: number;
  busyAction: string | null;
  listTab: ListKey;
  onListTabChange: (tab: ListKey) => void;
  onRecall: (token: QueueToken) => void;
}

function TokenLists({
  detail,
  now,
  busyAction,
  listTab,
  onListTabChange,
  onRecall,
}: TokenListsProps) {
  const renderListPanel = () => {
    if (listTab === 'waiting') {
      const waitSecondsList = detail.waiting.map(
        (token) => secondsSince(token.createdAt, now) ?? 0,
      );
      const maxWait = waitSecondsList.length > 0 ? Math.max(...waitSecondsList) : 0;

      return (
        <div role="tabpanel" aria-label="Waiting list">
          <div className={styles.tableHead}>
            <span>Token</span>
            <span>Customer</span>
            <span className={styles.colSource}>Source</span>
            <span className={styles.alignRight}>Wait Timer</span>
          </div>
          {detail.waiting.length === 0 ? (
            <p className={styles.boardEmpty}>No one waiting.</p>
          ) : (
            <ul className={styles.entryList}>
              {detail.waiting.map((token, index) => {
                const waitSec = waitSecondsList[index];
                const isLongest = maxWait > 0 && waitSec === maxWait;
                return (
                  <li key={token.id} className={styles.entryRow}>
                    <span className={styles.entryToken}>{token.tokenCode}</span>
                    <span className={styles.entryName}>
                      {shortCustomerName(token.customerName)}
                    </span>
                    <span className={[styles.entrySource, styles.colSource].join(' ')}>
                      {SOURCE_LABELS[token.source]}
                    </span>
                    <span
                      className={[
                        styles.entryTimer,
                        styles.alignRight,
                        isLongest ? styles.entryTimerHot : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      {formatDuration(waitSec)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      );
    }
    if (listTab === 'called') {
      return (
        <div role="tabpanel" aria-label="Called list">
          <div className={styles.tableHead}>
            <span>Token</span>
            <span>Customer</span>
            <span>Called At</span>
            <span className={styles.alignRight}>Status</span>
          </div>
          {detail.called.length === 0 ? (
            <p className={styles.boardEmpty}>No one called.</p>
          ) : (
            <ul className={styles.entryList}>
              {detail.called.map((token) => (
                <li key={token.id} className={styles.entryRow}>
                  <span className={styles.entryToken}>{token.tokenCode}</span>
                  <span className={styles.entryName}>{shortCustomerName(token.customerName)}</span>
                  <span className={styles.entryTimer}>
                    {token.calledAt ? formatClockTime(new Date(token.calledAt)) : '—'}
                  </span>
                  <span className={styles.alignRight}>
                    <StatusPill status={token.status} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }
    return (
      <div role="tabpanel" aria-label="Skipped list">
        <div className={styles.tableHead}>
          <span>Token</span>
          <span>Customer</span>
          <span>Skipped At</span>
          <span className={styles.alignRight}>Action</span>
        </div>
        {detail.skipped.length === 0 ? (
          <p className={styles.boardEmpty}>No skipped tokens.</p>
        ) : (
          <ul className={styles.entryList}>
            {detail.skipped.map((token) => (
              <li key={token.id} className={styles.entryRow}>
                <span className={[styles.entryToken, styles.entryTokenSkipped].join(' ')}>
                  {token.tokenCode}
                </span>
                <span className={styles.entryName}>{shortCustomerName(token.customerName)}</span>
                <span className={styles.entryTimer}>
                  {token.skippedAt ? formatClockTime(new Date(token.skippedAt)) : '—'}
                </span>
                <span className={styles.alignRight}>
                  <Button
                    variant="secondary"
                    className={styles.recallButton}
                    onClick={() => onRecall(token)}
                    loading={busyAction === `recall-${token.id}`}
                  >
                    Recall
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  return (
    <section className={styles.lists} aria-label="Queue entries">
      <div className={styles.listsHeader}>
        <div className={styles.listsTabs} role="tablist" aria-label="Queue status lists">
          <button
            type="button"
            role="tab"
            aria-selected={listTab === 'waiting'}
            className={[styles.listTab, listTab === 'waiting' ? styles.listTabActive : '']
              .filter(Boolean)
              .join(' ')}
            onClick={() => onListTabChange('waiting')}
          >
            Waiting List ({detail.waiting.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listTab === 'called'}
            className={[styles.listTab, listTab === 'called' ? styles.listTabActive : '']
              .filter(Boolean)
              .join(' ')}
            onClick={() => onListTabChange('called')}
          >
            Called List ({detail.called.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listTab === 'skipped'}
            className={[styles.listTab, listTab === 'skipped' ? styles.listTabActive : '']
              .filter(Boolean)
              .join(' ')}
            onClick={() => onListTabChange('skipped')}
          >
            Skipped List ({detail.skipped.length})
          </button>
        </div>
        <span className={styles.autoSynced}>AUTO-SYNCED</span>
      </div>

      {renderListPanel()}
    </section>
  );
}

interface LiveDeckProps {
  business: Business;
  onBusinessRefresh: () => Promise<Business>;
  onOpenSettings: () => void;
  onAnalyticsChange: (shop: AnalyticsShop | null) => void;
}

function LiveDeck({
  business,
  onBusinessRefresh,
  onOpenSettings,
  onAnalyticsChange,
}: LiveDeckProps) {
  const queues = business.queues ?? [];
  const [activeQueueId, setActiveQueueId] = useState<string | null>(queues[0]?.id ?? null);
  const [details, setDetails] = useState<Record<string, QueueDetail>>({});
  const [detailError, setDetailError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [listTab, setListTab] = useState<ListKey>('waiting');

  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');

  const now = useNow(1000);
  const lastSnapshotRef = useRef<string | null>(null);

  const activeQueue = queues.find((queue) => queue.id === activeQueueId) ?? queues[0] ?? null;
  const detail = activeQueue ? (details[activeQueue.id] ?? null) : null;
  const { snapshot, connected } = useQueueStream(activeQueue?.id ?? null, getBusinessToken());

  const queueIdsKey = queues.map((queue) => queue.id).join(',');

  const loadDetail = useCallback(async (queueId: string) => {
    try {
      const next = await fetchQueue(queueId);
      setDetails((prev) => ({ ...prev, [queueId]: next }));
      setDetailError(null);
    } catch (err) {
      setDetailError(errorMessage(err, 'Could not load this queue.'));
    }
  }, []);

  const refreshAnalytics = useCallback(async () => {
    try {
      const daily = await fetchDailyAnalytics(todayIso());
      onAnalyticsChange(daily.shop);
    } catch {
      onAnalyticsChange(null);
    }
  }, [onAnalyticsChange]);

  useEffect(() => {
    const ids = queueIdsKey === '' ? [] : queueIdsKey.split(',');
    ids.forEach((id) => {
      loadDetail(id);
    });
  }, [queueIdsKey, loadDetail]);

  useEffect(() => {
    refreshAnalytics();
  }, [refreshAnalytics]);

  useEffect(() => {
    if (snapshot === null || snapshot.queueId !== activeQueue?.id) {
      return;
    }
    if (snapshot.updatedAt === lastSnapshotRef.current) {
      return;
    }
    lastSnapshotRef.current = snapshot.updatedAt;
    loadDetail(snapshot.queueId);
    refreshAnalytics();
  }, [snapshot, activeQueue, loadDetail, refreshAnalytics]);

  const runAction = async (
    key: string,
    action: () => Promise<unknown>,
    refreshBusiness = false,
  ): Promise<boolean> => {
    setBusyAction(key);
    setActionError(null);
    try {
      await action();
      if (activeQueue) {
        await loadDetail(activeQueue.id);
      }
      if (refreshBusiness) {
        await onBusinessRefresh();
      }
      await refreshAnalytics();
      return true;
    } catch (err) {
      setActionError(errorMessage(err, 'That action failed.'));
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleCallNext = async () => {
    if (!activeQueue) {
      return;
    }
    await runAction('call-next', () => callNext(activeQueue.id));
  };

  const handleToggleOpen = async (queue: Queue) => {
    await runAction(
      `toggle-${queue.id}`,
      () => updateQueue(queue.id, { isOpen: !queue.isOpen }),
      true,
    );
  };

  const handleAddWalkIn = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeQueue || walkInName.trim() === '') {
      return;
    }
    const body: WalkInRequest = { displayName: walkInName.trim() };
    if (walkInPhone.trim() !== '') {
      body.phone = walkInPhone.trim();
    }
    const ok = await runAction(`walk-in`, () => addWalkIn(activeQueue.id, body));
    if (ok) {
      setWalkInOpen(false);
      setWalkInName('');
      setWalkInPhone('');
    }
  };

  const currentToken = detail ? (detail.serving[0] ?? detail.called[0] ?? null) : null;

  const handleMarkServed = async () => {
    if (!currentToken) {
      return;
    }
    if (currentToken.status === 'SERVING') {
      await runAction(`complete-${currentToken.id}`, () => completeToken(currentToken.id));
    } else {
      await runAction(`serve-${currentToken.id}`, () => serveToken(currentToken.id));
    }
  };

  const handleSkipCurrent = async () => {
    if (!currentToken || currentToken.status !== 'CALLED') {
      return;
    }
    await runAction(`skip-${currentToken.id}`, () => skipToken(currentToken.id));
  };

  const handleRecall = async (token: QueueToken) => {
    await runAction(`recall-${token.id}`, () => recallToken(token.id));
  };

  let activeQueueTitle = 'Queue';
  if (activeQueue) {
    activeQueueTitle = activeQueue.name.endsWith('Queue')
      ? activeQueue.name
      : `${activeQueue.name} Queue`;
  }

  return (
    <div className={styles.deckRoot}>
      {actionError ? (
        <p className={styles.error} role="alert">
          {actionError}
        </p>
      ) : null}
      {detailError ? (
        <p className={styles.error} role="alert">
          {detailError}
        </p>
      ) : null}

      <div className={styles.deckGrid}>
        <QueueRail
          queues={queues}
          details={details}
          activeQueueId={activeQueue?.id ?? null}
          connected={connected}
          busyAction={busyAction}
          onSelect={setActiveQueueId}
          onToggleOpen={handleToggleOpen}
        />

        <div className={styles.deckMain}>
          {queues.length === 0 ? (
            <EmptyState
              title="No queues yet"
              description="Create your first queue to start issuing tokens."
              action={<Button onClick={onOpenSettings}>Open Settings</Button>}
            />
          ) : (
            <>
              <div className={styles.deckHeader}>
                <div className={styles.deckHeading}>
                  <h2 className={styles.deckTitle}>{activeQueueTitle}</h2>
                  {activeQueue ? (
                    <span className={styles.deskBadge}>DESK {activeQueue.prefix}</span>
                  ) : null}
                </div>
                <Button
                  variant="secondary"
                  className={styles.walkInButton}
                  onClick={() => setWalkInOpen(true)}
                >
                  + Add Walk-in
                </Button>
              </div>

              {detail === null ? (
                <Spinner label="Loading queue" />
              ) : (
                <>
                  <div className={styles.heroGrid}>
                    <CallNextCard
                      nextToken={
                        detail.waiting.find((token) => token.id !== currentToken?.id) ?? null
                      }
                      busy={busyAction === 'call-next'}
                      onCallNext={handleCallNext}
                    />
                    <ServingCard
                      token={currentToken}
                      now={now}
                      busyAction={busyAction}
                      onMarkServed={handleMarkServed}
                      onSkip={handleSkipCurrent}
                    />
                  </div>

                  <TokenLists
                    detail={detail}
                    now={now}
                    busyAction={busyAction}
                    listTab={listTab}
                    onListTabChange={setListTab}
                    onRecall={handleRecall}
                  />
                </>
              )}
            </>
          )}
        </div>
      </div>

      <Modal open={walkInOpen} onClose={() => setWalkInOpen(false)} title="Add walk-in">
        <form className={styles.form} onSubmit={handleAddWalkIn}>
          <TextField
            id="walk-in-name"
            label="Customer name"
            value={walkInName}
            onChange={setWalkInName}
            required
          />
          <TextField
            id="walk-in-phone"
            label="Phone (optional)"
            type="tel"
            inputMode="tel"
            value={walkInPhone}
            onChange={setWalkInPhone}
          />
          <Button
            type="submit"
            block
            loading={busyAction === 'walk-in'}
            disabled={walkInName.trim() === ''}
          >
            Add to queue
          </Button>
        </form>
      </Modal>
    </div>
  );
}

interface MetricCardProps {
  label: string;
  value: string;
  tone: string;
  dot?: string;
}

function MetricCard({ label, value, tone, dot }: MetricCardProps) {
  return (
    <article className={styles.metricCard}>
      <div className={styles.metricTop}>
        <span className={styles.metricLabel}>{label}</span>
        {dot ? <span className={[styles.metricDot, dot].join(' ')} aria-hidden="true" /> : null}
      </div>
      <p className={[styles.metricValue, tone].join(' ')}>{value}</p>
    </article>
  );
}

interface AppointmentsAnalyticsPanelProps {
  business: Business;
}

function AppointmentsAnalyticsPanel({ business }: AppointmentsAnalyticsPanelProps) {
  const [date, setDate] = useState(todayIso());
  const [appointments, setAppointments] = useState<Appointment[] | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsDaily | null>(null);
  const [filter, setFilter] = useState<AppointmentFilter>('ALL');
  const [loading, setLoading] = useState(false);
  const [apptError, setApptError] = useState<string | null>(null);
  const [analyticsError, setAnalyticsError] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [checkedInTokens, setCheckedInTokens] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setApptError(null);
    setAnalyticsError(false);
    const [apptsResult, analyticsResult] = await Promise.allSettled([
      listMyAppointments(date),
      fetchDailyAnalytics(date),
    ]);
    if (apptsResult.status === 'fulfilled') {
      setAppointments(apptsResult.value);
    } else {
      setApptError(errorMessage(apptsResult.reason, 'Could not load appointments.'));
    }
    if (analyticsResult.status === 'fulfilled') {
      setAnalytics(analyticsResult.value);
    } else {
      setAnalyticsError(true);
    }
    setLoading(false);
  }, [date]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCheckIn = async (appointment: Appointment) => {
    setCheckingId(appointment.id);
    setApptError(null);
    setNotice(null);
    try {
      const result = await apiFetchAuthenticated<AppointmentCheckInResponse>(
        `/appointments/${appointment.id}/check-in`,
        { method: 'POST' },
      );
      setCheckedInTokens((prev) => ({ ...prev, [appointment.id]: result.token.tokenCode }));
      setNotice(
        `Checked in ${shortCustomerName(appointment.customerName)} as ${result.token.tokenCode}.`,
      );
      await loadAll();
    } catch (err) {
      setApptError(errorMessage(err, 'Could not check in this appointment.'));
    } finally {
      setCheckingId(null);
    }
  };

  const visibleAppointments = (appointments ?? []).filter(
    (appointment) => filter === 'ALL' || appointment.status === filter,
  );

  const hourly = readHourly(analytics);
  const chartHours = selectChartHours(hourly);
  const hourlyByHour = new Map(hourly.map((point) => [point.hour, point]));
  const hasServedHourly = hourly.some((point) => point.served > 0);
  const hasActivity = hourly.some((point) => point.served > 0 || point.skipped > 0);
  const maxServed = Math.max(
    1,
    ...chartHours.map((hour) => {
      const point = hourlyByHour.get(hour);
      return hasServedHourly ? (point?.served ?? 0) : (point?.skipped ?? 0);
    }),
  );
  const peakHour = chartHours.reduce((best, hour) => {
    const point = hourlyByHour.get(hour);
    const bestPoint = hourlyByHour.get(best);
    const val = hasServedHourly ? (point?.served ?? 0) : (point?.skipped ?? 0);
    const bestVal = hasServedHourly ? (bestPoint?.served ?? 0) : (bestPoint?.skipped ?? 0);
    return val > bestVal ? hour : best;
  }, chartHours[0]);
  const firstChartHour = String(chartHours[0]).padStart(2, '0');
  const lastChartHour = String(chartHours[chartHours.length - 1]).padStart(2, '0');

  return (
    <div className={styles.stack}>
      <section className={styles.analyticsSection} aria-label="Daily analytics summary">
        {analyticsError ? (
          <p className={styles.error} role="alert">
            Could not load analytics for this day.
          </p>
        ) : null}

        <div className={styles.metricGrid}>
          <MetricCard
            label="SERVED TODAY"
            value={analytics ? String(analytics.shop.served) : '—'}
            tone={styles.metricServed}
            dot={styles.dotEmerald}
          />
          <MetricCard
            label="SKIPPED TODAY"
            value={analytics ? String(analytics.shop.skipped) : '—'}
            tone={styles.metricSkipped}
            dot={styles.dotVermilion}
          />
          <MetricCard
            label="AVG WAIT TIME"
            value={analytics ? formatDuration(analytics.shop.avgWaitSec) : '—'}
            tone={styles.metricNeutral}
          />
          <MetricCard
            label="WALK-INS VS ONLINE"
            value={analytics ? `${analytics.shop.walkIns} / ${analytics.shop.online}` : '—'}
            tone={styles.metricNeutral}
          />
        </div>
      </section>

      <div className={styles.apptAnalyticsSplit}>
        <section className={styles.card} aria-labelledby="heading-appointments">
          <div className={styles.apptHeader}>
            <div className={styles.apptHeading}>
              <h2 id="heading-appointments" className={styles.cardTitle}>
                Today&#39;s Scheduled Appointments
              </h2>
              <label className={styles.dateField} htmlFor="appointments-date">
                <span className={styles.srOnly}>Appointment date</span>
                <input
                  id="appointments-date"
                  className={styles.dateInput}
                  type="date"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </label>
            </div>
            <div className={styles.filterChips} role="tablist" aria-label="Filter appointments">
              {appointmentFilterOptions.map((option) => {
                const selected = option.value === filter;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className={[styles.filterChip, selected ? styles.filterChipActive : '']
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => setFilter(option.value)}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {apptError ? (
            <p className={styles.error} role="alert">
              {apptError}
            </p>
          ) : null}
          {notice ? (
            <p className={styles.success} role="status">
              {notice}
            </p>
          ) : null}

          {loading && appointments === null ? <Spinner label="Loading appointments" /> : null}

          {appointments !== null && visibleAppointments.length === 0 ? (
            <p className={styles.boardEmpty}>
              {filter === 'ALL'
                ? 'No appointments scheduled for this day.'
                : `No ${APPOINTMENT_STATUS_LABEL[filter].toLowerCase()} appointments for this day.`}
            </p>
          ) : null}

          {visibleAppointments.length > 0 ? (
            <div role="table" aria-label="Scheduled appointments" className={styles.apptList}>
              <div role="rowgroup" className={styles.apptList}>
                {visibleAppointments.map((appointment) => {
                  const isBooked = appointment.status === 'BOOKED';
                  const issuedToken =
                    (appointment as Appointment & { tokenCode?: string }).tokenCode ??
                    checkedInTokens[appointment.id];
                  return (
                    <div key={appointment.id} role="row" className={styles.aptRow}>
                      <div role="cell" className={styles.aptRowLeft}>
                        <span className={styles.apptTime}>
                          {formatAppointmentTime(appointment.slotStart)}
                        </span>
                        <div className={styles.aptIdentity}>
                          <span className={styles.apptName}>
                            {shortCustomerName(appointment.customerName)}
                            {appointment.customerPhone
                              ? ` • ${maskPhone(appointment.customerPhone)}`
                              : ''}
                          </span>
                          <span className={styles.apptQueue}>{appointment.queueName ?? '—'}</span>
                        </div>
                      </div>

                      <div role="cell" className={styles.aptRowRight}>
                        <span
                          className={[
                            styles.apptStatus,
                            APPOINTMENT_STATUS_TONE[appointment.status],
                          ].join(' ')}
                        >
                          {APPOINTMENT_STATUS_LABEL[appointment.status]}
                        </span>
                        {isBooked ? (
                          <Button
                            className={styles.checkInButton}
                            onClick={() => handleCheckIn(appointment)}
                            loading={checkingId === appointment.id}
                          >
                            Check In → Issue Token
                          </Button>
                        ) : null}
                        {!isBooked && issuedToken ? (
                          <span className={styles.apptTokenCode}>Token {issuedToken}</span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </section>

        <section className={styles.analyticsRail} aria-labelledby="heading-breakdown">
          <article className={styles.card} aria-labelledby="heading-breakdown">
            <div className={styles.cardHeadDivider}>
              <h2 id="heading-breakdown" className={styles.cardTitle}>
                Queue Breakdown
              </h2>
            </div>
            {analytics === null || analytics.queues.length === 0 ? (
              <p className={styles.boardEmpty}>No queue activity for this day.</p>
            ) : (
              <div className={styles.apptTableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th scope="col">Queue</th>
                      <th scope="col" className={styles.alignRight}>
                        Served
                      </th>
                      <th scope="col" className={styles.alignRight}>
                        Skipped
                      </th>
                      <th scope="col" className={styles.alignRight}>
                        Avg Wait
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.queues.map((entry) => (
                      <tr key={entry.queueId}>
                        <td className={styles.breakdownName}>{entry.queueName}</td>
                        <td className={[styles.breakdownNum, styles.alignRight].join(' ')}>
                          {entry.served}
                        </td>
                        <td className={[styles.breakdownMuted, styles.alignRight].join(' ')}>
                          {entry.skipped}
                        </td>
                        <td className={[styles.breakdownNum, styles.alignRight].join(' ')}>
                          {formatDuration(entry.avgWaitSec)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>

          <article className={styles.card} aria-labelledby="heading-hourly">
            <div className={[styles.cardHeadDivider, styles.chartHeader].join(' ')}>
              <h3 id="heading-hourly" className={styles.cardTitle}>
                Hourly Flow (UTC)
              </h3>
              <span className={styles.peakLabel}>
                {hasActivity ? `PEAK ${String(peakHour).padStart(2, '0')}:00 UTC` : 'NO ACTIVITY'}
              </span>
            </div>
            {analytics === null ? (
              <p className={styles.boardEmpty}>No hourly data for this day.</p>
            ) : (
              <div
                className={styles.chart}
                style={{ gridTemplateColumns: `repeat(${chartHours.length}, minmax(0, 1fr))` }}
                role="img"
                aria-label={`Hourly served tokens bar chart (UTC) from ${firstChartHour}:00 to ${lastChartHour}:00`}
              >
                {chartHours.map((hour) => {
                  const point = hourlyByHour.get(hour);
                  const served = point?.served ?? 0;
                  const skipped = point?.skipped ?? 0;
                  const barCount = hasServedHourly ? served : skipped;
                  const isPeak = barCount > 0 && hour === peakHour;
                  const heightPct =
                    barCount > 0 ? Math.max(12, Math.round((barCount / maxServed) * 100)) : 0;
                  return (
                    <div key={hour} className={styles.chartCol}>
                      <span
                        className={[styles.chartValue, isPeak ? styles.chartValuePeak : '']
                          .filter(Boolean)
                          .join(' ')}
                      >
                        {served}
                      </span>
                      <div className={styles.chartTrack}>
                        <div
                          className={[
                            styles.chartBar,
                            barCount === 0 ? styles.chartBarEmpty : '',
                            isPeak ? styles.chartBarPeak : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          style={{ height: barCount > 0 ? `${heightPct}%` : '2px' }}
                        >
                          {hasServedHourly && skipped > 0 && served > 0 ? (
                            <span
                              className={styles.chartSkipped}
                              style={{
                                height: `${Math.round((skipped / Math.max(served, 1)) * 100)}%`,
                              }}
                            />
                          ) : null}
                        </div>
                      </div>
                      <span
                        className={[styles.chartLabel, isPeak ? styles.chartValuePeak : '']
                          .filter(Boolean)
                          .join(' ')}
                      >
                        {`${String(hour).padStart(2, '0')}h`}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </article>
        </section>
      </div>

      <p className={styles.meta}>
        {business.category} · {business.address}
      </p>
    </div>
  );
}

interface PosterContentProps {
  business: Business;
}

/** QR poster body shared by the Settings card and the header modal. */
export function PosterContent({ business }: PosterContentProps) {
  const [copied, setCopied] = useState(false);
  const [posterError, setPosterError] = useState<string | null>(null);
  const qrContainerRef = useRef<HTMLDivElement | null>(null);
  const queues = business.queues ?? [];
  const defaultQueue = queues.find((queue) => queue.isOpen) ?? queues[0];
  const [selectedQueueId, setSelectedQueueId] = useState<string>(defaultQueue?.id ?? '');
  const activeQueue = queues.find((queue) => queue.id === selectedQueueId) ?? defaultQueue;
  const joinUrl = `${window.location.origin}/s/${business.slug}`;

  useEffect(() => {
    if (!copied) {
      return undefined;
    }
    const id = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(id);
  }, [copied]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadPdf = () => {
    const svg = qrContainerRef.current?.querySelector('svg');
    if (!svg) {
      setPosterError('Unable to prepare the QR poster PDF. Please try again.');
      return;
    }
    try {
      setPosterError(null);
      downloadQrPosterPdf({
        svg,
        businessName: business.name,
        businessSlug: business.slug,
        queueName: activeQueue?.name,
      });
    } catch {
      setPosterError('Unable to generate the QR poster PDF. Please try again.');
    }
  };

  return (
    <article className={styles.poster}>
      <div ref={qrContainerRef} className={styles.posterQr}>
        <QrCode value={joinUrl} size={96} title={`QR code for /s/${business.slug}`} />
      </div>
      <div className={styles.posterBody}>
        <div className={styles.posterBrand}>
          <Logo size="sm" />
        </div>
        <p className={styles.posterHint}>
          Download an A4 print poster and place it at your reception desk so walk-in customers can
          scan to join.
        </p>
        {queues.length > 1 ? (
          <label
            htmlFor={`poster-queue-${business.id}`}
            className={[styles.field, styles.posterQueueField].join(' ')}
          >
            <span className={styles.label}>Queue label on poster</span>
            <select
              id={`poster-queue-${business.id}`}
              className={styles.input}
              value={activeQueue?.id ?? ''}
              onChange={(event) => setSelectedQueueId(event.target.value)}
            >
              {queues.map((queue) => (
                <option key={queue.id} value={queue.id}>
                  {queue.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {posterError ? (
          <p className={styles.error} role="alert">
            {posterError}
          </p>
        ) : null}
        <div className={styles.posterActions}>
          <Button variant="secondary" onClick={handleDownloadPdf}>
            <Icon name="picture_as_pdf" size="1rem" />
            Download Print Poster (PDF)
          </Button>
          <Button variant="secondary" onClick={handleCopy}>
            <Icon name="content_copy" size="1rem" />
            {copied ? 'Copied' : 'Copy Link'}
          </Button>
        </div>
      </div>
    </article>
  );
}

interface SettingsPanelProps {
  business: Business;
  onBusinessSaved: (business: Business) => void;
  onQueuesChanged: () => Promise<Business>;
}

export function SettingsPanel({ business, onBusinessSaved, onQueuesChanged }: SettingsPanelProps) {
  const [name, setName] = useState(business.name);
  const [category, setCategory] = useState(business.category);
  const [address, setAddress] = useState(business.address);
  const [directoryListed, setDirectoryListed] = useState(business.directoryListed);
  const [geofenceEnabled, setGeofenceEnabled] = useState(business.geofenceEnabled);
  const [geofenceRadiusM, setGeofenceRadiusM] = useState(
    business.geofenceRadiusM && business.geofenceRadiusM > 0 ? business.geofenceRadiusM : 250,
  );
  const [latitude, setLatitude] = useState(
    business.latitude !== null && business.latitude !== undefined ? String(business.latitude) : '',
  );
  const [longitude, setLongitude] = useState(
    business.longitude !== null && business.longitude !== undefined
      ? String(business.longitude)
      : '',
  );
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const [editQueue, setEditQueue] = useState<Queue | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const queues = business.queues ?? [];
  const categories: string[] = BUSINESS_CATEGORIES.includes(
    business.category as (typeof BUSINESS_CATEGORIES)[number],
  )
    ? [...BUSINESS_CATEGORIES]
    : [business.category, ...BUSINESS_CATEGORIES];

  const coordinates = formatCoordinates(
    parseCoordinate(latitude, -90, 90),
    parseCoordinate(longitude, -180, 180),
  );

  const handleDirectoryToggle = async (next: boolean) => {
    const previous = directoryListed;
    setDirectoryListed(next);
    setError(null);
    try {
      const updated = await updateMyBusiness({ directoryListed: next });
      onBusinessSaved(updated);
    } catch (err) {
      setDirectoryListed(previous);
      setError(errorMessage(err, 'Could not update directory visibility.'));
    }
  };

  const handleGeofenceToggle = async (next: boolean) => {
    const previous = geofenceEnabled;
    setError(null);
    if (next) {
      const lat = parseCoordinate(latitude, -90, 90);
      const lng = parseCoordinate(longitude, -180, 180);
      if (lat === null || lng === null) {
        setError(
          'Enter shop latitude and longitude (or use current location) before enabling geo-fencing.',
        );
        return;
      }
      setGeofenceEnabled(true);
      try {
        const updated = await updateMyBusiness({
          geofenceEnabled: true,
          geofenceRadiusM,
          latitude: lat,
          longitude: lng,
        });
        onBusinessSaved(updated);
      } catch (err) {
        setGeofenceEnabled(previous);
        setError(errorMessage(err, 'Could not update geo-fencing.'));
      }
      return;
    }
    setGeofenceEnabled(false);
    try {
      const updated = await updateMyBusiness({ geofenceEnabled: false });
      onBusinessSaved(updated);
    } catch (err) {
      setGeofenceEnabled(previous);
      setError(errorMessage(err, 'Could not update geo-fencing.'));
    }
  };

  const handleUseCurrentLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationError('Location is not available in this browser.');
      return;
    }
    setLocating(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLatitude(position.coords.latitude.toFixed(6));
        setLongitude(position.coords.longitude.toFixed(6));
        setLocating(false);
      },
      () => {
        setLocationError('Could not get your location. Enter coordinates manually.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleRadiusSelect = async (value: number) => {
    const previous = geofenceRadiusM;
    setGeofenceRadiusM(value);
    setError(null);
    try {
      const updated = await updateMyBusiness({ geofenceRadiusM: value });
      onBusinessSaved(updated);
    } catch (err) {
      setGeofenceRadiusM(previous);
      setError(errorMessage(err, 'Could not update the allowed radius.'));
    }
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === '' || address.trim() === '') {
      setError('Enter a shop name and address.');
      return;
    }
    const lat = parseCoordinate(latitude, -90, 90);
    const lng = parseCoordinate(longitude, -180, 180);
    if (latitude.trim() !== '' && lat === null) {
      setError('Latitude must be a number between -90 and 90.');
      return;
    }
    if (longitude.trim() !== '' && lng === null) {
      setError('Longitude must be a number between -180 and 180.');
      return;
    }
    if (geofenceEnabled && (lat === null || lng === null)) {
      setError('Enter shop latitude and longitude before enabling geo-fencing.');
      return;
    }
    const body: BusinessUpdateRequest = {
      name: name.trim(),
      category,
      address: address.trim(),
      directoryListed,
      geofenceEnabled,
    };
    if (lat !== null) {
      body.latitude = lat;
    }
    if (lng !== null) {
      body.longitude = lng;
    }
    if (geofenceEnabled) {
      body.geofenceRadiusM = geofenceRadiusM;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await updateMyBusiness(body);
      onBusinessSaved(updated);
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err, 'Could not save business settings.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className={styles.stack} onSubmit={handleSave}>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {saved ? (
        <p className={styles.success} role="status">
          Settings saved.
        </p>
      ) : null}

      <div className={styles.settingsGrid}>
        <div className={styles.settingsColumn}>
          <section className={styles.card} aria-labelledby="heading-shop-profile">
            <div className={styles.cardHeadRow}>
              <h2 id="heading-shop-profile" className={styles.cardTitle}>
                Shop Profile &amp; Discovery
              </h2>
              <span className={styles.verifiedBadge}>VERIFIED</span>
            </div>
            <div className={styles.formGrid}>
              <TextField
                id="settings-name"
                label="Shop name"
                value={name}
                onChange={setName}
                required
              />
              <label className={styles.field} htmlFor="settings-category">
                <span className={styles.label}>Category</span>
                <select
                  id="settings-category"
                  className={styles.input}
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                >
                  {categories.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <TextField
              id="settings-address"
              label="Address"
              value={address}
              onChange={setAddress}
              required
            />
            <div className={styles.switchRow}>
              <div className={styles.switchCopy}>
                <span className={styles.switchTitle}>List in Public QueUp Directory</span>
                <span className={styles.switchHint}>
                  Allow nearby customers to discover and join queues online.
                </span>
              </div>
              <Switch
                variant="pill"
                checked={directoryListed}
                onChange={handleDirectoryToggle}
                label="List in Public QueUp Directory"
              />
            </div>
          </section>

          <section className={styles.card} aria-labelledby="heading-multi-queue">
            <div className={styles.cardHeadRow}>
              <h2 id="heading-multi-queue" className={styles.cardTitle}>
                Multi-Queue Configuration
              </h2>
              <Button variant="secondary" size="md" onClick={() => setCreateOpen(true)}>
                + Create Queue
              </Button>
            </div>
            {queues.length === 0 ? (
              <p className={styles.boardEmpty}>No queues yet.</p>
            ) : (
              <ul className={styles.queueConfigList}>
                {queues.map((queue) => (
                  <li key={queue.id} className={styles.queueConfigRow}>
                    <div className={styles.queueConfigCopy}>
                      <span className={styles.queueConfigName}>{queue.name}</span>
                      <span className={styles.queueConfigMeta}>
                        Prefix {queue.prefix} • Notify {queue.notifyAheadCount} ahead •{' '}
                        {formatMinutesShort(queue.avgServiceSec)} avg
                      </span>
                    </div>
                    <Button
                      variant="secondary"
                      size="md"
                      onClick={() => setEditQueue(queue)}
                      aria-label={`Edit ${queue.name}`}
                    >
                      <Icon name="edit" size="1rem" />
                      Edit
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className={styles.settingsColumn}>
          <section className={styles.card} aria-labelledby="heading-geofence">
            <div className={styles.cardHeadRow}>
              <h2 id="heading-geofence" className={styles.cardTitle}>
                Proximity Geo-Fencing
              </h2>
              <span className={styles.onSiteBadge}>ON-SITE CHECK</span>
            </div>
            <div className={styles.switchRow}>
              <span className={styles.switchTitle}>
                Require customers to be near shop to join online
              </span>
              <Switch
                variant="pill"
                checked={geofenceEnabled}
                onChange={handleGeofenceToggle}
                label="Require customers to be near shop to join online"
              />
            </div>

            <div className={styles.formGrid}>
              <TextField
                id="settings-latitude"
                label="Latitude"
                type="number"
                step={0.000001}
                value={latitude}
                onChange={setLatitude}
                placeholder="37.7749"
              />
              <TextField
                id="settings-longitude"
                label="Longitude"
                type="number"
                step={0.000001}
                value={longitude}
                onChange={setLongitude}
                placeholder="-122.4194"
              />
            </div>
            <div>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={handleUseCurrentLocation}
                loading={locating}
              >
                <Icon name="my_location" size="1rem" />
                Use current location
              </Button>
            </div>
            {locationError ? (
              <p className={styles.error} role="alert">
                {locationError}
              </p>
            ) : null}

            <div className={styles.coordsCard}>
              <div className={styles.coordsLeft}>
                <Icon name="my_location" size="1.25rem" />
                <div className={styles.coordsCopy}>
                  <span className={styles.coordsLabel}>Shop Coordinates</span>
                  <span className={styles.coordsValue}>{coordinates}</span>
                </div>
              </div>
              <span
                className={[
                  styles.lockedBadge,
                  geofenceEnabled ? styles.lockedActive : styles.lockedInactive,
                ].join(' ')}
              >
                {geofenceEnabled ? 'LOCKED' : 'UNLOCKED'}
              </span>
            </div>

            <div className={styles.radiusBlock}>
              <span className={styles.label}>Allowed Radius</span>
              <div
                className={styles.radiusGroup}
                role="radiogroup"
                aria-label="Allowed geo-fence radius"
              >
                {RADIUS_OPTIONS.map((option) => {
                  const active = geofenceRadiusM === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={[styles.radiusPill, active ? styles.radiusPillActive : '']
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => handleRadiusSelect(option.value)}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <p className={styles.switchHint}>Walk-ins added by staff bypass geo-fencing.</p>
          </section>

          <section className={styles.card} aria-labelledby="heading-qr-poster">
            <div className={styles.cardHeadRow}>
              <h2 id="heading-qr-poster" className={styles.cardTitle}>
                Shop QR Code &amp; Poster
              </h2>
              <span className={styles.qrPath}>/s/{business.slug}</span>
            </div>
            <PosterContent business={business} />
          </section>
        </div>
      </div>

      <div className={styles.saveBar}>
        <Button type="submit" variant="primary" size="lg" loading={saving}>
          Save Settings
        </Button>
      </div>

      <Modal
        open={editQueue !== null}
        onClose={() => setEditQueue(null)}
        title={editQueue ? `Edit ${editQueue.name}` : 'Edit queue'}
        size="lg"
      >
        {editQueue ? (
          <QueueSettingsForm
            queue={editQueue}
            onSaved={async () => {
              await onQueuesChanged();
              setEditQueue(null);
            }}
          />
        ) : null}
      </Modal>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create queue" size="lg">
        <QueueCreateForm
          onCreated={async () => {
            await onQueuesChanged();
            setCreateOpen(false);
          }}
        />
      </Modal>
    </form>
  );
}

function QrPosterModal({
  open,
  onClose,
  business,
}: {
  open: boolean;
  onClose: () => void;
  business: Business;
}) {
  return (
    <Modal open={open} onClose={onClose} title="Shop QR Code & Poster" size="lg">
      <PosterContent business={business} />
    </Modal>
  );
}

interface OperatorConsoleProps {
  initialBusiness: Business;
  onLogout: () => void;
}

function OperatorConsole({ initialBusiness, onLogout }: OperatorConsoleProps) {
  const [business, setBusiness] = useState<Business>(initialBusiness);
  const [tab, setTab] = useState<ViewKey>('deck');
  const [qrOpen, setQrOpen] = useState(false);
  const [liveKpi, setLiveKpi] = useState<AnalyticsShop | null>(null);

  const refreshBusiness = useCallback(async () => {
    const updated = await fetchMyBusiness();
    setBusiness(updated);
    return updated;
  }, []);

  const headerTitle = (
    <div className={styles.headerTitleGroup}>
      <h1 className={styles.shopTitle}>{business.name}</h1>
      {tab === 'deck' ? (
        <div className={styles.headerKpis} aria-label="Daily summary metrics">
          <span className={[styles.headerKpiPill, styles.summaryServed].join(' ')}>
            Served: {liveKpi ? liveKpi.served : '—'}
          </span>
          <span className={[styles.headerKpiPill, styles.summarySkipped].join(' ')}>
            Skipped: {liveKpi ? liveKpi.skipped : '—'}
          </span>
          <span className={[styles.headerKpiPill, styles.summaryWait].join(' ')}>
            Avg Wait: {liveKpi ? formatMinutesShort(liveKpi.avgWaitSec) : '—'}
          </span>
        </div>
      ) : null}
    </div>
  );

  const controlDeck = (
    <div className={styles.controlDeck}>
      <a
        className={styles.headerAction}
        href={`/tv/${business.slug}`}
        target="_blank"
        rel="noreferrer"
      >
        <Icon name="open_in_new" size="1rem" />
        <span>Open TV Board</span>
      </a>
      <button
        type="button"
        className={styles.headerAction}
        onClick={() => setQrOpen(true)}
        aria-label="Download QR Poster"
      >
        <Icon name="qr_code_2" size="1rem" />
        <span>Download QR Poster</span>
      </button>
      <button type="button" className={styles.signOut} onClick={onLogout}>
        <Icon name="logout" size="1rem" />
        <span>Sign Out</span>
      </button>
    </div>
  );

  const headerNav = (
    <div className={styles.subnavTabs} role="tablist" aria-label="Dashboard views">
      {viewOptions.map((option) => {
        const active = option.value === tab;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={[styles.subnavTab, active ? styles.subnavTabActive : '']
              .filter(Boolean)
              .join(' ')}
            onClick={() => setTab(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className={styles.operatorShell}>
      <div className={styles.operatorHeader}>
        <AppHeader
          variant="operator"
          title={headerTitle}
          actions={controlDeck}
          subnav={headerNav}
        />
      </div>
      <div className={styles.operatorBody}>
        <div className={styles.tabBody}>
          {tab === 'deck' ? (
            <LiveDeck
              business={business}
              onBusinessRefresh={refreshBusiness}
              onOpenSettings={() => setTab('settings')}
              onAnalyticsChange={setLiveKpi}
            />
          ) : null}
          {tab === 'appointments' ? <AppointmentsAnalyticsPanel business={business} /> : null}
          {tab === 'settings' ? (
            <SettingsPanel
              business={business}
              onBusinessSaved={setBusiness}
              onQueuesChanged={refreshBusiness}
            />
          ) : null}
        </div>
      </div>
      <QrPosterModal open={qrOpen} onClose={() => setQrOpen(false)} business={business} />
    </div>
  );
}

function DashboardBody({ auth }: { auth: BusinessAuth }) {
  const { business, loading, logout } = auth;
  const [signedOutNotice, setSignedOutNotice] = useState(false);

  const handleLogout = useCallback(() => {
    setSignedOutNotice(true);
    logout();
  }, [logout]);

  if (loading && !business) {
    return <Spinner label="Signing in…" />;
  }

  if (business) {
    return <OperatorConsole initialBusiness={business} onLogout={handleLogout} />;
  }

  return (
    <div className={styles.operatorShell}>
      <div className={styles.operatorHeader}>
        <AppHeader variant="operator" backTo="/" />
      </div>
      <main className={styles.authMain}>
        <AuthView
          auth={auth}
          signedOutNotice={signedOutNotice}
          onClearNotice={() => setSignedOutNotice(false)}
        />
      </main>
    </div>
  );
}

/**
 * Business Dashboard — operator console.
 *
 * Owns the owner auth gate and a three-tab workspace: the live queue control
 * deck (Call next / Serve / Skip / Recall / +Walk-in), appointments plus daily
 * analytics, and shop / queue / geo-fence settings with a printable QR poster.
 */
export default function DashboardPage() {
  const auth = useBusinessAuth();

  return (
    <div className={styles.page}>
      <DashboardBody auth={auth} />
      <BrandFooter variant="wide" />
    </div>
  );
}
