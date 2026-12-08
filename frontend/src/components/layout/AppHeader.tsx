import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Icon from '@/components/Icon';
import ThemeToggle from '@/components/ThemeToggle';
import styles from './AppHeader.module.css';

export interface AppHeaderProps {
  /** Layout variant: customer mobile column ('default') or full-width operator bar ('operator'). */
  variant?: 'default' | 'operator';
  /** Right-side actions (e.g. a live status pill). */
  actions?: ReactNode;
  /** Render a back arrow linking here (shop / booking pages). */
  backTo?: string;
  /** Verified identity text (e.g. "Hi, Maya"); renders the green-dot pill. */
  identity?: string | null;
  /** Optional sign-out callback paired with the verified identity capsule. */
  onSignOut?: () => void;
  /** Optional sign-in route rendered when the customer is signed out. */
  signInTo?: string;
  /** Optional left-side title/metrics content beside the wordmark (operator variant). */
  title?: ReactNode;
  /** Optional secondary navigation row rendered inside the header bar. */
  subnav?: ReactNode;
}

/**
 * QueUp top bar: tracked mono wordmark, optional back arrow, verified
 * identity capsule with sign-out (or sign-in link), and the light/dark toggle.
 */
export default function AppHeader({
  variant = 'default',
  actions,
  backTo,
  identity,
  onSignOut,
  signInTo,
  title,
  subnav,
}: AppHeaderProps) {
  const isOperator = variant === 'operator';
  return (
    <header
      className={[styles.header, isOperator ? styles.operator : ''].filter(Boolean).join(' ')}
    >
      <div className={styles.inner}>
        <div className={styles.left}>
          {backTo ? (
            <Link to={backTo} className={styles.backButton} aria-label="Back">
              <Icon name="arrow_back" size="0.9375rem" />
            </Link>
          ) : null}
          <Link to="/" className={styles.wordmark} aria-label="QueUp home">
            QueUp
          </Link>
          {title}
        </div>
        <div className={styles.right}>
          {identity ? (
            <div className={styles.identityCapsule}>
              <span className={styles.identity}>
                <span className={styles.dot} aria-hidden="true" />
                <span className={styles.identityText}>{identity}</span>
              </span>
              {onSignOut ? (
                <button
                  type="button"
                  className={styles.signOutButton}
                  onClick={onSignOut}
                  aria-label="Sign out"
                  title="Sign out"
                >
                  <Icon name="logout" size="0.875rem" />
                  <span>Sign out</span>
                </button>
              ) : null}
            </div>
          ) : null}
          {!identity && signInTo ? (
            <Link to={signInTo} className={styles.signInLink}>
              Sign in
            </Link>
          ) : null}
          {actions}
          <ThemeToggle shape={isOperator ? 'square' : 'circle'} />
        </div>
      </div>
      {subnav ? <div className={styles.subnav}>{subnav}</div> : null}
    </header>
  );
}
