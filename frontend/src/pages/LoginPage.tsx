import { useState } from 'react';
import AppHeader from '@/components/layout/AppHeader';
import Button from '@/components/Button';
import OtpInput from '@/components/OtpInput';
import styles from './LoginPage.module.css';

/**
 * Customer PWA — one-time OTP login + remembered profile.
 *
 * Owner: Wave-1 worker A (Customer PWA). Stub for the phone → code → save-name
 * flow; worker wires `useCustomerAuth` (sendOtp / login) and the remembered
 * display name for one-tap joins. Any `?returnTo=` query param should be
 * respected when navigating after a successful verify.
 */
export default function LoginPage() {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);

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
            <form
              className={styles.form}
              onSubmit={(event) => {
                event.preventDefault();
                // Worker A: call sendOtp(phone), then reveal the code step.
                setSent(true);
              }}
            >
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
              <Button type="submit" block disabled={phone.trim().length < 5}>
                Send code
              </Button>
            </form>
          ) : (
            <form
              className={styles.form}
              onSubmit={(event) => {
                event.preventDefault();
                // Worker A: call login(phone, code, name) then navigate to `returnTo`.
              }}
            >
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
                />
              </div>
              <Button type="submit" block disabled={code.length !== 6}>
                Verify &amp; continue
              </Button>
              <button
                type="button"
                className={styles.backLink}
                onClick={() => {
                  setSent(false);
                  setCode('');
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
