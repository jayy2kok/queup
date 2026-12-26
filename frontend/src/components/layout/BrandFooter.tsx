import styles from './BrandFooter.module.css';

export const JM360_SITE_URL = 'https://jm360.in';
export const JM360_FEEDBACK_MAILTO = 'mailto:queup@jm360.in?subject=QueUp%20Feedback';

export interface BrandFooterProps {
  /** Column alignment matching narrow customer pages ('narrow') or wide operator/404 pages ('wide'). */
  variant?: 'narrow' | 'wide';
}

/**
 * JM360 Wayfinder Compass Mark (from D:\git\wiki\topics\brand\raw\assets\logo\logo-mark.svg).
 * Uses CSS classes so the meridian arcs and center dot adapt between light canvas and `.dark` mode.
 */
function Jm360CompassMark() {
  return (
    <svg className={styles.mark} viewBox="0 0 200 200" fill="none" aria-hidden="true">
      <g className={styles.markArcs} strokeWidth="15" strokeLinecap="round">
        <path d="M175.2 127.4 A80 80 0 0 1 127.4 175.2" />
        <path d="M72.6 175.2 A80 80 0 0 1 24.8 127.4" />
        <path d="M24.8 72.6 A80 80 0 0 1 72.6 24.8" />
        <path d="M127.4 24.8 A80 80 0 0 1 175.2 72.6" />
      </g>
      <path
        className={styles.markStar}
        d="M100 28 L118 82 L172 100 L118 118 L100 172 L82 118 L28 100 L82 82 Z"
        strokeWidth="6"
        strokeLinejoin="round"
      />
      <circle className={styles.markDot} cx="100" cy="100" r="12" />
    </svg>
  );
}

/**
 * Subtle JM360 Wayfinder attribution and feedback footer rendered below QueUp pages
 * (excluding the `/tv/:slug` lobby board). Clicking JM360 opens `https://jm360.in`
 * in a new tab; clicking Send feedback opens an email draft to `queup@jm360.in`.
 */
export default function BrandFooter({ variant = 'narrow' }: BrandFooterProps) {
  return (
    <footer
      className={[styles.footer, variant === 'wide' ? styles.wide : ''].filter(Boolean).join(' ')}
      aria-label="JM360 company and feedback"
    >
      <div className={styles.inner}>
        <span className={styles.attribution}>
          Built by{' '}
          <a
            href={JM360_SITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.brandLink}
            aria-label="JM360 (opens in a new tab)"
            title="Visit jm360.in"
          >
            <Jm360CompassMark />
            <span className={styles.wordmark}>JM360</span>
          </a>
        </span>
        <span className={styles.separator} aria-hidden="true">
          ·
        </span>
        <a
          href={JM360_FEEDBACK_MAILTO}
          className={styles.feedbackLink}
          title="Send feedback to queup@jm360.in"
        >
          Send feedback
        </a>
      </div>
    </footer>
  );
}
