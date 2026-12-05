import type { TokenStatus } from '@/lib/format';
import { TOKEN_STATUS_LABELS } from '@/lib/format';
import styles from './StatusPill.module.css';

export interface StatusPillProps {
  status: TokenStatus;
  /** Optional custom label; defaults to the canonical label for the status. */
  label?: string;
  /** Larger variant for the TV board / live ticket hero. */
  hero?: boolean;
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
export default function StatusPill({ status, label, hero = false }: StatusPillProps) {
  const tone = TONE[status];
  return (
    <span
      className={[styles.pill, tone, hero ? styles.hero : ''].filter(Boolean).join(' ')}
      role="status"
    >
      <span className={styles.dot} aria-hidden="true" />
      {label ?? TOKEN_STATUS_LABELS[status]}
    </span>
  );
}
