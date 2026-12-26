import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { components } from '@/lib/api/schema';
import { fetchMyTokens, searchBusinesses } from '@/lib/api/endpoints';
import { formatWait, TOKEN_STATUS_LABELS } from '@/lib/format';
import { useCustomerAuth } from '@/hooks/useCustomerAuth';
import AppHeader from '@/components/layout/AppHeader';
import BrandFooter from '@/components/layout/BrandFooter';
import Button from '@/components/Button';
import EmptyState from '@/components/EmptyState';
import Icon from '@/components/Icon';
import Modal from '@/components/Modal';
import Spinner from '@/components/Spinner';
import StatusPill from '@/components/StatusPill';
import styles from './ShopDirectoryPage.module.css';

type BusinessDirectoryItem = components['schemas']['BusinessDirectoryItem'];
type QueueToken = components['schemas']['QueueToken'];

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

interface DetectedBarcode {
  rawValue?: string;
}

interface BarcodeDetectorInstance {
  detect(source: ImageBitmapSource): Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats: string[] }): BarcodeDetectorInstance;
  getSupportedFormats?: () => Promise<string[]>;
}

function getBarcodeDetectorCtor(): BarcodeDetectorConstructor | null {
  const candidate = (window as Window & { BarcodeDetector?: BarcodeDetectorConstructor })
    .BarcodeDetector;
  return typeof candidate === 'function' ? candidate : null;
}

/** Extracts an in-app QueUp route (`/s/:slug`, `/s/:slug/book`, `/t/:id`) from a QR payload. */
export function parseQueUpQrRoute(rawValue: string): string | null {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return null;
  }
  const routePattern = /^\/(?:s\/[^/?#]+(?:\/book)?|t\/[^/?#]+)$/;
  if (routePattern.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      routePattern.test(parsed.pathname)
    ) {
      return `${parsed.pathname}${parsed.search}`;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Customer PWA — Shop Discovery Directory.
 *
 * Searchable, category-filtered list of nearby shops with live queue counts and
 * wait estimates.
 */
export default function ShopDirectoryPage() {
  const navigate = useNavigate();
  const { customer, loading: authLoading, logout, updateDisplayName } = useCustomerAuth();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [items, setItems] = useState<BusinessDirectoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [signedOutNotice, setSignedOutNotice] = useState(false);
  const [qrModalMode, setQrModalMode] = useState<'closed' | 'camera' | 'fallback'>('closed');
  const [requestingCamera, setRequestingCamera] = useState(false);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [activeTokens, setActiveTokens] = useState<QueueToken[]>([]);

  const identityLabel = customer ? customer.displayName || 'Verified' : null;

  const handleSignOut = async () => {
    await logout();
    setSignedOutNotice(true);
  };

  const stopCameraStream = useCallback(() => {
    const activeStream = streamRef.current;
    if (activeStream) {
      activeStream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const closeQrModal = useCallback(() => {
    stopCameraStream();
    setScanNotice(null);
    setQrModalMode('closed');
  }, [stopCameraStream]);

  useEffect(() => stopCameraStream, [stopCameraStream]);

  const handleOpenQrScanner = async () => {
    if (requestingCamera) {
      return;
    }
    setScanNotice(null);
    const DetectorCtor = getBarcodeDetectorCtor();
    const canRequestMedia =
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function';

    if (!DetectorCtor || !canRequestMedia) {
      setQrModalMode('fallback');
      return;
    }

    setRequestingCamera(true);
    try {
      if (typeof DetectorCtor.getSupportedFormats === 'function') {
        const formats = await DetectorCtor.getSupportedFormats();
        if (!formats.includes('qr_code')) {
          setQrModalMode('fallback');
          return;
        }
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setQrModalMode('camera');
    } catch {
      stopCameraStream();
      setQrModalMode('fallback');
    } finally {
      setRequestingCamera(false);
    }
  };

  useEffect(() => {
    if (qrModalMode !== 'camera') {
      return undefined;
    }
    const DetectorCtor = getBarcodeDetectorCtor();
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!DetectorCtor || !video || !stream) {
      return undefined;
    }

    let detector: BarcodeDetectorInstance;
    try {
      detector = new DetectorCtor({ formats: ['qr_code'] });
    } catch {
      stopCameraStream();
      setQrModalMode('fallback');
      return undefined;
    }

    video.srcObject = stream;
    video.play().catch(() => undefined);

    let cancelled = false;
    let scanning = false;
    const timer = window.setInterval(() => {
      if (cancelled || scanning || video.readyState < 2) {
        return;
      }
      scanning = true;
      detector
        .detect(video)
        .then((barcodes) => {
          if (cancelled) {
            return;
          }
          const values = barcodes
            .map((code) => code.rawValue)
            .filter((value): value is string => Boolean(value));
          const matchedRoute = values.map(parseQueUpQrRoute).find((route) => route !== null);
          if (matchedRoute) {
            closeQrModal();
            navigate(matchedRoute);
            return;
          }
          if (values.length > 0) {
            setScanNotice('Not a QueUp QR code — point at a shop lobby poster.');
          }
        })
        .catch(() => {
          // Transient frame read failure while camera warms up; continue scanning.
        })
        .finally(() => {
          scanning = false;
        });
    }, 250);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [qrModalMode, closeQrModal, navigate, stopCameraStream]);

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

  // Best-effort: signed-in customers see their active tickets across every business, above the
  // directory and as compact indicators on matching cards. Guests never trigger this fetch; on
  // failure the directory simply renders without the active-ticket surfaces.
  useEffect(() => {
    if (authLoading) {
      return undefined;
    }
    if (customer === null) {
      setActiveTokens([]);
      return undefined;
    }
    let cancelled = false;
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
      });
    return () => {
      cancelled = true;
    };
  }, [authLoading, customer]);

  return (
    <div className={styles.screen}>
      <AppHeader
        identity={identityLabel ? `Hi, ${identityLabel}` : null}
        currentName={customer?.displayName ?? ''}
        onUpdateName={customer ? updateDisplayName : undefined}
        onSignOut={customer ? handleSignOut : undefined}
        signInTo={!authLoading && !customer ? '/login?returnTo=/' : undefined}
      />

      <main className={styles.page}>
        {signedOutNotice ? (
          <div className={styles.noticeBanner} role="status">
            <span>Signed out on this device.</span>
            <button
              type="button"
              className={styles.noticeDismiss}
              onClick={() => setSignedOutNotice(false)}
              aria-label="Dismiss notice"
            >
              <Icon name="close" size="0.875rem" />
            </button>
          </div>
        ) : null}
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
              disabled={requestingCamera}
              onClick={handleOpenQrScanner}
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

        {activeTokens.length > 0 ? (
          <section className={styles.activeTickets} aria-label="Your active tickets">
            <h2 className={styles.activeTicketsTitle}>Your Active Tickets</h2>
            <ul className={styles.activeTicketsList}>
              {activeTokens.map((token) => (
                <li key={token.id}>
                  <Link to={`/t/${token.id}`} className={styles.activeTicketCard}>
                    <div className={styles.activeTicketInfo}>
                      <span className={styles.activeTicketBusiness}>{token.businessName}</span>
                      <span className={styles.activeTicketQueue}>{token.queueName}</span>
                    </div>
                    <div className={styles.activeTicketRight}>
                      <span className={styles.activeTicketCode}>{token.tokenCode}</span>
                      <StatusPill status={token.status} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <ul className={styles.list}>
          {items.map((item) => {
            const distance = formatDistance(item.distanceKm);
            const itemTokens = activeTokens.filter((token) => token.businessSlug === item.slug);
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

                  {itemTokens.length > 0 ? (
                    <div className={styles.inlineTickets}>
                      {itemTokens.map((token) => (
                        <span key={token.id} className={styles.inlineTicketPill}>
                          Ticket {token.tokenCode} • {TOKEN_STATUS_LABELS[token.status]}
                        </span>
                      ))}
                    </div>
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

        <footer className={styles.portalFooter}>
          <span>Running a business?</span>
          <Link to="/dashboard" className={styles.portalLink}>
            Business Owner Console
            <Icon name="arrow_forward" size="0.875rem" />
          </Link>
        </footer>
      </main>

      <BrandFooter />

      <Modal open={qrModalMode !== 'closed'} onClose={closeQrModal} title="Scan Lobby QR Code">
        {qrModalMode === 'camera' ? (
          <div className={styles.scannerBody}>
            <div className={styles.scannerViewport}>
              <video
                ref={videoRef}
                className={styles.scannerVideo}
                autoPlay
                playsInline
                muted
                aria-label="Live QR camera preview"
              />
              <div className={styles.scannerReticle} aria-hidden="true" />
            </div>
            <p className={styles.qrModalCopy}>
              {scanNotice ?? 'Point your camera at a QueUp poster in the shop lobby.'}
            </p>
            <div className={styles.qrModalActions}>
              <Button variant="secondary" onClick={closeQrModal}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className={styles.qrModalCopy}>
              Point your phone&apos;s camera at a QueUp poster in the shop lobby to jump straight to
              their live queue, or search by shop name here.
            </p>
            <div className={styles.qrModalActions}>
              <Button
                variant="primary"
                onClick={() => {
                  closeQrModal();
                  window.setTimeout(() => searchInputRef.current?.focus(), 0);
                }}
              >
                Search by shop name
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
