import { useEffect, useState } from 'react';
import { useTheme } from '@/hooks/useTheme';
import styles from './ThemeToggle.module.css';

/** Light/dark switch bound to the shared theme hook. */
export default function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  // Avoid hydration mismatch on first paint when the OS preference is dark.
  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <button
      type="button"
      className={styles.toggle}
      onClick={toggleTheme}
      role="switch"
      aria-checked={theme === 'dark'}
      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      disabled={!mounted}
    >
      <span className={styles.track}>
        <span className={styles.thumb} aria-hidden="true">
          {theme === 'dark' ? '🌙' : '☀️'}
        </span>
      </span>
    </button>
  );
}
