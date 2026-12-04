import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTvStream } from '@/hooks/useTvStream';
import { playYourTurnChime } from '@/lib/audio';
import { formatClockTime, readStorage, writeStorage } from '@/lib/format';
import type { components } from '@/lib/api/schema';
import Button from '@/components/Button';
import Spinner from '@/components/Spinner';
import styles from './TvBoardPage.module.css';

type PublicQueueToken = components['schemas']['PublicQueueToken'];

const SOUND_STORAGE_KEY = 'queup.tv.sound';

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
 * (tokenCode + maskedInitials only). The board is read-only: it renders the live
 * snapshot, chimes when a new token is called, and offers a persistent mute.
 */
export default function TvBoardPage() {
  const { slug } = useParams<{ slug: string }>();
  const { snapshot, connectionState } = useTvStream(slug ?? null);
  const [muted, setMuted] = useState(() => readStorage(SOUND_STORAGE_KEY) === 'off');
  const previousServingRef = useRef<Set<string> | null>(null);
  const nowServing = snapshot?.nowServing;

  useEffect(() => {
    if (!nowServing) {
      // Board cleared (e.g. slug change) — forget the old baseline.
      previousServingRef.current = null;
      return;
    }

    const currentCodes = new Set(nowServing.map((entry) => entry.tokenCode));
    const previousCodes = previousServingRef.current;
    previousServingRef.current = currentCodes;

    if (!previousCodes) {
      // First snapshot only establishes the baseline — no token was "just called".
      return;
    }

    const hasNewCode = [...currentCodes].some((code) => !previousCodes.has(code));
    if (hasNewCode && !muted) {
      playYourTurnChime();
    }
  }, [nowServing, muted]);

  const toggleSound = useCallback(() => {
    const nextMuted = !muted;
    writeStorage(SOUND_STORAGE_KEY, nextMuted ? 'off' : null);
    setMuted(nextMuted);
  }, [muted]);

  return (
    <main className={styles.board}>
      <header className={styles.head}>
        <h1 className={styles.shopName}>{snapshot?.businessName ?? 'Now Serving'}</h1>
        <div className={styles.headRight}>
          <Button
            variant="ghost"
            size="md"
            className={styles.soundToggle}
            onClick={toggleSound}
            aria-label="Toggle sound"
          >
            {muted ? '🔕 Muted' : '🔔 On'}
          </Button>
          <span className={styles.liveBadge} data-state={connectionState}>
            {connectionState === 'connected' ? '● LIVE' : 'RECONNECTING…'}
          </span>
        </div>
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

      {snapshot ? (
        <footer className={styles.footer}>
          Updated {formatClockTime(new Date(snapshot.updatedAt))}
        </footer>
      ) : null}
    </main>
  );
}
