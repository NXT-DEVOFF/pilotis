import type { PilotisBridge } from '@shared/api';

export const api: PilotisBridge = new Proxy({} as PilotisBridge, {
  get(_target, prop) {
    return (...args: any[]) => window.pilotis.call(String(prop), args);
  },
});

export function errText(error: any): string {
  let message = error?.message ? String(error.message) : String(error ?? 'Erreur inconnue');
  // Electron préfixe les erreurs IPC : on ne garde que le message métier.
  message = message.replace(/^Error invoking remote method '[^']+':\s*/i, '');
  message = message.replace(/^(Error|TypeError|RangeError):\s*/i, '');
  return message || 'Une erreur est survenue.';
}

const THEME_CACHE_KEY = 'pilotis.theme';

/** Dernier thème connu, mémorisé localement pour l’écran d’accueil avant le bootstrap. */
export function readCachedTheme(): { theme: string; accent: string; density: string } | null {
  try {
    const raw = localStorage.getItem(THEME_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.theme === 'string' && typeof parsed.accent === 'string' && typeof parsed.density === 'string') {
      return { theme: parsed.theme, accent: parsed.accent, density: parsed.density };
    }
  } catch {
    /* Cache absent ou illisible : le thème clair par défaut s’applique. */
  }
  return null;
}

export function bootTheme(settings: { theme: string; accent: string; density: string }) {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.dataset.accent = settings.accent;
  root.dataset.density = settings.density;
  try {
    localStorage.setItem(THEME_CACHE_KEY, JSON.stringify({ theme: settings.theme, accent: settings.accent, density: settings.density }));
  } catch {
    /* Stockage local indisponible : le thème reste appliqué pour la session. */
  }
}
