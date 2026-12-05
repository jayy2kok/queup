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
  /** Verified identity text (e.g. "Hi, Maya • Verified"); renders the green-dot pill verbatim. */
  identity?: string | null;
  /** Optional left-side title/metrics content beside the wordmark (operator variant). */
  title?: ReactNode;
  /** Optional secondary navigation row rendered inside the header bar. */
  subnav?: ReactNode;
}

/**
 * QueUp top bar: tracked mono wordmark, optional back arrow, verified
 * identity pill and the light/dark toggle — matching the Stitch mockups.
 */
export default function AppHeader({
  variant = 'default',
  actions,
  backTo,
  identity,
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
            <span className={styles.identity}>
              <span className={styles.dot} aria-hidden="true" />
              {identity}
            </span>
          ) : null}
          {actions}
          <ThemeToggle shape={isOperator ? 'square' : 'circle'} />
        </div>
      </div>
      {subnav ? <div className={styles.subnav}>{subnav}</div> : null}
    </header>
  );
}
