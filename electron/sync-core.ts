import fs from 'node:fs';
import path from 'node:path';
import type { Db } from './db';
import { nowIso } from '../shared/date';
import {
  AUTOINCREMENT_TABLES,
  MAX_CHANGES_PER_PUSH,
  MAX_SYNC_FILE_BYTES,
  MAX_SYNC_ROW_BYTES,
  SYNC_TABLES,
  SYNC_TABLE_MAP,
  canonicalJson,
  normalizeTimestamp,
  type RemoteRow,
  type SyncChange,
  type SyncPushResponse,
  type SyncTableDef,
} from '../shared/sync';

export class SyncHttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public offline = false,
  ) {
    super(message);
    this.name = 'SyncHttpError';
  }
}

function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]' || h.endsWith('.local')) return true;
  if (/^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  return false;
}

/** Normalise l'adresse du serveur (sans slash final). Ajoute http:// pour les adresses locales, https:// sinon. */
export function normalizeServerUrl(input: string): string {
  let raw = String(input ?? '').trim();
  if (!raw) throw new Error('Indiquez l’adresse du serveur de synchronisation.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    const hostPart = raw.split('/')[0];
    const local = isPrivateHost(hostPart.split(':')[0]);
    raw = `${local || /:\d+$/.test(hostPart) ? 'http' : 'https'}://${raw}`;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Adresse de serveur invalide.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('L’adresse du serveur doit utiliser http:// ou https://.');
  }
  if (!url.hostname) throw new Error('Adresse de serveur invalide.');
  url.hash = '';
  url.search = '';
  return url.toString().replace(/\/+$/, '');
}

export interface RequestOptions {
  method?: string;
  token?: string;
  body?: unknown;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export async function requestJson<T = any>(baseUrl: string, route: string, opts: RequestOptions = {}): Promise<T> {
  const fetchFn = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchFn(`${baseUrl}${route}`, {
      method: opts.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
    });
  } catch (e: any) {
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    throw new SyncHttpError(
      0,
      timeout
        ? 'Le serveur de synchronisation ne répond pas.'
        : 'Impossible de joindre le serveur de synchronisation. Vérifiez la connexion et l’adresse du serveur.',
      true,
    );
  }
  const text = await res.text().catch(() => '');
  let payload: any = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  if (!res.ok) {
    const serverError = payload && typeof payload.error === 'string' ? payload.error : null;
    const message =
      serverError ??
      (res.status === 429
        ? 'Trop de requêtes vers le serveur de synchronisation (limite ou quota atteint). Réessayez dans quelques minutes.'
        : `Erreur du serveur (${res.status}).`);
    throw new SyncHttpError(res.status, message, false);
  }
  return payload as T;
}

// ---------------------------------------------------------------------------
// Clés de lignes & accès local
// ---------------------------------------------------------------------------

export function rowKeyFor(def: SyncTableDef, row: Record<string, any>): string | null {
  switch (def.keyMode) {
    case 'id':
      return row.id == null ? null : String(row.id);
    case 'key':
      return row.key == null ? null : String(row.key);
    case 'composite':
      return row.task_id == null || row.depends_on_task_id == null ? null : `${row.task_id}:${row.depends_on_task_id}`;
    case 'pair':
      return row.project_id == null || !row.date ? null : `${row.project_id}:${row.date}`;
    case 'dedupe':
      if (row.dedupe_key) return `d:${row.dedupe_key}`;
      return row.id == null ? null : `i:${row.id}`;
    default:
      return null;
  }
}

function isDigits(value: string): boolean {
  return /^\d+$/.test(value);
}

function getLocalRow(db: Db, def: SyncTableDef, key: string): Record<string, any> | null {
  const table = `"${def.name}"`;
  let row: any;
  switch (def.keyMode) {
    case 'id':
      if (!isDigits(key)) return null;
      row = db.raw.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(Number(key));
      break;
    case 'key':
      row = db.raw.prepare(`SELECT * FROM ${table} WHERE "key" = ?`).get(key);
      break;
    case 'composite': {
      const [a, b] = key.split(':');
      if (!isDigits(a ?? '') || !isDigits(b ?? '')) return null;
      row = db.raw.prepare(`SELECT * FROM ${table} WHERE task_id = ? AND depends_on_task_id = ?`).get(Number(a), Number(b));
      break;
    }
    case 'pair': {
      const idx = key.indexOf(':');
      const pid = key.slice(0, idx);
      const date = key.slice(idx + 1);
      if (idx <= 0 || !isDigits(pid) || !date) return null;
      row = db.raw.prepare(`SELECT * FROM ${table} WHERE project_id = ? AND "date" = ?`).get(Number(pid), date);
      break;
    }
    case 'dedupe':
      if (key.startsWith('d:')) {
        row = db.raw.prepare(`SELECT * FROM ${table} WHERE dedupe_key = ?`).get(key.slice(2));
      } else if (key.startsWith('i:') && isDigits(key.slice(2))) {
        row = db.raw.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(Number(key.slice(2)));
      }
      break;
  }
  return (row as Record<string, any> | undefined) ?? null;
}

function deleteLocalRow(db: Db, def: SyncTableDef, key: string): void {
  const table = `"${def.name}"`;
  switch (def.keyMode) {
    case 'id':
      if (isDigits(key)) db.run(`DELETE FROM ${table} WHERE id = ?`, Number(key));
      break;
    case 'key':
      db.run(`DELETE FROM ${table} WHERE "key" = ?`, key);
      break;
    case 'composite': {
      const [a, b] = key.split(':');
      if (isDigits(a ?? '') && isDigits(b ?? '')) db.run(`DELETE FROM ${table} WHERE task_id = ? AND depends_on_task_id = ?`, Number(a), Number(b));
      break;
    }
    case 'pair': {
      const idx = key.indexOf(':');
      const pid = key.slice(0, idx);
      const date = key.slice(idx + 1);
      if (idx > 0 && isDigits(pid)) db.run(`DELETE FROM ${table} WHERE project_id = ? AND "date" = ?`, Number(pid), date);
      break;
    }
    case 'dedupe':
      if (key.startsWith('d:')) db.run(`DELETE FROM ${table} WHERE dedupe_key = ?`, key.slice(2));
      else if (key.startsWith('i:') && isDigits(key.slice(2))) db.run(`DELETE FROM ${table} WHERE id = ?`, Number(key.slice(2)));
      break;
  }
}

const columnCache = new WeakMap<Db, Map<string, string[]>>();
function tableColumns(db: Db, table: string): string[] {
  let cache = columnCache.get(db);
  if (!cache) {
    cache = new Map();
    columnCache.set(db, cache);
  }
  let cols = cache.get(table);
  if (!cols) {
    cols = (db.raw.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[]).map((c) => c.name);
    cache.set(table, cols);
  }
  return cols;
}

function rawParam(value: any): any {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value && typeof value === 'object' && !(value instanceof Uint8Array)) return JSON.stringify(value);
  return value;
}

function applyUpsert(db: Db, def: SyncTableDef, key: string, data: Record<string, any>): void {
  const cols = tableColumns(db, def.name);
  const rowData: Record<string, any> = {};
  for (const c of cols) {
    if (Object.prototype.hasOwnProperty.call(data, c)) rowData[c] = data[c];
  }
  let conflictCols: string[];
  switch (def.keyMode) {
    case 'id':
      if (!isDigits(key)) return;
      rowData.id = Number(key);
      conflictCols = ['id'];
      break;
    case 'key':
      rowData.key = key;
      conflictCols = ['key'];
      break;
    case 'composite': {
      const [a, b] = key.split(':');
      if (!isDigits(a ?? '') || !isDigits(b ?? '')) return;
      rowData.task_id = Number(a);
      rowData.depends_on_task_id = Number(b);
      conflictCols = ['task_id', 'depends_on_task_id'];
      break;
    }
    case 'pair': {
      const idx = key.indexOf(':');
      const pid = key.slice(0, idx);
      const date = key.slice(idx + 1);
      if (idx <= 0 || !isDigits(pid) || !date) return;
      rowData.project_id = Number(pid);
      rowData.date = date;
      conflictCols = ['project_id', 'date'];
      break;
    }
    case 'dedupe':
      if (key.startsWith('d:')) {
        rowData.dedupe_key = key.slice(2);
        conflictCols = ['dedupe_key'];
      } else if (key.startsWith('i:') && isDigits(key.slice(2))) {
        rowData.id = Number(key.slice(2));
        conflictCols = ['id'];
      } else {
        return;
      }
      break;
    default:
      return;
  }
  const present = cols.filter((c) => Object.prototype.hasOwnProperty.call(rowData, c));
  if (present.length === 0) return;
  const updateCols = present.filter((c) => !conflictCols.includes(c) && c !== 'id');
  const sql =
    `INSERT INTO "${def.name}" (${present.map((c) => `"${c}"`).join(', ')}) VALUES (${present.map(() => '?').join(', ')}) ` +
    `ON CONFLICT(${conflictCols.map((c) => `"${c}"`).join(', ')}) ` +
    (updateCols.length ? `DO UPDATE SET ${updateCols.map((c) => `"${c}" = excluded."${c}"`).join(', ')}` : 'DO NOTHING');
  db.run(sql, ...present.map((c) => rawParam(rowData[c])));
}

/** Répare les références orphelines après un rattrapage complet (clés étrangères suspendues). */
function repairForeignKeys(db: Db): void {
  const now = nowIso();
  const nullify: [string, string, string, boolean][] = [
    ['tasks', 'phase_id', 'phases', true],
    ['tasks', 'parent_id', 'tasks', true],
    ['tasks', 'kanban_column_id', 'kanban_columns', true],
    ['tasks', 'project_id', 'projects', true],
    ['time_entries', 'project_id', 'projects', false],
    ['time_entries', 'task_id', 'tasks', false],
    ['documents', 'project_id', 'projects', false],
    ['documents', 'task_id', 'tasks', false],
    ['notes', 'project_id', 'projects', true],
    ['notes', 'task_id', 'tasks', true],
    ['risks', 'task_id', 'tasks', true],
    ['notifications', 'project_id', 'projects', false],
    ['notifications', 'task_id', 'tasks', false],
    ['activity_log', 'project_id', 'projects', false],
    ['objectives', 'project_id', 'projects', false],
  ];
  for (const [table, column, parent, hasUpdatedAt] of nullify) {
    if (hasUpdatedAt) {
      // La ligne modifiée repart avec un horodatage récent pour que la correction gagne sur les autres appareils.
      db.run(
        `UPDATE "${table}" SET "${column}" = NULL, "updated_at" = ? WHERE "${column}" IS NOT NULL AND "${column}" NOT IN (SELECT id FROM "${parent}")`,
        now,
      );
    } else {
      db.raw.exec(`UPDATE "${table}" SET "${column}" = NULL WHERE "${column}" IS NOT NULL AND "${column}" NOT IN (SELECT id FROM "${parent}")`);
    }
  }
  const cleanup: [string, string][] = [
    ['phases', 'project_id NOT IN (SELECT id FROM projects)'],
    ['milestones', 'project_id NOT IN (SELECT id FROM projects)'],
    ['risks', 'project_id NOT IN (SELECT id FROM projects)'],
    ['transactions', 'project_id NOT IN (SELECT id FROM projects)'],
    ['progress_history', 'project_id NOT IN (SELECT id FROM projects)'],
    ['project_versions', 'project_id NOT IN (SELECT id FROM projects)'],
    ['task_dependencies', 'task_id NOT IN (SELECT id FROM tasks) OR depends_on_task_id NOT IN (SELECT id FROM tasks)'],
  ];
  for (const [table, where] of cleanup) {
    const def = SYNC_TABLE_MAP[table];
    const removed = db.raw.prepare(`DELETE FROM "${table}" WHERE ${where} RETURNING *`).all() as Record<string, any>[];
    for (const row of removed) {
      const key = rowKeyFor(def, row);
      if (key) db.run('DELETE FROM _sync_shadow WHERE table_name = ? AND row_key = ?', table, key);
    }
  }
}

/**
 * À appeler une seule fois après un rattrapage complet (toutes les pages reçues) :
 * les pages intermédiaires ne suppriment jamais de ligne, sinon un parent arrivé plus tard ferait perdre ses enfants.
 */
export function finalizeForeignKeys(db: Db): void {
  db.raw.exec('PRAGMA foreign_keys = OFF');
  try {
    db.transaction(() => repairForeignKeys(db));
  } finally {
    db.raw.exec('PRAGMA foreign_keys = ON');
  }
}

export interface ApplyResult {
  applied: number;
  skipped: number;
}

/**
 * Applique des lignes distantes à la base locale.
 * - `force` : la version distante fait foi (conflit arbitré par le serveur).
 * - `pushedKeys` : lignes envoyées dans le lot en cours (les échos de nos propres écritures sont ignorés).
 */
export function applyRemoteRows(db: Db, rows: RemoteRow[], opts: { pushedKeys?: Set<string>; force?: boolean; skipRepair?: boolean } = {}): ApplyResult {
  if (!rows.length) return { applied: 0, skipped: 0 };
  let applied = 0;
  let skipped = 0;
  db.raw.exec('PRAGMA foreign_keys = OFF');
  try {
    db.transaction(() => {
      for (const row of rows) {
        const def = SYNC_TABLE_MAP[row?.table ?? ''];
        if (!def || typeof row.key !== 'string' || !row.key) {
          skipped += 1;
          continue;
        }
        const local = getLocalRow(db, def, row.key);
        const localJson = local ? canonicalJson(local) : null;
        const shadowRow = db.raw.prepare('SELECT data FROM _sync_shadow WHERE table_name = ? AND row_key = ?').get(def.name, row.key) as { data?: string } | undefined;
        const shadowJson: string | null = shadowRow?.data ?? null;
        const remoteData = row.op === 'upsert' && row.data && typeof row.data === 'object' ? row.data : null;
        if (row.op === 'upsert' && !remoteData) {
          skipped += 1;
          continue;
        }
        const remoteJson = remoteData ? canonicalJson(remoteData) : null;
        if (!opts.force) {
          const pendingLocal = localJson !== shadowJson;
          if (pendingLocal) {
            if (opts.pushedKeys?.has(`${row.table}|${row.key}`)) {
              skipped += 1;
              continue;
            }
            if (localJson === null && shadowJson !== null) {
              // Suppression locale en attente : une mise à jour distante ne doit pas ressusciter la ligne.
              if (row.op === 'delete') {
                db.run('DELETE FROM _sync_shadow WHERE table_name = ? AND row_key = ?', def.name, row.key);
                applied += 1;
              } else {
                skipped += 1;
              }
              continue;
            }
            if (remoteJson !== null && shadowJson !== null && remoteJson === shadowJson) {
              skipped += 1;
              continue;
            }
            if (def.hasUpdatedAt && local && typeof local.updated_at === 'string') {
              const localTs = normalizeTimestamp(local.updated_at) ?? '';
              const remoteTs = normalizeTimestamp(row.updatedAt) ?? '';
              if (remoteTs <= localTs) {
                skipped += 1;
                continue;
              }
            } else if (!def.hasUpdatedAt) {
              skipped += 1;
              continue;
            }
          } else if (row.op === 'upsert' && remoteJson === shadowJson && localJson === remoteJson) {
            skipped += 1;
            continue;
          } else if (row.op === 'delete' && localJson === null) {
            skipped += 1;
            continue;
          }
        }
        if (row.op === 'delete') {
          deleteLocalRow(db, def, row.key);
          db.run('DELETE FROM _sync_shadow WHERE table_name = ? AND row_key = ?', def.name, row.key);
          applied += 1;
        } else {
          applyUpsert(db, def, row.key, remoteData!);
          const after = getLocalRow(db, def, row.key);
          if (after) {
            db.run(
              'INSERT INTO _sync_shadow (table_name, row_key, data) VALUES (?, ?, ?) ON CONFLICT(table_name, row_key) DO UPDATE SET data = excluded.data',
              def.name,
              row.key,
              canonicalJson(after),
            );
          }
          applied += 1;
        }
      }
      if (!opts.skipRepair) repairForeignKeys(db);
    });
  } finally {
    db.raw.exec('PRAGMA foreign_keys = ON');
  }
  return { applied, skipped };
}

// ---------------------------------------------------------------------------
// Suivi local : ombre (dernier état synchronisé) & fichiers
// ---------------------------------------------------------------------------

export function clearSyncTracking(db: Db): void {
  db.transaction(() => {
    db.run('DELETE FROM _sync_shadow');
    db.run('DELETE FROM _sync_files');
  });
}

/** Initialise l'ombre avec le contenu local courant : rien n'est considéré comme à envoyer. */
export function seedShadowFromLocal(db: Db): void {
  db.transaction(() => {
    db.run('DELETE FROM _sync_shadow');
    for (const def of SYNC_TABLES) {
      const rows = db.raw.prepare(`SELECT * FROM "${def.name}"`).all() as Record<string, any>[];
      for (const row of rows) {
        const key = rowKeyFor(def, row);
        if (!key) continue;
        db.run(
          'INSERT INTO _sync_shadow (table_name, row_key, data) VALUES (?, ?, ?) ON CONFLICT(table_name, row_key) DO UPDATE SET data = excluded.data',
          def.name,
          key,
          canonicalJson(row),
        );
      }
    }
  });
}

export function collectLocalDiff(db: Db): SyncChange[] {
  const shadow = new Map<string, Map<string, string>>();
  for (const row of db.raw.prepare('SELECT table_name, row_key, data FROM _sync_shadow').all() as any[]) {
    let map = shadow.get(row.table_name);
    if (!map) {
      map = new Map();
      shadow.set(row.table_name, map);
    }
    map.set(row.row_key, row.data);
  }
  const changes: SyncChange[] = [];
  for (const def of SYNC_TABLES) {
    const rows = db.raw.prepare(`SELECT * FROM "${def.name}"`).all() as Record<string, any>[];
    const present = new Map<string, string>();
    for (const row of rows) {
      const key = rowKeyFor(def, row);
      if (!key) continue;
      const data = canonicalJson(row);
      present.set(key, data);
      if (shadow.get(def.name)?.get(key) !== data) {
        let updatedAt = nowIso();
        if (def.hasUpdatedAt && typeof row.updated_at === 'string') {
          updatedAt = normalizeTimestamp(row.updated_at) ?? updatedAt;
        }
        changes.push({ table: def.name, key, op: 'upsert', data: row, updatedAt });
      }
    }
    const previous = shadow.get(def.name);
    if (previous) {
      for (const key of previous.keys()) {
        if (!present.has(key)) changes.push({ table: def.name, key, op: 'delete', updatedAt: nowIso() });
      }
    }
  }
  return changes;
}

/** Confirme l'envoi d'une modification locale si la ligne locale n'a pas changé entre-temps. */
function confirmPushedShadow(db: Db, change: SyncChange): void {
  const def = SYNC_TABLE_MAP[change.table];
  if (!def) return;
  const local = getLocalRow(db, def, change.key);
  if (change.op === 'delete') {
    if (!local) db.run('DELETE FROM _sync_shadow WHERE table_name = ? AND row_key = ?', def.name, change.key);
    return;
  }
  if (local && change.data && canonicalJson(local) === canonicalJson(change.data)) {
    db.run(
      'INSERT INTO _sync_shadow (table_name, row_key, data) VALUES (?, ?, ?) ON CONFLICT(table_name, row_key) DO UPDATE SET data = excluded.data',
      def.name,
      change.key,
      canonicalJson(local),
    );
  }
}

/**
 * Réserve une plage d'identifiants propre à l'appareil pour éviter que deux appareils
 * créent hors ligne des lignes avec le même identifiant.
 */
export function applyDeviceIdRange(db: Db, slot: number): void {
  if (!Number.isInteger(slot) || slot < 1 || slot > 80000) return;
  const base = slot * 100_000_000_000;
  try {
    for (const table of AUTOINCREMENT_TABLES) {
      const row = db.raw.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get(table) as { seq?: number } | undefined;
      if (!row) {
        db.raw.prepare('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)').run(table, base);
      } else if (Number(row.seq) < base) {
        db.raw.prepare('UPDATE sqlite_sequence SET seq = ? WHERE name = ?').run(base, table);
      }
    }
  } catch {
    /* sqlite_sequence absent (base sans AUTOINCREMENT) : rien à faire */
  }
}

export function validRelFilePath(input: unknown): string | null {
  const rel = String(input ?? '').replace(/\\/g, '/');
  if (!/^(documents|justificatifs)\/[^/]+$/.test(rel)) return null;
  if (rel.length > 240 || rel.includes('..') || /[\x00-\x1f]/.test(rel)) return null;
  return rel;
}

export function referencedFiles(db: Db): string[] {
  const set = new Set<string>();
  const docs = db.raw.prepare("SELECT file_path FROM documents WHERE file_path IS NOT NULL AND file_path <> ''").all() as any[];
  for (const r of docs) {
    const rel = validRelFilePath(r.file_path);
    if (rel) set.add(rel);
  }
  const trs = db.raw.prepare("SELECT attachment_path FROM transactions WHERE attachment_path IS NOT NULL AND attachment_path <> ''").all() as any[];
  for (const r of trs) {
    const rel = validRelFilePath(r.attachment_path);
    if (rel) set.add(rel);
  }
  return [...set].sort();
}

// ---------------------------------------------------------------------------
// Protocole de synchronisation
// ---------------------------------------------------------------------------

export interface SyncProtocolOptions {
  baseUrl: string;
  token: string;
  deviceId: string;
  db: Db;
  docsDir: string;
  since: number;
  fetchImpl?: typeof fetch;
}

export interface SyncRunResult {
  revision: number;
  pushed: number;
  conflicts: number;
  filesUploaded: number;
  filesDownloaded: number;
  /** Nombre de changements distants appliqués localement (lignes ou fichiers). */
  remoteChanges: number;
  /** Avertissements non bloquants (ex. fichier trop volumineux pour la synchronisation). */
  warnings: string[];
}

const utf8Encoder = new TextEncoder();

/** Taille en octets UTF-8 (celle comptée par le serveur), pas en unités UTF-16. */
function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).length;
}

function chunkChanges(changes: SyncChange[], size: number): SyncChange[][] {
  const chunks: SyncChange[][] = [];
  let current: SyncChange[] = [];
  let bytes = 0;
  for (const change of changes) {
    const weight = change.data ? utf8ByteLength(JSON.stringify(change.data)) : 64;
    // 6 Mio UTF-8 par requête : reste sous la limite de corps JSON du serveur hébergé (16 Mio).
    if (current.length >= size || (current.length > 0 && bytes + weight > 6 * 1024 * 1024)) {
      chunks.push(current);
      current = [];
      bytes = 0;
    }
    current.push(change);
    bytes += weight;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

export class SyncProtocol {
  revision: number;
  private fetchImpl: typeof fetch;
  private baseUrl: string;
  private token: string;
  private deviceId: string;
  private db: Db;
  private docsDir: string;
  private appliedDuringRun = 0;

  constructor(opts: SyncProtocolOptions) {
    this.baseUrl = opts.baseUrl;
    this.token = opts.token;
    this.deviceId = opts.deviceId;
    this.db = opts.db;
    this.docsDir = opts.docsDir;
    this.revision = Math.max(0, Math.floor(Number(opts.since) || 0));
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private async pushChanges(changes: SyncChange[]): Promise<SyncPushResponse> {
    return requestJson<SyncPushResponse>(this.baseUrl, '/api/sync', {
      method: 'POST',
      token: this.token,
      body: { deviceId: this.deviceId, since: this.revision, changes },
      fetchImpl: this.fetchImpl,
      timeoutMs: 30_000,
    });
  }

  private apply(rows: RemoteRow[], opts: { pushedKeys?: Set<string>; force?: boolean } = {}): ApplyResult {
    const result = applyRemoteRows(this.db, rows, { ...opts, skipRepair: true });
    this.appliedDuringRun += result.applied;
    return result;
  }

  private async pullLoop(): Promise<number> {
    let applied = 0;
    for (let guard = 0; guard < 10_000; guard += 1) {
      const res = await this.pushChanges([]);
      const result = this.apply(res.changes ?? []);
      applied += result.applied;
      const nextRev = Number(res.revision);
      if (Number.isFinite(nextRev) && nextRev > this.revision) this.revision = nextRev;
      if (!res.hasMore) break;
    }
    return applied;
  }

  async syncOnce(): Promise<SyncRunResult> {
    let remoteApplied = 0;
    let pushed = 0;
    let conflicts = 0;
    const warnings: string[] = [];
    this.appliedDuringRun = 0;

    // 1. Récupérer d'abord les changements distants (les modifications locales en attente sont préservées).
    remoteApplied += await this.pullLoop();

    // 2. Envoyer les modifications locales par lots.
    const diff = collectLocalDiff(this.db);
    // Une ligne au-delà de la taille acceptée par le serveur est ignorée avec un avertissement :
    // l’envoyer ferait échouer tout le lot (413) et bloquerait chaque synchronisation suivante.
    const sendable: SyncChange[] = [];
    for (const change of diff) {
      if (change.data && utf8ByteLength(JSON.stringify(change.data)) > MAX_SYNC_ROW_BYTES) {
        const warning = `Un élément « ${change.table} » dépasse la taille maximale et n’est pas synchronisé.`;
        if (!warnings.includes(warning)) warnings.push(warning);
        continue;
      }
      sendable.push(change);
    }
    for (const chunk of chunkChanges(sendable, MAX_CHANGES_PER_PUSH)) {
      const res = await this.pushChanges(chunk);
      const conflictKeys = new Set((res.conflicts ?? []).map((r) => `${r.table}|${r.key}`));
      conflicts += conflictKeys.size;
      if (res.conflicts?.length) {
        remoteApplied += this.apply(res.conflicts, { force: true }).applied;
      }
      const pushedKeys = new Set(chunk.map((c) => `${c.table}|${c.key}`));
      if (res.changes?.length) {
        remoteApplied += this.apply(res.changes, { pushedKeys }).applied;
      }
      for (const change of chunk) {
        if (!conflictKeys.has(`${change.table}|${change.key}`)) confirmPushedShadow(this.db, change);
      }
      pushed += chunk.length;
      const nextRev = Number(res.revision);
      if (Number.isFinite(nextRev) && nextRev > this.revision) this.revision = nextRev;
      if (res.hasMore) remoteApplied += await this.pullLoop();
    }

    // 3. Rattraper les changements arrivés pendant l'envoi. Inutile si rien n'a été envoyé :
    //    la lecture initiale vient d'être faite, ce qui économise une requête par synchro à vide.
    if (pushed > 0) remoteApplied += await this.pullLoop();

    // 4. Réparer les clés étrangères une seule fois, une fois toutes les pages reçues.
    if (this.appliedDuringRun > 0) finalizeForeignKeys(this.db);

    // 5. Synchroniser les fichiers gérés (documents et justificatifs).
    const files = await this.syncFiles(warnings);
    return {
      revision: this.revision,
      pushed,
      conflicts,
      filesUploaded: files.uploaded,
      filesDownloaded: files.downloaded,
      remoteChanges: remoteApplied + files.downloaded,
      warnings,
    };
  }

  private async uploadFile(rel: string, abs: string): Promise<void> {
    const buf = fs.readFileSync(abs);
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/api/files?path=${encodeURIComponent(rel)}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(buf.length),
        },
        body: new Uint8Array(buf),
        signal: AbortSignal.timeout(120_000),
      });
    } catch {
      throw new SyncHttpError(0, 'Impossible d’envoyer un fichier au serveur de synchronisation.', true);
    }
    if (!res.ok) {
      let message = `Erreur du serveur (${res.status}) lors de l’envoi d’un fichier.`;
      try {
        const payload: any = await res.json();
        if (payload && typeof payload.error === 'string') message = payload.error;
      } catch {
        /* ignore */
      }
      throw new SyncHttpError(res.status, message, false);
    }
  }

  private async downloadFile(rel: string): Promise<Buffer | null> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/api/files?path=${encodeURIComponent(rel)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${this.token}` },
        signal: AbortSignal.timeout(120_000),
      });
    } catch {
      throw new SyncHttpError(0, 'Impossible de télécharger un fichier depuis le serveur de synchronisation.', true);
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new SyncHttpError(res.status, `Erreur du serveur (${res.status}) lors du téléchargement d’un fichier.`, false);
    const arr = await res.arrayBuffer();
    return Buffer.from(arr);
  }

  private async syncFiles(warnings: string[]): Promise<{ uploaded: number; downloaded: number }> {
    let uploaded = 0;
    let downloaded = 0;
    const paths = referencedFiles(this.db);
    const root = path.resolve(this.docsDir);

    for (const rel of paths) {
      const abs = path.resolve(root, rel);
      if (abs !== root && !abs.startsWith(root + path.sep)) continue;
      let stat: fs.Stats;
      try {
        stat = fs.statSync(abs);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;
      const prev = this.db.raw.prepare('SELECT size, mtime_ms FROM _sync_files WHERE path = ?').get(rel) as { size?: number; mtime_ms?: number } | undefined;
      const mtime = Math.trunc(stat.mtimeMs);
      if (prev && Number(prev.size) === stat.size && Number(prev.mtime_ms) === mtime) continue;
      if (stat.size > MAX_SYNC_FILE_BYTES) {
        const warning = `Le fichier « ${path.basename(rel)} » dépasse 100 Mo et n’est pas synchronisé.`;
        if (!warnings.includes(warning)) warnings.push(warning);
        continue;
      }
      await this.uploadFile(rel, abs);
      this.db.run(
        'INSERT INTO _sync_files (path, size, mtime_ms, synced_at) VALUES (?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET size = excluded.size, mtime_ms = excluded.mtime_ms, synced_at = excluded.synced_at',
        rel,
        stat.size,
        mtime,
        nowIso(),
      );
      uploaded += 1;
    }

    for (const rel of paths) {
      const abs = path.resolve(root, rel);
      if (abs !== root && !abs.startsWith(root + path.sep)) continue;
      if (fs.existsSync(abs)) continue;
      const buf = await this.downloadFile(rel);
      if (buf === null) continue;
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      const tmp = `${abs}.part-${process.pid}-${Date.now()}`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, abs);
      const stat = fs.statSync(abs);
      this.db.run(
        'INSERT INTO _sync_files (path, size, mtime_ms, synced_at) VALUES (?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET size = excluded.size, mtime_ms = excluded.mtime_ms, synced_at = excluded.synced_at',
        rel,
        stat.size,
        Math.trunc(stat.mtimeMs),
        nowIso(),
      );
      downloaded += 1;
    }
    return { uploaded, downloaded };
  }
}
