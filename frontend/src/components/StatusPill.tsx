import type { TokenStatus } from '@/lib/format';
import { TOKEN_STATUS_LABELS } from '@/lib/format';
import styles from './StatusPill.module.css';

export interface StatusPillProps {
  status: TokenStatus;
  /** Optional custom label; defaults to the canonical label for the status. */
  label?: string;
  /** Larger variant for the TV board / live ticket hero. */
  hero?: boolean;
  /** Show the status indicator dot; defaults to false for SKIPPED and true otherwise. */
  showDot?: boolean;
}

const TONE: Record<TokenStatus, string> = {
  WAITING: styles.waiting,
  CALLED: styles.called,
  SERVING: styles.serving,
  SERVED: styles.served,
  SKIPPED: styles.skipped,
  CANCELLED: styles.cancelled,
};

/** Small status badge mapping a token status to the Civic Swiss Ticket palette. */
export default function StatusPill({ status, label, hero = false, showDot }: StatusPillProps) {
  const tone = TONE[status];
  const renderDot = showDot ?? status !== 'SKIPPED';
  return (
    <span
      className={[styles.pill, tone, hero ? styles.hero : ''].filter(Boolean).join(' ')}
      role="status"
    >
      {renderDot ? <span className={styles.dot} aria-hidden="true" /> : null}
      {label ?? TOKEN_STATUS_LABELS[status]}
    </span>
  );
}
