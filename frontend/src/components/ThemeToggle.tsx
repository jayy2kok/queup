import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useTheme } from '@/hooks/useTheme';
import styles from './ThemeToggle.module.css';

export interface ThemeToggleProps {
  /** 'circle' (32px, customer headers) or 'square' (36px, operator dashboard). */
  shape?: 'circle' | 'square';
  className?: string;
}

/** Light/dark icon button bound to the shared theme hook. */
export default function ThemeToggle({ shape = 'circle', className }: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  // Avoid hydration mismatch on first paint when the OS preference is dark.
  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <button
      type="button"
      className={[styles.toggle, shape === 'square' ? styles.square : styles.circle, className]
        .filter(Boolean)
        .join(' ')}
      onClick={toggleTheme}
      aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      disabled={!mounted}
    >
      <Icon name={theme === 'dark' ? 'light_mode' : 'dark_mode'} size="0.9375rem" />
    </button>
  );
}
