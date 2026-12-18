import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTvStream } from '@/hooks/useTvStream';
import { playYourTurnChime } from '@/lib/audio';
import { formatClockTime, formatWait, readStorage, writeStorage } from '@/lib/format';
import type { components } from '@/lib/api/schema';
import Icon from '@/components/Icon';
import Logo from '@/components/Logo';
import QrCode from '@/components/QrCode';
import Spinner from '@/components/Spinner';
import styles from './TvBoardPage.module.css';

type PublicQueueToken = components['schemas']['PublicQueueToken'];

/**
 * The public TV snapshot is being extended in parallel with optional queue
 * context. Read those fields defensively so the board compiles against either
 * contract and degrades gracefully when the backend has not shipped them yet.
 */
type TvBoardToken = PublicQueueToken & {
  queueName?: string | null;
  estimatedWaitSec?: number | null;
};

const SOUND_STORAGE_KEY = 'queup.tv.sound';
const THEME_STORAGE_KEY = 'queup-tv-theme';
const MAX_SERVING_CARDS = 3;
const MAX_NEXT_ROWS = 6;

const CONNECTION_LABELS = {
  connected: 'LIVE',
  connecting: 'CONNECTING',
  reconnecting: 'RECONNECTING',
} as const;

function queueNameOf(entry: PublicQueueToken): string | null {
  const { queueName } = entry as TvBoardToken;
  return typeof queueName === 'string' && queueName.trim().length > 0 ? queueName : null;
}

function estimatedWaitOf(entry: PublicQueueToken): number | null {
  const { estimatedWaitSec } = entry as TvBoardToken;
  return typeof estimatedWaitSec === 'number' && Number.isFinite(estimatedWaitSec)
    ? estimatedWaitSec
    : null;
}

/** Fallback queue context: the token code prefix (`A-011` -> `A`). */
function queuePrefixOf(tokenCode: string): string | null {
  const separator = tokenCode.indexOf('-');
  return separator > 0 ? tokenCode.slice(0, separator) : null;
}

function queueLabelOf(entry: PublicQueueToken): string {
  return queueNameOf(entry) ?? queuePrefixOf(entry.tokenCode) ?? '—';
}

function initialsOf(entry: PublicQueueToken): string | null {
  return entry.maskedInitials && entry.maskedInitials.trim().length > 0
    ? entry.maskedInitials.trim()
    : null;
}

/** Minute-resolution wall clock for the TV header. */
function useClock(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(interval);
  }, []);

  return now;
}

function ServingCard({ entry, highlighted }: { entry: PublicQueueToken; highlighted: boolean }) {
  const queueName = queueNameOf(entry);
  const prefix = queuePrefixOf(entry.tokenCode);
  const context = prefix ? `DESK ${prefix}` : queueLabelOf(entry);
  const initials = initialsOf(entry);

  return (
    <article className={styles.servingCard} data-highlighted={highlighted ? '' : undefined}>
      <div className={styles.servingInfo}>
        <div className={styles.servingMeta}>
          {highlighted ? <span className={styles.justCalled}>JUST CALLED</span> : null}
          <span className={styles.servingContext}>{context}</span>
          {initials ? <span className={styles.servingInitials}>{initials}</span> : null}
        </div>
        <h3 className={styles.servingTitle}>{queueName ?? 'Now serving'}</h3>
      </div>
      <p className={styles.servingToken}>{entry.tokenCode}</p>
    </article>
  );
}

function NextRow({ entry }: { entry: PublicQueueToken }) {
  const wait = estimatedWaitOf(entry);
  const initials = initialsOf(entry);

  return (
    <li className={styles.nextRow}>
      <span className={styles.nextToken}>{entry.tokenCode}</span>
      <span className={styles.nextQueue}>{queueLabelOf(entry)}</span>
      {initials ? <span className={styles.nextInitials}>{initials}</span> : null}
      {wait === null ? null : <span className={styles.nextWait}>{formatWait(wait)}</span>}
    </li>
  );
}

/**
 * TV Display Mode — public fullscreen waiting-room board (`/tv/:slug`).
 *
 * Owner: Wave-1 worker C (TV Board). The backend already PII-masks every token
 * (tokenCode + maskedInitials only). The board is read-only: it renders the live
 * snapshot, chimes when a new token is called, and offers a persistent mute.
 * This surface is always dark; the local Daylight toggle only lightens the board.
 */
export default function TvBoardPage() {
  const { slug } = useParams<{ slug: string }>();
  const { snapshot, connectionState } = useTvStream(slug ?? null);
  const [muted, setMuted] = useState(() => readStorage(SOUND_STORAGE_KEY) === 'off');
  const [daylight, setDaylight] = useState(() => readStorage(THEME_STORAGE_KEY) === 'light');
  const previousServingRef = useRef<Set<string> | null>(null);
  const now = useClock();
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

  const toggleDaylight = useCallback(() => {
    const nextDaylight = !daylight;
    writeStorage(THEME_STORAGE_KEY, nextDaylight ? 'light' : 'dark');
    setDaylight(nextDaylight);
  }, [daylight]);

  const clock = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(now);
  const joinUrl = slug ? `${window.location.origin}/s/${slug}` : '';
  const boardClassName = [styles.board, daylight ? styles.daylight : ''].filter(Boolean).join(' ');
  const connectionLabel = CONNECTION_LABELS[connectionState];

  return (
    <main className={boardClassName}>
      <header className={styles.topBar}>
        <div className={styles.brand}>
          <Logo size="lg" tone={daylight ? 'light' : 'dark'} />
          <h1 className={styles.businessName}>{snapshot?.businessName ?? 'Waiting Room'}</h1>
        </div>

        <div className={styles.topControls}>
          <button
            type="button"
            className={styles.chimeToggle}
            onClick={toggleSound}
            aria-pressed={!muted}
            aria-label={muted ? 'Enable audio chime' : 'Mute audio chime'}
          >
            <Icon name={muted ? 'volume_off' : 'volume_up'} className={styles.chimeIcon} />
            <span>{muted ? 'Chime Muted' : 'Chime Active'}</span>
          </button>

          <span className={styles.livePill} data-state={connectionState} role="status">
            {connectionLabel}
          </span>

          <time className={styles.clock} dateTime={now.toISOString()}>
            {clock}
          </time>

          <button
            type="button"
            className={styles.themeToggle}
            onClick={toggleDaylight}
            aria-pressed={daylight}
            aria-label={daylight ? 'Switch to dark board' : 'Switch to daylight board'}
          >
            <Icon name={daylight ? 'dark_mode' : 'light_mode'} className={styles.themeIcon} />
            <span>{daylight ? 'Dark' : 'Daylight'}</span>
          </button>
        </div>
      </header>

      {!slug ? (
        <div className={styles.statePanel} role="alert">
          <p className={styles.stateTitle}>Board link incomplete</p>
          <p className={styles.stateText}>
            Open this board from a valid <code>/tv/&lt;slug&gt;</code> address.
          </p>
        </div>
      ) : null}

      {slug && !snapshot ? (
        <div className={styles.statePanel}>
          <Spinner label="Connecting to the board" />
          <p className={styles.stateText}>Connecting to the live board…</p>
        </div>
      ) : null}

      {snapshot ? (
        <div className={styles.layout}>
          <section className={styles.servingSection} aria-label="Now serving">
            <div className={styles.sectionHead}>
              <div className={styles.sectionTitleWrap}>
                <span className={styles.liveDot} aria-hidden="true" />
                <h2 className={styles.sectionTitle}>Now Serving</h2>
              </div>
              <span className={styles.sectionHint}>
                Proceed to assigned desk · Updated {formatClockTime(new Date(snapshot.updatedAt))}
              </span>
            </div>

            <div className={styles.servingList} aria-live="polite">
              {snapshot.nowServing.slice(0, MAX_SERVING_CARDS).map((entry, index) => (
                <ServingCard key={entry.tokenCode} entry={entry} highlighted={index === 0} />
              ))}
              {snapshot.nowServing.length === 0 ? (
                <article className={styles.emptyServing}>
                  <p className={styles.emptyToken}>—</p>
                  <p className={styles.emptyText}>Queue stands open — be the first.</p>
                </article>
              ) : null}
            </div>
          </section>

          <aside className={styles.rail} aria-label="Next in line and QR check-in">
            <div className={styles.nextLineCard}>
              <div className={styles.railHead}>
                <h2 className={styles.railTitle}>Next in Line</h2>
                <span className={styles.railHint}>Est. Wait</span>
              </div>
              <ul className={styles.nextList}>
                {snapshot.nextUp.slice(0, MAX_NEXT_ROWS).map((entry) => (
                  <NextRow key={entry.tokenCode} entry={entry} />
                ))}
              </ul>
              {snapshot.nextUp.length === 0 ? (
                <p className={styles.emptyText}>No one waiting.</p>
              ) : null}
            </div>

            <div className={styles.qrCard}>
              <QrCode
                value={joinUrl}
                size={240}
                className={styles.qrTile}
                title="QR code to join the queue"
              />
              <div className={styles.qrCopy}>
                <span className={styles.qrBadge}>Mobile Check-In</span>
                <h3 className={styles.qrTitle}>Scan to Join Queue on Your Phone</h3>
                <p className={styles.qrBody}>
                  Point your camera from anywhere in the lobby to get a live token &amp; SMS alerts.
                </p>
              </div>
            </div>
          </aside>
        </div>
      ) : null}
    </main>
  );
}
