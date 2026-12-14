import { useEffect } from 'react';
import type { ThemePreference } from '../../data/repositories/settingsRepo';

const THEME_COLORS = { light: '#f1f8f4', dark: '#000000' };

/** Aplica claro/oscuro en <html> y sigue al sistema si la preferencia es "system". */
export function useApplyTheme(preference: ThemePreference | undefined): void {
  useEffect(() => {
    if (!preference) return;
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = preference === 'dark' || (preference === 'system' && !!media?.matches);
      document.documentElement.classList.toggle('dark', dark);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? THEME_COLORS.dark : THEME_COLORS.light);
    };
    apply();
    media?.addEventListener?.('change', apply);
    return () => media?.removeEventListener?.('change', apply);
  }, [preference]);
}
