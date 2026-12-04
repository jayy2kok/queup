import type { ReactNode } from 'react';
import Logo from '@/components/Logo';
import ThemeToggle from '@/components/ThemeToggle';
import styles from './AppHeader.module.css';

export interface AppHeaderProps {
  /** Right-side actions (e.g. "My turn" pill, login button, operator menu). */
  actions?: ReactNode;
}

/** Shared top bar for the customer PWA pages. Dashboard/TV have their own chrome. */
export default function AppHeader({ actions }: AppHeaderProps) {
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Logo to="/" />
        <div className={styles.right}>
          {actions}
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
