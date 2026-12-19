import type { AccountState } from './types';

/**
 * Définition partagée entre le logiciel (client) et le serveur de synchronisation.
 * Chaque table synchronisée est identifiée par une clé stable (indépendante de l'appareil).
 */
export type SyncKeyMode = 'id' | 'key' | 'composite' | 'pair' | 'dedupe';

export interface SyncTableDef {
  name: string;
  keyMode: SyncKeyMode;
  /** La colonne updated_at sert à départager les modifications concurrentes (dernière écriture gagnante). */
  hasUpdatedAt?: boolean;
}

export const SYNC_TABLES: SyncTableDef[] = [
  { name: 'settings', keyMode: 'key' },
  { name: 'kanban_columns', keyMode: 'id' },
  { name: 'projects', keyMode: 'id', hasUpdatedAt: true },
  { name: 'phases', keyMode: 'id', hasUpdatedAt: true },
  { name: 'tasks', keyMode: 'id', hasUpdatedAt: true },
  { name: 'task_dependencies', keyMode: 'composite' },
  { name: 'milestones', keyMode: 'id', hasUpdatedAt: true },
  { name: 'objectives', keyMode: 'id' },
  { name: 'time_entries', keyMode: 'id' },
  { name: 'transactions', keyMode: 'id', hasUpdatedAt: true },
  { name: 'documents', keyMode: 'id' },
  { name: 'notes', keyMode: 'id', hasUpdatedAt: true },
  { name: 'risks', keyMode: 'id', hasUpdatedAt: true },
  { name: 'notifications', keyMode: 'dedupe' },
  { name: 'automation_rules', keyMode: 'id', hasUpdatedAt: true },
  { name: 'automation_logs', keyMode: 'id' },
  { name: 'templates', keyMode: 'id', hasUpdatedAt: true },
  { name: 'progress_history', keyMode: 'pair' },
  { name: 'activity_log', keyMode: 'id' },
  { name: 'project_versions', keyMode: 'id' },
  { name: 'saved_searches', keyMode: 'id' },
];

export const SYNC_TABLE_MAP: Record<string, SyncTableDef> = Object.fromEntries(SYNC_TABLES.map((t) => [t.name, t]));

/** Tables dont les identifiants sont générés par SQLite (AUTOINCREMENT) et décalés par appareil. */
export const AUTOINCREMENT_TABLES = [
  'projects',
  'phases',
  'kanban_columns',
  'tasks',
  'milestones',
  'objectives',
  'time_entries',
  'transactions',
  'documents',
  'notes',
  'risks',
  'notifications',
  'automation_rules',
  'automation_logs',
  'templates',
  'progress_history',
  'activity_log',
  'project_versions',
  'saved_searches',
];

/** Taille maximale d’une ligne de données sérialisée. 1,8 Mo garde une marge sous la limite
 * de 2 000 000 octets par ligne de D1 (serveur hébergé) ; le client ignore au-delà. */
export const MAX_SYNC_ROW_BYTES = 1_800_000;
export const MAX_SYNC_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_CHANGES_PER_PUSH = 200;
export const PULL_PAGE_SIZE = 2000;

export interface SyncChange {
  table: string;
  key: string;
  op: 'upsert' | 'delete';
  data?: Record<string, any> | null;
  updatedAt: string;
}

export interface RemoteRow {
  table: string;
  key: string;
  op: 'upsert' | 'delete';
  data: Record<string, any> | null;
  updatedAt: string;
}

export interface SyncPushResponse {
  revision: number;
  hasMore: boolean;
  applied: number;
  changes: RemoteRow[];
  conflicts: RemoteRow[];
}

function sortValue(value: any): any {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const k of Object.keys(value).sort()) out[k] = sortValue(value[k]);
    return out;
  }
  return value;
}

/** JSON canonique (clés triées) pour comparer deux lignes sans faux positifs d'ordre de colonnes. */
export function canonicalJson(value: any): string {
  return JSON.stringify(sortValue(value));
}

export function normalizeTimestamp(input: unknown): string | null {
  if (typeof input !== 'string' || !input.trim()) return null;
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function signedOutAccountState(serverUrl = ''): AccountState {
  return { signedIn: false, user: null, serverUrl, phase: 'signed_out', lastSyncAt: null, lastError: null };
}
