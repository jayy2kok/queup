import { useEffect, useState } from 'react';
import type { components } from '@/lib/api/schema';
import { searchBusinesses } from '@/lib/api/endpoints';
import { BUSINESS_CATEGORIES } from '@/lib/format';
import AppHeader from '@/components/layout/AppHeader';
import Button from '@/components/Button';
import EmptyState from '@/components/EmptyState';
import Spinner from '@/components/Spinner';
import styles from './ShopDirectoryPage.module.css';

type BusinessDirectoryItem = components['schemas']['BusinessDirectoryItem'];

/**
 * Customer PWA — Shop Directory.
 *
 * Owner: Wave-1 worker A (Customer PWA). This stub provides the routing shell,
 * the search-by-name/category filters, geo-proximity control and the card list
 * of open queues; the worker replaces/extends it with the final design.
 */
export default function ShopDirectoryPage() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('ALL');
  const [items, setItems] = useState<BusinessDirectoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Debounce typing so the directory searches once the customer pauses, not on
    // every keystroke.
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      searchBusinesses({
        q: query || undefined,
        category: category === 'ALL' ? undefined : category,
      })
        .then((page) => {
          if (!cancelled) {
            setItems(page.items);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Could not load the directory');
          }
        })
        .finally(() => {
          if (!cancelled) {
            setLoading(false);
          }
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, category]);

  return (
    <div>
      <AppHeader />
      <main className="page">
        <h1>Find a shop</h1>
        <p className={styles.subtitle}>
          Join a queue or book an appointment — no app install required.
        </p>

        <div className={styles.filters}>
          <input
            type="search"
            className={styles.search}
            placeholder="Search by name…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search businesses"
          />
          <select
            className={styles.select}
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            aria-label="Filter by category"
          >
            <option value="ALL">All categories</option>
            {BUSINESS_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>

        {loading ? <Spinner label="Loading directory" /> : null}
        {error && !loading ? <p role="alert">{error}</p> : null}

        {!loading && !error && items.length === 0 ? (
          <EmptyState title="No shops match" description="Try a different search or category." />
        ) : null}

        <ul className={styles.grid}>
          {items.map((item) => (
            <li key={item.businessId}>
              <div className={styles.card}>
                <div>
                  <h2 className={styles.name}>{item.name}</h2>
                  <p className={styles.meta}>
                    {item.category} · {item.address}
                    {typeof item.distanceKm === 'number'
                      ? ` · ${item.distanceKm.toFixed(1)} km`
                      : ''}
                  </p>
                </div>
                <div className={styles.row}>
                  <span className={styles.wait}>
                    {item.queuesOpen > 0 ? `${item.liveWaiting} waiting` : 'Queue closed'}
                  </span>
                  <Button to={`/s/${item.slug}`}>View shop</Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
