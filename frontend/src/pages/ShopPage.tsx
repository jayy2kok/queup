import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { components } from '@/lib/api/schema';
import { ApiError } from '@/lib/api/client';
import { fetchBusinessBySlug, fetchMyTokens, joinQueue } from '@/lib/api/endpoints';
import { formatWait } from '@/lib/format';
import { useCustomerAuth } from '@/hooks/useCustomerAuth';
import { useGeolocation } from '@/hooks/useGeolocation';
import AppHeader from '@/components/layout/AppHeader';
import BrandFooter from '@/components/layout/BrandFooter';
import Button from '@/components/Button';
import EmptyState from '@/components/EmptyState';
import Icon from '@/components/Icon';
import SegmentedTabs from '@/components/SegmentedTabs';
import type { SegmentOption } from '@/components/SegmentedTabs';
import Spinner from '@/components/Spinner';
import StatusPill from '@/components/StatusPill';
import styles from './ShopPage.module.css';

type BusinessPublic = components['schemas']['BusinessPublic'];
type QueueSummary = components['schemas']['QueueSummary'];
type QueueToken = components['schemas']['QueueToken'];
type CustomerProfile = components['schemas']['CustomerProfile'];

type ServiceTab = 'live' | 'book';
type Proximity = 'unknown' | 'verified' | 'outside';

const SERVICE_TABS: SegmentOption<ServiceTab>[] = [
  { value: 'live', label: 'Live Queues' },
  { value: 'book', label: 'Book Appointment' },
];

const PREVIEW_TIME_SLOTS = ['14:30', '15:15', '16:00', '16:45'] as const;

const EARTH_RADIUS_M = 6_371_000;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Great-circle distance in meters between two coordinates. */
function haversineMeters(
  latitudeA: number,
  longitudeA: number,
  latitudeB: number,
  longitudeB: number,
): number {
  const deltaLat = toRadians(latitudeB - latitudeA);
  const deltaLng = toRadians(longitudeB - longitudeA);
  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRadians(latitudeA)) * Math.cos(toRadians(latitudeB)) * Math.sin(deltaLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

function queueWaitLabel(seconds: number): string {
  return seconds <= 0 ? 'No wait' : `${formatWait(seconds)} wait`;
}

function locationActionLabel(isLocating: boolean, outside: boolean): string {
  if (isLocating) {
    return 'Checking…';
  }
  return outside ? 'Update location' : 'Enable location';
}

interface JoinError {
  message: string;
  /** The customer's existing ticket, when the API returns one (active token). */
  ticketId?: string;
}

interface QueueJoinProps {
  shop: BusinessPublic;
  queue: QueueSummary;
  /** Shared auth state — hoisted so every queue card uses one `/auth/me` lookup. */
  customer: CustomerProfile | null;
  /** True while auth is resolving or the customer's active tokens are loading. */
  actionLoading: boolean;
  rememberedName: string;
}

/** One-tap join control for a single queue, with geo-fence enforcement. */
function QueueJoin({ shop, queue, customer, actionLoading, rememberedName }: QueueJoinProps) {
  const navigate = useNavigate();
  const { locate, isLocating } = useGeolocation();
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<JoinError | null>(null);

  const displayName = rememberedName || customer?.displayName || '';

  const handleJoin = async () => {
    setJoining(true);
    setJoinError(null);
    try {
      let coords: { latitude: number; longitude: number } | null = null;

      if (shop.geofenceEnabled) {
        coords = await locate();
        if (!coords) {
          setJoinError({
            message:
              'Location is required to join this queue. Enable location access and try again.',
          });
          return;
        }
        if (
          shop.latitude !== null &&
          shop.longitude !== null &&
          shop.geofenceRadiusM !== null &&
          haversineMeters(coords.latitude, coords.longitude, shop.latitude, shop.longitude) >
            shop.geofenceRadiusM
        ) {
          setJoinError({ message: "You are outside the shop's location area" });
          return;
        }
      }

      const token = await joinQueue(queue.queueId, {
        displayName: displayName || undefined,
        latitude: coords?.latitude,
        longitude: coords?.longitude,
      });
      navigate(`/t/${token.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.token) {
        setJoinError({ message: err.message, ticketId: err.token.id });
      } else {
        setJoinError({
          message: err instanceof Error ? err.message : 'Could not join the queue',
        });
      }
    } finally {
      setJoining(false);
    }
  };

  if (actionLoading) {
    return (
      <Button variant="primary" size="lg" block loading>
        Join Queue in 1 Tap
      </Button>
    );
  }

  if (!customer) {
    return (
      <Button to={`/login?returnTo=/s/${shop.slug}`} variant="primary" size="lg" block>
        Join Queue in 1 Tap
      </Button>
    );
  }

  return (
    <div className={styles.joinBlock}>
      <Button
        variant="primary"
        size="lg"
        block
        onClick={handleJoin}
        loading={joining || isLocating}
      >
        Join Queue in 1 Tap
      </Button>
      {joinError ? (
        <>
          <p className={styles.joinError} role="status" aria-live="polite">
            {joinError.message}
          </p>
          {joinError.ticketId ? (
            <Button to={`/t/${joinError.ticketId}`} variant="ghost">
              View your ticket
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/**
 * Position / wait hint for a customer's active token: "You're next!", "N ahead • ~12 min wait"
 * when waiting, or the turn-served copy for CALLED / SERVING.
 */
function activeTokenHint(token: QueueToken): string {
  if (token.status === 'CALLED') {
    return "It's your turn!";
  }
  if (token.status === 'SERVING') {
    return 'Serving now — head to the counter.';
  }
  const ahead = token.peopleAhead ?? 0;
  if (ahead <= 0) {
    return "You're next!";
  }
  const headcount = `${ahead} ${ahead === 1 ? 'person' : 'people'} ahead`;
  if (token.estimatedWaitSec === null || token.estimatedWaitSec === undefined) {
    return headcount;
  }
  return `${headcount} • ${formatWait(token.estimatedWaitSec)} wait`;
}

/** The customer's existing ticket for a queue, rendered inline on the queue card. */
function QueueTokenCard({ token }: { token: QueueToken }) {
  return (
    <div className={styles.activeTicket}>
      <span className={styles.ticketCodeLabel}>Your Queue Token</span>
      <span className={styles.ticketCode}>{token.tokenCode}</span>
      <p className={styles.ticketHint}>{activeTokenHint(token)}</p>
      <Button to={`/t/${token.id}`} variant="primary" size="lg" block>
        View your ticket
      </Button>
    </div>
  );
}

/**
 * Geo-fence proximity strip. Mirrors the mockup's verified emerald state and an
 * amber "location check required" start state. The actual per-join enforcement
 * still happens in `QueueJoin` (and on the server).
 */
function GeofenceStrip({ shop }: { shop: BusinessPublic }) {
  const { error, isLocating, locate } = useGeolocation();
  const [proximity, setProximity] = useState<Proximity>('unknown');

  const handleCheck = async () => {
    const coords = await locate();
    if (!coords) {
      return;
    }
    if (shop.latitude === null || shop.longitude === null || shop.geofenceRadiusM === null) {
      return;
    }
    const distance = haversineMeters(
      coords.latitude,
      coords.longitude,
      shop.latitude,
      shop.longitude,
    );
    setProximity(distance <= shop.geofenceRadiusM ? 'verified' : 'outside');
  };

  if (proximity === 'verified') {
    return (
      <section aria-label="Location verification" className={styles.geofence}>
        <div className={styles.geoVerified}>
          <span className={styles.geoVerifiedText}>
            <Icon name="my_location" size="0.9375rem" />
            {shop.geofenceRadiusM !== null
              ? `Proximity verified: Within ${shop.geofenceRadiusM}m of shop`
              : 'Proximity verified: Within shop area'}
          </span>
          <span className={styles.gpsOk}>GPS OK</span>
        </div>
        <div className={styles.geoHint}>
          <Icon name="location_on" size="0.8125rem" className={styles.geoHintIcon} />
          <span>On-site check required for walk-in queues</span>
        </div>
      </section>
    );
  }

  const outside = proximity === 'outside';

  return (
    <section aria-label="Location verification" className={styles.geofence}>
      <div className={styles.geoRequired}>
        <span className={styles.geoRequiredText}>
          <Icon name="location_on" size="0.9375rem" />
          <span>
            <span className={styles.geoRequiredTitle}>
              {outside ? 'Outside shop area' : 'Location check required'}
            </span>
            <span className={styles.geoRequiredHint}>
              {outside
                ? 'Move closer to the shop, then check again.'
                : 'Enable location to join walk-in queues.'}
            </span>
          </span>
        </span>
        <button
          type="button"
          className={styles.enableLocation}
          onClick={handleCheck}
          disabled={isLocating}
        >
          {locationActionLabel(isLocating, outside)}
        </button>
      </div>
      {error ? (
        <p className={styles.geoError} role="status">
          Location unavailable: {error.message}
        </p>
      ) : null}
      <div className={styles.geoHint}>
        <Icon name="location_on" size="0.8125rem" className={styles.geoHintIcon} />
        <span>On-site check required for walk-in queues</span>
      </div>
    </section>
  );
}

/**
 * Customer PWA — Shop landing / queue selection.
 *
 * Live queues for one-tap joining, the geo-fence proximity strip, and the
 * appointment explainer that deep-links into the booking flow.
 */
export default function ShopPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const {
    customer,
    loading: authLoading,
    rememberedName,
    logout,
    updateDisplayName,
  } = useCustomerAuth();
  const [shop, setShop] = useState<BusinessPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [tab, setTab] = useState<ServiceTab>('live');
  const [activeTokens, setActiveTokens] = useState<QueueToken[]>([]);
  const [activeTokensLoading, setActiveTokensLoading] = useState(true);

  const customerName = customer?.displayName || rememberedName;
  const headerIdentity = customer ? `Hi, ${customer.displayName || 'Verified'}` : null;

  useEffect(() => {
    if (!slug) {
      setLoading(false);
      setError('Missing shop');
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setNotFound(false);
    fetchBusinessBySlug(slug)
      .then((result) => {
        if (!cancelled) {
          setShop(result);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          setNotFound(true);
        } else {
          setError(err instanceof Error ? err.message : 'Could not load this shop');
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
  }, [slug]);

  // Best-effort: a signed-in customer's active tokens across every business, so a queue card can
  // show their existing ticket instead of "Join Queue in 1 Tap". Guests never trigger this fetch;
  // on failure it falls back to the plain join flow (and the 409 fallback still works).
  useEffect(() => {
    if (authLoading) {
      return undefined;
    }
    if (customer === null) {
      setActiveTokens([]);
      setActiveTokensLoading(false);
      return undefined;
    }
    let cancelled = false;
    setActiveTokensLoading(true);
    fetchMyTokens()
      .then((tokens) => {
        if (!cancelled) {
          setActiveTokens(tokens);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setActiveTokens([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setActiveTokensLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [authLoading, customer]);

  // The queue action stays loading while auth resolves and, once signed in, until the active
  // tokens land — so "Join Queue in 1 Tap" never flashes before the existing ticket resolves.
  const actionLoading = authLoading || (customer !== null && activeTokensLoading);

  const anyQueueOpen = shop?.queues.some((queue) => queue.isOpen) ?? false;

  return (
    <div className={styles.screen}>
      <AppHeader
        backTo="/"
        identity={headerIdentity}
        currentName={customer?.displayName ?? ''}
        onUpdateName={customer ? updateDisplayName : undefined}
        onSignOut={
          customer && logout
            ? () => {
                logout().catch(() => undefined);
              }
            : undefined
        }
        signInTo={!authLoading && !customer && slug ? `/login?returnTo=/s/${slug}` : undefined}
      />

      <main className={styles.page}>
        {loading ? (
          <div className={styles.state}>
            <Spinner label="Loading shop" />
          </div>
        ) : null}

        {error && !loading ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        {notFound && !loading ? (
          <EmptyState
            title="Shop not found"
            description="This shop may have moved or is no longer listed."
            action={<Button to="/">Back to directory</Button>}
          />
        ) : null}

        {shop && !notFound ? (
          <>
            <header className={styles.shopHeader}>
              <div className={styles.shopIdentityText}>
                <h1 className={styles.shopName}>{shop.name}</h1>
                <p className={styles.location}>
                  {shop.address} • {anyQueueOpen ? 'Open now' : 'Closed'}
                </p>
              </div>
              {customer && customerName ? (
                <div className={styles.identityRow}>
                  <span className={styles.identityPill}>
                    <span className={styles.identityDot} aria-hidden="true" />
                    <span>Logged in as {customerName} — No OTP needed</span>
                  </span>
                </div>
              ) : null}
            </header>

            <div className={styles.tabsRow}>
              <SegmentedTabs
                options={SERVICE_TABS}
                value={tab}
                onChange={setTab}
                aria-label="Service mode"
              />
            </div>

            {tab === 'live' ? (
              <div className={styles.panel} role="tabpanel" aria-label="Live queues">
                {shop.geofenceEnabled ? <GeofenceStrip shop={shop} /> : null}

                <ul className={styles.queueList}>
                  {shop.queues.map((queue) => {
                    const activeToken = activeTokens.find(
                      (token) => token.queueId === queue.queueId,
                    );

                    // An active token wins over the closed/join states — even a closed or
                    // geo-fenced queue must surface the customer's existing ticket.
                    if (activeToken) {
                      return (
                        <li key={queue.queueId}>
                          <article className={styles.queueCard}>
                            <div className={styles.queueTop}>
                              <div className={styles.queueTitleWrap}>
                                <div className={styles.queueMetaRow}>
                                  <span className={styles.prefix}>Prefix {queue.prefix}</span>
                                  <span className={styles.waitingCount}>
                                    • {queue.peopleWaiting} waiting
                                  </span>
                                </div>
                                <h2 className={styles.queueName}>{queue.name}</h2>
                              </div>
                              <StatusPill status={activeToken.status} />
                            </div>
                            <QueueTokenCard token={activeToken} />
                          </article>
                        </li>
                      );
                    }

                    if (!queue.isOpen) {
                      return (
                        <li key={queue.queueId}>
                          <article className={`${styles.queueCard} ${styles.queueCardClosed}`}>
                            <div className={styles.queueTop}>
                              <div className={styles.queueTitleWrap}>
                                <div className={styles.queueMetaRow}>
                                  <span className={styles.prefix}>Prefix {queue.prefix}</span>
                                </div>
                                <h2 className={`${styles.queueName} ${styles.queueNameClosed}`}>
                                  {queue.name}
                                </h2>
                              </div>
                              <span className={styles.closedPill}>CLOSED</span>
                            </div>
                            <p className={styles.closedCopy}>This queue is closed</p>
                          </article>
                        </li>
                      );
                    }

                    return (
                      <li key={queue.queueId}>
                        <article className={styles.queueCard}>
                          <div className={styles.queueTop}>
                            <div className={styles.queueTitleWrap}>
                              <div className={styles.queueMetaRow}>
                                <span className={styles.prefix}>Prefix {queue.prefix}</span>
                                <span className={styles.waitingCount}>
                                  • {queue.peopleWaiting} waiting
                                </span>
                              </div>
                              <h2 className={styles.queueName}>{queue.name}</h2>
                            </div>
                            <span className={styles.waitPill}>
                              <span className={styles.waitDot} aria-hidden="true" />
                              {queueWaitLabel(queue.estimatedWaitSec)}
                            </span>
                          </div>
                          <QueueJoin
                            shop={shop}
                            queue={queue}
                            customer={customer}
                            actionLoading={actionLoading}
                            rememberedName={rememberedName}
                          />
                        </article>
                      </li>
                    );
                  })}
                  {shop.queues.length === 0 ? (
                    <li>
                      <EmptyState
                        title="No queues yet"
                        description="This shop hasn't opened a line. Check back soon."
                      />
                    </li>
                  ) : null}
                </ul>
              </div>
            ) : (
              <div className={styles.panel} role="tabpanel" aria-label="Book appointment">
                <article className={styles.bookCard}>
                  <div className={styles.bookIntro}>
                    <span className={styles.bookKicker}>Scheduled Slots</span>
                    <h2 className={styles.bookTitle}>Next Available Today</h2>
                    <p className={styles.bookCopy}>
                      Reserve a fixed arrival window with automatic check-in for{' '}
                      {customerName || 'you'}.
                    </p>
                  </div>
                  <div className={styles.slotGrid}>
                    {PREVIEW_TIME_SLOTS.map((slot) => (
                      <Link
                        key={slot}
                        to={`/s/${shop.slug}/book?time=${encodeURIComponent(slot)}`}
                        className={styles.slotPreview}
                      >
                        {slot}
                      </Link>
                    ))}
                  </div>
                  <Button
                    variant="primary"
                    size="lg"
                    block
                    onClick={() => navigate(`/s/${shop.slug}/book`)}
                  >
                    Book an appointment
                  </Button>
                </article>
              </div>
            )}
          </>
        ) : null}
      </main>
      <BrandFooter />
    </div>
  );
}
