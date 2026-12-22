import { useCallback, useEffect, useState } from 'react';

export const THEME_STORAGE_KEY = 'awash_ui_theme';
const THEME_CHANGE_EVENT = 'awash-theme-change';

function getStoredTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'light';
}

function resolveIsDark(mode) {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}

function applyThemeClass(mode) {
  if (typeof document === 'undefined') return;
  const isDark = resolveIsDark(mode);
  document.documentElement.classList.toggle('dark', isDark);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', isDark ? '#0f172a' : '#004d99');
  }
}

export function useTheme() {
  const [theme, setThemeState] = useState(getStoredTheme);
  const [resolvedDark, setResolvedDark] = useState(() => resolveIsDark(getStoredTheme()));

  const setTheme = useCallback((nextTheme) => {
    const valid =
      nextTheme === 'dark' || nextTheme === 'system' || nextTheme === 'light'
        ? nextTheme
        : 'light';
    setThemeState(valid);
    setResolvedDark(resolveIsDark(valid));
    applyThemeClass(valid);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, valid);
    } catch {
      // Ignore quota errors
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: valid }));
    }
  }, []);

  useEffect(() => {
    applyThemeClass(theme);
    setResolvedDark(resolveIsDark(theme));

    const handleCustomSync = (e) => {
      if (e?.detail && e.detail !== theme) {
        setThemeState(e.detail);
        setResolvedDark(resolveIsDark(e.detail));
        applyThemeClass(e.detail);
      }
    };

    const mql =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;

    const handleMediaChange = () => {
      if (theme === 'system') {
        applyThemeClass('system');
        setResolvedDark(resolveIsDark('system'));
      }
    };

    window.addEventListener(THEME_CHANGE_EVENT, handleCustomSync);
    mql?.addEventListener?.('change', handleMediaChange);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, handleCustomSync);
      mql?.removeEventListener?.('change', handleMediaChange);
    };
  }, [theme]);

  return { theme, setTheme, resolvedDark };
}
