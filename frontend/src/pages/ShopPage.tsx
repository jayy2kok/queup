import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { components } from '@/lib/api/schema';
import { ApiError } from '@/lib/api/client';
import { fetchBusinessBySlug, joinQueue } from '@/lib/api/endpoints';
import { useCustomerAuth } from '@/hooks/useCustomerAuth';
import { useGeolocation } from '@/hooks/useGeolocation';
import AppHeader from '@/components/layout/AppHeader';
import Button from '@/components/Button';
import Spinner from '@/components/Spinner';
import styles from './ShopPage.module.css';

type BusinessPublic = components['schemas']['BusinessPublic'];
type QueueSummary = components['schemas']['QueueSummary'];
type CustomerProfile = components['schemas']['CustomerProfile'];

interface JoinError {
  message: string;
  /** The customer's existing ticket, when the API returns one (active token). */
  ticketId?: string;
}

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

interface QueueJoinProps {
  shop: BusinessPublic;
  queue: QueueSummary;
  /** Shared auth state — hoisted so every queue card uses one `/auth/me` lookup. */
  customer: CustomerProfile | null;
  authLoading: boolean;
  rememberedName: string;
}

/** One-tap join control for a single queue, with geo-fence enforcement. */
function QueueJoin({ shop, queue, customer, authLoading, rememberedName }: QueueJoinProps) {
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

  if (authLoading) {
    return (
      <Button variant="secondary" loading>
        Join queue
      </Button>
    );
  }

  if (!customer) {
    return (
      <Button to={`/login?returnTo=/s/${shop.slug}`} variant="secondary" disabled={!queue.isOpen}>
        {queue.isOpen ? 'Join queue' : 'Unavailable'}
      </Button>
    );
  }

  return (
    <div className={styles.joinBlock}>
      {displayName ? <p className={styles.joiningAs}>Joining as {displayName}</p> : null}
      <Button
        variant="secondary"
        onClick={handleJoin}
        disabled={!queue.isOpen}
        loading={joining || isLocating}
      >
        {queue.isOpen ? 'Join queue' : 'Unavailable'}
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
 * Customer PWA — Shop landing / queue selection.
 *
 * Owner: Wave-1 worker A (Customer PWA). Shows the shop header, its live queues,
 * geo-fence aware one-tap join for remembered customers, and booking entry.
 */
export default function ShopPage() {
  const { slug } = useParams<{ slug: string }>();
  const { customer, loading: authLoading, rememberedName } = useCustomerAuth();
  const [shop, setShop] = useState<BusinessPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    fetchBusinessBySlug(slug)
      .then((result) => {
        if (!cancelled) {
          setShop(result);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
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

  return (
    <div>
      <AppHeader />
      <main className="page">
        {loading ? <Spinner label="Loading shop" /> : null}
        {error && !loading ? <p role="alert">{error}</p> : null}

        {shop ? (
          <>
            <header className={styles.header}>
              <div>
                <h1>{shop.name}</h1>
                <p className={styles.meta}>
                  {shop.category} · {shop.address}
                </p>
              </div>
              <Button to={`/s/${shop.slug}/book`} variant="secondary">
                Book appointment
              </Button>
            </header>

            <h2 className={styles.sectionTitle}>Live queues</h2>
            <ul className={styles.queueList}>
              {shop.queues.map((queue: QueueSummary) => (
                <li key={queue.queueId} className={styles.queueCard}>
                  <div>
                    <span className={styles.queueName}>{queue.name}</span>
                    {queue.isOpen ? (
                      <span className={styles.openPill}>OPEN</span>
                    ) : (
                      <span className={styles.closedPill}>CLOSED</span>
                    )}
                  </div>
                  <span className={styles.queueMeta}>
                    {queue.peopleWaiting} waiting · ~{Math.round(queue.estimatedWaitSec / 60)} min
                  </span>
                  <QueueJoin
                    shop={shop}
                    queue={queue}
                    customer={customer}
                    authLoading={authLoading}
                    rememberedName={rememberedName}
                  />
                </li>
              ))}
              {shop.queues.length === 0 ? (
                <li className={styles.noQueues}>This shop has no queues yet.</li>
              ) : null}
            </ul>
          </>
        ) : null}
      </main>
    </div>
  );
}
