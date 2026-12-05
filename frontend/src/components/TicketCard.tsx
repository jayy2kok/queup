import type { ReactNode } from 'react';
import styles from './TicketCard.module.css';

export interface TicketCardProps {
  children: ReactNode;
  /** Signal-vermilion accents for the "your turn" state. */
  accent?: boolean;
  /** Remove the built-in padding so sections can supply their own. */
  flush?: boolean;
  className?: string;
}

/**
 * The perforated QueUp ticket — the signature live card used by the customer
 * token, the booking pass, and the TV board. The left/right edges are notched
 * (railroad-ticket perforation) so the card reads instantly as a ticket.
 */
export default function TicketCard({
  children,
  accent = false,
  flush = false,
  className,
}: TicketCardProps) {
  return (
    <div
      className={[styles.ticket, accent ? styles.accent : '', flush ? styles.flush : '', className]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </div>
  );
}

/** Dashed perforation row with semicircular side cutouts separating ticket sections. */
export function TicketDivider() {
  return (
    <div className={styles.divider} aria-hidden="true">
      <span className={styles.notchLeft} />
      <span className={styles.perforation} />
      <span className={styles.notchRight} />
    </div>
  );
}

/** Ticket code mono display (e.g. `A-041`). */
export function TicketCode({ code }: { code: string }) {
  return <span className={styles.code}>{code}</span>;
}
