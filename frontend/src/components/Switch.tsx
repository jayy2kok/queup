import styles from './Switch.module.css';

export interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Accessible label for the switch. */
  label: string;
  id?: string;
  disabled?: boolean;
  /** Show the ON/OFF text beside the track (matches the Stitch mockups). */
  showState?: boolean;
  /** Visual variant: 'track' (sliding toggle) or 'pill' (Stitch dot-pill status toggle). */
  variant?: 'track' | 'pill';
  /** Custom label when checked (defaults to 'ON'). */
  onLabel?: string;
  /** Custom label when unchecked (defaults to 'OFF'). */
  offLabel?: string;
}

/** Pill toggle used by the operator dashboard and settings screens. */
export default function Switch({
  checked,
  onChange,
  label,
  id,
  disabled = false,
  showState = true,
  variant = 'track',
  onLabel = 'ON',
  offLabel = 'OFF',
}: SwitchProps) {
  const stateLabel = checked ? onLabel : offLabel;

  if (variant === 'pill') {
    return (
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        className={[
          styles.pill,
          checked ? styles.pillOn : styles.pillOff,
          disabled ? styles.disabled : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={() => onChange(!checked)}
      >
        <span className={styles.pillDot} aria-hidden="true" />
        <span>{stateLabel}</span>
      </button>
    );
  }

  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={[styles.switch, checked ? styles.on : '', disabled ? styles.disabled : '']
        .filter(Boolean)
        .join(' ')}
      onClick={() => onChange(!checked)}
    >
      <span className={styles.track}>
        <span className={styles.thumb} aria-hidden="true" />
      </span>
      {showState ? <span className={styles.state}>{stateLabel}</span> : null}
    </button>
  );
}
