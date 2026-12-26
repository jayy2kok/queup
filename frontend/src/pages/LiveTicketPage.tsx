import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { components } from '@/lib/api/schema';
import {
  cancelSwap,
  fetchToken,
  getSwapOffers,
  getSwapOptions,
  getSwapRequest,
  leaveQueue,
  rejoinQueue,
  requestSwap,
} from '@/lib/api/endpoints';
import { buildApiUrl, getCustomerToken, isCrossOriginApi } from '@/lib/api/client';
import { connectSse, type SseConnectionState } from '@/lib/sse';
import { useQueueStream } from '@/hooks/useQueueStream';
import { formatWait, readStorage, writeStorage, type TokenStatus } from '@/lib/format';
import { playServedChime, playSwapOfferChime, playYourTurnChime } from '@/lib/audio';
import AppHeader from '@/components/layout/AppHeader';
import BrandFooter from '@/components/layout/BrandFooter';
import Button from '@/components/Button';
import Icon from '@/components/Icon';
import Modal from '@/components/Modal';
import Spinner from '@/components/Spinner';
import StatusPill from '@/components/StatusPill';
import SwapOfferBanner from '@/components/SwapOfferBanner';
import TicketCard, { TicketDivider } from '@/components/TicketCard';
import styles from './LiveTicketPage.module.css';

type QueueToken = components['schemas']['QueueToken'];
type QueueSnapshot = components['schemas']['QueueSnapshot'];
type SwapOption = components['schemas']['SwapOption'];
type SwapOffer = components['schemas']['SwapOffer'];
type SwapAcceptResponse = components['schemas']['SwapAcceptResponse'];
type SwapRequest = components['schemas']['SwapRequest'];

/** Fields the parent refreshes locally (and reconciles from the server) after a swap. */
type TokenPatch = Partial<Pick<QueueToken, 'tokenCode' | 'peopleAhead' | 'estimatedWaitSec'>>;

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

/** Shape of the targeted `token.swap` SSE payload (plan §7). */
interface TokenSwapEvent {
  requestId?: string;
  tokenId?: string;
  /** The recipient subscriber's token code (post-swap on ACCEPTED). */
  tokenCode?: string;
  role?: 'REQUESTER' | 'TARGET';
  status?: 'REQUESTING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED';
  /** 1-based position; the offered or the recipient's new position. */
  position?: number;
  estimatedWaitSec?: number;
  /** The other party's token code. */
  peerTokenCode?: string;
  expiresAt?: string;
}

/** Inline swap outcome treatment (mockups 04/05/06/07). */
type SwapNotice =
  { kind: 'accepted'; message: string } | { kind: 'declined' } | { kind: 'offerDeclined' };

const REMEMBERED_NAME_KEY = 'queup.displayName';
const PRIVACY_LINE = 'No personal details are shared — only your ticket number.';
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

function isSwapRole(value: unknown): value is NonNullable<TokenSwapEvent['role']> {
  return value === 'REQUESTER' || value === 'TARGET';
}

function isSwapStatus(value: unknown): value is NonNullable<TokenSwapEvent['status']> {
  return (
    value === 'REQUESTING' ||
    value === 'ACCEPTED' ||
    value === 'DECLINED' ||
    value === 'CANCELLED' ||
    value === 'EXPIRED'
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

/** Defensively parse the `token.swap` SSE payload (arrives as `unknown`). */
function parseTokenSwapEvent(value: unknown): TokenSwapEvent | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (!isSwapStatus(record.status)) {
    return null;
  }
  const event: TokenSwapEvent = { status: record.status };
  if (isSwapRole(record.role)) {
    event.role = record.role;
  }
  if (typeof record.requestId === 'string') {
    event.requestId = record.requestId;
  }
  if (typeof record.tokenId === 'string') {
    event.tokenId = record.tokenId;
  }
  if (typeof record.tokenCode === 'string') {
    event.tokenCode = record.tokenCode;
  }
  if (typeof record.position === 'number') {
    event.position = record.position;
  }
  if (typeof record.estimatedWaitSec === 'number') {
    event.estimatedWaitSec = record.estimatedWaitSec;
  }
  if (typeof record.peerTokenCode === 'string') {
    event.peerTokenCode = record.peerTokenCode;
  }
  if (typeof record.expiresAt === 'string') {
    event.expiresAt = record.expiresAt;
  }
  return event;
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

/** Format a countdown in seconds as `M:SS`, e.g. `1:58`. */
function formatCountdown(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) {
    return '—';
  }
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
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
  /** Optimistically apply swap-derived token fields to the page-level token state. */
  onTokenUpdate: (patch: TokenPatch) => void;
}

/** The live ticket body — rendered once the token has loaded. */
function LiveTicket({ token, snapshot, onTokenUpdate }: LiveTicketProps) {
  const navigate = useNavigate();
  const [status, setStatus] = useState<TokenStatus>(token.status);
  const [soundOn, setSoundOn] = useState(() => readStorage('queup.sound') !== 'off');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Swap state.
  const [offers, setOffers] = useState<SwapOffer[]>([]);
  const [swapNotice, setSwapNotice] = useState<SwapNotice | null>(null);
  const [pendingRequest, setPendingRequest] = useState<SwapRequest | null>(null);
  const [swapOpen, setSwapOpen] = useState(false);
  const [swapOptions, setSwapOptions] = useState<SwapOption[] | null>(null);
  const [swapOptionsLoading, setSwapOptionsLoading] = useState(false);
  const [swapOptionsError, setSwapOptionsError] = useState<string | null>(null);
  const [requestingTargetId, setRequestingTargetId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [streamState, setStreamState] = useState<SseConnectionState>('connecting');

  const statusRef = useRef<TokenStatus>(token.status);
  const soundOnRef = useRef(soundOn);

  useEffect(() => {
    soundOnRef.current = soundOn;
  }, [soundOn]);

  /** Apply the swap-derived token patch immediately, then reconcile with the server. */
  const applyAcceptedPatch = useCallback(
    (patch: TokenPatch) => {
      onTokenUpdate(patch);
      fetchToken(token.id)
        .then((fresh) => {
          onTokenUpdate({
            tokenCode: fresh.tokenCode,
            peopleAhead: fresh.peopleAhead ?? null,
            estimatedWaitSec: fresh.estimatedWaitSec ?? null,
          });
        })
        .catch(() => {
          // Reconcile is best-effort; local optimistic state is already applied.
        });
    },
    [onTokenUpdate, token.id],
  );

  /** Reconcile swap state on mount / reconnect so pending panels and banners stay fresh. */
  const reconcileSwapState = useCallback(() => {
    getSwapRequest(token.id)
      .then((request) => setPendingRequest(request))
      .catch(() => {});
    getSwapOffers(token.id)
      .then((next) => setOffers(next))
      .catch(() => {});
    fetchToken(token.id)
      .then((fresh) => {
        onTokenUpdate({
          tokenCode: fresh.tokenCode,
          peopleAhead: fresh.peopleAhead ?? null,
          estimatedWaitSec: fresh.estimatedWaitSec ?? null,
        });
      })
      .catch(() => {});
  }, [token.id, onTokenUpdate]);

  // Reconcile on first render (mount) — plan §10.
  // The token already loaded above, so this only hydrates swap state.
  useEffect(() => {
    reconcileSwapState();
  }, [reconcileSwapState]);

  // Reconcile again every time the SSE stream (re)connects — expired or finalized
  // requests that settled while offline then clear cleanly.
  useEffect(() => {
    if (streamState === 'connected') {
      reconcileSwapState();
    }
  }, [streamState, reconcileSwapState]);

  // Second subscription for the customer's own token transitions (audio alerts)
  // and the targeted `token.swap` events. Keyed on `[queueId, id]` — deliberately
  // NOT `tokenCode`, so a swap that changes the code does not tear down the stream.
  useEffect(() => {
    const handleSwapEvent = (event: TokenSwapEvent) => {
      const {
        role,
        status: swapStatus,
        expiresAt,
        requestId,
        peerTokenCode,
        tokenCode,
        position,
        estimatedWaitSec,
      } = event;

      if (role === 'TARGET' && swapStatus === 'REQUESTING') {
        // Surface (or refresh) the incoming offer — token codes only, per §5.
        setOffers((prev) => {
          if (!requestId || prev.some((offer) => offer.requestId === requestId)) {
            return prev;
          }
          const offer: SwapOffer = {
            requestId,
            requesterTokenCode: peerTokenCode ?? tokenCode ?? '',
            position: position ?? 0,
            estimatedWaitSec: estimatedWaitSec ?? 0,
            expiresAt: expiresAt ?? new Date().toISOString(),
          };
          return [offer, ...prev];
        });
        if (soundOnRef.current) {
          playSwapOfferChime();
        }
        return;
      }

      if (role === 'REQUESTER' && swapStatus === 'REQUESTING') {
        // Keep a second device's pending panel in sync (the POST already did this).
        if (expiresAt) {
          setPendingRequest((prev) => ({
            id: prev?.id ?? requestId ?? '',
            requesterTokenCode: prev?.requesterTokenCode ?? tokenCode ?? '',
            targetTokenCode: prev?.targetTokenCode ?? peerTokenCode ?? '',
            status: 'PENDING',
            expiresAt,
          }));
        }
        return;
      }

      if (swapStatus === 'ACCEPTED') {
        const patch: TokenPatch = {};
        if (tokenCode) {
          patch.tokenCode = tokenCode;
        }
        if (position !== undefined && position !== null) {
          patch.peopleAhead = Math.max(0, position - 1);
        }
        if (estimatedWaitSec !== undefined && estimatedWaitSec !== null) {
          patch.estimatedWaitSec = estimatedWaitSec;
        }
        setOffers([]);
        setPendingRequest(null);
        setSwapNotice({
          kind: 'accepted',
          message: `Swap accepted — you are now ${tokenCode ?? ''} at Position ${position ?? '—'}`,
        });
        applyAcceptedPatch(patch);
        return;
      }

      if (
        role === 'TARGET' &&
        (swapStatus === 'CANCELLED' || swapStatus === 'EXPIRED' || swapStatus === 'DECLINED')
      ) {
        if (requestId) {
          setOffers((prev) => prev.filter((offer) => offer.requestId !== requestId));
        }
        return;
      }

      if (role === 'REQUESTER' && (swapStatus === 'DECLINED' || swapStatus === 'EXPIRED')) {
        setPendingRequest(null);
        setSwapNotice({ kind: 'declined' });
        return;
      }

      if (role === 'REQUESTER' && swapStatus === 'CANCELLED') {
        // Self-cancel already cleared the panel; a peer finalization (e.g. the
        // target accepted someone else) also just ends this request quietly.
        setPendingRequest(null);
      }
    };

    const handle = connectSse({
      url: buildApiUrl(`/queues/${encodeURIComponent(token.queueId)}/stream`),
      eventName: 'token.status',
      // Prefer the cached customer bearer token so live status keeps working
      // regardless of cookie policies; fall back to cookie transport if absent.
      token: getCustomerToken() ?? undefined,
      withCredentials: isCrossOriginApi(),
      onEvent: (payload) => {
        const event = parseTokenStatusEvent(payload);
        if (!event || event.tokenId !== token.id) {
          return;
        }
        if (event.status === statusRef.current) {
          return;
        }
        statusRef.current = event.status;
        setStatus(event.status);
        if (event.status !== 'WAITING') {
          setOffers([]);
          setPendingRequest(null);
          setSwapOpen(false);
          setSwapNotice((prev) => (prev?.kind === 'accepted' ? prev : null));
        }
        if (soundOnRef.current) {
          if (event.status === 'CALLED') {
            playYourTurnChime();
          } else if (event.status === 'SERVED') {
            playServedChime();
          }
        }
      },
      events: {
        'token.swap': (payload) => {
          const event = parseTokenSwapEvent(payload);
          if (!event || event.tokenId !== token.id) {
            return;
          }
          handleSwapEvent(event);
        },
      },
      onStateChange: setStreamState,
    });
    return () => handle.close();
  }, [token.queueId, token.id, applyAcceptedPatch]);

  // Local countdown for the pending swap request TTL (server expiry is lazy, §12).
  useEffect(() => {
    if (!pendingRequest) {
      return undefined;
    }
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [pendingRequest]);

  const expiryMs = pendingRequest ? Date.parse(pendingRequest.expiresAt) : null;
  const secondsLeft =
    expiryMs === null || Number.isNaN(expiryMs)
      ? null
      : Math.max(0, Math.ceil((expiryMs - now) / 1000));

  useEffect(() => {
    if (!pendingRequest || secondsLeft === null || secondsLeft > 0) {
      return;
    }
    // Local expiry: mark the request expired on the client; the server expires
    // it lazily on the next read/accept/decline/cancel/replay path.
    setPendingRequest(null);
    setSwapNotice({ kind: 'declined' });
  }, [pendingRequest, secondsLeft, setPendingRequest, setSwapNotice]);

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

  const openSwapSheet = async () => {
    setSwapOpen(true);
    setSwapOptionsLoading(true);
    setSwapOptionsError(null);
    try {
      const options = await getSwapOptions(token.id);
      setSwapOptions(options);
    } catch (err) {
      setSwapOptionsError(err instanceof Error ? err.message : 'Could not load swap options');
    } finally {
      setSwapOptionsLoading(false);
    }
  };

  const closeSwapSheet = () => {
    setSwapOpen(false);
    setSwapOptionsError(null);
  };

  const handleRequestSwap = async (option: SwapOption) => {
    setRequestingTargetId(option.targetTokenId);
    setSwapOptionsError(null);
    try {
      const request = await requestSwap(token.id, { targetTokenId: option.targetTokenId });
      setPendingRequest(request);
      setSwapNotice(null);
      setSwapOpen(false);
    } catch (err) {
      setSwapOptionsError(err instanceof Error ? err.message : 'Could not send the swap request');
    } finally {
      setRequestingTargetId(null);
    }
  };

  const handleCancelRequest = async () => {
    if (!pendingRequest) {
      return;
    }
    setCancelling(true);
    setActionError(null);
    try {
      await cancelSwap(token.id, pendingRequest.id);
      setPendingRequest(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not cancel the request');
    } finally {
      setCancelling(false);
    }
  };

  const handleOfferAccepted = (response: SwapAcceptResponse) => {
    setOffers([]);
    setPendingRequest(null);
    setSwapNotice({
      kind: 'accepted',
      message: `Swap accepted — you are now ${response.myNewTokenCode} at Position ${response.newPosition}`,
    });
    applyAcceptedPatch({
      tokenCode: response.myNewTokenCode,
      peopleAhead: Math.max(0, response.newPosition - 1),
      estimatedWaitSec: response.newEstimatedWaitSec,
    });
  };

  const handleOfferDeclined = (requestId: string) => {
    setOffers((prev) => prev.filter((offer) => offer.requestId !== requestId));
    setSwapNotice({ kind: 'offerDeclined' });
  };

  const showSwapCta = isWaiting && !pendingRequest && swapNotice === null;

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

      {/* Incoming swap offer banner — pinned above the ticket card (token codes only). */}
      {isWaiting ? (
        <SwapOfferBanner
          offers={offers}
          tokenId={token.id}
          onAccepted={handleOfferAccepted}
          onDeclined={handleOfferDeclined}
        />
      ) : null}

      {swapNotice?.kind === 'accepted' ? (
        <section
          className={styles.swapAccepted}
          role="status"
          aria-label="Swap accepted confirmation"
        >
          <Icon name="check_circle" size="1.5rem" />
          <div className={styles.swapNoticeCopy}>
            <h2 className={styles.swapNoticeTitle}>Swap accepted</h2>
            <p className={styles.swapNoticeText}>{swapNotice.message}</p>
          </div>
          <button
            type="button"
            className={styles.swapDismiss}
            onClick={() => setSwapNotice(null)}
            aria-label="Dismiss swap notice"
          >
            ×
          </button>
        </section>
      ) : null}

      {swapNotice?.kind === 'offerDeclined' ? (
        <section className={styles.swapNoticeMuted} role="status" aria-label="Swap offer declined">
          <Icon name="info" size="1.5rem" />
          <div className={styles.swapNoticeCopy}>
            <h2 className={styles.swapNoticeTitle}>Offer declined</h2>
            <p className={styles.swapNoticeText}>
              Your spot is unchanged — you keep ticket {token.tokenCode}.
            </p>
          </div>
          <button
            type="button"
            className={styles.swapDismiss}
            onClick={() => setSwapNotice(null)}
            aria-label="Dismiss swap notice"
          >
            ×
          </button>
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

      {isWaiting && swapNotice?.kind === 'declined' ? (
        <section className={styles.swapDeclined} role="status" aria-label="Swap request outcome">
          <div className={styles.swapDeclinedBody}>
            <Icon name="info" size="1.5rem" />
            <div className={styles.swapNoticeCopy}>
              <h2 className={styles.swapNoticeTitle}>Swap declined or expired</h2>
              <p className={styles.swapNoticeText}>
                Your spot is unchanged. You can send a new swap request anytime.
              </p>
            </div>
            <button
              type="button"
              className={styles.swapDismiss}
              onClick={() => setSwapNotice(null)}
              aria-label="Dismiss swap notice"
            >
              ×
            </button>
          </div>
          <Button block onClick={openSwapSheet}>
            <Icon name="swap_horiz" size="1.125rem" />
            Swap my position
          </Button>
          <p className={styles.swapPrivacy}>
            Running late? Swap with another ticket in this queue. {PRIVACY_LINE}
          </p>
        </section>
      ) : null}

      {isWaiting && pendingRequest ? (
        <section className={styles.swapPending} aria-label="Pending swap request status">
          <span className={styles.swapPendingIcon}>
            <Icon name="hourglass_top" size="1.5rem" />
          </span>
          <h2 className={styles.swapPendingTitle}>
            Waiting on ticket {pendingRequest.targetTokenCode} to decide
          </h2>
          <p className={styles.swapPendingText}>
            They can accept to swap positions, or decline — either way your spot stays yours until
            they answer.
          </p>
          <div className={styles.swapCountdown}>
            <span className={styles.swapCountdownLabel}>Request Expires In</span>
            <strong className={styles.swapCountdownValue}>{formatCountdown(secondsLeft)}</strong>
          </div>
          <Button variant="secondary" block onClick={handleCancelRequest} loading={cancelling}>
            Cancel request
          </Button>
          <p className={styles.swapPrivacyChip}>
            <Icon name="visibility_off" size="1rem" />
            {PRIVACY_LINE}
          </p>
        </section>
      ) : null}

      {showSwapCta ? (
        <div className={styles.swapCta}>
          <Button block onClick={openSwapSheet}>
            <Icon name="swap_horiz" size="1.125rem" />
            Swap my position
          </Button>
          <p className={styles.swapPrivacy}>
            Running late? Swap with another ticket in this queue. {PRIVACY_LINE}
          </p>
        </div>
      ) : null}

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

      <Modal
        open={swapOpen}
        onClose={closeSwapSheet}
        title="Choose a ticket to swap with"
        size="lg"
        className={styles.swapSheet}
      >
        {swapOptionsLoading ? (
          <div className={styles.sheetState}>
            <Spinner label="Loading swap options" />
          </div>
        ) : null}
        {swapOptionsError && !swapOptionsLoading ? (
          <div className={styles.sheetError}>
            <p role="alert">{swapOptionsError}</p>
            <Button variant="secondary" onClick={openSwapSheet}>
              Try again
            </Button>
          </div>
        ) : null}
        {!swapOptionsLoading &&
        !swapOptionsError &&
        swapOptions !== null &&
        swapOptions.length === 0 ? (
          <p className={styles.sheetEmpty}>
            No tickets behind you are available to swap with right now.
          </p>
        ) : null}
        {!swapOptionsLoading && !swapOptionsError && swapOptions && swapOptions.length > 0 ? (
          <ul className={styles.optionList}>
            {swapOptions.map((option) => (
              <li key={option.targetTokenId} className={styles.optionRow}>
                <div className={styles.optionInfo}>
                  <span className={styles.optionCode}>{option.tokenCode}</span>
                  <span className={styles.optionMeta}>
                    Position {option.position} · {formatWait(option.estimatedWaitSec)}
                  </span>
                </div>
                <Button
                  variant="primary"
                  aria-label={`Swap with ${option.tokenCode}`}
                  loading={requestingTargetId === option.targetTokenId}
                  onClick={() => handleRequestSwap(option)}
                >
                  <Icon name="swap_horiz" size="1rem" />
                  Swap
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        <p className={styles.swapPrivacy}>
          <Icon name="visibility_off" size="1rem" />
          {PRIVACY_LINE}
        </p>
      </Modal>
    </>
  );
}

/**
 * Customer PWA — live perforated ticket.
 *
 * Resolves the token, then renders the shop/queue header, the perforated ticket
 * card, the turn-alert card, and the leave/re-join actions. Position and wait
 * estimates stream live from the queue SSE snapshot; the customer's own token
 * transitions and `token.swap` events arrive on a second subscription and drive
 * the audio alerts and the swap sheet / pending panel / offer banner.
 */
export default function LiveTicketPage() {
  const { tokenId } = useParams<{ tokenId: string }>();
  const [token, setToken] = useState<QueueToken | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { snapshot, connectionState } = useQueueStream(
    token?.queueId ?? null,
    getCustomerToken() ?? undefined,
  );

  const updateToken = useCallback((patch: TokenPatch) => {
    setToken((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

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
        {token && !loading ? (
          <LiveTicket token={token} snapshot={snapshot} onTokenUpdate={updateToken} />
        ) : null}
      </main>
      <BrandFooter />
    </div>
  );
}
