import styles from './Spinner.module.css';

/** Small inline loading indicator, sized by CSS custom property `--size` (default 1.25rem). */
export default function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <span className={styles.spinner} role="progressbar" aria-label={label}>
      <span className={styles.dot} />
      <span className={styles.dot} />
      <span className={styles.dot} />
    </span>
  );
}
