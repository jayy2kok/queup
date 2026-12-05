import { Link } from 'react-router-dom';
import styles from './Logo.module.css';

export interface LogoProps {
  /** Where the wordmark links; omit for a plain (footer/board) mark. */
  to?: string;
  tone?: 'light' | 'dark';
}

/** QueUp wordmark — Space Grotesk with the signal-vermilion dot marking the “Q”. */
export default function Logo({ to, tone = 'light' }: LogoProps) {
  const isDark = tone === 'dark';
  const content = (
    <span className={[styles.logo, isDark ? styles.dark : ''].filter(Boolean).join(' ')}>
      Que<span className={styles.dot}>Up</span>
    </span>
  );

  if (to) {
    return (
      <Link to={to} className={styles.link} aria-label="QueUp home">
        {content}
      </Link>
    );
  }
  return content;
}
