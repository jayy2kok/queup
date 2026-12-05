import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import styles from './Button.module.css';

export interface ButtonProps {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'md' | 'lg';
  /** Render as a react-router link to this destination instead of a <button>. */
  to?: string;
  type?: 'button' | 'submit';
  block?: boolean;
  disabled?: boolean;
  loading?: boolean;
  className?: string;
  style?: CSSProperties;
  onClick?: () => void;
  'aria-label'?: string;
}

/**
 * QueUp button. Primary uses the signal vermilion for the single dominant action
 * ("Join Queue", "Login"), secondary is the outline control, ghost is quiet and
 * danger signals destructive/irreversible actions (Leave queue).
 */
export default function Button({
  children,
  variant = 'primary',
  size = 'md',
  to,
  type = 'button',
  block = false,
  disabled = false,
  loading = false,
  className,
  style,
  onClick,
  'aria-label': ariaLabel,
}: ButtonProps) {
  const classes = [
    styles.button,
    styles[variant],
    size === 'lg' ? styles.large : styles.md,
    block ? styles.block : '',
    loading || disabled ? styles.disabled : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  if (to) {
    return (
      <Link
        to={to}
        className={classes}
        style={style}
        onClick={onClick}
        aria-label={ariaLabel}
        aria-disabled={disabled || loading}
      >
        {children}
      </Link>
    );
  }

  return (
    <button
      type={type === 'submit' ? 'submit' : 'button'}
      className={classes}
      style={style}
      onClick={onClick}
      disabled={disabled || loading}
      aria-label={ariaLabel}
      aria-busy={loading || undefined}
    >
      {loading ? <span className={styles.spinner} aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
