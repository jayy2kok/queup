import { useParams } from 'react-router-dom';
import AppHeader from '@/components/layout/AppHeader';
import TicketCard, { TicketDivider } from '@/components/TicketCard';
import StatusPill from '@/components/StatusPill';
import styles from './LiveTicketPage.module.css';

/**
 * Customer PWA — live perforated ticket.
 *
 * Owner: Wave-1 worker A (Customer PWA). Stub rendering `useQueueStream` wiring
 * (position, wait estimate, audio alert on CALLED, re-join when SKIPPED). Worker
 * fills the live status, ticket code and CTA actions.
 */
export default function LiveTicketPage() {
  const { tokenId } = useParams<{ tokenId: string }>();

  return (
    <div>
      <AppHeader actions={<span className={styles.live}>LIVE</span>} />
      <main className="page">
        <TicketCard accent>
          <div className={styles.head}>
            <span className={styles.queue}>Queue · token {tokenId ? tokenId.slice(0, 8) : ''}</span>
            <StatusPill status="WAITING" />
          </div>
          <h1 className={styles.code}>—</h1>
          <TicketDivider />
          <p className={styles.hint}>
            Live position, wait estimate and your-turn chime appear here.
          </p>
        </TicketCard>
      </main>
    </div>
  );
}
