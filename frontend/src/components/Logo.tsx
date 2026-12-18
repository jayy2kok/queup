import { Link } from 'react-router-dom';
import styles from './Logo.module.css';

export interface LogoProps {
  /** Where the wordmark links; omit for a plain (board/footer) mark. */
  to?: string;
  tone?: 'light' | 'dark';
  /** Visual scale matching customer mobile ('sm'), operator bar ('md'), or TV board ('lg'). */
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Exact Bricolage Grotesque (weight 800) capital "Q" glyph contour normalized to 0..100,
 * paired inside the horizontal perforated ticket stub for the Meridian Ticket mark.
 */
export const BRICOLAGE_Q_PATH =
  'M87.2 97.3Q78.4 99.1 72.2 99.5Q66.1 100 61.4 99.5Q56.6 99.1 52.2 98.1Q47.7 97.2 42.6 96.3Q37.4 95.3 30.4 94.8Q23.4 94.4 13.2 94.8L13.2 79.5Q16.3 79.7 21.1 79.7Q25.8 79.6 31.3 79.2Q36.7 78.8 42.1 78.1Q47.5 77.4 52 76.3Q56.5 75.2 59.1 73.7L59.1 72.1Q49.5 74.9 41.9 74.8Q34.4 74.7 28.8 72.1Q23.2 69.6 19.7 64.9Q16.2 60.2 14.5 53.9Q12.7 47.5 12.7 40Q12.7 31.5 15 24.2Q17.4 16.9 22.1 11.5Q26.8 6.1 33.8 3Q40.8 0 50.3 0Q62 0 70.3 4.8Q78.5 9.6 82.9 18.5Q87.3 27.4 87.3 39.8Q87.3 51.1 84.1 58.6Q81 66.2 75.4 70.8Q69.8 75.5 62.3 78Q54.7 80.6 46 81.6L46 83.3Q52.4 84 57.7 84.4Q62.9 84.9 67.7 84.9Q72.5 84.9 77.2 84.3Q81.9 83.7 87.2 82.3L87.2 97.3ZM50.4 65.9Q56.5 65.9 60.5 63.2Q64.5 60.4 66.4 54.9Q68.3 49.4 68.3 41.1Q68.3 32.6 66.3 26.8Q64.2 21.1 60.1 18.1Q55.9 15.1 49.7 15.1Q43.9 15.1 39.8 18Q35.8 20.8 33.8 26.5Q31.8 32.1 31.8 40.5Q31.8 48.9 33.8 54.6Q35.9 60.3 40.1 63.1Q44.3 65.9 50.4 65.9Z';

/** QueUp Meridian Ticket lockup — perforated ticket-stub Bricolage Q badge + Bricolage wordmark. */
export default function Logo({ to, tone = 'light', size = 'md' }: LogoProps) {
  const content = (
    <span
      className={[styles.logo, styles[size], tone === 'dark' ? styles.dark : '']
        .filter(Boolean)
        .join(' ')}
    >
      <span className={styles.badge} aria-hidden="true">
        <svg className={styles.mark} viewBox="0 0 24 24" fill="none">
          <path
            d="M2 6C2 5.17157 2.67157 4.5 3.5 4.5H20.5C21.3284 4.5 22 5.17157 22 6V9.3C20.5088 9.3 19.3 10.5088 19.3 12C19.3 13.4912 20.5088 14.7 22 14.7V18C22 18.8284 21.3284 19.5 20.5 19.5H3.5C2.67157 19.5 2 18.8284 2 18V14.7C3.49117 14.7 4.7 13.4912 4.7 12C4.7 10.5088 3.49117 9.3 2 9.3V6Z"
            fill="#FFFFFF"
          />
          <g transform="translate(6.25, 6.75) scale(0.115)">
            <path d={BRICOLAGE_Q_PATH} fill="#D94826" fillRule="evenodd" />
          </g>
        </svg>
      </span>
      <span className={styles.wordmark}>QueUp</span>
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
