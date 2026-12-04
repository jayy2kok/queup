import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import AppHeader from '@/components/layout/AppHeader';
import Button from '@/components/Button';
import EmptyState from '@/components/EmptyState';
import Modal from '@/components/Modal';
import SegmentedTabs, { type SegmentOption } from '@/components/SegmentedTabs';
import Spinner from '@/components/Spinner';
import StatusPill from '@/components/StatusPill';
import { apiFetchAuthenticated, getBusinessToken } from '@/lib/api/client';
import {
  addWalkIn,
  callNext,
  completeToken,
  createQueue,
  fetchDailyAnalytics,
  fetchMyBusiness,
  fetchQueue,
  recallToken,
  serveToken,
  skipToken,
  updateMyBusiness,
  updateQueue,
} from '@/lib/api/endpoints';
import type { components } from '@/lib/api/schema';
import { BUSINESS_CATEGORIES, formatClockTime, formatWait } from '@/lib/format';
import { useBusinessAuth } from '@/hooks/useBusinessAuth';
import { useQueueStream } from '@/hooks/useQueueStream';
import styles from './DashboardPage.module.css';

type BusinessAuth = ReturnType<typeof useBusinessAuth>;
type Business = components['schemas']['Business'];
type BusinessRegisterRequest = components['schemas']['BusinessRegisterRequest'];
type BusinessUpdateRequest = components['schemas']['BusinessUpdateRequest'];
type Queue = components['schemas']['Queue'];
type QueueCreateRequest = components['schemas']['QueueCreateRequest'];
type QueueDetail = components['schemas']['QueueDetail'];
type QueueToken = components['schemas']['QueueToken'];
type WalkInRequest = components['schemas']['WalkInRequest'];
type Appointment = components['schemas']['Appointment'];
type AppointmentCheckInResponse = components['schemas']['AppointmentCheckInResponse'];
type AnalyticsDaily = components['schemas']['AnalyticsDaily'];
type TokenSource = components['schemas']['TokenSource'];

type AuthMode = 'login' | 'register';
type ViewKey = 'queues' | 'appointments' | 'analytics' | 'settings';

const viewOptions: SegmentOption<ViewKey>[] = [
  { value: 'queues', label: 'Queues' },
  { value: 'appointments', label: 'Appointments' },
  { value: 'analytics', label: 'Analytics' },
  { value: 'settings', label: 'Settings' },
];

const authModeOptions: SegmentOption<AuthMode>[] = [
  { value: 'login', label: 'Sign in' },
  { value: 'register', label: 'Create account' },
];

const SOURCE_LABELS: Record<TokenSource, string> = {
  ONLINE: 'Online',
  WALK_IN: 'Walk-in',
  APPOINTMENT: 'Appointment',
};

const SOURCE_TONE: Record<TokenSource, string> = {
  ONLINE: styles.sourceOnline,
  WALK_IN: styles.sourceWalkIn,
  APPOINTMENT: styles.sourceAppointment,
};

/** Local calendar date as `YYYY-MM-DD`, matching the native date input value. */
function todayIso(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'email' | 'password' | 'number' | 'date' | 'tel';
  placeholder?: string;
  required?: boolean;
  inputMode?: 'text' | 'numeric' | 'decimal' | 'tel' | 'email';
  min?: number;
  step?: number;
  autoComplete?: string;
}

/** Labelled input row shared by every dashboard form. */
function TextField({
  id,
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  required = false,
  inputMode,
  min,
  step,
  autoComplete,
}: TextFieldProps) {
  return (
    <label className={styles.field} htmlFor={id}>
      <span className={styles.label}>{label}</span>
      <input
        id={id}
        className={styles.input}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        required={required}
        inputMode={inputMode}
        min={min}
        step={step}
        autoComplete={autoComplete}
      />
    </label>
  );
}

function SourceBadge({ source }: { source: TokenSource }) {
  return (
    <span className={[styles.sourceBadge, SOURCE_TONE[source]].join(' ')}>
      {SOURCE_LABELS[source]}
    </span>
  );
}

function TokenIdentity({ token, position }: { token: QueueToken; position?: number }) {
  return (
    <div className={styles.tokenIdentity}>
      {position === undefined ? null : <span className={styles.position}>{position}</span>}
      <div className={styles.tokenText}>
        <span className={styles.tokenCode}>{token.tokenCode}</span>
        <span className={styles.tokenName}>{token.customerName ?? 'Guest'}</span>
      </div>
      <SourceBadge source={token.source} />
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.statCard}>
      <span className={styles.statValue}>{value}</span>
      <span className={styles.statLabel}>{label}</span>
    </div>
  );
}

interface QueueSettingsFormProps {
  queue: Queue;
  onSaved: () => Promise<unknown>;
}

function QueueSettingsForm({ queue, onSaved }: QueueSettingsFormProps) {
  const [name, setName] = useState(queue.name);
  const [prefix, setPrefix] = useState(queue.prefix);
  const [isOpen, setIsOpen] = useState(queue.isOpen);
  const [avgServiceSec, setAvgServiceSec] = useState(String(queue.avgServiceSec));
  const [notifyAheadCount, setNotifyAheadCount] = useState(String(queue.notifyAheadCount));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const avg = Number(avgServiceSec);
    const notify = Number(notifyAheadCount);
    if (
      name.trim() === '' ||
      prefix.trim() === '' ||
      !Number.isFinite(avg) ||
      !Number.isFinite(notify)
    ) {
      setError('Enter a name, a prefix and valid timing values.');
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await updateQueue(queue.id, {
        name: name.trim(),
        prefix: prefix.trim(),
        isOpen,
        avgServiceSec: Math.round(avg),
        notifyAheadCount: Math.round(notify),
      });
      await onSaved();
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err, 'Could not save this queue.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className={styles.subForm} onSubmit={handleSubmit}>
      <div className={styles.formGrid}>
        <TextField
          id={`queue-name-${queue.id}`}
          label="Queue name"
          value={name}
          onChange={setName}
          required
        />
        <TextField
          id={`queue-prefix-${queue.id}`}
          label="Prefix"
          value={prefix}
          onChange={setPrefix}
          required
        />
        <TextField
          id={`queue-avg-${queue.id}`}
          label="Avg service (sec)"
          type="number"
          min={0}
          value={avgServiceSec}
          onChange={setAvgServiceSec}
        />
        <TextField
          id={`queue-notify-${queue.id}`}
          label="Notify ahead count"
          type="number"
          min={0}
          value={notifyAheadCount}
          onChange={setNotifyAheadCount}
        />
      </div>
      <label className={styles.checkboxRow} htmlFor={`queue-open-${queue.id}`}>
        <input
          id={`queue-open-${queue.id}`}
          type="checkbox"
          checked={isOpen}
          onChange={(event) => setIsOpen(event.target.checked)}
        />
        <span>Queue is open</span>
      </label>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {saved ? (
        <p className={styles.success} role="status">
          Queue settings saved.
        </p>
      ) : null}
      <Button type="submit" variant="secondary" loading={saving}>
        Save queue
      </Button>
    </form>
  );
}

function AuthView({ auth }: { auth: BusinessAuth }) {
  const { login, register, error } = auth;
  const [mode, setMode] = useState<AuthMode>('login');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>(BUSINESS_CATEGORIES[0]);
  const [slug, setSlug] = useState('');
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [geofenceEnabled, setGeofenceEnabled] = useState(false);
  const [geofenceRadiusM, setGeofenceRadiusM] = useState('');
  const [directoryListed, setDirectoryListed] = useState(true);

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    await login({ ownerEmail: loginEmail.trim(), password: loginPassword });
  };

  const handleRegister = async (event: FormEvent) => {
    event.preventDefault();
    if (geofenceEnabled && geofenceRadiusM.trim() === '') {
      return;
    }
    const body: BusinessRegisterRequest = {
      ownerEmail: ownerEmail.trim(),
      password,
      name: name.trim(),
      category,
      slug: slug.trim(),
      address: address.trim(),
      geofenceEnabled,
      directoryListed,
    };
    if (latitude.trim() !== '') {
      body.latitude = Number(latitude);
    }
    if (longitude.trim() !== '') {
      body.longitude = Number(longitude);
    }
    if (geofenceEnabled) {
      body.geofenceRadiusM = Number(geofenceRadiusM);
    }
    await register(body);
  };

  const loginDisabled = loginEmail.trim() === '' || loginPassword === '';
  const registerDisabled =
    ownerEmail.trim() === '' ||
    password === '' ||
    name.trim() === '' ||
    slug.trim() === '' ||
    address.trim() === '' ||
    (geofenceEnabled && geofenceRadiusM.trim() === '');

  return (
    <div className={styles.authCard}>
      <SegmentedTabs
        value={mode}
        onChange={setMode}
        options={authModeOptions}
        aria-label="Account access"
      />
      {mode === 'login' ? (
        <form className={styles.form} onSubmit={handleLogin}>
          <h1>Sign in to your business</h1>
          <p className={styles.meta}>
            Manage live queues, walk-ins, appointments and daily analytics.
          </p>
          <TextField
            id="login-email"
            label="Owner email"
            type="email"
            autoComplete="email"
            value={loginEmail}
            onChange={setLoginEmail}
            required
          />
          <TextField
            id="login-password"
            label="Password"
            type="password"
            autoComplete="current-password"
            value={loginPassword}
            onChange={setLoginPassword}
            required
          />
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          <Button type="submit" block disabled={loginDisabled}>
            Sign in
          </Button>
        </form>
      ) : (
        <form className={styles.form} onSubmit={handleRegister}>
          <h1>Create a business account</h1>
          <p className={styles.meta}>Set up your shop, its queues and geo-fence location.</p>
          <div className={styles.formGrid}>
            <TextField
              id="register-email"
              label="Owner email"
              type="email"
              autoComplete="email"
              value={ownerEmail}
              onChange={setOwnerEmail}
              required
            />
            <TextField
              id="register-password"
              label="Password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={setPassword}
              required
            />
            <TextField
              id="register-name"
              label="Business name"
              value={name}
              onChange={setName}
              required
            />
            <label className={styles.field} htmlFor="register-category">
              <span className={styles.label}>Category</span>
              <select
                id="register-category"
                className={styles.input}
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                {BUSINESS_CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <TextField
              id="register-slug"
              label="URL slug"
              value={slug}
              onChange={setSlug}
              placeholder="my-shop"
              required
            />
            <TextField
              id="register-address"
              label="Address"
              value={address}
              onChange={setAddress}
              required
            />
            <TextField
              id="register-latitude"
              label="Latitude (optional)"
              type="number"
              step={0.000001}
              value={latitude}
              onChange={setLatitude}
            />
            <TextField
              id="register-longitude"
              label="Longitude (optional)"
              type="number"
              step={0.000001}
              value={longitude}
              onChange={setLongitude}
            />
          </div>
          <label className={styles.checkboxRow} htmlFor="register-geofence">
            <input
              id="register-geofence"
              type="checkbox"
              checked={geofenceEnabled}
              onChange={(event) => setGeofenceEnabled(event.target.checked)}
            />
            <span>Enforce a geo-fence</span>
          </label>
          {geofenceEnabled ? (
            <TextField
              id="register-radius"
              label="Geo-fence radius (m)"
              type="number"
              min={1}
              value={geofenceRadiusM}
              onChange={setGeofenceRadiusM}
              required
            />
          ) : null}
          <label className={styles.checkboxRow} htmlFor="register-directory">
            <input
              id="register-directory"
              type="checkbox"
              checked={directoryListed}
              onChange={(event) => setDirectoryListed(event.target.checked)}
            />
            <span>List this shop in the public directory</span>
          </label>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          <Button type="submit" block disabled={registerDisabled}>
            Create account
          </Button>
        </form>
      )}
    </div>
  );
}

interface QueueDeckProps {
  business: Business;
  activeQueueId: string | null;
  onSelectQueue: (queueId: string) => void;
  onBusinessRefresh: () => Promise<Business>;
}

function QueueDeck({ business, activeQueueId, onSelectQueue, onBusinessRefresh }: QueueDeckProps) {
  const queues = business.queues ?? [];
  const activeQueue = queues.find((queue) => queue.id === activeQueueId) ?? queues[0] ?? null;
  const queueId = activeQueue === null ? null : activeQueue.id;

  const [detail, setDetail] = useState<QueueDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');

  const [newName, setNewName] = useState('');
  const [newPrefix, setNewPrefix] = useState('');
  const [newAvg, setNewAvg] = useState('');
  const [newNotify, setNewNotify] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const lastUpdatedAtRef = useRef<string | null>(null);
  const { snapshot, connected } = useQueueStream(queueId, getBusinessToken());

  const visibleDetail = detail !== null && detail.queue.id === queueId ? detail : null;

  const loadDetail = useCallback(async () => {
    if (queueId === null) {
      setDetail(null);
      return;
    }
    setDetailLoading(true);
    setDetailError(null);
    try {
      const next = await fetchQueue(queueId);
      setDetail(next);
    } catch (err) {
      setDetailError(errorMessage(err, 'Could not load this queue.'));
    } finally {
      setDetailLoading(false);
    }
  }, [queueId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (queueId !== null && queueId !== activeQueueId) {
      onSelectQueue(queueId);
    }
  }, [queueId, activeQueueId, onSelectQueue]);

  useEffect(() => {
    if (snapshot === null || snapshot.queueId !== queueId) {
      return undefined;
    }
    if (snapshot.updatedAt === lastUpdatedAtRef.current) {
      return undefined;
    }
    lastUpdatedAtRef.current = snapshot.updatedAt;
    loadDetail();
    return undefined;
  }, [snapshot, queueId, loadDetail]);

  const runAction = async (key: string, action: () => Promise<unknown>): Promise<boolean> => {
    setBusyAction(key);
    setActionError(null);
    try {
      await action();
      await loadDetail();
      return true;
    } catch (err) {
      setActionError(errorMessage(err, 'That action failed.'));
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleCallNext = async () => {
    if (queueId === null) {
      return;
    }
    await runAction('call-next', () => callNext(queueId));
  };

  const handleToggleOpen = async () => {
    if (queueId === null || visibleDetail === null) {
      return;
    }
    await runAction('toggle-open', () =>
      updateQueue(queueId, { isOpen: !visibleDetail.queue.isOpen }),
    );
  };

  const handleAddWalkIn = async (event: FormEvent) => {
    event.preventDefault();
    if (queueId === null || walkInName.trim() === '') {
      return;
    }
    const body: WalkInRequest = { displayName: walkInName.trim() };
    if (walkInPhone.trim() !== '') {
      body.phone = walkInPhone.trim();
    }
    const ok = await runAction('walk-in', () => addWalkIn(queueId, body));
    if (ok) {
      setWalkInOpen(false);
      setWalkInName('');
      setWalkInPhone('');
    }
  };

  const handleCreateQueue = async (event: FormEvent) => {
    event.preventDefault();
    if (newName.trim() === '' || newPrefix.trim() === '') {
      return;
    }
    const body: QueueCreateRequest = {
      name: newName.trim(),
      prefix: newPrefix.trim().toUpperCase(),
    };
    if (newAvg.trim() !== '') {
      body.avgServiceSec = Math.round(Number(newAvg));
    }
    if (newNotify.trim() !== '') {
      body.notifyAheadCount = Math.round(Number(newNotify));
    }
    setCreating(true);
    setCreateError(null);
    try {
      const created = await createQueue(body);
      await onBusinessRefresh();
      onSelectQueue(created.id);
      setNewName('');
      setNewPrefix('');
      setNewAvg('');
      setNewNotify('');
    } catch (err) {
      setCreateError(errorMessage(err, 'Could not create this queue.'));
    } finally {
      setCreating(false);
    }
  };

  if (queues.length === 0) {
    return (
      <div className={styles.stack}>
        <EmptyState
          title="No queues yet"
          description="Create your first queue to start issuing tokens."
        />
        <form className={styles.card} onSubmit={handleCreateQueue}>
          <h2 className={styles.sectionTitle}>Create a queue</h2>
          <div className={styles.formGrid}>
            <TextField
              id="new-queue-name"
              label="Queue name"
              value={newName}
              onChange={setNewName}
              required
            />
            <TextField
              id="new-queue-prefix"
              label="Prefix"
              value={newPrefix}
              onChange={setNewPrefix}
              placeholder="A"
              required
            />
            <TextField
              id="new-queue-avg"
              label="Avg service (sec)"
              type="number"
              min={0}
              value={newAvg}
              onChange={setNewAvg}
            />
            <TextField
              id="new-queue-notify"
              label="Notify ahead count"
              type="number"
              min={0}
              value={newNotify}
              onChange={setNewNotify}
            />
          </div>
          {createError ? (
            <p className={styles.error} role="alert">
              {createError}
            </p>
          ) : null}
          <Button type="submit" loading={creating}>
            Create queue
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div className={styles.stack}>
      <div className={styles.queueSelector} role="tablist" aria-label="Queues">
        {queues.map((queue) => {
          const selected = queue.id === queueId;
          return (
            <button
              key={queue.id}
              type="button"
              role="tab"
              aria-selected={selected}
              className={[styles.queueTab, selected ? styles.queueTabActive : '']
                .filter(Boolean)
                .join(' ')}
              onClick={() => onSelectQueue(queue.id)}
            >
              <span>{queue.name}</span>
              <span className={styles.queueState}>{queue.isOpen ? 'Open' : 'Closed'}</span>
            </button>
          );
        })}
      </div>

      {detailError ? (
        <p className={styles.error} role="alert">
          {detailError}
        </p>
      ) : null}
      {actionError ? (
        <p className={styles.error} role="alert">
          {actionError}
        </p>
      ) : null}

      {visibleDetail === null && detailLoading ? <Spinner label="Loading queue" /> : null}

      {visibleDetail !== null ? (
        <section className={styles.stack}>
          <div className={styles.deckHeader}>
            <div>
              <h2 className={styles.sectionTitle}>{visibleDetail.queue.name}</h2>
              <div className={styles.deckMeta}>
                <span>Prefix {visibleDetail.queue.prefix}</span>
                <span>{visibleDetail.waiting.length} waiting</span>
                <span>avg {formatWait(visibleDetail.queue.avgServiceSec)}</span>
                <span
                  className={[styles.connectionPill, connected ? styles.live : '']
                    .filter(Boolean)
                    .join(' ')}
                >
                  {connected ? 'LIVE' : 'Reconnecting…'}
                </span>
              </div>
            </div>
            <div className={styles.actions}>
              <Button
                onClick={handleCallNext}
                disabled={visibleDetail.waiting.length === 0}
                loading={busyAction === 'call-next'}
              >
                Call next
              </Button>
              <Button variant="secondary" onClick={() => setWalkInOpen(true)}>
                + Walk-in
              </Button>
              <Button
                variant={visibleDetail.queue.isOpen ? 'secondary' : 'primary'}
                onClick={handleToggleOpen}
                loading={busyAction === 'toggle-open'}
              >
                {visibleDetail.queue.isOpen ? 'Close queue' : 'Open queue'}
              </Button>
            </div>
          </div>

          <div className={styles.boards}>
            <section className={styles.board}>
              <h3 className={styles.boardTitle}>
                Waiting <span className={styles.count}>{visibleDetail.waiting.length}</span>
              </h3>
              {visibleDetail.waiting.length === 0 ? (
                <p className={styles.boardEmpty}>No one waiting.</p>
              ) : (
                <ul className={styles.tokenList}>
                  {visibleDetail.waiting.map((token, index) => (
                    <li key={token.id} className={styles.tokenRow}>
                      <TokenIdentity token={token} position={index + 1} />
                      <StatusPill status={token.status} />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className={styles.board}>
              <h3 className={styles.boardTitle}>
                Called <span className={styles.count}>{visibleDetail.called.length}</span>
              </h3>
              {visibleDetail.called.length === 0 ? (
                <p className={styles.boardEmpty}>No one called yet.</p>
              ) : (
                <ul className={styles.tokenList}>
                  {visibleDetail.called.map((token) => (
                    <li key={token.id} className={styles.tokenRow}>
                      <TokenIdentity token={token} />
                      <div className={styles.rowActions}>
                        <Button
                          onClick={() => runAction(`serve-${token.id}`, () => serveToken(token.id))}
                          loading={busyAction === `serve-${token.id}`}
                        >
                          Serve
                        </Button>
                        <Button
                          variant="danger"
                          onClick={() => runAction(`skip-${token.id}`, () => skipToken(token.id))}
                          loading={busyAction === `skip-${token.id}`}
                        >
                          Skip
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className={styles.board}>
              <h3 className={styles.boardTitle}>
                Serving <span className={styles.count}>{visibleDetail.serving.length}</span>
              </h3>
              {visibleDetail.serving.length === 0 ? (
                <p className={styles.boardEmpty}>No one being served.</p>
              ) : (
                <ul className={styles.tokenList}>
                  {visibleDetail.serving.map((token) => (
                    <li key={token.id} className={styles.tokenRow}>
                      <TokenIdentity token={token} />
                      <Button
                        onClick={() =>
                          runAction(`complete-${token.id}`, () => completeToken(token.id))
                        }
                        loading={busyAction === `complete-${token.id}`}
                      >
                        Complete
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className={styles.board}>
              <h3 className={styles.boardTitle}>
                Skipped <span className={styles.count}>{visibleDetail.skipped.length}</span>
              </h3>
              {visibleDetail.skipped.length === 0 ? (
                <p className={styles.boardEmpty}>No skipped tokens.</p>
              ) : (
                <ul className={styles.tokenList}>
                  {visibleDetail.skipped.map((token) => (
                    <li key={token.id} className={styles.tokenRow}>
                      <TokenIdentity token={token} />
                      <Button
                        variant="secondary"
                        onClick={() => runAction(`recall-${token.id}`, () => recallToken(token.id))}
                        loading={busyAction === `recall-${token.id}`}
                      >
                        Recall
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </section>
      ) : null}

      <Modal open={walkInOpen} onClose={() => setWalkInOpen(false)} title="Add walk-in">
        <form className={styles.form} onSubmit={handleAddWalkIn}>
          <TextField
            id="walk-in-name"
            label="Customer name"
            value={walkInName}
            onChange={setWalkInName}
            required
          />
          <TextField
            id="walk-in-phone"
            label="Phone (optional)"
            type="tel"
            inputMode="tel"
            value={walkInPhone}
            onChange={setWalkInPhone}
          />
          <Button
            type="submit"
            block
            loading={busyAction === 'walk-in'}
            disabled={walkInName.trim() === ''}
          >
            Add to queue
          </Button>
        </form>
      </Modal>
    </div>
  );
}

function AppointmentCheckIn({ onCheckedIn }: { onCheckedIn: (queueId: string) => void }) {
  const [appointmentId, setAppointmentId] = useState('');
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [result, setResult] = useState<AppointmentCheckInResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLoad = async (event: FormEvent) => {
    event.preventDefault();
    const id = appointmentId.trim();
    if (id === '') {
      return;
    }
    setLoading(true);
    setError(null);
    setAppointment(null);
    setResult(null);
    try {
      const found = await apiFetchAuthenticated<Appointment>(`/appointments/${id}`);
      setAppointment(found);
    } catch (err) {
      setError(errorMessage(err, 'Could not find that appointment.'));
    } finally {
      setLoading(false);
    }
  };

  const handleCheckIn = async () => {
    if (appointment === null) {
      return;
    }
    setCheckingIn(true);
    setError(null);
    try {
      const checkedIn = await apiFetchAuthenticated<AppointmentCheckInResponse>(
        `/appointments/${appointment.id}/check-in`,
        { method: 'POST' },
      );
      setResult(checkedIn);
      setAppointment(checkedIn.appointment);
      onCheckedIn(checkedIn.token.queueId);
    } catch (err) {
      setError(errorMessage(err, 'Could not check in this appointment.'));
    } finally {
      setCheckingIn(false);
    }
  };

  return (
    <div className={styles.stack}>
      <div className={styles.card}>
        <h2 className={styles.sectionTitle}>Appointment check-in</h2>
        <p className={styles.meta}>
          Check in a booked appointment. Ask the customer for their appointment id (or booking code)
          and load it below.
        </p>
        <form className={styles.inlineForm} onSubmit={handleLoad}>
          <TextField
            id="appointment-id"
            label="Appointment id"
            value={appointmentId}
            onChange={setAppointmentId}
            placeholder="00000000-0000-0000-0000-000000000000"
          />
          <Button
            type="submit"
            variant="secondary"
            loading={loading}
            disabled={appointmentId.trim() === ''}
          >
            Load
          </Button>
        </form>
      </div>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      {appointment ? (
        <article className={styles.card}>
          <div className={styles.cardHeader}>
            <div>
              <h3 className={styles.cardTitle}>
                {`${formatClockTime(new Date(appointment.slotStart))} · ${
                  appointment.queueName ?? 'Queue'
                }`}
              </h3>
              <p className={styles.meta}>
                Booking {appointment.bookingCode} · {appointment.customerName ?? 'Guest'}
              </p>
            </div>
            <span className={styles.statusPill}>{appointment.status}</span>
          </div>
          {result ? (
            <p className={styles.success} role="status">
              Checked in as {result.token.tokenCode}. The customer is now in the waiting list.
            </p>
          ) : (
            <Button
              onClick={handleCheckIn}
              disabled={appointment.status !== 'BOOKED'}
              loading={checkingIn}
            >
              Check in
            </Button>
          )}
        </article>
      ) : null}
    </div>
  );
}

function AnalyticsPanel() {
  const [date, setDate] = useState(todayIso());
  const [data, setData] = useState<AnalyticsDaily | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const daily = await fetchDailyAnalytics(date);
      setData(daily);
    } catch (err) {
      setError(errorMessage(err, 'Could not load analytics.'));
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  return (
    <div className={styles.stack}>
      <div className={styles.card}>
        <div className={styles.inlineForm}>
          <TextField id="analytics-date" label="Date" type="date" value={date} onChange={setDate} />
          <Button variant="secondary" onClick={loadAnalytics} loading={loading}>
            Refresh
          </Button>
        </div>
      </div>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      {data ? (
        <>
          <div className={styles.statGrid}>
            <StatCard label="Served" value={String(data.shop.served)} />
            <StatCard label="Skipped" value={String(data.shop.skipped)} />
            <StatCard label="Avg wait" value={formatWait(data.shop.avgWaitSec)} />
            <StatCard label="Total tokens" value={String(data.shop.totalTokens)} />
            <StatCard label="Online" value={String(data.shop.online)} />
            <StatCard label="Walk-ins" value={String(data.shop.walkIns)} />
          </div>

          <div className={styles.card}>
            <h2 className={styles.sectionTitle}>Per queue</h2>
            {data.queues.length === 0 ? (
              <p className={styles.boardEmpty}>No queue activity for this day.</p>
            ) : (
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Queue</th>
                    <th>Served</th>
                    <th>Skipped</th>
                    <th>Walk-ins</th>
                    <th>Online</th>
                    <th>Avg wait</th>
                  </tr>
                </thead>
                <tbody>
                  {data.queues.map((entry) => (
                    <tr key={entry.queueId}>
                      <td>{entry.queueName}</td>
                      <td>{entry.served}</td>
                      <td>{entry.skipped}</td>
                      <td>{entry.walkIns}</td>
                      <td>{entry.online}</td>
                      <td>{formatWait(entry.avgWaitSec)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

interface SettingsPanelProps {
  business: Business;
  onBusinessSaved: (business: Business) => void;
  onQueuesChanged: () => Promise<Business>;
}

function SettingsPanel({ business, onBusinessSaved, onQueuesChanged }: SettingsPanelProps) {
  const [name, setName] = useState(business.name);
  const [address, setAddress] = useState(business.address);
  const [geofenceEnabled, setGeofenceEnabled] = useState(business.geofenceEnabled);
  const [geofenceRadiusM, setGeofenceRadiusM] = useState(
    business.geofenceRadiusM === null || business.geofenceRadiusM === undefined
      ? ''
      : String(business.geofenceRadiusM),
  );
  const [directoryListed, setDirectoryListed] = useState(business.directoryListed);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const publicUrl = `${window.location.origin}/s/${business.slug}`;
  const queues = business.queues ?? [];

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    const body: BusinessUpdateRequest = {
      name: name.trim(),
      address: address.trim(),
      geofenceEnabled,
      directoryListed,
    };
    if (geofenceEnabled) {
      const radius = Number(geofenceRadiusM);
      if (!Number.isFinite(radius) || radius <= 0) {
        setError('Enter a geo-fence radius in meters.');
        return;
      }
      body.geofenceRadiusM = Math.round(radius);
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await updateMyBusiness(body);
      onBusinessSaved(updated);
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err, 'Could not save business settings.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.stack}>
      <form className={styles.card} onSubmit={handleSave}>
        <h2 className={styles.sectionTitle}>Business settings</h2>
        <div className={styles.formGrid}>
          <TextField
            id="settings-name"
            label="Business name"
            value={name}
            onChange={setName}
            required
          />
          <TextField
            id="settings-address"
            label="Address"
            value={address}
            onChange={setAddress}
            required
          />
        </div>
        <label className={styles.checkboxRow} htmlFor="settings-geofence">
          <input
            id="settings-geofence"
            type="checkbox"
            checked={geofenceEnabled}
            onChange={(event) => setGeofenceEnabled(event.target.checked)}
          />
          <span>Enforce a geo-fence</span>
        </label>
        {geofenceEnabled ? (
          <TextField
            id="settings-radius"
            label="Geo-fence radius (m)"
            type="number"
            min={1}
            value={geofenceRadiusM}
            onChange={setGeofenceRadiusM}
            required
          />
        ) : null}
        <label className={styles.checkboxRow} htmlFor="settings-directory">
          <input
            id="settings-directory"
            type="checkbox"
            checked={directoryListed}
            onChange={(event) => setDirectoryListed(event.target.checked)}
          />
          <span>List this shop in the public directory</span>
        </label>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        {saved ? (
          <p className={styles.success} role="status">
            Business settings saved.
          </p>
        ) : null}
        <Button type="submit" loading={saving}>
          Save business
        </Button>
      </form>

      <section className={styles.card}>
        <h2 className={styles.sectionTitle}>Queue settings</h2>
        {queues.length === 0 ? (
          <p className={styles.boardEmpty}>Create a queue from the Queues tab first.</p>
        ) : (
          <div className={styles.stack}>
            {queues.map((queue) => (
              <div key={queue.id} className={styles.subCard}>
                <h3 className={styles.cardTitle}>{queue.name}</h3>
                <QueueSettingsForm queue={queue} onSaved={onQueuesChanged} />
              </div>
            ))}
          </div>
        )}
      </section>

      <article className={`${styles.card} ${styles.poster}`}>
        <p className={styles.posterKicker}>Scan to join</p>
        <h2 className={styles.posterName}>{business.name}</h2>
        <p className={styles.posterUrl}>{publicUrl}</p>
        <p className={styles.posterHint}>Open this link on a phone to join the queue.</p>
        <div className={styles.posterActions}>
          <Button variant="secondary" onClick={() => window.print()}>
            Print poster
          </Button>
        </div>
      </article>
    </div>
  );
}

interface OperatorConsoleProps {
  initialBusiness: Business;
  onLogout: () => void;
}

function OperatorConsole({ initialBusiness, onLogout }: OperatorConsoleProps) {
  const [business, setBusiness] = useState<Business>(initialBusiness);
  const [tab, setTab] = useState<ViewKey>('queues');
  const [activeQueueId, setActiveQueueId] = useState<string | null>(
    initialBusiness.queues?.[0]?.id ?? null,
  );

  const refreshBusiness = useCallback(async () => {
    const updated = await fetchMyBusiness();
    setBusiness(updated);
    return updated;
  }, []);

  return (
    <div>
      <header className={styles.header}>
        <div>
          <h1>{business.name}</h1>
          <p className={styles.meta}>
            {business.category} · {business.address}
          </p>
        </div>
        <div className={styles.headerActions}>
          <Button variant="ghost" onClick={onLogout}>
            Sign out
          </Button>
        </div>
      </header>

      <SegmentedTabs
        value={tab}
        onChange={setTab}
        options={viewOptions}
        aria-label="Dashboard views"
      />

      <div className={styles.body}>
        {tab === 'queues' ? (
          <QueueDeck
            business={business}
            activeQueueId={activeQueueId}
            onSelectQueue={setActiveQueueId}
            onBusinessRefresh={refreshBusiness}
          />
        ) : null}
        {tab === 'appointments' ? <AppointmentCheckIn onCheckedIn={setActiveQueueId} /> : null}
        {tab === 'analytics' ? <AnalyticsPanel /> : null}
        {tab === 'settings' ? (
          <SettingsPanel
            business={business}
            onBusinessSaved={setBusiness}
            onQueuesChanged={refreshBusiness}
          />
        ) : null}
      </div>
    </div>
  );
}

function DashboardBody({ auth }: { auth: BusinessAuth }) {
  const { business, loading, logout } = auth;

  if (loading) {
    return <Spinner label="Signing in…" />;
  }

  if (business) {
    return <OperatorConsole initialBusiness={business} onLogout={logout} />;
  }

  return <AuthView auth={auth} />;
}

/**
 * Business Dashboard — operator console.
 *
 * Owns the owner auth gate, the live queue control deck (Call next / Serve /
 * Skip / Recall / Complete / +Walk-in), appointment check-in, daily analytics,
 * geo-fence & queue settings and a printable join-link poster.
 */
export default function DashboardPage() {
  const auth = useBusinessAuth();

  return (
    <div>
      <AppHeader actions={<span className={styles.owner}>OWNER</span>} />
      <main className="page">
        <DashboardBody auth={auth} />
      </main>
    </div>
  );
}
