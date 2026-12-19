import {
  MAX_CHANGES_PER_PUSH,
  MAX_SYNC_FILE_BYTES,
  MAX_SYNC_ROW_BYTES,
  PULL_PAGE_SIZE,
  SYNC_TABLE_MAP,
  canonicalJson,
  normalizeTimestamp,
  type RemoteRow,
} from '../shared/sync';

/**
 * Serveur de synchronisation Pilotis Cloud pour Cloudflare Workers
 * (stockage : base D1 `DB` + fichiers R2 `FILES`).
 *
 * Même API HTTP que le serveur Node autonome (`server/app.ts`) :
 *   GET  /api/health
 *   POST /api/auth/register | /login | /logout | /password | /delete
 *   GET  /api/auth/me | /sessions
 *   POST /api/auth/sessions/revoke
 *   POST /api/sync
 *   PUT/GET /api/files?path=documents/... ou justificatifs/...
 *
 * Différences propres au nuage : mots de passe hachés en PBKDF2-SHA256
 * (100 000 itérations, maximum autorisé par Cloudflare Workers), lignes
 * limitées à MAX_SYNC_ROW_BYTES (1,8 Mo, marge sous la limite D1 de 2 Mo) et
 * limiteur de débit en mémoire (par isolat) doublé d’un compteur D1 partagé.
 */

// ---------------------------------------------------------------------------
// Types minimaux D1 / R2 (évite une dépendance de types Cloudflare)
// ---------------------------------------------------------------------------
interface D1Result<T = unknown> {
  results?: T[];
  success?: boolean;
  meta?: { changes?: number; last_row_id?: number };
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = any>(colName?: string): Promise<T | null>;
  all<T = any>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

interface D1Database {
  prepare(sql: string): D1PreparedStatement;
  batch<T = any>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

interface R2ObjectBody {
  body: ReadableStream;
  size: number;
  key?: string;
}

interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
  put(key: string, value: ReadableStream | ArrayBuffer | Uint8Array | string, options?: Record<string, unknown>): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<{ objects: { key: string }[]; truncated: boolean; cursor?: string }>;
}

export interface WorkerEnv {
  DB: D1Database;
  FILES: R2Bucket;
}

// ---------------------------------------------------------------------------
// Constantes & utilitaires
// ---------------------------------------------------------------------------
const SESSION_DAYS = 30;
const AUTH_RATE_MAX = 40;
const AUTH_RATE_WINDOW_MS = 10 * 60_000;
/** Plafond par adresse IP (en mémoire, par isolat) pour protéger le quota d’écritures D1. */
const AUTH_IP_MAX = 200;
/** Cloudflare Workers refuse les itérations PBKDF2 supérieures à 100 000. */
const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_PREFIX = 'pbkdf2_sha256';
/** Limite du corps JSON (le serveur Node accepte 32 Mo ; marge mémoire du Worker). */
const WORKER_MAX_JSON_BYTES = 16 * 1024 * 1024;
/** N’écrit last_seen_at qu’une fois toutes les 5 minutes (économie du quota d’écritures D1). */
const TOUCH_INTERVAL_MS = 5 * 60_000;

// Caractères de contrôle, séparateurs de ligne Unicode et caractères de direction (bidi).
const UNSAFE_CHARS = /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/;
const UNSAFE_CHARS_GLOBAL = new RegExp(UNSAFE_CHARS.source, 'g');

const encoder = new TextEncoder();

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'HttpError';
  }
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  password_salt: string;
  created_at: string;
}

interface SessionRow {
  token_hash: string;
  user_id: string;
  device_id: string;
  expires_at: string;
  last_seen_at: string;
}

interface AuthInfo extends SessionRow {
  userId: string;
}

interface SyncRow {
  user_id: string;
  table_name: string;
  row_key: string;
  data: string | null;
  updated_at: string;
  device_id: string;
  deleted: number;
  server_seq: number;
}

function nowIso(): string {
  return new Date().toISOString();
}

function toHex(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(hex.length / 2);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return toHex(arr);
}

async function sha256Hex(value: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

async function pbkdf2Hex(password: string, saltHex: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations }, key, 256);
  return toHex(bits);
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hashPassword(password: string): Promise<{ hash: string; salt: string }> {
  const salt = randomHex(16);
  const derived = await pbkdf2Hex(password, salt, PBKDF2_ITERATIONS);
  return { hash: `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${salt}$${derived}`, salt };
}

async function verifyPassword(password: string, user: Pick<UserRow, 'password_hash' | 'password_salt'>): Promise<boolean> {
  const parts = String(user.password_hash || '').split('$');
  if (parts.length !== 4 || parts[0] !== PBKDF2_PREFIX) return false;
  const iterations = Number(parts[1]);
  const salt = parts[2];
  const expected = parts[3];
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > PBKDF2_ITERATIONS) return false;
  if (!/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{64}$/.test(expected)) return false;
  const computed = await pbkdf2Hex(password, salt, iterations);
  return timingSafeEqualHex(computed, expected);
}

/** Hachage factice pour égaliser le temps de réponse quand le compte n’existe pas. */
async function dummyPasswordWork(password: string): Promise<void> {
  await pbkdf2Hex(password, '00000000000000000000000000000000', PBKDF2_ITERATIONS);
}

function normalizeEmail(input: unknown): string {
  return String(input ?? '').trim().toLowerCase();
}

function sanitizeDisplayText(input: unknown, max: number): string {
  return String(input ?? '')
    .replace(UNSAFE_CHARS_GLOBAL, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function sanitizeDeviceId(input: unknown): string {
  const value = String(input ?? '').trim();
  return /^[A-Za-z0-9_-]{8,80}$/.test(value) ? value : crypto.randomUUID();
}

function validateRelFilePath(input: unknown): string | null {
  const rel = String(input ?? '').replace(/\\/g, '/');
  if (!/^(documents|justificatifs)\/[^/]+$/.test(rel)) return null;
  if (rel.length > 240 || rel.includes('..') || /[\x00-\x1f]/.test(rel)) return null;
  return rel;
}

function rowToRemote(row: SyncRow): RemoteRow {
  let data: Record<string, any> | null = null;
  if (!Number(row.deleted) && row.data) {
    try {
      const parsed = JSON.parse(row.data);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed;
    } catch {
      data = null;
    }
  }
  return {
    table: row.table_name,
    key: row.row_key,
    op: Number(row.deleted) ? 'delete' : 'upsert',
    data,
    updatedAt: row.updated_at,
  };
}

function publicUser(user: { id: string; email: string; name: string }) {
  return { id: user.id, email: user.email, name: user.name || '' };
}

function sendJson(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function readJson(req: Request, limit: number): Promise<any> {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (Number.isFinite(declared) && declared > limit) throw new HttpError(413, 'Contenu trop volumineux.');
  if (!req.body) return {};
  // Lecture en flux avec plafond : un corps sans Content-Length (chunked) ne peut pas
  // consommer plus que la limite avant d’être refusé.
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    total += value.byteLength;
    if (total > limit) {
      try {
        await reader.cancel();
      } catch {
        /* flux déjà fermé */
      }
      throw new HttpError(413, 'Contenu trop volumineux.');
    }
    parts.push(value);
  }
  if (total === 0) return {};
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.byteLength;
  }
  const text = new TextDecoder().decode(merged);
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('format');
    return parsed;
  } catch {
    throw new HttpError(400, 'Requête JSON invalide.');
  }
}

// ---------------------------------------------------------------------------
// Schéma D1 (créé une fois par base et par isolat)
// ---------------------------------------------------------------------------
const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS sync_users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sync_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES sync_users(id) ON DELETE CASCADE,
    device_id TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sync_devices (
    user_id TEXT NOT NULL REFERENCES sync_users(id) ON DELETE CASCADE,
    device_id TEXT NOT NULL,
    slot INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (user_id, device_id),
    UNIQUE (user_id, slot)
  )`,
  `CREATE TABLE IF NOT EXISTS sync_rows (
    user_id TEXT NOT NULL REFERENCES sync_users(id) ON DELETE CASCADE,
    table_name TEXT NOT NULL,
    row_key TEXT NOT NULL,
    data TEXT,
    updated_at TEXT NOT NULL,
    device_id TEXT NOT NULL DEFAULT '',
    deleted INTEGER NOT NULL DEFAULT 0,
    server_seq INTEGER NOT NULL,
    PRIMARY KEY (user_id, table_name, row_key)
  )`,
  `CREATE TABLE IF NOT EXISTS sync_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sync_rate_limits (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    reset_at TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_sync_rows_user_seq ON sync_rows(user_id, server_seq)',
  'CREATE INDEX IF NOT EXISTS idx_sync_sessions_user ON sync_sessions(user_id)',
  "INSERT OR IGNORE INTO sync_meta (key, value) VALUES ('seq', '0')",
];

// Un isolat Workers sert un seul environnement (aperçu ou production) : le schéma n’est créé
// qu’une fois par isolat, pas à chaque requête (économie de latence et de quota D1).
let schemaReady: Promise<void> | null = null;

/** Réservé aux tests locaux : vide les caches (schéma, limitation) entre deux serveurs. */
export function resetSchemaCache(): void {
  schemaReady = null;
  memKeyRate.clear();
  memIpRate.clear();
  rateCleanupTick = 0;
}

async function ensureSchema(env: WorkerEnv): Promise<void> {
  if (!schemaReady) {
    schemaReady = env.DB.batch(SCHEMA_STATEMENTS.map((sql) => env.DB.prepare(sql))).then(() => undefined);
    schemaReady.catch(() => {
      schemaReady = null;
    });
  }
  await schemaReady;
}

// ---------------------------------------------------------------------------
// Authentification, sessions, limitation de débit
// ---------------------------------------------------------------------------
// Limiteur en mémoire (par isolat, sans écriture D1) : premier rideau contre les rafales.
// Le compteur D1 reste la référence partagée entre isolates.
interface RateEntry {
  count: number;
  resetAt: number;
}
const memKeyRate = new Map<string, RateEntry>();
const memIpRate = new Map<string, RateEntry>();
let rateCleanupTick = 0;

function pruneRateMap(map: Map<string, RateEntry>, now: number): void {
  if (map.size < 5000) return;
  for (const [key, entry] of map) {
    if (entry.resetAt <= now) map.delete(key);
  }
  if (map.size >= 5000) {
    let excess = map.size - 4000;
    for (const key of map.keys()) {
      map.delete(key);
      excess -= 1;
      if (excess <= 0) break;
    }
  }
}

function bumpMemoryRate(map: Map<string, RateEntry>, key: string, now: number): void {
  const entry = map.get(key);
  if (!entry || entry.resetAt <= now) map.set(key, { count: 1, resetAt: now + AUTH_RATE_WINDOW_MS });
  else entry.count += 1;
}

function clientIp(req: Request): string | null {
  const raw = String(req.headers.get('cf-connecting-ip') ?? '').trim();
  return /^[0-9A-Fa-f:.]{3,45}$/.test(raw) ? raw : null;
}

async function checkAuthRate(req: Request, env: WorkerEnv, key: string): Promise<void> {
  const now = Date.now();
  const ip = clientIp(req);
  const limitedMessage = 'Trop de tentatives. Réessayez dans quelques minutes.';

  // 1. Premier rideau en mémoire : aucune lecture ni écriture D1 si la limite est déjà atteinte.
  if (ip) {
    pruneRateMap(memIpRate, now);
    const ipEntry = memIpRate.get(ip);
    if (ipEntry && ipEntry.resetAt > now && ipEntry.count >= AUTH_IP_MAX) throw new HttpError(429, limitedMessage);
  }
  pruneRateMap(memKeyRate, now);
  const localEntry = memKeyRate.get(key);
  if (localEntry && localEntry.resetAt > now && localEntry.count >= AUTH_RATE_MAX) throw new HttpError(429, limitedMessage);

  // 2. Compteur D1 partagé entre isolates.
  const row = await env.DB.prepare('SELECT count, reset_at FROM sync_rate_limits WHERE key = ?')
    .bind(key)
    .first<{ count: number; reset_at: string }>();
  let limited = false;
  if (!row || Date.parse(row.reset_at) <= now) {
    await env.DB.prepare(
      'INSERT INTO sync_rate_limits (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at',
    )
      .bind(key, new Date(now + AUTH_RATE_WINDOW_MS).toISOString())
      .run();
  } else if (Number(row.count) >= AUTH_RATE_MAX) {
    limited = true;
  } else {
    await env.DB.prepare('UPDATE sync_rate_limits SET count = count + 1 WHERE key = ?').bind(key).run();
  }
  if (limited) {
    memKeyRate.set(key, { count: AUTH_RATE_MAX, resetAt: Date.parse(row!.reset_at) });
    throw new HttpError(429, limitedMessage);
  }

  // 3. Compteurs mémoire, puis purge occasionnelle (1 fois sur 50) des lignes expirées D1.
  bumpMemoryRate(memKeyRate, key, now);
  if (ip) bumpMemoryRate(memIpRate, ip, now);
  rateCleanupTick += 1;
  if (rateCleanupTick % 50 === 0) {
    try {
      await env.DB.prepare('DELETE FROM sync_rate_limits WHERE reset_at <= ?').bind(new Date(now).toISOString()).run();
    } catch {
      /* purge non bloquante */
    }
  }
}

async function authenticate(req: Request, env: WorkerEnv): Promise<AuthInfo | null> {
  const header = String(req.headers.get('authorization') ?? '');
  const match = /^Bearer\s+([a-f0-9]{64})$/i.exec(header.trim());
  if (!match) return null;
  const tokenHash = await sha256Hex(match[1].toLowerCase());
  const session = await env.DB.prepare(
    'SELECT token_hash, user_id, device_id, expires_at, last_seen_at FROM sync_sessions WHERE token_hash = ?',
  )
    .bind(tokenHash)
    .first<SessionRow>();
  if (!session) return null;
  const now = Date.now();
  if (session.expires_at <= new Date(now).toISOString()) {
    await env.DB.prepare('DELETE FROM sync_sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }
  const lastSeen = Date.parse(session.last_seen_at || '');
  if (!Number.isFinite(lastSeen) || now - lastSeen > TOUCH_INTERVAL_MS) {
    await env.DB.prepare('UPDATE sync_sessions SET last_seen_at = ? WHERE token_hash = ?').bind(new Date(now).toISOString(), tokenHash).run();
  }
  return { ...session, userId: session.user_id };
}

async function createSessionAndSlot(env: WorkerEnv, userId: string, deviceId: string, deviceLabel: string): Promise<{ token: string; slot: number }> {
  const token = randomHex(32);
  const tokenHash = await sha256Hex(token);
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86_400_000).toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO sync_devices (user_id, device_id, slot, created_at, label)
       VALUES (?, ?, (SELECT COALESCE(MAX(slot), 0) + 1 FROM sync_devices WHERE user_id = ?), ?, ?)
       ON CONFLICT(user_id, device_id) DO UPDATE SET
         label = CASE WHEN excluded.label != '' THEN excluded.label ELSE sync_devices.label END`,
    ).bind(userId, deviceId, userId, createdAt, deviceLabel),
    env.DB.prepare(
      'INSERT INTO sync_sessions (token_hash, user_id, device_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(tokenHash, userId, deviceId, createdAt, createdAt, expiresAt),
  ]);
  const slotRow = await env.DB.prepare('SELECT slot FROM sync_devices WHERE user_id = ? AND device_id = ?')
    .bind(userId, deviceId)
    .first<{ slot: number }>();
  return { token, slot: Number(slotRow?.slot ?? 0) };
}

// ---------------------------------------------------------------------------
// Routes d’authentification
// ---------------------------------------------------------------------------
async function handleRegister(req: Request, env: WorkerEnv): Promise<Response> {
  const body = await readJson(req, 64 * 1024);
  const email = normalizeEmail(body.email);
  await checkAuthRate(req, env, `email:${email.slice(0, 320)}`);
  const password = typeof body.password === 'string' ? body.password : '';
  const name = sanitizeDisplayText(body.name, 80);
  const deviceId = sanitizeDeviceId(body.deviceId);
  const deviceLabel = sanitizeDisplayText(body.deviceLabel, 80);
  if (UNSAFE_CHARS.test(email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new HttpError(400, 'Adresse e-mail invalide.');
  }
  if (password.length < 8) throw new HttpError(400, 'Le mot de passe doit contenir au moins 8 caractères.');
  if (password.length > 200) throw new HttpError(400, 'Le mot de passe est trop long.');
  const existing = await env.DB.prepare('SELECT id FROM sync_users WHERE email = ?').bind(email).first<{ id: string }>();
  if (existing) throw new HttpError(409, 'Un compte existe déjà avec cette adresse e-mail.');
  const id = crypto.randomUUID();
  const { hash, salt } = await hashPassword(password);
  try {
    await env.DB.prepare('INSERT INTO sync_users (id, email, name, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, email, name, hash, salt, nowIso())
      .run();
  } catch {
    throw new HttpError(409, 'Un compte existe déjà avec cette adresse e-mail.');
  }
  const { token, slot } = await createSessionAndSlot(env, id, deviceId, deviceLabel);
  return sendJson(201, { token, user: publicUser({ id, email, name }), slot });
}

async function handleLogin(req: Request, env: WorkerEnv): Promise<Response> {
  const body = await readJson(req, 64 * 1024);
  const email = normalizeEmail(body.email);
  await checkAuthRate(req, env, `email:${email.slice(0, 320)}`);
  const password = typeof body.password === 'string' ? body.password : '';
  const deviceId = sanitizeDeviceId(body.deviceId);
  const deviceLabel = sanitizeDisplayText(body.deviceLabel, 80);
  const user = await env.DB.prepare('SELECT * FROM sync_users WHERE email = ?').bind(email).first<UserRow>();
  let same = false;
  if (user) same = await verifyPassword(password, user);
  else await dummyPasswordWork(password);
  if (!user || !same) throw new HttpError(401, 'Adresse e-mail ou mot de passe incorrect.');
  const { token, slot } = await createSessionAndSlot(env, user.id, deviceId, deviceLabel);
  return sendJson(200, { token, user: publicUser(user), slot });
}

async function handleMe(req: Request, env: WorkerEnv): Promise<Response> {
  const auth = await authenticate(req, env);
  if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
  const user = await env.DB.prepare('SELECT id, email, name FROM sync_users WHERE id = ?').bind(auth.userId).first<{ id: string; email: string; name: string }>();
  if (!user) throw new HttpError(401, 'Compte introuvable.');
  const seqRow = await env.DB.prepare('SELECT COALESCE(MAX(server_seq), 0) AS seq FROM sync_rows WHERE user_id = ?').bind(auth.userId).first<{ seq: number }>();
  return sendJson(200, { user: publicUser(user), revision: Number(seqRow?.seq ?? 0) });
}

async function handleLogout(req: Request, env: WorkerEnv): Promise<Response> {
  const auth = await authenticate(req, env);
  if (auth) await env.DB.prepare('DELETE FROM sync_sessions WHERE token_hash = ?').bind(auth.token_hash).run();
  return sendJson(200, { ok: true });
}

async function handleChangePassword(req: Request, env: WorkerEnv): Promise<Response> {
  const auth = await authenticate(req, env);
  if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
  await checkAuthRate(req, env, `password:${auth.userId}`);
  const body = await readJson(req, 64 * 1024);
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  const user = await env.DB.prepare('SELECT * FROM sync_users WHERE id = ?').bind(auth.userId).first<UserRow>();
  if (!user) throw new HttpError(401, 'Compte introuvable.');
  if (!(await verifyPassword(currentPassword, user))) throw new HttpError(400, 'Mot de passe actuel incorrect.');
  if (newPassword.length < 8) throw new HttpError(400, 'Le nouveau mot de passe doit contenir au moins 8 caractères.');
  if (newPassword.length > 200) throw new HttpError(400, 'Le mot de passe est trop long.');
  if (newPassword === currentPassword) throw new HttpError(400, 'Le nouveau mot de passe doit être différent de l’actuel.');
  const { hash, salt } = await hashPassword(newPassword);
  await env.DB.batch([
    env.DB.prepare('UPDATE sync_users SET password_hash = ?, password_salt = ? WHERE id = ?').bind(hash, salt, user.id),
    // Les autres appareils devront se reconnecter avec le nouveau mot de passe.
    env.DB.prepare('DELETE FROM sync_sessions WHERE user_id = ? AND token_hash != ?').bind(user.id, auth.token_hash),
  ]);
  return sendJson(200, { ok: true });
}

async function deleteUserFiles(env: WorkerEnv, userId: string): Promise<void> {
  const prefix = `u/${userId}/`;
  let cursor: string | undefined;
  for (;;) {
    const listed = await env.FILES.list({ prefix, cursor, limit: 500 });
    const keys = (listed.objects ?? []).map((o) => o.key);
    if (keys.length > 0) await env.FILES.delete(keys);
    if (!listed.truncated) break;
    cursor = listed.cursor;
    if (!cursor) break;
  }
}

async function handleDeleteAccount(req: Request, env: WorkerEnv): Promise<Response> {
  const auth = await authenticate(req, env);
  if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
  await checkAuthRate(req, env, `password:${auth.userId}`);
  const body = await readJson(req, 64 * 1024);
  const password = typeof body.password === 'string' ? body.password : '';
  const user = await env.DB.prepare('SELECT * FROM sync_users WHERE id = ?').bind(auth.userId).first<UserRow>();
  if (!user) throw new HttpError(401, 'Compte introuvable.');
  if (!(await verifyPassword(password, user))) throw new HttpError(400, 'Mot de passe incorrect.');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sync_rows WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM sync_sessions WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM sync_devices WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM sync_rate_limits WHERE key = ? OR key = ?').bind(`password:${user.id}`, `email:${String(user.email).slice(0, 320)}`),
    env.DB.prepare('DELETE FROM sync_users WHERE id = ?').bind(user.id),
  ]);
  try {
    await deleteUserFiles(env, user.id);
  } catch (err) {
    console.error('[pilotis-cloud] suppression des fichiers impossible :', err);
  }
  return sendJson(200, { ok: true });
}

async function handleSessions(req: Request, env: WorkerEnv): Promise<Response> {
  const auth = await authenticate(req, env);
  if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
  const res = await env.DB.prepare(
    `SELECT s.device_id AS deviceId,
            COALESCE(d.label, '') AS label,
            MAX(s.last_seen_at) AS lastSeenAt,
            COUNT(*) AS sessions,
            MAX(CASE WHEN s.token_hash = ? THEN 1 ELSE 0 END) AS isCurrent
     FROM sync_sessions s
     LEFT JOIN sync_devices d ON d.user_id = s.user_id AND d.device_id = s.device_id
     WHERE s.user_id = ? AND s.expires_at > ?
     GROUP BY s.device_id`,
  )
    .bind(auth.token_hash, auth.userId, nowIso())
    .all<{ deviceId: string; label: string; lastSeenAt: string; sessions: number; isCurrent: number }>();
  const sessions = (res.results ?? [])
    .map((r) => ({
      deviceId: r.deviceId,
      label: r.label || '',
      current: Number(r.isCurrent) === 1,
      lastSeenAt: r.lastSeenAt,
      sessions: Number(r.sessions),
    }))
    .sort((a, b) => Number(b.current) - Number(a.current) || b.lastSeenAt.localeCompare(a.lastSeenAt));
  return sendJson(200, { sessions });
}

async function handleRevokeSessions(req: Request, env: WorkerEnv): Promise<Response> {
  const auth = await authenticate(req, env);
  if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
  const body = await readJson(req, 16 * 1024);
  let changes = 0;
  if (body.allOthers === true) {
    const res = await env.DB.prepare('DELETE FROM sync_sessions WHERE user_id = ? AND token_hash != ?').bind(auth.userId, auth.token_hash).run();
    changes = Number(res.meta?.changes ?? 0);
  } else if (typeof body.deviceId === 'string' && body.deviceId.trim()) {
    const deviceId = body.deviceId.trim().slice(0, 80);
    const res = await env.DB.prepare('DELETE FROM sync_sessions WHERE user_id = ? AND device_id = ?').bind(auth.userId, deviceId).run();
    changes = Number(res.meta?.changes ?? 0);
  } else {
    throw new HttpError(400, 'Appareil à déconnecter manquant.');
  }
  return sendJson(200, { ok: true, revoked: changes });
}

// ---------------------------------------------------------------------------
// Synchronisation
// ---------------------------------------------------------------------------
interface ParsedChange {
  table: string;
  key: string;
  op: 'upsert' | 'delete';
  dataJson: string | null;
  updatedAt: string;
}

async function handleSync(req: Request, env: WorkerEnv): Promise<Response> {
  const auth = await authenticate(req, env);
  if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
  const body = await readJson(req, WORKER_MAX_JSON_BYTES);
  let since = Number(body.since);
  if (!Number.isFinite(since) || since < 0) since = 0;
  since = Math.floor(since);
  const rawChanges = Array.isArray(body.changes) ? body.changes : [];
  if (rawChanges.length > MAX_CHANGES_PER_PUSH) throw new HttpError(413, 'Trop de modifications dans une requête.');
  const deviceId = auth.device_id || sanitizeDeviceId(body.deviceId);

  // Validation complète avant d’écrire quoi que ce soit.
  const parsed: ParsedChange[] = [];
  for (const raw of rawChanges) {
    if (!raw || typeof raw !== 'object') throw new HttpError(400, 'Modification invalide.');
    const def = SYNC_TABLE_MAP[String(raw.table ?? '')];
    if (!def) throw new HttpError(400, `Table inconnue : ${String(raw.table ?? '')}`);
    const key = typeof raw.key === 'string' ? raw.key : '';
    if (!key || key.length > 200 || /[\x00-\x1f]/.test(key)) throw new HttpError(400, 'Clé de ligne invalide.');
    const op = raw.op === 'delete' ? 'delete' : raw.op === 'upsert' ? 'upsert' : null;
    if (!op) throw new HttpError(400, 'Opération de synchronisation invalide.');
    const updatedAt = normalizeTimestamp(raw.updatedAt);
    if (!updatedAt) throw new HttpError(400, 'Horodatage invalide.');
    let dataJson: string | null = null;
    if (op === 'upsert') {
      if (!raw.data || typeof raw.data !== 'object' || Array.isArray(raw.data)) throw new HttpError(400, 'Données de ligne invalides.');
      dataJson = canonicalJson(raw.data);
      if (encoder.encode(dataJson).length > MAX_SYNC_ROW_BYTES) throw new HttpError(413, 'Ligne trop volumineuse.');
    }
    parsed.push({ table: def.name, key, op, dataJson, updatedAt });
  }

  let applied = 0;
  const conflicts: RemoteRow[] = [];
  const accepted: ParsedChange[] = [];

  if (parsed.length > 0) {
    // Lecture groupée des lignes existantes en un seul lot D1.
    const reads = await env.DB.batch(
      parsed.map((c) =>
        env.DB.prepare('SELECT table_name, row_key, data, updated_at, device_id, deleted FROM sync_rows WHERE user_id = ? AND table_name = ? AND row_key = ?').bind(
          auth.userId,
          c.table,
          c.key,
        ),
      ),
    );
    for (let i = 0; i < parsed.length; i += 1) {
      const change = parsed[i];
      const existing = (reads[i]?.results?.[0] ?? null) as SyncRow | null;
      const deleted = change.op === 'delete' ? 1 : 0;
      if (existing) {
        const existingData = Number(existing.deleted) ? null : existing.data ?? null;
        const identical =
          existing.updated_at === change.updatedAt &&
          existing.device_id === deviceId &&
          Number(existing.deleted) === deleted &&
          (existingData ?? null) === change.dataJson;
        if (identical) {
          applied += 1;
          continue;
        }
        const tsCmp = change.updatedAt < existing.updated_at ? -1 : change.updatedAt > existing.updated_at ? 1 : 0;
        let accept = false;
        if (tsCmp > 0) accept = true;
        else if (tsCmp === 0 && deviceId >= existing.device_id) accept = true;
        if (!accept) {
          conflicts.push(rowToRemote(existing));
          continue;
        }
      }
      accepted.push(change);
    }
  }

  if (accepted.length > 0) {
    // Un seul lot atomique : incrémente le compteur global puis insère les lignes avec des
    // numéros de révision uniques. La clause WHERE de ON CONFLICT garantit la dernière
    // écriture gagnante même si deux appareils poussent en même temps.
    const n = accepted.length;
    const statements: D1PreparedStatement[] = [
      env.DB.prepare("UPDATE sync_meta SET value = CAST(CAST(value AS INTEGER) + ? AS TEXT) WHERE key = 'seq'").bind(n),
    ];
    for (let i = 0; i < n; i += 1) {
      const change = accepted[i];
      const seqExpr = `(CAST((SELECT value FROM sync_meta WHERE key = 'seq') AS INTEGER) - ${n - i - 1})`;
      statements.push(
        env.DB.prepare(
          `INSERT INTO sync_rows (user_id, table_name, row_key, data, updated_at, device_id, deleted, server_seq)
           VALUES (?, ?, ?, ?, ?, ?, ?, ${seqExpr})
           ON CONFLICT(user_id, table_name, row_key) DO UPDATE SET
             data = excluded.data, updated_at = excluded.updated_at, device_id = excluded.device_id,
             deleted = excluded.deleted, server_seq = excluded.server_seq
           WHERE excluded.updated_at > sync_rows.updated_at
              OR (excluded.updated_at = sync_rows.updated_at AND excluded.device_id >= sync_rows.device_id)`,
        ).bind(auth.userId, change.table, change.key, change.dataJson, change.updatedAt, deviceId, change.op === 'delete' ? 1 : 0),
      );
    }
    const results = await env.DB.batch(statements);
    // Un upsert peut être écarté par la clause WHERE si un autre appareil a écrit entre la
    // lecture et le lot : on ne le compte pas comme appliqué et on renvoie la version gagnante.
    const skipped: ParsedChange[] = [];
    for (let i = 0; i < n; i += 1) {
      if (Number(results[i + 1]?.meta?.changes ?? 0) === 0) skipped.push(accepted[i]);
    }
    applied += n - skipped.length;
    if (skipped.length > 0) {
      const winnerRows = await env.DB.batch(
        skipped.map((c) =>
          env.DB.prepare('SELECT table_name, row_key, data, updated_at, device_id, deleted FROM sync_rows WHERE user_id = ? AND table_name = ? AND row_key = ?').bind(
            auth.userId,
            c.table,
            c.key,
          ),
        ),
      );
      for (const res of winnerRows) {
        const winner = (res?.results?.[0] ?? null) as SyncRow | null;
        if (winner) conflicts.push(rowToRemote(winner));
      }
    }
  }

  const rowsRes = await env.DB.prepare('SELECT * FROM sync_rows WHERE user_id = ? AND server_seq > ? ORDER BY server_seq ASC LIMIT ?')
    .bind(auth.userId, since, PULL_PAGE_SIZE)
    .all<SyncRow>();
  const rows = rowsRes.results ?? [];
  const lastSeq = rows.length ? Number(rows[rows.length - 1].server_seq) : since;
  return sendJson(200, {
    revision: lastSeq,
    hasMore: rows.length === PULL_PAGE_SIZE,
    applied,
    changes: rows.map(rowToRemote),
    conflicts,
  });
}

// ---------------------------------------------------------------------------
// Fichiers (R2)
// ---------------------------------------------------------------------------
function fileKey(userId: string, rel: string): string {
  return `u/${userId}/${rel}`;
}

async function handleFilePut(req: Request, env: WorkerEnv, auth: AuthInfo): Promise<Response> {
  const url = new URL(req.url);
  const rel = validateRelFilePath(url.searchParams.get('path'));
  if (!rel) throw new HttpError(400, 'Chemin de fichier invalide.');
  const declaredHeader = req.headers.get('content-length');
  const declared = declaredHeader === null ? NaN : Number(declaredHeader);
  if (!Number.isFinite(declared) || declared < 0) throw new HttpError(411, 'Longueur du fichier manquante.');
  if (declared > MAX_SYNC_FILE_BYTES) throw new HttpError(413, 'Contenu trop volumineux.');
  if (declared === 0 || !req.body) {
    await env.FILES.put(fileKey(auth.userId, rel), new Uint8Array(0), { httpMetadata: { contentType: 'application/octet-stream' } });
  } else {
    await env.FILES.put(fileKey(auth.userId, rel), req.body, { httpMetadata: { contentType: 'application/octet-stream' } });
  }
  return sendJson(200, { ok: true, path: rel, size: declared });
}

async function handleFileGet(req: Request, env: WorkerEnv, auth: AuthInfo): Promise<Response> {
  const url = new URL(req.url);
  const rel = validateRelFilePath(url.searchParams.get('path'));
  if (!rel) throw new HttpError(400, 'Chemin de fichier invalide.');
  const object = await env.FILES.get(fileKey(auth.userId, rel));
  if (!object) throw new HttpError(404, 'Fichier introuvable sur le serveur.');
  return new Response(object.body, {
    status: 200,
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(object.size),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

// ---------------------------------------------------------------------------
// Routage
// ---------------------------------------------------------------------------
async function route(req: Request, env: WorkerEnv): Promise<Response> {
  const method = req.method ?? 'GET';
  const url = new URL(req.url);
  const path = url.pathname;

  if (path === '/api/health' && method === 'GET') {
    return sendJson(200, { ok: true, service: 'pilotis-cloud', version: 1, time: nowIso() });
  }
  if (path === '/api/auth/register' && method === 'POST') return handleRegister(req, env);
  if (path === '/api/auth/login' && method === 'POST') return handleLogin(req, env);
  if (path === '/api/auth/logout' && method === 'POST') return handleLogout(req, env);
  if (path === '/api/auth/password' && method === 'POST') return handleChangePassword(req, env);
  if (path === '/api/auth/delete' && method === 'POST') return handleDeleteAccount(req, env);
  if (path === '/api/auth/me' && method === 'GET') return handleMe(req, env);
  if (path === '/api/auth/sessions' && method === 'GET') return handleSessions(req, env);
  if (path === '/api/auth/sessions/revoke' && method === 'POST') return handleRevokeSessions(req, env);
  if (path === '/api/sync' && method === 'POST') return handleSync(req, env);
  if (path === '/api/files' && method === 'PUT') {
    const auth = await authenticate(req, env);
    if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
    return handleFilePut(req, env, auth);
  }
  if (path === '/api/files' && method === 'GET') {
    const auth = await authenticate(req, env);
    if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
    return handleFileGet(req, env, auth);
  }
  throw new HttpError(404, 'Route inconnue.');
}

export async function handleRequest(req: Request, env: WorkerEnv): Promise<Response> {
  await ensureSchema(env);
  return route(req, env);
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    try {
      return await handleRequest(request, env);
    } catch (err: any) {
      const status = err instanceof HttpError ? err.status : 500;
      const message = err instanceof HttpError ? err.message : 'Erreur interne du serveur.';
      if (status >= 500) console.error('[pilotis-cloud]', err);
      return sendJson(status, { error: message });
    }
  },
};
