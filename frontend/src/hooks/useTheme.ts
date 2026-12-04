import { useCallback, useEffect, useState } from 'react';
import { readStorage, writeStorage } from '@/lib/format';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'queup.theme';

/** Resolve the initial theme from storage, then the OS preference. */
function resolveInitialTheme(): Theme {
  const saved = readStorage(STORAGE_KEY);
  if (saved === 'light' || saved === 'dark') {
    return saved;
  }
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

/**
 * Light/dark theme with an explicit override persisted to localStorage.
 *
 * Applies the `.dark` class to `<html>`, which flips every `tokens.css` variable.
 * The TV board (public, fullscreen) can stay dark regardless of the operator UI.
 */
export function useTheme(): {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
} {
  const [theme, setThemeState] = useState<Theme>(resolveInitialTheme);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    writeStorage(STORAGE_KEY, next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: Theme = prev === 'dark' ? 'light' : 'dark';
      writeStorage(STORAGE_KEY, next);
      return next;
    });
  }, []);

  return { theme, toggleTheme, setTheme };
}
