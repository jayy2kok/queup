import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { components } from '@/lib/api/schema';
import { fetchToken, leaveQueue, rejoinQueue } from '@/lib/api/endpoints';
import { buildApiUrl, getCustomerToken, isCrossOriginApi } from '@/lib/api/client';
import { connectSse, type SseConnectionState } from '@/lib/sse';
import { useQueueStream } from '@/hooks/useQueueStream';
import { formatWait, readStorage, writeStorage, type TokenStatus } from '@/lib/format';
import { playServedChime, playYourTurnChime } from '@/lib/audio';
import AppHeader from '@/components/layout/AppHeader';
import Button from '@/components/Button';
import Icon from '@/components/Icon';
import Spinner from '@/components/Spinner';
import StatusPill from '@/components/StatusPill';
import TicketCard, { TicketDivider } from '@/components/TicketCard';
import styles from './LiveTicketPage.module.css';

type QueueToken = components['schemas']['QueueToken'];
type QueueSnapshot = components['schemas']['QueueSnapshot'];

/**
 * Business fields the backend is adding to `QueueToken`. They are optional here
 * so this page compiles before the OpenAPI schema regenerates.
 */
type QueueTokenWithBusiness = QueueToken & {
  businessName?: string | null;
  businessSlug?: string | null;
  businessAddress?: string | null;
};

interface TokenStatusEvent {
  tokenId?: string;
  tokenCode?: string;
  status: TokenStatus;
}

const REMEMBERED_NAME_KEY = 'queup.displayName';
const PROGRESS_SEGMENTS = [0, 1, 2, 3, 4] as const;
const PROGRESS_MAX = PROGRESS_SEGMENTS.length;

function isTokenStatus(value: unknown): value is TokenStatus {
  return (
    value === 'WAITING' ||
    value === 'CALLED' ||
    value === 'SERVING' ||
    value === 'SERVED' ||
    value === 'SKIPPED' ||
    value === 'CANCELLED'
  );
}

/** Defensively parse the `token.status` SSE payload (arrives as `unknown`). */
function parseTokenStatusEvent(value: unknown): TokenStatusEvent | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (!isTokenStatus(record.status)) {
    return null;
  }
  return {
    tokenId: typeof record.tokenId === 'string' ? record.tokenId : undefined,
    tokenCode: typeof record.tokenCode === 'string' ? record.tokenCode : undefined,
    status: record.status,
  };
}

/** Up to two uppercase initials from a holder name, or `GUEST` when unknown. */
function holderInitials(name: string | null | undefined): string {
  if (!name) {
    return 'GUEST';
  }
  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
  return letters || 'GUEST';
}

/** Format an ISO timestamp as a local 12-hour clock time, e.g. `10:42 AM`. */
function formatCalledAt(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

/** Green-dot "CONNECTED" / amber "RECONNECTING…" pill for the top bar. */
function ConnectionPill({ state }: { state: SseConnectionState }) {
  const connected = state === 'connected';
  return (
    <span
      className={[
        styles.connectionPill,
        connected ? styles.connectionLive : styles.connectionWait,
      ].join(' ')}
      role="status"
    >
      <span className={styles.connectionDot} aria-hidden="true" />
      {connected ? 'CONNECTED' : 'RECONNECTING…'}
    </span>
  );
}

/** Five-segment civic progress rail: emerald fill, vermilion destination. */
function QueueProgress({ peopleAhead }: { peopleAhead: number }) {
  const filled = Math.min(PROGRESS_MAX, Math.max(1, PROGRESS_MAX - peopleAhead));
  return (
    <div
      className={styles.progress}
      role="progressbar"
      aria-valuenow={filled}
      aria-valuemin={0}
      aria-valuemax={PROGRESS_MAX}
      aria-label={`Queue progress: ${peopleAhead} ${peopleAhead === 1 ? 'person' : 'people'} ahead`}
    >
      {PROGRESS_SEGMENTS.map((segment) => {
        let tone = styles.segmentUpcoming;
        if (segment === PROGRESS_MAX - 1) {
          tone = styles.segmentFinal;
        } else if (segment < filled) {
          tone = styles.segmentFilled;
        }
        return <span key={segment} className={[styles.segment, tone].join(' ')} />;
      })}
    </div>
  );
}

/** Turn-alert status card; tapping it mutes/unmutes the turn chime. */
function TurnAlertCard({ active, onToggle }: { active: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={[styles.alertCard, active ? '' : styles.alertCardMuted].filter(Boolean).join(' ')}
      onClick={onToggle}
      aria-pressed={active}
      aria-label={
        active
          ? 'Turn alert active. Tap to mute alerts.'
          : 'Turn alert muted. Tap to enable alerts.'
      }
    >
      <span className={styles.alertIcon}>
        <Icon name={active ? 'notifications_active' : 'notifications_off'} size="1.375rem" />
      </span>
      <span className={styles.alertCopy}>
        <span className={styles.alertTitle}>
          {active ? 'Turn Alert Active' : 'Turn Alert Muted'}
        </span>
        <span className={styles.alertBody}>
          {active ? 'SMS & Web alert set for 2 turns ahead' : 'Tap to re-enable SMS & Web alerts'}
        </span>
      </span>
    </button>
  );
}

interface LiveTicketProps {
  token: QueueToken;
  snapshot: QueueSnapshot | null;
}

/** The live ticket body — rendered once the token has loaded. */
function LiveTicket({ token, snapshot }: LiveTicketProps) {
  const navigate = useNavigate();
  const [status, setStatus] = useState<TokenStatus>(token.status);
  const [soundOn, setSoundOn] = useState(() => readStorage('queup.sound') !== 'off');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const statusRef = useRef<TokenStatus>(token.status);
  const soundOnRef = useRef(soundOn);

  useEffect(() => {
    soundOnRef.current = soundOn;
  }, [soundOn]);

  // Second subscription for the customer's own token transitions (audio alerts).
  useEffect(() => {
    const handle = connectSse({
      url: buildApiUrl(`/queues/${encodeURIComponent(token.queueId)}/stream`),
      eventName: 'token.status',
      // Cross-origin builds fall back to the stored customer bearer token so
      // live status (and chimes) keep working when third-party cookies are
      // blocked. Same-origin keeps the HttpOnly cookie transport.
      token: isCrossOriginApi() ? getCustomerToken() : undefined,
      onEvent: (payload) => {
        const event = parseTokenStatusEvent(payload);
        if (!event) {
          return;
        }
        if (event.tokenId !== token.id && event.tokenCode !== token.tokenCode) {
          return;
        }
        if (event.status === statusRef.current) {
          return;
        }
        statusRef.current = event.status;
        setStatus(event.status);
        if (soundOnRef.current) {
          if (event.status === 'CALLED') {
            playYourTurnChime();
          } else if (event.status === 'SERVED') {
            playServedChime();
          }
        }
      },
    });
    return () => handle.close();
  }, [token.queueId, token.id, token.tokenCode]);

  const business = token as QueueTokenWithBusiness;
  const peopleAhead = snapshot?.peopleAhead ?? token.peopleAhead ?? null;
  const waitSeconds = snapshot?.estimatedWaitSec ?? token.estimatedWaitSec ?? null;
  const queueName = snapshot?.queueName ?? token.queueName;
  const nowServing = snapshot?.nowServing?.[0]?.tokenCode ?? '—';

  const isWaiting = status === 'WAITING';
  const isCalled = status === 'CALLED';
  const isSkipped = status === 'SKIPPED';

  const headline = business.businessName ?? queueName;
  const queueLine =
    business.businessName && business.businessName !== queueName
      ? queueName
      : `Queue ${token.queuePrefix}`;

  const rememberedName = readStorage(REMEMBERED_NAME_KEY);
  const holderTag = holderInitials(token.customerName ?? rememberedName);
  const holderTagWide = holderTag.length > 2;

  const ahead = peopleAhead ?? 0;
  const isNext = peopleAhead === null || peopleAhead === undefined || peopleAhead <= 0;
  const waitLabel =
    waitSeconds === null || waitSeconds === undefined ? null : `${formatWait(waitSeconds)} wait`;
  let progressLabel = "You're next!";
  if (!isNext) {
    const headcount = `${ahead} ${ahead === 1 ? 'person' : 'people'} ahead`;
    progressLabel = waitLabel ? `${headcount} • ${waitLabel}` : headcount;
  }

  const calledAtLabel = formatCalledAt(token.calledAt ?? token.skippedAt ?? token.createdAt);
  const showTurnAlert = isWaiting || isCalled;

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    writeStorage('queup.sound', next ? 'on' : 'off');
  };

  const handleLeave = async () => {
    setActionBusy(true);
    setActionError(null);
    try {
      await leaveQueue(token.id);
      navigate('/');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not leave the queue');
      setActionBusy(false);
    }
  };

  const handleRejoin = async () => {
    setActionBusy(true);
    setActionError(null);
    try {
      const fresh = await rejoinQueue(token.id);
      navigate(`/t/${fresh.id}`, { replace: true });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not re-join the queue');
      setActionBusy(false);
    }
  };

  return (
    <>
      <header className={styles.ticketHeader}>
        <h1 className={styles.shopName}>{headline}</h1>
        <span className={styles.queueBadge} role="status">
          {queueLine}
        </span>
      </header>

      {isSkipped ? (
        <section className={styles.skippedBanner} aria-label="Skipped token banner">
          <div className={styles.bannerBody}>
            <Icon name="error" size="1.125rem" className={styles.bannerIcon} />
            <div className={styles.bannerCopy}>
              <h2 className={styles.bannerTitle}>Your token was skipped</h2>
              <p className={styles.bannerText}>
                Token {token.tokenCode}
                {calledAtLabel
                  ? ` was called at ${calledAtLabel}. Re-join to receive the next available spot.`
                  : ' was skipped. Re-join to receive the next available spot.'}
              </p>
            </div>
          </div>
          <Button block onClick={handleRejoin} loading={actionBusy}>
            <Icon name="refresh" size="1.125rem" />
            Re-join Queue
          </Button>
        </section>
      ) : null}

      <TicketCard flush accent={isCalled}>
        <div className={styles.face}>
          <div className={styles.holderRow}>
            <div className={styles.holder}>
              <span
                className={[styles.avatar, holderTagWide ? styles.avatarWide : '']
                  .filter(Boolean)
                  .join(' ')}
              >
                {holderTag}
              </span>
              <span className={styles.holderLabel}>Ticket Holder</span>
            </div>
            <StatusPill status={status} showDot={!isSkipped} />
          </div>

          <div className={styles.tokenBlock}>
            <span className={styles.tokenLabel}>
              {isSkipped ? 'Previous Queue Token' : 'Your Queue Token'}
            </span>
            <span
              className={[styles.tokenCode, isSkipped ? styles.tokenCodePast : '']
                .filter(Boolean)
                .join(' ')}
            >
              {token.tokenCode}
            </span>
          </div>
        </div>

        <TicketDivider />

        <div className={styles.stub}>
          <div className={styles.stubRow}>
            <span className={styles.nowServing}>Now Serving: {nowServing}</span>
            {isWaiting ? <span className={styles.progressSummary}>{progressLabel}</span> : null}
            {isCalled ? <span className={styles.progressSummary}>It&apos;s your turn!</span> : null}
            {isSkipped ? <span className={styles.stubPast}>Your turn passed</span> : null}
            {status === 'SERVED' ? <span className={styles.stubPast}>Complete</span> : null}
            {status === 'CANCELLED' ? <span className={styles.stubPast}>Cancelled</span> : null}
          </div>

          {isWaiting ? <QueueProgress peopleAhead={ahead} /> : null}
          {isCalled ? <p className={styles.hint}>Please make your way to the counter.</p> : null}
          {status === 'SERVING' ? (
            <p className={styles.hint}>
              It&apos;s your turn — please make your way to the counter.
            </p>
          ) : null}
          {status === 'SERVED' ? (
            <p className={styles.hint}>All done — thanks for visiting.</p>
          ) : null}
          {status === 'CANCELLED' ? <p className={styles.hint}>You left this queue.</p> : null}
        </div>
      </TicketCard>

      {showTurnAlert ? <TurnAlertCard active={soundOn} onToggle={toggleSound} /> : null}

      {actionError ? (
        <p className={styles.actionError} role="alert">
          {actionError}
        </p>
      ) : null}

      {isWaiting || isSkipped ? (
        <footer className={styles.footer}>
          <Button variant="secondary" block onClick={handleLeave} loading={actionBusy}>
            Leave Queue
          </Button>
        </footer>
      ) : null}
    </>
  );
}

/**
 * Customer PWA — live perforated ticket.
 *
 * Resolves the token, then renders the shop/queue header, the perforated ticket
 * card, the turn-alert card, and the leave/re-join actions. Position and wait
 * estimates stream live from the queue SSE snapshot; the customer's own token
 * transitions arrive on a second subscription and drive the audio alerts.
 */
export default function LiveTicketPage() {
  const { tokenId } = useParams<{ tokenId: string }>();
  const [token, setToken] = useState<QueueToken | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { snapshot, connectionState } = useQueueStream(
    token?.queueId ?? null,
    isCrossOriginApi() ? getCustomerToken() : undefined,
  );

  useEffect(() => {
    if (!tokenId) {
      setLoading(false);
      setError('Missing ticket id');
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    fetchToken(tokenId)
      .then((result) => {
        if (!cancelled) {
          setToken(result);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load your ticket');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tokenId]);

  return (
    <div className={styles.page}>
      <AppHeader actions={<ConnectionPill state={connectionState} />} />
      <main className={styles.main}>
        {loading ? (
          <div className={styles.state}>
            <Spinner label="Loading your ticket" />
          </div>
        ) : null}
        {error && !loading ? (
          <p className={styles.errorCard} role="alert">
            {error}
          </p>
        ) : null}
        {token && !loading ? <LiveTicket token={token} snapshot={snapshot} /> : null}
      </main>
    </div>
  );
}
