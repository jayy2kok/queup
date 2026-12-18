import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Button from '@/components/Button';
import Icon from '@/components/Icon';
import Logo from '@/components/Logo';
import Modal from '@/components/Modal';
import ThemeToggle from '@/components/ThemeToggle';
import { validateDisplayName } from '@/lib/otp';
import styles from './AppHeader.module.css';

export interface AppHeaderProps {
  /** Layout variant: customer mobile column ('default') or full-width operator bar ('operator'). */
  variant?: 'default' | 'operator';
  /** Right-side actions (e.g. a live status pill). */
  actions?: ReactNode;
  /** Render a back arrow linking here (shop / booking pages). */
  backTo?: string;
  /** Verified identity text (e.g. "Hi, Maya"); renders the green-dot pill. */
  identity?: string | null;
  /** Current saved customer name used to pre-fill the edit-name modal. */
  currentName?: string | null;
  /** Optional callback to update the customer's display name from the top bar. */
  onUpdateName?: (displayName: string) => Promise<{ ok: boolean; error?: string }>;
  /** Optional sign-out callback paired with the verified identity capsule. */
  onSignOut?: () => void;
  /** Optional sign-in route rendered when the customer is signed out. */
  signInTo?: string;
  /** Optional left-side title/metrics content beside the wordmark (operator variant). */
  title?: ReactNode;
  /** Optional secondary navigation row rendered inside the header bar. */
  subnav?: ReactNode;
}

/**
 * QueUp top bar: Meridian Ticket brand lockup, optional back arrow, verified
 * identity capsule with optional inline name editor and sign-out, and the light/dark toggle.
 */
export default function AppHeader({
  variant = 'default',
  actions,
  backTo,
  identity,
  currentName,
  onUpdateName,
  onSignOut,
  signInTo,
  title,
  subnav,
}: AppHeaderProps) {
  const isOperator = variant === 'operator';
  const [editOpen, setEditOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const openEditor = () => {
    setDraftName(currentName ?? '');
    setEditError(null);
    setEditOpen(true);
  };

  const handleSaveName = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!onUpdateName) {
      return;
    }
    const trimmed = draftName.trim();
    const validationError = validateDisplayName(trimmed);
    if (validationError) {
      setEditError(validationError);
      return;
    }
    setSaving(true);
    setEditError(null);
    const result = await onUpdateName(trimmed);
    setSaving(false);
    if (result.ok) {
      setEditOpen(false);
    } else {
      setEditError(result.error ?? 'Could not update your name.');
    }
  };

  return (
    <header
      className={[styles.header, isOperator ? styles.operator : ''].filter(Boolean).join(' ')}
    >
      <div className={styles.inner}>
        <div className={styles.left}>
          {backTo ? (
            <Link to={backTo} className={styles.backButton} aria-label="Back">
              <Icon name="arrow_back" size="0.9375rem" />
            </Link>
          ) : null}
          <Logo to="/" size={isOperator ? 'md' : 'sm'} />
          {title}
        </div>
        <div className={styles.right}>
          {identity ? (
            <div className={styles.identityCapsule}>
              {onUpdateName ? (
                <button
                  type="button"
                  className={styles.identityButton}
                  onClick={openEditor}
                  aria-label="Edit display name"
                  title="Edit your name"
                >
                  <span className={styles.dot} aria-hidden="true" />
                  <span className={styles.identityText}>{identity}</span>
                  <Icon name="edit" size="0.75rem" className={styles.editIcon} />
                </button>
              ) : (
                <span className={styles.identity}>
                  <span className={styles.dot} aria-hidden="true" />
                  <span className={styles.identityText}>{identity}</span>
                </span>
              )}
              {onSignOut ? (
                <button
                  type="button"
                  className={styles.signOutButton}
                  onClick={onSignOut}
                  aria-label="Sign out"
                  title="Sign out"
                >
                  <Icon name="logout" size="0.875rem" />
                  <span className={styles.signOutLabel}>Sign out</span>
                </button>
              ) : null}
            </div>
          ) : null}
          {!identity && signInTo ? (
            <Link to={signInTo} className={styles.signInLink}>
              Sign in
            </Link>
          ) : null}
          {actions}
          <ThemeToggle shape={isOperator ? 'square' : 'circle'} />
        </div>
      </div>
      {subnav ? <div className={styles.subnav}>{subnav}</div> : null}

      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Edit your name" size="sm">
        <form className={styles.editForm} onSubmit={handleSaveName}>
          <label className={styles.editField} htmlFor="header-display-name">
            <span className={styles.editLabel}>Your Name</span>
            <input
              id="header-display-name"
              className={styles.editInput}
              type="text"
              autoComplete="name"
              placeholder="Maya Patel"
              value={draftName}
              onChange={(event) => {
                const nextName = event.target.value;
                setDraftName(nextName);
                setEditError(nextName.trim() ? validateDisplayName(nextName) : null);
              }}
            />
          </label>
          <p className={styles.editHelper}>
            Used for queue callouts &amp; ticket initials · letters/numbers only, max 35 chars
          </p>
          {editError ? (
            <p className={styles.editError} role="alert">
              {editError}
            </p>
          ) : null}
          <div className={styles.editActions}>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setEditOpen(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={saving} disabled={saving}>
              Save name
            </Button>
          </div>
        </form>
      </Modal>
    </header>
  );
}
