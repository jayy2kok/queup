import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useCustomerAuth } from '@/hooks/useCustomerAuth';
import AppHeader from '@/components/layout/AppHeader';
import Button from '@/components/Button';
import Icon from '@/components/Icon';
import OtpInput from '@/components/OtpInput';
import styles from './LoginPage.module.css';

/** Seconds the resend link stays disabled after an OTP request (mockup: 00:42). */
const RESEND_SECONDS = 42;

function formatCountdown(totalSeconds: number): string {
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

/**
 * Customer PWA — one-time OTP login + remembered profile.
 *
 * Phone → code → optional name, backed by `useCustomerAuth`; the saved name
 * powers one-tap joins, and a safe `returnTo` destination is honoured after a
 * successful verify. Layout mirrors the "Verify once to join queues" mockup.
 */
export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login, sendOtp, setRememberedName } = useCustomerAuth();
  const [phone, setPhone] = useState('');
  const [countryCode, setCountryCode] = useState('+1');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Accept either a full international number (existing behaviour, used by the
  // e2e suite) or a national number prefixed with the selected dial code.
  const trimmedPhone = phone.trim();
  const requestPhone = trimmedPhone.startsWith('+')
    ? trimmedPhone
    : `${countryCode}${trimmedPhone}`;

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

  const handleSendCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    const result = await sendOtp(requestPhone);
    setSubmitting(false);
    if (result.ok) {
      setSent(true);
      setCode('');
      setSecondsLeft(RESEND_SECONDS);
    } else {
      setError(result.error);
    }
  };

  const handleResend = async () => {
    setError(null);
    setResending(true);
    const result = await sendOtp(requestPhone);
    setResending(false);
    if (result.ok) {
      setCode('');
      setSecondsLeft(RESEND_SECONDS);
    } else {
      setError(result.error);
    }
  };

  const handleVerify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    const trimmedName = name.trim();
    const result = await login(requestPhone, code, trimmedName || undefined);
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.auth.customer.displayName) {
      setRememberedName(result.auth.customer.displayName);
    }
    const returnTo = searchParams.get('returnTo');
    let destination = '/';
    if (returnTo && returnTo.startsWith('/') && !returnTo.startsWith('/login')) {
      destination = returnTo;
    }
    navigate(destination, { replace: true });
  };

  const handleUseDifferentNumber = () => {
    setSent(false);
    setCode('');
    setError(null);
    setSecondsLeft(0);
  };

  return (
    <div className={styles.page}>
      <AppHeader />
      <main className={styles.main}>
        <section className={styles.intro} aria-label="One-time verification intro">
          <h1 className={styles.title}>Verify once to join queues</h1>
          <p className={styles.subtitle}>
            We remember your login on this device so you never repeat OTP on future visits.
          </p>
        </section>

        {!sent ? (
          <form className={styles.card} onSubmit={handleSendCode}>
            <div className={styles.field}>
              <span id="phone-label" className={styles.label}>
                Phone Number
              </span>
              <div className={styles.phoneRow}>
                <select
                  id="country-code"
                  aria-label="Country code"
                  className={styles.countryCode}
                  value={countryCode}
                  onChange={(event) => setCountryCode(event.target.value)}
                >
                  <option value="+1">+1</option>
                  <option value="+44">+44</option>
                  <option value="+91">+91</option>
                </select>
                <input
                  id="phone"
                  className={styles.phoneInput}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  aria-labelledby="phone-label"
                  placeholder="415 555 0192"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                />
                <Button
                  type="submit"
                  variant="primary"
                  className={styles.sendButton}
                  loading={submitting}
                  disabled={phone.trim().length < 5 || submitting}
                >
                  Send OTP
                </Button>
              </div>
            </div>
            {error ? (
              <p className={styles.error} role="alert">
                {error}
              </p>
            ) : null}
          </form>
        ) : (
          <form className={styles.card} onSubmit={handleVerify}>
            <div className={styles.field}>
              <div className={styles.otpHeader}>
                <span id="otp-code-label" className={styles.label}>
                  Verification Code
                </span>
                {secondsLeft > 0 ? (
                  <span className={styles.timer}>
                    Resend code in {formatCountdown(secondsLeft)}
                  </span>
                ) : (
                  <button
                    type="button"
                    className={styles.resendButton}
                    onClick={handleResend}
                    disabled={resending}
                  >
                    {resending ? 'Sending…' : 'Resend code'}
                  </button>
                )}
              </div>
              <div className={styles.otpWrapper}>
                <OtpInput
                  id="otp-code"
                  labelledBy="otp-code-label"
                  value={code}
                  onChange={setCode}
                  autoFocus
                  disabled={submitting}
                />
              </div>
            </div>

            <div className={styles.divider} aria-hidden="true" />

            <div className={styles.field}>
              <label className={styles.field} htmlFor="display-name">
                <span className={styles.label}>Your Name</span>
                <input
                  id="display-name"
                  className={styles.input}
                  type="text"
                  autoComplete="name"
                  placeholder="Maya Patel"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <p className={styles.helper}>Used for queue callouts &amp; ticket initials</p>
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
              disabled={code.length !== 6 || submitting}
            >
              Verify &amp; Save Profile
            </Button>
            <button type="button" className={styles.backLink} onClick={handleUseDifferentNumber}>
              ← Use a different number
            </button>
          </form>
        )}

        <footer className={styles.footer}>
          <Icon name="lock" size="1rem" />
          <p>Your phone number is hidden from public TV boards</p>
        </footer>
      </main>
    </div>
  );
}
