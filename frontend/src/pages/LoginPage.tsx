import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useCustomerAuth } from '@/hooks/useCustomerAuth';
import AppHeader from '@/components/layout/AppHeader';
import Button from '@/components/Button';
import OtpInput from '@/components/OtpInput';
import styles from './LoginPage.module.css';

/**
 * Customer PWA — one-time OTP login + remembered profile.
 *
 * Owner: Wave-1 worker A (Customer PWA). Phone → code → optional name, backed by
 * `useCustomerAuth`; the saved name powers one-tap joins, and a safe `returnTo`
 * destination is honoured after a successful verify.
 */
export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login, sendOtp, setRememberedName } = useCustomerAuth();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSendCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    const result = await sendOtp(phone.trim());
    setSubmitting(false);
    if (result.ok) {
      setSent(true);
    } else {
      setError(result.error);
    }
  };

  const handleVerify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    const trimmedName = name.trim();
    const result = await login(phone.trim(), code, trimmedName || undefined);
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

  return (
    <div>
      <AppHeader />
      <main className="page">
        <div className={styles.card}>
          <h1>Log in to QueUp</h1>
          <p className={styles.meta}>
            We&apos;ll text you a one-time code. No password needed — and your name is remembered
            for one-tap joins.
          </p>

          {!sent ? (
            <form className={styles.form} onSubmit={handleSendCode}>
              <label className={styles.field} htmlFor="phone">
                <span className={styles.label}>Phone number</span>
                <input
                  id="phone"
                  className={styles.input}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="+1 555 0100"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                />
              </label>
              {error ? (
                <p className={styles.error} role="alert">
                  {error}
                </p>
              ) : null}
              <Button
                type="submit"
                block
                loading={submitting}
                disabled={phone.trim().length < 5 || submitting}
              >
                Send code
              </Button>
            </form>
          ) : (
            <form className={styles.form} onSubmit={handleVerify}>
              <div className={styles.field}>
                <span id="otp-code-label" className={styles.label}>
                  Enter the 6-digit code
                </span>
                <OtpInput
                  id="otp-code"
                  labelledBy="otp-code-label"
                  value={code}
                  onChange={setCode}
                  autoFocus
                  disabled={submitting}
                />
              </div>
              <label className={styles.field} htmlFor="display-name">
                <span className={styles.label}>Name (so staff can call you)</span>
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
              {error ? (
                <p className={styles.error} role="alert">
                  {error}
                </p>
              ) : null}
              <Button
                type="submit"
                block
                loading={submitting}
                disabled={code.length !== 6 || submitting}
              >
                Verify &amp; continue
              </Button>
              <button
                type="button"
                className={styles.backLink}
                onClick={() => {
                  setSent(false);
                  setCode('');
                  setError(null);
                }}
              >
                ← Use a different number
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
