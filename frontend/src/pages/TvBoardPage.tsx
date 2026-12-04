import { useParams } from 'react-router-dom';
import { useTvStream } from '@/hooks/useTvStream';
import type { components } from '@/lib/api/schema';
import Spinner from '@/components/Spinner';
import styles from './TvBoardPage.module.css';

type PublicQueueToken = components['schemas']['PublicQueueToken'];

function TokenRow({ entry, emphasized }: { entry: PublicQueueToken; emphasized: boolean }) {
  return (
    <li className={styles.row}>
      <span className={styles.rowCode} data-emphasized={emphasized ? '' : undefined}>
        {entry.tokenCode}
      </span>
      <span className={styles.rowName}>{entry.maskedInitials ?? '·'}</span>
    </li>
  );
}

/**
 * TV Display Mode — public fullscreen waiting-room board (`/tv/:slug`).
 *
 * Owner: Wave-1 worker C (TV Board). The backend already PII-masks every token
 * (tokenCode + maskedInitials only). This stub renders the live snapshot; the
 * worker adds the big-panel layout, audio chime toggle and dark chrome.
 */
export default function TvBoardPage() {
  const { slug } = useParams<{ slug: string }>();
  const { snapshot, connectionState } = useTvStream(slug ?? null);

  return (
    <main className={styles.board}>
      <header className={styles.head}>
        <h1 className={styles.shopName}>{snapshot?.businessName ?? 'Now Serving'}</h1>
        <span className={styles.liveBadge} data-state={connectionState}>
          {connectionState === 'connected' ? '● LIVE' : 'RECONNECTING…'}
        </span>
      </header>

      {!snapshot ? (
        <div className={styles.waiting}>
          <Spinner label="Connecting to board" />
        </div>
      ) : (
        <div className={styles.body}>
          <section className={styles.panel} aria-live="polite">
            <h2 className={styles.panelTitle}>Now serving</h2>
            <ul className={styles.list}>
              {snapshot.nowServing.map((entry) => (
                <TokenRow key={entry.tokenCode} entry={entry} emphasized />
              ))}
              {snapshot.nowServing.length === 0 ? (
                <li className={styles.empty}>Queue stands open — be the first.</li>
              ) : null}
            </ul>
          </section>

          <section className={styles.panel}>
            <h2 className={styles.panelTitle}>Next up</h2>
            <ul className={styles.list}>
              {snapshot.nextUp.map((entry) => (
                <TokenRow key={entry.tokenCode} entry={entry} emphasized={false} />
              ))}
              {snapshot.nextUp.length === 0 ? (
                <li className={styles.empty}>No one waiting.</li>
              ) : null}
            </ul>
          </section>
        </div>
      )}
    </main>
  );
}
