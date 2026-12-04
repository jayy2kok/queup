import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { components } from '@/lib/api/schema';
import { fetchBusinessBySlug } from '@/lib/api/endpoints';
import AppHeader from '@/components/layout/AppHeader';
import Button from '@/components/Button';
import Spinner from '@/components/Spinner';
import styles from './ShopPage.module.css';

type BusinessPublic = components['schemas']['BusinessPublic'];
type QueueSummary = components['schemas']['QueueSummary'];

function QueueJoin({ queue }: { queue: QueueSummary }) {
  // Worker A: wire joinQueue + geo-fence + one-tap join for remembered customers here.
  return (
    <Button variant="secondary" disabled={!queue.isOpen}>
      {queue.isOpen ? 'Join queue' : 'Unavailable'}
    </Button>
  );
}

/**
 * Customer PWA — Shop landing / queue selection.
 *
 * Owner: Wave-1 worker A (Customer PWA). Stub showing the shop header, its open
 * queues and the join / book actions. Worker replaces with geo-fence aware join,
 * one-tap join for remembered customers, and booking entry.
 */
export default function ShopPage() {
  const { slug } = useParams<{ slug: string }>();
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
                  <QueueJoin queue={queue} />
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
