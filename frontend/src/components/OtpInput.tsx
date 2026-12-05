import { useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import styles from './OtpInput.module.css';

export interface OtpInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Optional "enter" handler fired when the code reaches the full length. */
  onSubmit?: (code: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  length?: number;
  /** id forwarded to the real input, for `<label htmlFor>` association. */
  id?: string;
  /** id of a text element to announce as this field's accessible name. */
  labelledBy?: string;
  /** Optional ref forwarded to the underlying input for programmatic focus. */
  inputRef?: RefObject<HTMLInputElement | null>;
}

/**
 * 6-digit OTP field. One real (screen-reader friendly) input sits transparently
 * over six visual tick slots, so typing, pasting and mobile numeric keyboards
 * all work naturally, and automated tests can drive `getByLabelText('OTP code')`.
 */
export default function OtpInput({
  value,
  onChange,
  onSubmit,
  disabled = false,
  autoFocus = false,
  length = 6,
  id,
  labelledBy,
  inputRef: externalRef,
}: OtpInputProps) {
  const internalRef = useRef<HTMLInputElement>(null);
  const inputRef = externalRef ?? internalRef;
  const [focused, setFocused] = useState(false);

  const digits = Array.from({ length }, (_, index) => value[index] ?? '');
  const activeIndex = focused && !disabled ? Math.min(value.length, length - 1) : -1;

  const handleChange = (next: string) => {
    const cleaned = next.replace(/\D/g, '').slice(0, length);
    onChange(cleaned);
    if (onSubmit && cleaned.length === length) {
      onSubmit(cleaned);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && value.length === length) {
      onSubmit?.(value);
    }
  };

  function focusInput() {
    inputRef.current?.focus();
  }

  return (
    <div
      className={styles.root}
      role="presentation"
      onClick={focusInput}
      onKeyDown={(event) => {
        if (event.target === inputRef.current) {
          return;
        }
        const { key } = event;
        if (/^[0-9]$/.test(key)) {
          event.preventDefault();
          handleChange(`${value}${key}`);
        } else if (key === 'Backspace') {
          event.preventDefault();
          onChange(value.slice(0, -1));
        }
      }}
    >
      <div className={styles.slots} aria-hidden="true">
        {/* eslint-disable react/no-array-index-key -- slot position is its identity */}
        {digits.map((digit, index) => (
          <span
            key={index}
            className={[styles.slot, index === activeIndex ? styles.active : '']
              .filter(Boolean)
              .join(' ')}
          >
            {digit || <span className={styles.placeholder}>•</span>}
          </span>
        ))}
        {/* eslint-enable react/no-array-index-key */}
      </div>
      <input
        ref={inputRef}
        className={styles.input}
        aria-label={labelledBy ? undefined : 'OTP code'}
        aria-labelledby={labelledBy}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={length}
        pattern="[0-9]*"
        value={value}
        disabled={disabled}
        // The 6-digit code entry is the page's single primary action; auto-focusing
        // it is the conventional (and expected) keyboard/mobile experience.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus={autoFocus}
        id={id}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(event) => handleChange(event.target.value)}
        onKeyDown={handleKeyDown}
      />
    </div>
  );
}
