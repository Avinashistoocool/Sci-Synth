import type { Settings } from './settings';

export type ThemePref = Settings['theme'];
export type ResolvedTheme = 'light' | 'dark';

const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function resolveTheme(pref: ThemePref): ResolvedTheme {
  if (pref === 'light' || pref === 'dark') return pref;
  return media().matches ? 'dark' : 'light';
}

/**
 * Applies the theme to <html data-theme> and keeps it in sync with the OS while the preference is "system".
 * Returns a cleanup function.
 */
export function applyTheme(pref: ThemePref): () => void {
  const set = () => {
    const t = resolveTheme(pref);
    document.documentElement.dataset.theme = t;
    document.documentElement.style.colorScheme = t;
  };
  set();
  if (pref !== 'system') return () => {};
  const mq = media();
  mq.addEventListener('change', set);
  return () => mq.removeEventListener('change', set);
}
