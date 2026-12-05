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
}

/** Pill toggle used by the operator settings screens. */
export default function Switch({
  checked,
  onChange,
  label,
  id,
  disabled = false,
  showState = true,
}: SwitchProps) {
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
      {showState ? <span className={styles.state}>{checked ? 'ON' : 'OFF'}</span> : null}
    </button>
  );
}
