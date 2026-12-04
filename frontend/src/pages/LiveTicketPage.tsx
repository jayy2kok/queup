import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { components } from '@/lib/api/schema';
import { fetchToken, leaveQueue, rejoinQueue } from '@/lib/api/endpoints';
import { connectSse } from '@/lib/sse';
import { useQueueStream } from '@/hooks/useQueueStream';
import { formatWait, readStorage, writeStorage, type TokenStatus } from '@/lib/format';
import { playServedChime, playYourTurnChime } from '@/lib/audio';
import AppHeader from '@/components/layout/AppHeader';
import Button from '@/components/Button';
import Spinner from '@/components/Spinner';
import StatusPill from '@/components/StatusPill';
import TicketCard, { TicketCode, TicketDivider } from '@/components/TicketCard';
import styles from './LiveTicketPage.module.css';

type QueueToken = components['schemas']['QueueToken'];

interface TokenStatusEvent {
  tokenId?: string;
  tokenCode?: string;
  status: TokenStatus;
}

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

interface LiveTicketProps {
  token: QueueToken;
}

/** The live ticket body — hooks run only once the token (and its queueId) is known. */
function LiveTicket({ token }: LiveTicketProps) {
  const navigate = useNavigate();
  const { snapshot, connectionState } = useQueueStream(token.queueId);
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
      url: `/api/v1/queues/${encodeURIComponent(token.queueId)}/stream`,
      eventName: 'token.status',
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

  const peopleAhead = snapshot?.peopleAhead ?? token.peopleAhead ?? null;
  const position = peopleAhead === null ? null : peopleAhead + 1;
  const waitSeconds = snapshot?.estimatedWaitSec ?? token.estimatedWaitSec ?? null;
  const queueName = snapshot?.queueName ?? token.queueName;
  const isActive = status === 'WAITING' || status === 'CALLED';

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
    <TicketCard accent={status === 'CALLED'}>
      <div className={styles.head}>
        <span className={styles.queue}>
          {queueName} · {token.queuePrefix}
        </span>
        <StatusPill status={status} hero />
      </div>
      <TicketCode code={token.tokenCode} />
      <TicketDivider />

      {status === 'CALLED' ? (
        <p className={styles.banner} role="status">
          It&apos;s your turn!
        </p>
      ) : null}

      {isActive ? (
        <div className={styles.stats}>
          <p className={styles.position}>
            {position === null ? 'Waiting in line' : `You're ${position} in line`}
          </p>
          <p className={styles.wait}>Estimated wait {formatWait(waitSeconds)}</p>
        </div>
      ) : null}

      {status === 'SERVING' ? (
        <p className={styles.hint}>It&apos;s your turn — please make your way to the counter.</p>
      ) : null}
      {status === 'SKIPPED' ? (
        <p className={styles.hint}>You were skipped while you were away.</p>
      ) : null}
      {status === 'SERVED' ? <p className={styles.hint}>All done — thanks for visiting.</p> : null}
      {status === 'CANCELLED' ? <p className={styles.hint}>You left this queue.</p> : null}

      {connectionState !== 'connected' ? (
        <p className={styles.reconnecting}>Reconnecting to live updates…</p>
      ) : null}

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.soundToggle}
          onClick={toggleSound}
          aria-pressed={soundOn}
          aria-label={soundOn ? 'Turn sound off' : 'Turn sound on'}
        >
          {soundOn ? 'Sound on' : 'Sound off'}
        </button>
        {status === 'SKIPPED' ? (
          <Button onClick={handleRejoin} loading={actionBusy}>
            Re-join queue
          </Button>
        ) : null}
        {status === 'WAITING' ? (
          <Button variant="danger" onClick={handleLeave} loading={actionBusy}>
            Leave queue
          </Button>
        ) : null}
      </div>

      {actionError ? (
        <p className={styles.error} role="alert">
          {actionError}
        </p>
      ) : null}
    </TicketCard>
  );
}

/**
 * Customer PWA — live perforated ticket.
 *
 * Owner: Wave-1 worker A (Customer PWA). Resolves the token, then renders the
 * live position/wait (queue stream), status transitions with audio alerts, and
 * the re-join / leave actions.
 */
export default function LiveTicketPage() {
  const { tokenId } = useParams<{ tokenId: string }>();
  const [token, setToken] = useState<QueueToken | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
    <div>
      <AppHeader actions={<span className={styles.live}>LIVE</span>} />
      <main className="page">
        {loading ? <Spinner label="Loading your ticket" /> : null}
        {error && !loading ? <p role="alert">{error}</p> : null}
        {token && !loading ? <LiveTicket token={token} /> : null}
      </main>
    </div>
  );
}
