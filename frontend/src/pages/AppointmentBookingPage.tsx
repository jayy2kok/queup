import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { components } from '@/lib/api/schema';
import { ApiError } from '@/lib/api/client';
import {
  bookAppointment,
  checkInAppointment,
  fetchAvailableSlots,
  fetchBusinessBySlug,
} from '@/lib/api/endpoints';
import { useCustomerAuth } from '@/hooks/useCustomerAuth';
import AppHeader from '@/components/layout/AppHeader';
import Button from '@/components/Button';
import EmptyState from '@/components/EmptyState';
import Icon from '@/components/Icon';
import Spinner from '@/components/Spinner';
import TicketCard, { TicketDivider } from '@/components/TicketCard';
import styles from './AppointmentBookingPage.module.css';

type BusinessPublic = components['schemas']['BusinessPublic'];
type QueueSummary = components['schemas']['QueueSummary'];
type AppointmentSlot = components['schemas']['AppointmentSlot'];
type Appointment = components['schemas']['Appointment'];
type AppointmentStatus = components['schemas']['AppointmentStatus'];

interface DateOption {
  /** Local calendar date, `YYYY-MM-DD`, sent to the slots endpoint. */
  iso: string;
  /** `Today` for the first tile, otherwise the short weekday (e.g. `Fri`). */
  weekday: string;
  /** Month + day (e.g. `Dec 5`). */
  dayLabel: string;
}

interface QueueSlotProbe {
  queueId: string;
  slots: AppointmentSlot[];
}

const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  BOOKED: 'Booked',
  CHECKED_IN: 'Checked In',
  CANCELLED: 'Cancelled',
  COMPLETED: 'Completed',
};

const APPOINTMENT_STATUS_HINTS: Record<AppointmentStatus, string> = {
  BOOKED: 'Converts your booking into a live queue token when you arrive.',
  CHECKED_IN: "You're checked in — your live queue token is active.",
  CANCELLED: 'This appointment was cancelled.',
  COMPLETED: 'This appointment is complete.',
};

/** Local calendar date as `YYYY-MM-DD`, matching the slots endpoint. */
function toLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** The five date tiles shown in the horizontal strip, starting today. */
function buildDateOptions(): DateOption[] {
  const today = new Date();
  const options: DateOption[] = [];
  for (let offset = 0; offset < 5; offset += 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    options.push({
      iso: toLocalIsoDate(date),
      weekday: offset === 0 ? 'Today' : date.toLocaleDateString(undefined, { weekday: 'short' }),
      dayLabel: date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    });
  }
  return options;
}

/** `10:30 AM` — the mockup's 12-hour slot copy. */
function formatSlotClock(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

/** `Tue, May 5` — the appointment date line. */
function formatAppointmentDay(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

/** Slot length in minutes derived from the first slot, or null when unknown. */
function slotLengthMinutes(slots: AppointmentSlot[]): number | null {
  const first = slots[0];
  if (!first) {
    return null;
  }
  const minutes = Math.round(
    (new Date(first.slotEnd).getTime() - new Date(first.slotStart).getTime()) / 60_000,
  );
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
}

/**
 * Customer PWA — appointment booking and confirmed check-in pass.
 *
 * Mirrors the Appointment Booking & Check-In Pass mockup: a five-day date strip,
 * a service picker, a slot grid, and the perforated confirmed pass with the
 * emerald arrival check-in that converts the booking into a live queue token.
 */
export default function AppointmentBookingPage() {
  const { slug } = useParams<{ slug: string }>();
  const { rememberedName, customer } = useCustomerAuth();
  const initialDateRef = useRef<string>(toLocalIsoDate(new Date()));
  const userSelectedServiceRef = useRef(false);
  const [dateOptions] = useState(buildDateOptions);

  const [shop, setShop] = useState<BusinessPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedQueueId, setSelectedQueueId] = useState('');
  const [slotMinutesByQueue, setSlotMinutesByQueue] = useState<Record<string, number>>({});
  const [date, setDate] = useState(initialDateRef.current);
  const [slots, setSlots] = useState<AppointmentSlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<AppointmentSlot | null>(null);
  const [slotsLoading, setSlotsLoading] = useState(true);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [slotsRefresh, setSlotsRefresh] = useState(0);

  const [customerName, setCustomerName] = useState('');
  const [booking, setBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [checkingIn, setCheckingIn] = useState(false);
  const [checkInError, setCheckInError] = useState<string | null>(null);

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

  // Resolve the default service: the first queue that returns slots, else the
  // first open queue. Probing also reveals each queue's slot length.
  useEffect(() => {
    if (!slug || !shop) {
      return undefined;
    }
    const openQueuesForProbe = shop.queues.filter((queue) => queue.isOpen);
    if (openQueuesForProbe.length === 0) {
      return undefined;
    }
    const shopSlug = slug;
    let cancelled = false;
    setSlotsLoading(true);

    async function resolveDefaultService() {
      const probes = await Promise.all(
        openQueuesForProbe.map(async (queue): Promise<QueueSlotProbe> => {
          try {
            const queueSlots = await fetchAvailableSlots(
              shopSlug,
              queue.queueId,
              initialDateRef.current,
            );
            return { queueId: queue.queueId, slots: queueSlots };
          } catch {
            return { queueId: queue.queueId, slots: [] };
          }
        }),
      );
      if (cancelled) {
        return;
      }
      const minutesByQueue: Record<string, number> = {};
      probes.forEach((probe) => {
        const minutes = slotLengthMinutes(probe.slots);
        if (minutes !== null) {
          minutesByQueue[probe.queueId] = minutes;
        }
      });
      setSlotMinutesByQueue(minutesByQueue);
      if (userSelectedServiceRef.current) {
        return;
      }
      const firstWithSlots = probes.find((probe) => probe.slots.length > 0);
      setSelectedQueueId(firstWithSlots ? firstWithSlots.queueId : openQueuesForProbe[0].queueId);
    }

    resolveDefaultService().catch(() => {
      if (!cancelled && !userSelectedServiceRef.current) {
        setSelectedQueueId(openQueuesForProbe[0].queueId);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [shop, slug]);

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
          setSlots([]);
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

  // Prefill the customer name once the remembered profile is available.
  useEffect(() => {
    const remembered = rememberedName || customer?.displayName || '';
    if (remembered) {
      setCustomerName((current) => current || remembered);
    }
  }, [rememberedName, customer]);

  const handleDateSelect = (isoDate: string) => {
    setDate(isoDate);
    setSelectedSlot(null);
    setBookingError(null);
  };

  const handleServiceSelect = (queueId: string) => {
    userSelectedServiceRef.current = true;
    setSelectedQueueId(queueId);
    setSelectedSlot(null);
    setBookingError(null);
  };

  const handleBook = async () => {
    if (!selectedQueueId || !selectedSlot) {
      return;
    }
    setBooking(true);
    setBookingError(null);
    const trimmedName = customerName.trim();
    try {
      const result = await bookAppointment({
        queueId: selectedQueueId,
        slotStart: selectedSlot.slotStart,
        slotEnd: selectedSlot.slotEnd,
        customerName: trimmedName || undefined,
      });
      setAppointment(result);
      setSelectedSlot(null);
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'SLOT_TAKEN' || err.status === 409)) {
        setBookingError('That slot was just taken — pick another');
        setSelectedSlot(null);
        setSlotsRefresh((current) => current + 1);
      } else {
        setBookingError(err instanceof Error ? err.message : 'Could not book that slot');
      }
    } finally {
      setBooking(false);
    }
  };

  const handleCheckIn = async () => {
    if (!appointment) {
      return;
    }
    setCheckingIn(true);
    setCheckInError(null);
    try {
      const result = await checkInAppointment(appointment.id);
      setAppointment(result.appointment);
    } catch (err) {
      setCheckInError(
        err instanceof Error ? err.message : 'Could not check in for this appointment',
      );
    } finally {
      setCheckingIn(false);
    }
  };

  const openQueues: QueueSummary[] = shop ? shop.queues.filter((queue) => queue.isOpen) : [];
  const selectedQueue = openQueues.find((queue) => queue.queueId === selectedQueueId) ?? null;
  const selectedSlotClock = selectedSlot ? formatSlotClock(selectedSlot.slotStart) : '';
  const shopBackLink = `/s/${slug ?? ''}`;
  const headingName = shop?.name ?? 'Book an appointment';
  const greetingName = customerName.trim() || rememberedName || customer?.displayName || '';
  const appointmentQueueName = appointment?.queueName ?? selectedQueue?.name ?? 'Appointment';
  const appointmentStatus = appointment?.status ?? 'BOOKED';
  const appointmentStatusLabel = APPOINTMENT_STATUS_LABELS[appointmentStatus];
  const appointmentStatusHint = APPOINTMENT_STATUS_HINTS[appointmentStatus];
  const statusIsNeutral = appointmentStatus === 'CANCELLED' || appointmentStatus === 'COMPLETED';
  const statusIsBooked = appointmentStatus === 'BOOKED';
  const passName = appointment?.customerName || customerName.trim() || 'Guest';

  return (
    <div>
      <AppHeader backTo={shopBackLink} />
      <main className={styles.page}>
        <header className={styles.heading}>
          <h1 className={styles.title}>{headingName}</h1>
          <p className={styles.subcopy}>
            Reserve a fixed arrival window with automatic check-in
            {greetingName ? ` for ${greetingName}` : ''}.
          </p>
        </header>

        {loading ? <Spinner label="Loading appointment times" /> : null}
        {error && !loading ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        {shop && !loading && openQueues.length === 0 ? (
          <EmptyState
            icon={<Icon name="event_busy" size="1.75rem" />}
            title="This shop is not taking appointments right now"
            description="Check back later, or ask the staff about joining a walk-in queue."
            action={
              <Button to={shopBackLink} variant="secondary">
                Back to shop
              </Button>
            }
          />
        ) : null}

        {shop && !loading && openQueues.length > 0 && appointment ? (
          <article aria-label="Confirmed Appointment Pass" className={styles.passWrap}>
            <TicketCard className={styles.pass}>
              <div className={styles.passHead}>
                <span className={styles.passKicker}>Confirmed Appointment Pass</span>
                <span
                  className={[styles.statusPill, statusIsNeutral ? styles.statusNeutral : '']
                    .filter(Boolean)
                    .join(' ')}
                  role="status"
                >
                  <span className={styles.statusDot} aria-hidden="true" />
                  {appointmentStatusLabel}
                </span>
              </div>

              <div className={styles.passCodeRow}>
                <div className={styles.passField}>
                  <span className={styles.passLabel}>Booking Code</span>
                  <p className={styles.passCode}>{appointment.bookingCode}</p>
                </div>
                <div className={[styles.passField, styles.passFieldEnd].join(' ')}>
                  <span className={styles.passLabel}>Slot Window</span>
                  <p className={styles.passWindow}>
                    {formatSlotClock(appointment.slotStart)} –{' '}
                    {formatSlotClock(appointment.slotEnd)}
                  </p>
                </div>
              </div>

              <TicketDivider />

              <div className={styles.passLower}>
                <p className={styles.passWhen}>
                  {formatAppointmentDay(appointment.slotStart)} •{' '}
                  {formatSlotClock(appointment.slotStart)}
                </p>
                <p className={styles.passQueue}>{appointmentQueueName}</p>
                <p className={styles.passFooter}>
                  {passName} • {statusIsBooked ? 'Check in on arrival' : appointmentStatusLabel}
                </p>

                {statusIsBooked ? (
                  <div className={styles.checkInBlock}>
                    <Button
                      block
                      size="lg"
                      className={styles.checkInButton}
                      onClick={handleCheckIn}
                      loading={checkingIn}
                      disabled={checkingIn}
                    >
                      <Icon name="qr_code_2" size="1.125rem" />
                      Check In on Arrival
                    </Button>
                    <p className={styles.checkInHint}>{appointmentStatusHint}</p>
                  </div>
                ) : (
                  <p className={styles.checkInHint}>{appointmentStatusHint}</p>
                )}

                {checkInError ? (
                  <p className={styles.error} role="alert">
                    {checkInError}
                  </p>
                ) : null}
              </div>
            </TicketCard>
          </article>
        ) : null}

        {shop && !loading && openQueues.length > 0 && !appointment ? (
          <section className={styles.bookingSection} aria-label="Select date and time slot">
            <div
              className={styles.dateStrip}
              role="radiogroup"
              aria-label="Select appointment date"
            >
              {dateOptions.map((option) => {
                const isSelected = option.iso === date;
                return (
                  <button
                    key={option.iso}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={[styles.datePill, isSelected ? styles.datePillSelected : '']
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => handleDateSelect(option.iso)}
                  >
                    <span className={styles.dateWeekday}>{option.weekday}</span>
                    <span className={styles.dateDay}>{option.dayLabel}</span>
                  </button>
                );
              })}
            </div>

            <div className={styles.fieldGroup}>
              <span className={styles.fieldLabel} id="service-label">
                Queue / Service
              </span>
              <div className={styles.serviceList} role="radiogroup" aria-labelledby="service-label">
                {openQueues.map((queue) => {
                  const isSelected = queue.queueId === selectedQueueId;
                  const minutes = slotMinutesByQueue[queue.queueId];
                  return (
                    <button
                      key={queue.queueId}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      className={[
                        styles.serviceOption,
                        isSelected ? styles.serviceOptionSelected : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => handleServiceSelect(queue.queueId)}
                    >
                      <span className={styles.serviceName}>{queue.name}</span>
                      {minutes !== undefined ? (
                        <span className={styles.serviceMeta}>— {minutes} min slots</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className={styles.fieldGroup} htmlFor="appointment-name">
              <span className={styles.fieldLabel}>Name (optional)</span>
              <input
                id="appointment-name"
                className={styles.textInput}
                type="text"
                autoComplete="name"
                placeholder="Maya Patel"
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
              />
            </label>

            <div className={styles.fieldGroup}>
              <span className={styles.fieldLabel} id="slots-label">
                Available Slots
              </span>

              {slotsLoading ? <Spinner label="Loading available slots" /> : null}
              {slotsError && !slotsLoading ? (
                <p className={styles.error} role="alert">
                  {slotsError}
                </p>
              ) : null}

              {!slotsLoading && !slotsError && slots.length > 0 ? (
                <div className={styles.slotGrid} role="radiogroup" aria-labelledby="slots-label">
                  {slots.map((slot) => {
                    const isSelected = selectedSlot?.slotStart === slot.slotStart;
                    const isFull = slot.available === 0;
                    return (
                      <button
                        key={slot.slotStart}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        disabled={isFull || booking}
                        className={[styles.slotPill, isSelected ? styles.slotPillSelected : '']
                          .filter(Boolean)
                          .join(' ')}
                        onClick={() => setSelectedSlot(slot)}
                      >
                        {formatSlotClock(slot.slotStart)} •{' '}
                        {isFull ? 'Full' : `${slot.available} left`}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {!slotsLoading && !slotsError && slots.length === 0 ? (
                <EmptyState
                  icon={<Icon name="event_busy" size="1.75rem" />}
                  title="No appointment slots configured for this date"
                  description="Try another date, or head back to the shop."
                  action={
                    <Button to={shopBackLink} variant="secondary">
                      Back to shop
                    </Button>
                  }
                />
              ) : null}
            </div>

            <Button
              block
              size="lg"
              className={[styles.cta, selectedSlot ? '' : styles.ctaIdle].filter(Boolean).join(' ')}
              disabled={!selectedSlot || booking}
              loading={booking}
              onClick={handleBook}
            >
              {selectedSlot ? `Book ${selectedSlotClock} Slot` : 'Book a Slot'}
            </Button>

            {bookingError ? (
              <p className={styles.error} role="alert">
                {bookingError}
              </p>
            ) : null}
          </section>
        ) : null}
      </main>
    </div>
  );
}
