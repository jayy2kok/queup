import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { components } from '@/lib/api/schema';
import { ApiError } from '@/lib/api/client';
import { bookAppointment, fetchAvailableSlots, fetchBusinessBySlug } from '@/lib/api/endpoints';
import { useCustomerAuth } from '@/hooks/useCustomerAuth';
import { formatClockTime } from '@/lib/format';
import AppHeader from '@/components/layout/AppHeader';
import Button from '@/components/Button';
import Spinner from '@/components/Spinner';
import EmptyState from '@/components/EmptyState';
import TicketCard, { TicketCode } from '@/components/TicketCard';
import styles from './AppointmentBookingPage.module.css';

type BusinessPublic = components['schemas']['BusinessPublic'];
type QueueSummary = components['schemas']['QueueSummary'];
type AppointmentSlot = components['schemas']['AppointmentSlot'];
type Appointment = components['schemas']['Appointment'];

/** Local calendar date as `YYYY-MM-DD`, matching the native date input value. */
function toLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatSlotTime(iso: string): string {
  return formatClockTime(new Date(iso));
}

function formatAppointmentMoment(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Customer PWA — Appointment booking.
 *
 * Owner: Wave-1 worker A (Customer PWA). Pick a queue (when the shop has more
 * than one) and a date, choose an available slot, and confirm the booking.
 */
export default function AppointmentBookingPage() {
  const { slug } = useParams<{ slug: string }>();
  const { rememberedName, customer } = useCustomerAuth();
  const [shop, setShop] = useState<BusinessPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedQueueId, setSelectedQueueId] = useState('');
  const [date, setDate] = useState(() => toLocalIsoDate(new Date()));
  const [slots, setSlots] = useState<AppointmentSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [slotsRefresh, setSlotsRefresh] = useState(0);
  const [customerName, setCustomerName] = useState('');
  const [booking, setBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [appointment, setAppointment] = useState<Appointment | null>(null);

  useEffect(() => {
    if (!slug) {
      setLoading(false);
      setError('Missing shop');
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchBusinessBySlug(slug)
      .then((result) => {
        if (cancelled) {
          return;
        }
        setShop(result);
        const openQueues = result.queues.filter((queue) => queue.isOpen);
        setSelectedQueueId(openQueues.length > 0 ? openQueues[0].queueId : '');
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

  // Prefill the customer name once the remembered profile is available.
  useEffect(() => {
    const remembered = rememberedName || customer?.displayName || '';
    if (remembered) {
      setCustomerName((current) => current || remembered);
    }
  }, [rememberedName, customer]);

  useEffect(() => {
    if (!slug || !selectedQueueId) {
      setSlots([]);
      return undefined;
    }
    let cancelled = false;
    setSlotsLoading(true);
    setSlotsError(null);
    fetchAvailableSlots(slug, selectedQueueId, date)
      .then((result) => {
        if (!cancelled) {
          setSlots(result);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setSlotsError(
            err instanceof Error ? err.message : 'Could not load available appointment slots',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setSlotsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slug, selectedQueueId, date, slotsRefresh]);

  const handleBook = async (slot: AppointmentSlot) => {
    if (!selectedQueueId) {
      return;
    }
    setBooking(true);
    setBookingError(null);
    const trimmedName = customerName.trim();
    try {
      const result = await bookAppointment({
        queueId: selectedQueueId,
        slotStart: slot.slotStart,
        customerName: trimmedName || undefined,
      });
      setAppointment(result);
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'SLOT_TAKEN' || err.status === 409)) {
        setBookingError('That slot was just taken — pick another');
        setSlotsRefresh((current) => current + 1);
      } else {
        setBookingError(err instanceof Error ? err.message : 'Could not book that slot');
      }
    } finally {
      setBooking(false);
    }
  };

  const openQueues: QueueSummary[] = shop ? shop.queues.filter((queue) => queue.isOpen) : [];
  const selectedQueue = openQueues.find((queue) => queue.queueId === selectedQueueId) ?? null;
  const shopName = shop?.name ?? (slug ? `at /${slug}` : '');

  return (
    <div>
      <AppHeader />
      <main className="page">
        <header className={styles.header}>
          <div>
            <h1>Book an appointment</h1>
            <p className={styles.meta}>{shopName} — pick a slot below.</p>
          </div>
          <Button to={`/s/${slug ?? ''}`} variant="ghost">
            ← Back
          </Button>
        </header>

        {loading ? <Spinner label="Loading appointment times" /> : null}
        {error && !loading ? <p role="alert">{error}</p> : null}

        {shop && !loading && openQueues.length === 0 ? (
          <EmptyState
            title="This shop is not taking appointments right now"
            description="Check back later, or ask the staff about joining a walk-in queue."
          />
        ) : null}

        {shop && !loading && openQueues.length > 0 && appointment ? (
          <TicketCard accent>
            <h2 className={styles.confirmTitle}>You&apos;re booked</h2>
            <TicketCode code={appointment.bookingCode} />
            <p className={styles.confirmLine}>
              {appointment.queueName ?? selectedQueue?.name ?? 'Appointment'}
            </p>
            <p className={styles.confirmLine}>{formatAppointmentMoment(appointment.slotStart)}</p>
            <Button to={`/s/${slug ?? ''}`}>Back to shop</Button>
          </TicketCard>
        ) : null}

        {shop && !loading && openQueues.length > 0 && !appointment ? (
          <div className={styles.form}>
            {openQueues.length > 1 ? (
              <label className={styles.field} htmlFor="appointment-queue">
                <span className={styles.label}>Queue</span>
                <select
                  id="appointment-queue"
                  className={styles.input}
                  value={selectedQueueId}
                  onChange={(event) => setSelectedQueueId(event.target.value)}
                >
                  {openQueues.map((queue) => (
                    <option key={queue.queueId} value={queue.queueId}>
                      {queue.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className={styles.meta}>
                Booking for <strong>{openQueues[0].name}</strong>
              </p>
            )}

            <label className={styles.field} htmlFor="appointment-date">
              <span className={styles.label}>Date</span>
              <input
                id="appointment-date"
                className={styles.input}
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </label>

            <label className={styles.field} htmlFor="appointment-name">
              <span className={styles.label}>Name (optional)</span>
              <input
                id="appointment-name"
                className={styles.input}
                type="text"
                autoComplete="name"
                placeholder="Maya Patel"
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
              />
            </label>

            {slotsLoading ? <Spinner label="Loading available slots" /> : null}
            {slotsError && !slotsLoading ? <p role="alert">{slotsError}</p> : null}
            {!slotsLoading && !slotsError && slots.length === 0 ? (
              <EmptyState title="No slots available" description="Try another date or queue." />
            ) : null}

            {slots.length > 0 ? (
              <ul className={styles.slotList} aria-label="Available appointment slots">
                {slots.map((slot) => (
                  <li key={slot.slotStart}>
                    <button
                      type="button"
                      className={styles.slotButton}
                      disabled={slot.available === 0 || booking}
                      onClick={() => handleBook(slot)}
                    >
                      <span className={styles.slotTime}>{formatSlotTime(slot.slotStart)}</span>
                      <span className={styles.slotPlaces}>
                        {slot.available === 0
                          ? 'Full'
                          : `${slot.available} of ${slot.capacity} left`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {booking ? <p className={styles.meta}>Booking…</p> : null}
            {bookingError ? (
              <p className={styles.error} role="alert">
                {bookingError}
              </p>
            ) : null}
          </div>
        ) : null}
      </main>
    </div>
  );
}
