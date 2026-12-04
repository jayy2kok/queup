import type { ReactNode } from 'react';
import styles from './TicketCard.module.css';

export interface TicketCardProps {
  children: ReactNode;
  /** Signal-vermilion accents for the "your turn" state. */
  accent?: boolean;
  className?: string;
}

/**
 * The perforated QueUp ticket — the signature live card used by the customer
 * token, the booking pass, and the TV board. The left/right edges are notched
 * (railroad-ticket perforation) so the card reads instantly as a ticket.
 */
export default function TicketCard({ children, accent = false, className }: TicketCardProps) {
  return (
    <div
      className={[styles.ticket, accent ? styles.accent : '', className].filter(Boolean).join(' ')}
    >
      {children}
      <span className={styles.perforation} aria-hidden="true" />
    </div>
  );
}

/** Dashed perforation row separating ticket sections (details / barcode). */
export function TicketDivider() {
  return <div className={styles.divider} aria-hidden="true" />;
}

/** Ticket code mono display (e.g. `A-041`). */
export function TicketCode({ code }: { code: string }) {
  return <span className={styles.code}>{code}</span>;
}
