import type { AccountUser, SyncPhase } from '@shared/types';

export function accountName(user: AccountUser | null | undefined): string {
  if (!user) return 'Mon compte';
  const name = (user.name || '').trim();
  return name || user.email || 'Mon compte';
}

export function accountInitial(user: AccountUser | null | undefined): string {
  const label = (user?.name || user?.email || 'P').trim();
  return (label[0] || 'P').toUpperCase();
}

export function syncPhaseLabel(phase: SyncPhase | undefined): string {
  switch (phase) {
    case 'syncing':
      return 'Synchronisation…';
    case 'synced':
      return 'Synchronisé';
    case 'offline':
      return 'Hors ligne';
    case 'error':
      return 'Erreur de synchronisation';
    case 'idle':
      return 'Connecté';
    case 'signed_out':
    default:
      return 'Non connecté';
  }
}

export function syncPhaseColor(phase: SyncPhase | undefined): string {
  switch (phase) {
    case 'synced':
      return 'var(--ink)';
    case 'syncing':
    case 'idle':
      return '#71717a';
    case 'offline':
      return '#8a8a92';
    case 'error':
      return 'var(--danger)';
    default:
      return '#8a8a92';
  }
}
