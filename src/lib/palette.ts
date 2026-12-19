import type { CSSProperties } from 'react';

/** Gamme monochrome partagée : pastilles, phases, colonnes et légendes. */
export const MONO_PALETTE = ['#0b0b0c', '#262626', '#3f3f46', '#52525b', '#71717a', '#78716c', '#8a8a92', '#a1a1aa'] as const;
export const PHASE_COLORS: string[] = [...MONO_PALETTE, '#b8b8bd', '#d4d4d8'];
export const COLUMN_COLORS: string[] = [...MONO_PALETTE];

/** Teinte d’encre d’un niveau de criticité (score de 1 à 25). */
export function riskScoreColor(score: number): string {
  if (score >= 15) return 'var(--ink)';
  if (score >= 9) return 'var(--text)';
  if (score >= 4) return 'var(--text-soft)';
  return 'var(--text-muted)';
}

/** Style neutre de l’aperçu de criticité (s’adapte au thème clair ou sombre). */
export function riskScoreTone(score: number): CSSProperties {
  return {
    borderColor: score >= 15 ? 'var(--text)' : 'var(--border-strong)',
    background: 'var(--surface-2)',
    color: 'var(--text)',
  };
}
