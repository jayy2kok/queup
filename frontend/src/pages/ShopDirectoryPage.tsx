import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { components } from '@/lib/api/schema';
import { searchBusinesses } from '@/lib/api/endpoints';
import { formatWait } from '@/lib/format';
import { useCustomerAuth } from '@/hooks/useCustomerAuth';
import AppHeader from '@/components/layout/AppHeader';
import Button from '@/components/Button';
import EmptyState from '@/components/EmptyState';
import Icon from '@/components/Icon';
import Modal from '@/components/Modal';
import Spinner from '@/components/Spinner';
import styles from './ShopDirectoryPage.module.css';

type BusinessDirectoryItem = components['schemas']['BusinessDirectoryItem'];

interface CategoryChip {
  label: string;
  /** API category enum, or null for "all categories". */
  value: string | null;
}

/** Mockup chips mapped onto the API category enum. */
const CATEGORY_CHIPS: CategoryChip[] = [
  { label: 'All', value: null },
  { label: 'Clinics', value: 'Clinic' },
  { label: 'Banks', value: 'Bank' },
  { label: 'Restaurants', value: 'Restaurant' },
  { label: 'Gov Offices', value: 'Gov Offices' },
];

function formatDistance(distanceKm: number | null | undefined): string | null {
  return typeof distanceKm === 'number' ? `${distanceKm.toFixed(1)} km` : null;
}

function queuesOpenLabel(count: number): string {
  if (count === 0) {
    return 'No queues open';
  }
  return `${count} queue${count === 1 ? '' : 's'} open`;
}

function waitLabel(seconds: number): string {
  return seconds <= 0 ? 'No wait' : `${formatWait(seconds)} wait`;
}

/** Wait threshold (seconds) above which the wait pill switches to vermilion. */
const LONG_WAIT_THRESHOLD_SEC = 15 * 60;

/**
 * Customer PWA — Shop Discovery Directory.
 *
 * Searchable, category-filtered list of nearby shops with live queue counts and
 * wait estimates.
 */
export default function ShopDirectoryPage() {
  const { customer, rememberedName } = useCustomerAuth();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [items, setItems] = useState<BusinessDirectoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);

  const customerName = customer?.displayName || rememberedName;

  useEffect(() => {
    let cancelled = false;
    // Debounce typing so the directory searches once the customer pauses, not on
    // every keystroke.
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      searchBusinesses({
        q: query || undefined,
        category: category ?? undefined,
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
    <div className={styles.screen}>
      <AppHeader identity={customerName ? `Hi, ${customerName} • Verified` : null} />

      <main className={styles.page}>
        <section className={styles.intro} aria-label="Find a queue">
          <div className={styles.introCopy}>
            <h1 className={styles.title}>Nearby Queues</h1>
            <p className={styles.subtitle}>
              Join a live line before you arrive or scan a lobby QR code.
            </p>
          </div>

          <div className={styles.searchRow}>
            <div className={styles.searchField}>
              <Icon name="search" size="1.125rem" className={styles.searchIcon} />
              <input
                ref={searchInputRef}
                type="search"
                className={styles.searchInput}
                placeholder="Search clinics, banks, restaurants, offices..."
                aria-label="Search shops and queues"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <button
              type="button"
              className={styles.scanButton}
              aria-label="Scan QR Code"
              title="Scan QR Code"
              onClick={() => setQrModalOpen(true)}
            >
              <Icon name="qr_code_scanner" size="1.125rem" />
            </button>
          </div>

          <div className={styles.chips} role="tablist" aria-label="Shop categories">
            {CATEGORY_CHIPS.map((chip) => {
              const active = category === chip.value;
              return (
                <button
                  key={chip.label}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={[styles.chip, active ? styles.chipActive : '']
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => setCategory(chip.value)}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        </section>

        {loading ? (
          <div className={styles.state}>
            <Spinner label="Loading directory" />
          </div>
        ) : null}

        {error && !loading ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        {!loading && !error && items.length === 0 ? (
          <EmptyState
            title="No queues in sight"
            description="Try a different search or category — or scan a QR code at the door."
          />
        ) : null}

        <ul className={styles.list}>
          {items.map((item) => {
            const distance = formatDistance(item.distanceKm);
            return (
              <li key={item.businessId}>
                <Link to={`/s/${item.slug}`} className={styles.card}>
                  <div className={styles.cardHead}>
                    <div className={styles.cardTitleWrap}>
                      <div className={styles.metaRow}>
                        <span className={styles.category}>{item.category}</span>
                        {distance ? <span className={styles.distance}>• {distance}</span> : null}
                      </div>
                      <h2 className={styles.cardName}>{item.name}</h2>
                    </div>
                    <span className={styles.chevron}>
                      <Icon name="arrow_forward" size="1.125rem" />
                    </span>
                  </div>

                  {item.geoFenced ? (
                    <span className={styles.geofencePill}>
                      <Icon name="location_on" size="0.8125rem" className={styles.geofenceIcon} />
                      On-Site Geo-fenced
                    </span>
                  ) : null}

                  <div className={styles.footer}>
                    <span className={styles.queuesOpen}>{queuesOpenLabel(item.queuesOpen)}</span>
                    <span
                      className={[
                        styles.waitPill,
                        item.estimatedWaitSec >= LONG_WAIT_THRESHOLD_SEC ? styles.waitPillLong : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      <span className={styles.waitDot} aria-hidden="true" />
                      {waitLabel(item.estimatedWaitSec)}
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </main>

      <Modal open={qrModalOpen} onClose={() => setQrModalOpen(false)} title="Scan Lobby QR Code">
        <p className={styles.qrModalCopy}>
          Point your phone&apos;s camera at a QueUp poster in the shop lobby to jump straight to
          their live queue, or search by shop name here.
        </p>
        <div className={styles.qrModalActions}>
          <Button
            variant="primary"
            onClick={() => {
              setQrModalOpen(false);
              window.setTimeout(() => searchInputRef.current?.focus(), 0);
            }}
          >
            Search by shop name
          </Button>
        </div>
      </Modal>
    </div>
  );
}
