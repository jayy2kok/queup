import AppHeader from '@/components/layout/AppHeader';
import SegmentedTabs, { type SegmentOption } from '@/components/SegmentedTabs';
import EmptyState from '@/components/EmptyState';
import styles from './DashboardPage.module.css';

const viewOptions: SegmentOption<string>[] = [
  { value: 'queues', label: 'Queues' },
  { value: 'appointments', label: 'Appointments' },
  { value: 'analytics', label: 'Analytics' },
  { value: 'settings', label: 'Settings' },
];

/**
 * Business Dashboard — operator console.
 *
 * Owner: Wave-1 worker B (Business Dashboard). Stub for the login/register gate,
 * queue control deck (Call Next / Serve / Skip / Recall / +Walk-in), appointment
 * check-in, geo-fence & queue settings, printable QR poster and daily analytics.
 */
export default function DashboardPage() {
  // Worker B: replace with `useBusinessAuth` gate + tabs backed by real data.
  const tab: string = 'queues';

  return (
    <div>
      <AppHeader actions={<span className={styles.owner}>OWNER</span>} />
      <main className="page">
        <header className={styles.header}>
          <div>
            <h1>Operator dashboard</h1>
            <p className={styles.meta}>
              Queue control deck, appointments, analytics &amp; settings.
            </p>
          </div>
        </header>

        <SegmentedTabs
          value={tab}
          onChange={() => undefined}
          aria-label="Dashboard views"
          options={viewOptions}
        />

        <div className={styles.body}>
          <EmptyState
            title="Queue control deck"
            description="Sign in as a business owner to manage live queues, walk-ins, appointments and daily analytics."
          />
        </div>
      </main>
    </div>
  );
}
