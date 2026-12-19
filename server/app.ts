import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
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

export interface CloudServerOptions {
  dataDir: string;
  maxFileBytes?: number;
  maxJsonBytes?: number;
  pullLimit?: number;
  quiet?: boolean;
  /** Sauvegarde périodique de la base du serveur dans <dataDir>/backups (désactivée par défaut pour les tests). */
  autoBackup?: boolean;
  backupIntervalMs?: number;
  backupKeep?: number;
}

export interface CloudServer {
  db: DatabaseSync;
  dataDir: string;
  server: http.Server;
  listen(port?: number, host?: string): Promise<{ port: number; host: string; url: string }>;
  /** Crée immédiatement une sauvegarde cohérente de la base et renvoie son chemin (ou null en cas d'échec). */
  backupNow(): string | null;
  close(): Promise<void>;
}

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

const SESSION_DAYS = 30;
const AUTH_RATE_MAX = 40;
const AUTH_RATE_WINDOW_MS = 10 * 60_000;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sync_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES sync_users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_devices (
  user_id TEXT NOT NULL REFERENCES sync_users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  slot INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, device_id),
  UNIQUE (user_id, slot)
);

CREATE TABLE IF NOT EXISTS sync_rows (
  user_id TEXT NOT NULL REFERENCES sync_users(id) ON DELETE CASCADE,
  table_name TEXT NOT NULL,
  row_key TEXT NOT NULL,
  data TEXT,
  updated_at TEXT NOT NULL,
  device_id TEXT NOT NULL DEFAULT '',
  deleted INTEGER NOT NULL DEFAULT 0,
  server_seq INTEGER NOT NULL,
  PRIMARY KEY (user_id, table_name, row_key)
);

CREATE TABLE IF NOT EXISTS sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sync_rows_user_seq ON sync_rows(user_id, server_seq);
CREATE INDEX IF NOT EXISTS idx_sync_sessions_user ON sync_sessions(user_id);
`;

function nowIso(): string {
  return new Date().toISOString();
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
}

export function normalizeEmail(input: unknown): string {
  return String(input ?? '').trim().toLowerCase();
}

function sanitizeDeviceId(input: unknown): string {
  const value = String(input ?? '').trim();
  return /^[A-Za-z0-9_-]{8,80}$/.test(value) ? value : crypto.randomUUID();
}

// Caractères de contrôle, séparateurs de ligne Unicode et caractères de direction (bidi) :
// ils ne doivent jamais atteindre l’interface, les journaux ou le terminal de l’administrateur.
const UNSAFE_CHARS = /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/;

function sanitizeDisplayText(input: unknown, max: number): string {
  return String(input ?? '')
    .replace(new RegExp(UNSAFE_CHARS.source, 'g'), ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function sanitizeDeviceLabel(input: unknown): string {
  return sanitizeDisplayText(input, 80);
}

function validateRelFilePath(input: unknown): string | null {
  const rel = String(input ?? '').replace(/\\/g, '/');
  if (!/^(documents|justificatifs)\/[^/]+$/.test(rel)) return null;
  if (rel.length > 240 || rel.includes('..') || /[\x00-\x1f]/.test(rel)) return null;
  return rel;
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] ?? 0);
    if (declared > limit) {
      reject(new HttpError(413, 'Contenu trop volumineux.'));
      req.resume();
      return;
    }
    const chunks: Buffer[] = [];
    let total = 0;
    let failed = false;
    req.on('data', (chunk: Buffer) => {
      if (failed) return;
      total += chunk.length;
      if (total > limit) {
        failed = true;
        reject(new HttpError(413, 'Contenu trop volumineux.'));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!failed) resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (!failed) {
        failed = true;
        reject(err);
      }
    });
  });
}

async function readJson(req: http.IncomingMessage, limit: number): Promise<any> {
  const buf = await readBody(req, limit);
  if (buf.length === 0) return {};
  try {
    const parsed = JSON.parse(buf.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('format');
    return parsed;
  } catch {
    throw new HttpError(400, 'Requête JSON invalide.');
  }
}

function rowToRemote(row: SyncRow): RemoteRow {
  let data: Record<string, any> | null = null;
  if (!row.deleted && row.data) {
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
    op: row.deleted ? 'delete' : 'upsert',
    data,
    updatedAt: row.updated_at,
  };
}

export function createCloudServer(options: CloudServerOptions): CloudServer {
  const dataDir = path.resolve(options.dataDir);
  const filesRoot = path.join(dataDir, 'files');
  fs.mkdirSync(filesRoot, { recursive: true });
  const dbPath = path.join(dataDir, 'pilotis-cloud.db');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  // Migration des bases existantes : nom lisible de l’appareil (ajouté après la première version).
  const deviceColumns = db.prepare('PRAGMA table_info(sync_devices)').all() as { name: string }[];
  if (!deviceColumns.some((c) => c.name === 'label')) {
    db.exec("ALTER TABLE sync_devices ADD COLUMN label TEXT NOT NULL DEFAULT ''");
  }

  const maxFileBytes = Math.min(MAX_SYNC_FILE_BYTES, options.maxFileBytes ?? MAX_SYNC_FILE_BYTES);
  const maxJsonBytes = options.maxJsonBytes ?? 32 * 1024 * 1024;
  const pullLimit = Math.max(1, Math.min(10000, options.pullLimit ?? PULL_PAGE_SIZE));
  const quiet = Boolean(options.quiet);

  // --- Sauvegardes automatiques de la base (VACUUM INTO, rotation des fichiers) ---
  const backupsDir = path.join(dataDir, 'backups');
  const backupKeep = Math.max(1, Math.floor(options.backupKeep ?? 7));
  const backupIntervalMs = Math.max(10, options.backupIntervalMs ?? 24 * 60 * 60_000);
  let backupTimer: NodeJS.Timeout | null = null;
  const backupNow = (): string | null => {
    try {
      fs.mkdirSync(backupsDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      let target = path.join(backupsDir, `pilotis-cloud-${stamp}.db`);
      for (let n = 1; fs.existsSync(target); n += 1) {
        target = path.join(backupsDir, `pilotis-cloud-${stamp}-${n}.db`);
      }
      // Écriture dans un fichier temporaire puis renommage : une sauvegarde interrompue n’évince jamais une bonne sauvegarde.
      const tmp = `${target}.tmp`;
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        /* ignore */
      }
      try {
        db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
        fs.renameSync(tmp, target);
      } catch (e) {
        try {
          fs.rmSync(tmp, { force: true });
        } catch {
          /* ignore */
        }
        throw e;
      }
      const files = fs
        .readdirSync(backupsDir)
        .filter((f) => /^pilotis-cloud-.*\.db$/.test(f))
        .sort();
      while (files.length > backupKeep) {
        const old = files.shift()!;
        try {
          fs.rmSync(path.join(backupsDir, old), { force: true });
        } catch {
          /* ignore */
        }
      }
      if (!quiet) console.log(`[pilotis-cloud] sauvegarde de la base : backups/${path.basename(target)}`);
      return target;
    } catch (e: any) {
      if (!quiet) console.error('[pilotis-cloud] sauvegarde automatique impossible :', e?.message || e);
      return null;
    }
  };

  // Supprime toutes les traces d'un compte dans les sauvegardes automatiques (VACUUM pour ne pas laisser de pages libérées).
  const purgeUserFromBackups = (userId: string): void => {
    let names: string[] = [];
    try {
      names = fs.readdirSync(backupsDir).filter((f) => /^pilotis-cloud-.*\.db$/.test(f));
    } catch {
      return;
    }
    for (const name of names) {
      let bdb: DatabaseSync | null = null;
      try {
        bdb = new DatabaseSync(path.join(backupsDir, name));
        bdb.exec('PRAGMA foreign_keys = ON;');
        bdb.prepare('DELETE FROM sync_users WHERE id = ?').run(userId);
        try {
          bdb.exec('VACUUM;');
        } catch {
          /* ignore */
        }
      } catch {
        /* sauvegarde illisible : ignorée */
      } finally {
        try {
          bdb?.close();
        } catch {
          /* ignore */
        }
      }
    }
  };

  // --- Requêtes préparées ---
  const qUserByEmail = db.prepare('SELECT * FROM sync_users WHERE email = ?');
  const qUserById = db.prepare('SELECT id, email, name FROM sync_users WHERE id = ?');
  const qInsertUser = db.prepare('INSERT INTO sync_users (id, email, name, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  const qInsertSession = db.prepare('INSERT INTO sync_sessions (token_hash, user_id, device_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)');
  const qSession = db.prepare('SELECT token_hash, user_id, device_id, expires_at FROM sync_sessions WHERE token_hash = ?');
  const qTouchSession = db.prepare('UPDATE sync_sessions SET last_seen_at = ? WHERE token_hash = ?');
  const qDeleteSession = db.prepare('DELETE FROM sync_sessions WHERE token_hash = ?');
  const qUserAuthById = db.prepare('SELECT * FROM sync_users WHERE id = ?');
  const qUpdatePassword = db.prepare('UPDATE sync_users SET password_hash = ?, password_salt = ? WHERE id = ?');
  const qDeleteOtherSessions = db.prepare('DELETE FROM sync_sessions WHERE user_id = ? AND token_hash != ?');
  const qDeleteUser = db.prepare('DELETE FROM sync_users WHERE id = ?');
  const qDevice = db.prepare('SELECT slot FROM sync_devices WHERE user_id = ? AND device_id = ?');
  const qNextSlot = db.prepare('SELECT COALESCE(MAX(slot), 0) + 1 AS next FROM sync_devices WHERE user_id = ?');
  const qInsertDevice = db.prepare('INSERT INTO sync_devices (user_id, device_id, slot, created_at, label) VALUES (?, ?, ?, ?, ?)');
  const qUpdateDeviceLabel = db.prepare('UPDATE sync_devices SET label = ? WHERE user_id = ? AND device_id = ?');
  const qDeleteSessionsByDevice = db.prepare('DELETE FROM sync_sessions WHERE user_id = ? AND device_id = ?');
  const qListSessions = db.prepare(
    `SELECT s.device_id AS deviceId,
            COALESCE(d.label, '') AS label,
            MAX(s.last_seen_at) AS lastSeenAt,
            COUNT(*) AS sessions,
            MAX(CASE WHEN s.token_hash = ? THEN 1 ELSE 0 END) AS isCurrent
     FROM sync_sessions s
     LEFT JOIN sync_devices d ON d.user_id = s.user_id AND d.device_id = s.device_id
     WHERE s.user_id = ? AND s.expires_at > ?
     GROUP BY s.device_id`,
  );
  const qMetaGet = db.prepare('SELECT value FROM sync_meta WHERE key = ?');
  const qMetaSet = db.prepare("INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  const qGetRow = db.prepare('SELECT * FROM sync_rows WHERE user_id = ? AND table_name = ? AND row_key = ?');
  const qUpsertRow = db.prepare(
    `INSERT INTO sync_rows (user_id, table_name, row_key, data, updated_at, device_id, deleted, server_seq)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, table_name, row_key) DO UPDATE SET
       data = excluded.data, updated_at = excluded.updated_at, device_id = excluded.device_id,
       deleted = excluded.deleted, server_seq = excluded.server_seq`,
  );
  const qPullRows = db.prepare(
    'SELECT * FROM sync_rows WHERE user_id = ? AND server_seq > ? ORDER BY server_seq ASC LIMIT ?',
  );
  const qMaxSeq = db.prepare('SELECT COALESCE(MAX(server_seq), 0) AS seq FROM sync_rows WHERE user_id = ?');

  function nextSeq(): number {
    const row = qMetaGet.get('seq') as { value?: string } | undefined;
    const next = Number(row?.value ?? 0) + 1;
    qMetaSet.run('seq', String(next));
    return next;
  }

  function getOrCreateSlot(userId: string, deviceId: string, label = ''): number {
    const existing = qDevice.get(userId, deviceId) as { slot?: number } | undefined;
    if (existing && existing.slot != null) {
      if (label) qUpdateDeviceLabel.run(label, userId, deviceId);
      return Number(existing.slot);
    }
    const next = Number((qNextSlot.get(userId) as { next?: number } | undefined)?.next ?? 1);
    qInsertDevice.run(userId, deviceId, next, nowIso(), label);
    return next;
  }

  function createSession(userId: string, deviceId: string): string {
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
    qInsertSession.run(sha256(token), userId, deviceId, now.toISOString(), now.toISOString(), expires.toISOString());
    return token;
  }

  function publicUser(user: { id: string; email: string; name: string }) {
    return { id: user.id, email: user.email, name: user.name || '' };
  }

  function authenticate(req: http.IncomingMessage): (SessionRow & { userId: string }) | null {
    const header = String(req.headers.authorization ?? '');
    const match = /^Bearer\s+([a-f0-9]{64})$/i.exec(header.trim());
    if (!match) return null;
    const tokenHash = sha256(match[1]);
    const session = qSession.get(tokenHash) as SessionRow | undefined;
    if (!session) return null;
    if (session.expires_at <= nowIso()) {
      qDeleteSession.run(tokenHash);
      return null;
    }
    qTouchSession.run(nowIso(), tokenHash);
    return { ...session, userId: session.user_id };
  }

  // Limitation des tentatives d'authentification par adresse e-mail (fonctionne aussi derrière un reverse proxy).
  const attempts = new Map<string, { count: number; resetAt: number }>();
  function checkAuthRate(key: string): void {
    if (attempts.size > 5000) attempts.clear();
    const now = Date.now();
    const entry = attempts.get(key);
    if (!entry || entry.resetAt <= now) {
      attempts.set(key, { count: 1, resetAt: now + AUTH_RATE_WINDOW_MS });
      return;
    }
    entry.count += 1;
    if (entry.count > AUTH_RATE_MAX) {
      throw new HttpError(429, 'Trop de tentatives. Réessayez dans quelques minutes.');
    }
  }

  async function handleRegister(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const body = await readJson(req, 64 * 1024);
    const email = normalizeEmail(body.email);
    checkAuthRate(`email:${email}`);
    const password = typeof body.password === 'string' ? body.password : '';
    const name = sanitizeDisplayText(body.name, 80);
    const deviceId = sanitizeDeviceId(body.deviceId);
    const deviceLabel = sanitizeDeviceLabel(body.deviceLabel);
    if (UNSAFE_CHARS.test(email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      throw new HttpError(400, 'Adresse e-mail invalide.');
    }
    if (password.length < 8) throw new HttpError(400, 'Le mot de passe doit contenir au moins 8 caractères.');
    if (password.length > 200) throw new HttpError(400, 'Le mot de passe est trop long.');
    if (qUserByEmail.get(email)) throw new HttpError(409, 'Un compte existe déjà avec cette adresse e-mail.');
    const id = crypto.randomUUID();
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(password, salt);
    const createdAt = nowIso();
    try {
      qInsertUser.run(id, email, name, passwordHash, salt, createdAt);
    } catch {
      throw new HttpError(409, 'Un compte existe déjà avec cette adresse e-mail.');
    }
    const token = createSession(id, deviceId);
    const slot = getOrCreateSlot(id, deviceId, deviceLabel);
    sendJson(res, 201, { token, user: publicUser({ id, email, name }), slot });
  }

  async function handleLogin(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const body = await readJson(req, 64 * 1024);
    const email = normalizeEmail(body.email);
    checkAuthRate(`email:${email}`);
    const password = typeof body.password === 'string' ? body.password : '';
    const deviceId = sanitizeDeviceId(body.deviceId);
    const deviceLabel = sanitizeDeviceLabel(body.deviceLabel);
    const user = qUserByEmail.get(email) as UserRow | undefined;
    // Hachage systématique pour ne pas révéler l'existence d'un compte par le temps de réponse.
    const salt = user?.password_salt ?? '00000000000000000000000000000000';
    const computed = hashPassword(password, salt);
    const expected = user?.password_hash ?? '0'.repeat(128);
    const same = computed.length === expected.length && crypto.timingSafeEqual(Buffer.from(computed, 'hex'), Buffer.from(expected, 'hex'));
    if (!user || !same) throw new HttpError(401, 'Adresse e-mail ou mot de passe incorrect.');
    const token = createSession(user.id, deviceId);
    const slot = getOrCreateSlot(user.id, deviceId, deviceLabel);
    sendJson(res, 200, { token, user: publicUser(user), slot });
  }

  function handleMe(req: http.IncomingMessage, res: http.ServerResponse): void {
    const auth = authenticate(req);
    if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
    const user = qUserById.get(auth.userId) as { id: string; email: string; name: string } | undefined;
    if (!user) throw new HttpError(401, 'Compte introuvable.');
    const revision = Number((qMaxSeq.get(auth.userId) as { seq?: number } | undefined)?.seq ?? 0);
    sendJson(res, 200, { user: publicUser(user), revision });
  }

  function handleLogout(req: http.IncomingMessage, res: http.ServerResponse): void {
    const auth = authenticate(req);
    if (auth) qDeleteSession.run(auth.token_hash);
    sendJson(res, 200, { ok: true });
  }

  function handleSessions(req: http.IncomingMessage, res: http.ServerResponse): void {
    const auth = authenticate(req);
    if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
    const rows = qListSessions.all(auth.token_hash, auth.userId, nowIso()) as {
      deviceId: string;
      label: string;
      lastSeenAt: string;
      sessions: number;
      isCurrent: number;
    }[];
    const sessions = rows
      .map((r) => ({
        deviceId: r.deviceId,
        label: r.label || '',
        current: Number(r.isCurrent) === 1,
        lastSeenAt: r.lastSeenAt,
        sessions: Number(r.sessions),
      }))
      .sort((a, b) => Number(b.current) - Number(a.current) || b.lastSeenAt.localeCompare(a.lastSeenAt));
    sendJson(res, 200, { sessions });
  }

  async function handleRevokeSessions(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const auth = authenticate(req);
    if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
    const body = await readJson(req, 16 * 1024);
    let changes = 0;
    if (body.allOthers === true) {
      // Conserve la session courante ; les autres appareils devront se reconnecter.
      changes = Number(qDeleteOtherSessions.run(auth.userId, auth.token_hash).changes ?? 0);
    } else if (typeof body.deviceId === 'string' && body.deviceId.trim()) {
      const deviceId = body.deviceId.trim().slice(0, 80);
      changes = Number(qDeleteSessionsByDevice.run(auth.userId, deviceId).changes ?? 0);
    } else {
      throw new HttpError(400, 'Appareil à déconnecter manquant.');
    }
    sendJson(res, 200, { ok: true, revoked: changes });
  }

  function verifyPassword(user: UserRow, password: string): boolean {
    const computed = hashPassword(password, user.password_salt);
    const expected = user.password_hash;
    return computed.length === expected.length && crypto.timingSafeEqual(Buffer.from(computed, 'hex'), Buffer.from(expected, 'hex'));
  }

  async function handleChangePassword(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const auth = authenticate(req);
    if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
    checkAuthRate(`password:${auth.userId}`);
    const body = await readJson(req, 64 * 1024);
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const user = qUserAuthById.get(auth.userId) as UserRow | undefined;
    if (!user) throw new HttpError(401, 'Compte introuvable.');
    if (!verifyPassword(user, currentPassword)) throw new HttpError(400, 'Mot de passe actuel incorrect.');
    if (newPassword.length < 8) throw new HttpError(400, 'Le nouveau mot de passe doit contenir au moins 8 caractères.');
    if (newPassword.length > 200) throw new HttpError(400, 'Le mot de passe est trop long.');
    if (newPassword === currentPassword) throw new HttpError(400, 'Le nouveau mot de passe doit être différent de l’actuel.');
    const salt = crypto.randomBytes(16).toString('hex');
    qUpdatePassword.run(hashPassword(newPassword, salt), salt, user.id);
    // Les autres appareils devront se reconnecter avec le nouveau mot de passe.
    qDeleteOtherSessions.run(user.id, auth.token_hash);
    sendJson(res, 200, { ok: true });
  }

  async function handleDeleteAccount(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const auth = authenticate(req);
    if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
    checkAuthRate(`password:${auth.userId}`);
    const body = await readJson(req, 64 * 1024);
    const password = typeof body.password === 'string' ? body.password : '';
    const user = qUserAuthById.get(auth.userId) as UserRow | undefined;
    if (!user) throw new HttpError(401, 'Compte introuvable.');
    if (!verifyPassword(user, password)) throw new HttpError(400, 'Mot de passe incorrect.');
    db.exec('BEGIN IMMEDIATE');
    try {
      // Les sessions, appareils et lignes synchronisées sont supprimés en cascade.
      qDeleteUser.run(user.id);
      db.exec('COMMIT');
    } catch (e) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw e;
    }
    try {
      fs.rmSync(path.join(filesRoot, user.id), { recursive: true, force: true });
    } catch {
      /* ignore */
    }
    purgeUserFromBackups(user.id);
    sendJson(res, 200, { ok: true });
  }

  async function handleSync(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const auth = authenticate(req);
    if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
    const body = await readJson(req, maxJsonBytes);
    let since = Number(body.since);
    if (!Number.isFinite(since) || since < 0) since = 0;
    since = Math.floor(since);
    const rawChanges = Array.isArray(body.changes) ? body.changes : [];
    if (rawChanges.length > MAX_CHANGES_PER_PUSH) throw new HttpError(413, 'Trop de modifications dans une requête.');
    const deviceId = auth.device_id || sanitizeDeviceId(body.deviceId);

    // Validation complète avant d'écrire quoi que ce soit.
    const parsedChanges: { table: string; key: string; op: 'upsert' | 'delete'; dataJson: string | null; updatedAt: string }[] = [];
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
        if (Buffer.byteLength(dataJson, 'utf8') > MAX_SYNC_ROW_BYTES) throw new HttpError(413, 'Ligne trop volumineuse.');
      }
      parsedChanges.push({ table: def.name, key, op, dataJson, updatedAt });
    }

    let applied = 0;
    const conflicts: RemoteRow[] = [];
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const change of parsedChanges) {
        const existing = qGetRow.get(auth.userId, change.table, change.key) as SyncRow | undefined;
        const deleted = change.op === 'delete' ? 1 : 0;
        if (existing) {
          const existingData = existing.deleted ? null : existing.data;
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
        const seq = nextSeq();
        qUpsertRow.run(auth.userId, change.table, change.key, change.dataJson, change.updatedAt, deviceId, deleted, seq);
        applied += 1;
      }
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw err;
    }

    const rows = qPullRows.all(auth.userId, since, pullLimit) as unknown as SyncRow[];
    const lastSeq = rows.length ? Number(rows[rows.length - 1].server_seq) : since;
    sendJson(res, 200, {
      revision: lastSeq,
      hasMore: rows.length === pullLimit,
      applied,
      changes: rows.map(rowToRemote),
      conflicts,
    });
  }

  function userFilesDir(userId: string): string {
    const dir = path.join(filesRoot, userId);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  function resolveUserFile(userId: string, rel: string): string {
    const base = userFilesDir(userId);
    const abs = path.resolve(base, rel);
    if (abs !== base && !abs.startsWith(base + path.sep)) throw new HttpError(400, 'Chemin de fichier interdit.');
    return abs;
  }

  async function handleFilePut(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    const auth = authenticate(req);
    if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
    const rel = validateRelFilePath(url.searchParams.get('path'));
    if (!rel) throw new HttpError(400, 'Chemin de fichier invalide.');
    const buf = await readBody(req, maxFileBytes);
    const abs = resolveUserFile(auth.userId, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const tmp = `${abs}.part-${process.pid}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, abs);
    sendJson(res, 200, { ok: true, path: rel, size: buf.length });
  }

  function handleFileGet(req: http.IncomingMessage, res: http.ServerResponse, url: URL): void {
    const auth = authenticate(req);
    if (!auth) throw new HttpError(401, 'Session expirée ou invalide. Reconnectez-vous.');
    const rel = validateRelFilePath(url.searchParams.get('path'));
    if (!rel) throw new HttpError(400, 'Chemin de fichier invalide.');
    const abs = resolveUserFile(auth.userId, rel);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(abs);
    } catch {
      throw new HttpError(404, 'Fichier introuvable sur le serveur.');
    }
    if (!stat.isFile()) throw new HttpError(404, 'Fichier introuvable sur le serveur.');
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    const stream = fs.createReadStream(abs);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }

  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://localhost');
    const route = url.pathname;

    if (route === '/api/health' && method === 'GET') {
      sendJson(res, 200, { ok: true, service: 'pilotis-cloud', version: 1, time: nowIso() });
      return;
    }
    if (route === '/api/auth/register' && method === 'POST') return handleRegister(req, res);
    if (route === '/api/auth/login' && method === 'POST') return handleLogin(req, res);
    if (route === '/api/auth/logout' && method === 'POST') return handleLogout(req, res);
    if (route === '/api/auth/sessions' && method === 'GET') return handleSessions(req, res);
    if (route === '/api/auth/sessions/revoke' && method === 'POST') return handleRevokeSessions(req, res);
    if (route === '/api/auth/password' && method === 'POST') return handleChangePassword(req, res);
    if (route === '/api/auth/delete' && method === 'POST') return handleDeleteAccount(req, res);
    if (route === '/api/auth/me' && method === 'GET') return handleMe(req, res);
    if (route === '/api/sync' && method === 'POST') return handleSync(req, res);
    if (route === '/api/files' && method === 'PUT') return handleFilePut(req, res, url);
    if (route === '/api/files' && method === 'GET') return handleFileGet(req, res, url);
    throw new HttpError(404, 'Route inconnue.');
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err: any) => {
      const status = err instanceof HttpError ? err.status : 500;
      const message = err instanceof HttpError ? err.message : 'Erreur interne du serveur.';
      if (status >= 500 && !quiet) console.error('[pilotis-cloud]', err);
      if (!res.headersSent) {
        sendJson(res, status, { error: message });
      } else {
        try {
          res.end();
        } catch {
          /* ignore */
        }
      }
    });
  });

  if (options.autoBackup) {
    backupNow();
    backupTimer = setInterval(backupNow, backupIntervalMs);
    backupTimer.unref?.();
  }

  return {
    db,
    dataDir,
    server,
    backupNow,
    listen(port = 8787, host = '127.0.0.1') {
      return new Promise((resolve, reject) => {
        const onError = (err: Error) => reject(err);
        server.once('error', onError);
        server.listen(port, host, () => {
          server.removeListener('error', onError);
          const address = server.address();
          const actualPort = typeof address === 'object' && address ? address.port : port;
          const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
          resolve({ port: actualPort, host, url: `http://${displayHost}:${actualPort}` });
        });
      });
    },
    close() {
      return new Promise((resolve) => {
        if (backupTimer) {
          clearInterval(backupTimer);
          backupTimer = null;
        }
        server.closeAllConnections?.();
        server.close(() => {
          try {
            db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
          } catch {
            /* ignore */
          }
          try {
            db.close();
          } catch {
            /* ignore */
          }
          resolve();
        });
      });
    },
  };
}
