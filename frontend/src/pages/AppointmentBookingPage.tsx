import { useParams } from 'react-router-dom';
import AppHeader from '@/components/layout/AppHeader';
import Button from '@/components/Button';
import styles from './AppointmentBookingPage.module.css';

/**
 * Customer PWA — Appointment booking.
 *
 * Owner: Wave-1 worker A (Customer PWA). Stub for slot picking + confirm; worker
 * wires `fetchAvailableSlots` and `bookAppointment`.
 */
export default function AppointmentBookingPage() {
  const { slug } = useParams<{ slug: string }>();

  return (
    <div>
      <AppHeader />
      <main className="page">
        <header className={styles.header}>
          <div>
            <h1>Book an appointment</h1>
            <p className={styles.meta}>{slug ? `at /${slug}` : ''} — pick a slot below.</p>
          </div>
          <Button to={`/s/${slug ?? ''}`} variant="ghost">
            ← Back
          </Button>
        </header>
        {/* Worker A: date picker + slot list + confirm flow (fetchAvailableSlots → bookAppointment). */}
      </main>
    </div>
  );
}
