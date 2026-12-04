import styles from './SegmentedTabs.module.css';

export interface SegmentOption<V extends string> {
  value: V;
  label: string;
  /** Optional pill (e.g. a live count) shown beside the label. */
  badge?: number;
}

export interface SegmentedTabsProps<V extends string> {
  options: SegmentOption<V>[];
  value: V;
  onChange: (value: V) => void;
  'aria-label'?: string;
}

/** Segmented control used on the dashboard and shop pages to switch views. */
export default function SegmentedTabs<V extends string>({
  options,
  value,
  onChange,
  'aria-label': ariaLabel,
}: SegmentedTabsProps<V>) {
  return (
    <div className={styles.tabs} role="tablist" aria-label={ariaLabel}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={[styles.tab, active ? styles.active : ''].filter(Boolean).join(' ')}
            onClick={() => onChange(option.value)}
          >
            {option.label}
            {option.badge !== undefined && option.badge > 0 ? (
              <span className={styles.badge}>{option.badge}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
