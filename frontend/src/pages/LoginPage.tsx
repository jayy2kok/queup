import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  INDIA_COUNTRY_CODE,
  OTP_RESEND_SECONDS,
  formatOtpCountdown,
  parseIndiaPhone,
  sanitizeIndiaDigits,
  validateDisplayName,
} from '@/lib/otp';
import { useCustomerAuth } from '@/hooks/useCustomerAuth';
import AppHeader from '@/components/layout/AppHeader';
import BrandFooter from '@/components/layout/BrandFooter';
import Button from '@/components/Button';
import Icon from '@/components/Icon';
import OtpInput from '@/components/OtpInput';
import styles from './LoginPage.module.css';

type LoginStep = 'otp' | 'name';

/**
 * Customer PWA — one-time OTP login + conditional name capture.
 *
 * Step 1 verifies the customer's phone via 6-digit OTP. Returning customers
 * who already have a saved `displayName` in PostgreSQL proceed straight to
 * `returnTo` (single-step login). First-time customers without a saved name are
 * prompted once in Step 2 before continuing, and anyone can edit their name
 * later by clicking their name pill in the top header.
 */
export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    customer,
    loading: authLoading,
    login,
    logout,
    sendOtp,
    setRememberedName,
    updateDisplayName,
  } = useCustomerAuth();
  const otpInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const sendOtpPromiseRef = useRef<Promise<{ ok: boolean; error?: string }> | null>(null);
  const [step, setStep] = useState<LoginStep>('otp');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [sent, setSent] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const requestPhone = parseIndiaPhone(phone);
  const returnTo = searchParams.get('returnTo');
  const safeDestination =
    returnTo && returnTo.startsWith('/') && !returnTo.startsWith('/login') ? returnTo : '/';

  // Restart the countdown from a fresh OTP; the timeout stops itself at zero.
  useEffect(() => {
    if (!sent || secondsLeft === 0) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setSecondsLeft((previous) => previous - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [sent, secondsLeft]);

  useEffect(() => {
    if (step === 'name') {
      window.setTimeout(() => nameInputRef.current?.focus(), 0);
    }
  }, [step]);

  const handleSendOtp = async () => {
    if (!requestPhone) {
      return;
    }
    setError(null);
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
      setError(result.error);
    }
  };

  const handleResend = async () => {
    if (!requestPhone) {
      return;
    }
    setError(null);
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
      setError(result.error);
    }
  };

  const handleVerify = async (event: FormEvent<HTMLFormElement>) => {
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
    setError(null);
    setSubmitting(true);
    if (sendOtpPromiseRef.current) {
      const otpResult = await sendOtpPromiseRef.current;
      if (!otpResult.ok) {
        setSubmitting(false);
        setError(otpResult.error ?? 'Failed to send verification code');
        return;
      }
    }
    const result = await login(requestPhone, code);
    if (!result.ok) {
      setSubmitting(false);
      setError(result.error);
      return;
    }
    const existingName = result.auth.customer.displayName?.trim() ?? '';
    if (existingName) {
      setRememberedName(existingName);
      navigate(safeDestination, { replace: true });
      return;
    }
    setName('');
    setStep('name');
    setSubmitting(false);
  };

  const handleSaveName = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    const validationError = validateDisplayName(trimmed);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    setSubmitting(true);
    const result = await updateDisplayName(trimmed);
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    navigate(safeDestination, { replace: true });
  };

  const handleSwitchAccount = async () => {
    setError(null);
    setCode('');
    setName('');
    setStep('otp');
    setSent(false);
    setSecondsLeft(0);
    await logout();
  };

  const headerIdentity = customer ? `Hi, ${customer.displayName || 'Verified'}` : null;

  let mainContent: ReactNode;
  if (
    customer &&
    !submitting &&
    (step === 'name' || (!authLoading && !customer.displayName?.trim()))
  ) {
    mainContent = (
      <>
        <section className={styles.intro} aria-label="Profile name setup">
          <h1 className={styles.title}>What should we call you?</h1>
          <p className={styles.subtitle}>
            This is saved to your profile for queue callouts and ticket initials. You can update it
            anytime from the top bar.
          </p>
        </section>

        <form className={styles.card} onSubmit={handleSaveName}>
          <div className={styles.field}>
            <label className={styles.field} htmlFor="display-name">
              <span className={styles.label}>Your Name</span>
              <input
                ref={nameInputRef}
                id="display-name"
                className={styles.input}
                type="text"
                autoComplete="name"
                placeholder="Maya Patel"
                value={name}
                onChange={(event) => {
                  const nextName = event.target.value;
                  setName(nextName);
                  setError(nextName.trim() ? validateDisplayName(nextName) : null);
                }}
              />
            </label>
            <p className={styles.helper}>
              Used for queue callouts &amp; ticket initials · letters/numbers only, max 35 chars
            </p>
          </div>

          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            block
            className={styles.cta}
            loading={submitting}
            disabled={submitting}
          >
            Save &amp; Continue
          </Button>
        </form>
      </>
    );
  } else if (!authLoading && customer && !submitting) {
    mainContent = (
      <section className={styles.card} aria-label="Active customer session">
        <div className={styles.sessionBadgeRow}>
          <span className={styles.sessionBadge}>
            <span className={styles.sessionDot} aria-hidden="true" />
            VERIFIED SESSION
          </span>
        </div>
        <div className={styles.intro}>
          <h1 className={styles.title}>Signed in as {customer.displayName || customer.phone}</h1>
          <p className={styles.subtitle}>
            Your verified session ({customer.phone}) is cached on this device for one-tap queue
            joins.
          </p>
        </div>
        <div className={styles.sessionActions}>
          <Button
            type="button"
            variant="primary"
            size="lg"
            block
            onClick={() => navigate(safeDestination, { replace: true })}
          >
            Continue
          </Button>
          <Button type="button" variant="secondary" block onClick={handleSwitchAccount}>
            Sign out &amp; switch number
          </Button>
        </div>
      </section>
    );
  } else {
    mainContent = (
      <>
        <section className={styles.intro} aria-label="One-time verification intro">
          <h1 className={styles.title}>Verify once to join queues</h1>
          <p className={styles.subtitle}>
            We remember your login on this device so you never repeat OTP on future visits.
          </p>
        </section>

        <form className={styles.card} onSubmit={handleVerify}>
          <div className={styles.field}>
            <span id="phone-label" className={styles.label}>
              Phone Number
            </span>
            <div className={styles.phoneRow}>
              <span id="country-code" className={styles.countryCode} aria-label="Country code">
                {INDIA_COUNTRY_CODE}
              </span>
              <input
                id="phone"
                className={styles.phoneInput}
                type="tel"
                inputMode="numeric"
                pattern="\d{10}"
                autoComplete="tel-national"
                aria-labelledby="phone-label"
                placeholder="9876543210"
                value={phone}
                onChange={(event) => setPhone(sanitizeIndiaDigits(event.target.value, phone))}
              />
              <button
                type="button"
                className={styles.sendButton}
                onClick={handleSendOtp}
                disabled={!requestPhone || sendingOtp || submitting}
              >
                {sendingOtp ? 'Sending…' : 'Send OTP'}
              </button>
            </div>
          </div>

          <div className={styles.divider} aria-hidden="true" />

          <div className={styles.field}>
            <div className={styles.otpHeader}>
              <span id="otp-code-label" className={styles.label}>
                Verification Code
              </span>
              {sent && secondsLeft > 0 ? (
                <span className={styles.timer}>
                  Resend code in {formatOtpCountdown(secondsLeft)}
                </span>
              ) : null}
              {sent && secondsLeft === 0 ? (
                <button
                  type="button"
                  className={styles.resendButton}
                  onClick={handleResend}
                  disabled={resending || sendingOtp}
                >
                  {resending ? 'Sending…' : 'Resend code'}
                </button>
              ) : null}
            </div>
            <OtpInput
              id="otp-code"
              labelledBy="otp-code-label"
              inputRef={otpInputRef}
              value={code}
              onChange={setCode}
              disabled={submitting}
            />
          </div>

          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            block
            className={styles.cta}
            loading={submitting}
            disabled={!requestPhone || code.length !== 6 || submitting}
          >
            Verify OTP
          </Button>
        </form>

        <footer className={styles.footer}>
          <Icon name="visibility_off" size="0.8125rem" />
          <p>Your phone number is hidden from public TV boards</p>
        </footer>
      </>
    );
  }

  return (
    <div className={styles.page}>
      <AppHeader
        backTo="/"
        identity={headerIdentity}
        currentName={customer?.displayName ?? ''}
        onUpdateName={customer ? updateDisplayName : undefined}
        onSignOut={
          customer
            ? () => {
                handleSwitchAccount().catch(() => undefined);
              }
            : undefined
        }
      />
      <main className={styles.main}>{mainContent}</main>
      <BrandFooter />
    </div>
  );
}
