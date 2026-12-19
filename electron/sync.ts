import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Engine } from './engine';
import type { AppPaths } from './api';
import type {
  AccountDeleteInput,
  AccountPasswordInput,
  AccountSession,
  AccountSessionRevokeInput,
  AccountSessionRevokeResult,
  AccountState,
  AccountUser,
  SyncPhase,
} from '../shared/types';
import { nowIso } from '../shared/date';
import { signedOutAccountState } from '../shared/sync';
import {
  SyncHttpError,
  SyncProtocol,
  applyDeviceIdRange,
  clearSyncTracking,
  normalizeServerUrl,
  requestJson,
  seedShadowFromLocal,
} from './sync-core';

export interface SyncHost {
  getEngine(): Engine;
  closeEngine(): void;
  openEngine(): Engine;
  getPaths(): AppPaths;
}

export interface SyncManagerOptions {
  host: SyncHost;
  defaultServerUrl: string;
  fetchImpl?: typeof fetch;
  /** Chiffrement optionnel du jeton de session avant écriture sur disque (ex. DPAPI via Electron safeStorage). */
  seal?: (text: string) => string;
  unseal?: (value: string) => string;
  onRemoteChange?: () => void;
  onStateChange?: (state: AccountState) => void;
}

interface RegisterInput {
  email: string;
  password: string;
  name?: string;
  serverUrl?: string;
}

interface LoginInput {
  email: string;
  password: string;
  serverUrl?: string;
}

interface AuthResponse {
  token: string;
  user: AccountUser;
  slot: number;
}

interface StoredState {
  serverUrl: string;
  deviceId: string;
  session: { token: string; user: AccountUser } | null;
  lastUserId: string | null;
  lastRev: number;
  slot: number | null;
  lastSyncAt: string | null;
}

const SYNC_FILE = 'sync.json';
/** Intervalle de la synchronisation périodique : 2 minutes pour économiser le quota de
 * requêtes du serveur hébergé (les modifications locales partent toujours après 1,2 s et
 * une synchronisation a lieu au démarrage et au retour sur la fenêtre). */
const PERIODIC_SYNC_MS = 2 * 60_000;

function sanitizeUser(raw: any): AccountUser {
  if (!raw || typeof raw.id !== 'string' || typeof raw.email !== 'string') {
    throw new SyncHttpError(500, 'Réponse du serveur invalide.');
  }
  return { id: raw.id, email: raw.email, name: typeof raw.name === 'string' ? raw.name : '' };
}

export class SyncManager {
  private state: StoredState;
  private phase: SyncPhase = 'idle';
  private lastError: string | null = null;
  private active: Promise<AccountState> | null = null;
  private queued = false;
  private debounceTimer: NodeJS.Timeout | null = null;
  private intervalTimer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private started = false;
  private generation = 0;
  private fetchImpl: typeof fetch;

  constructor(private opts: SyncManagerOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.state = this.loadState();
  }

  // ------------------------------------------------------------------
  // Persistance locale (sync.json dans userData)
  // ------------------------------------------------------------------
  private syncFile(): string {
    return path.join(this.opts.host.getPaths().userData, SYNC_FILE);
  }

  private defaultState(): StoredState {
    return {
      serverUrl: this.opts.defaultServerUrl,
      deviceId: crypto.randomUUID(),
      session: null,
      lastUserId: null,
      lastRev: 0,
      slot: null,
      lastSyncAt: null,
    };
  }

  private loadState(): StoredState {
    const base = this.defaultState();
    try {
      const file = this.syncFile();
      if (!fs.existsSync(file)) return base;
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!raw || typeof raw !== 'object') return base;
      const serverUrl = typeof raw.serverUrl === 'string' && raw.serverUrl ? raw.serverUrl : base.serverUrl;
      const deviceId = /^[A-Za-z0-9_-]{8,80}$/.test(String(raw.deviceId ?? '')) ? String(raw.deviceId) : base.deviceId;
      let session: StoredState['session'] = null;
      if (raw.session && typeof raw.session.token === 'string' && raw.session.user && typeof raw.session.user.id === 'string') {
        const token = this.opts.unseal ? this.opts.unseal(raw.session.token) : raw.session.token;
        if (token) {
          session = {
            token,
            user: {
              id: String(raw.session.user.id),
              email: String(raw.session.user.email ?? ''),
              name: String(raw.session.user.name ?? ''),
            },
          };
        }
      }
      return {
        serverUrl,
        deviceId,
        session,
        lastUserId: typeof raw.lastUserId === 'string' ? raw.lastUserId : null,
        lastRev: Number.isFinite(Number(raw.lastRev)) ? Math.max(0, Math.floor(Number(raw.lastRev))) : 0,
        slot: Number.isInteger(raw.slot) && raw.slot > 0 ? Number(raw.slot) : null,
        lastSyncAt: typeof raw.lastSyncAt === 'string' ? raw.lastSyncAt : null,
      };
    } catch {
      return base;
    }
  }

  private saveState(): void {
    try {
      const dir = this.opts.host.getPaths().userData;
      fs.mkdirSync(dir, { recursive: true });
      const token = this.state.session ? this.state.session.token : null;
      const payload = {
        serverUrl: this.state.serverUrl,
        deviceId: this.state.deviceId,
        session: this.state.session ? { token: token && this.opts.seal ? this.opts.seal(token) : token, user: this.state.session.user } : null,
        lastUserId: this.state.lastUserId,
        lastRev: this.state.lastRev,
        slot: this.state.slot,
        lastSyncAt: this.state.lastSyncAt,
      };
      const file = this.syncFile();
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch {
      /* la synchronisation reste fonctionnelle pour la session en cours */
    }
  }

  // ------------------------------------------------------------------
  // État exposé à l'interface
  // ------------------------------------------------------------------
  getState(): AccountState {
    if (!this.state.session) {
      return { ...signedOutAccountState(this.state.serverUrl), lastError: this.lastError };
    }
    return {
      signedIn: true,
      user: this.state.session.user,
      serverUrl: this.state.serverUrl,
      phase: this.phase,
      lastSyncAt: this.state.lastSyncAt,
      lastError: this.lastError,
    };
  }

  private emit(): void {
    try {
      this.opts.onStateChange?.(this.getState());
    } catch {
      /* ignore */
    }
  }

  // ------------------------------------------------------------------
  // Base locale liée au compte
  // ------------------------------------------------------------------
  private wipeLocalData(): void {
    const paths = this.opts.host.getPaths();
    try {
      this.opts.host.closeEngine();
    } catch {
      /* ignore */
    }
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        fs.rmSync(paths.dbPath + suffix, { force: true });
      } catch {
        /* ignore */
      }
    }
    try {
      fs.rmSync(paths.docsDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
    // Les sauvegardes locales créées par Pilotis contiennent les données du compte : on les efface aussi.
    try {
      if (fs.existsSync(paths.backupDir)) {
        for (const name of fs.readdirSync(paths.backupDir)) {
          if (/^pilotis-.*\.db(-wal|-shm)?$/.test(name)) {
            try {
              fs.rmSync(path.join(paths.backupDir, name), { force: true });
            } catch {
              /* ignore */
            }
          }
        }
      }
    } catch {
      /* ignore */
    }
    this.opts.host.openEngine();
  }

  /**
   * Appelé après remplacement de la base locale (restauration d'une sauvegarde) :
   * on repart d'un rattrapage complet pour réconcilier le contenu restauré avec le compte.
   */
  onLocalDataReplaced(): void {
    if (!this.state.session) return;
    this.generation += 1;
    this.state.lastRev = 0;
    this.state.lastSyncAt = null;
    try {
      const db = this.opts.host.getEngine().db;
      seedShadowFromLocal(db);
      db.run('DELETE FROM _sync_files');
    } catch {
      /* ignore */
    }
    this.phase = 'idle';
    this.saveState();
    this.emit();
    this.schedule(400);
  }

  /** Nom lisible de cet appareil, envoyé au serveur pour la liste « Appareils connectés ». */
  private deviceLabel(): string {
    try {
      const host = (os.hostname() || '').trim();
      const platform =
        process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : process.platform === 'linux' ? 'Linux' : process.platform;
      return (host ? `${host} · ${platform}` : platform).slice(0, 80);
    } catch {
      return '';
    }
  }

  private async callAuth(route: '/api/auth/register' | '/api/auth/login', payload: Record<string, any>, serverUrl?: string): Promise<AuthResponse> {
    const baseUrl = normalizeServerUrl(serverUrl || this.state.serverUrl || this.opts.defaultServerUrl);
    if (baseUrl !== this.state.serverUrl) {
      this.state.serverUrl = baseUrl;
      this.saveState();
    }
    const auth = await requestJson<AuthResponse>(baseUrl, route, {
      method: 'POST',
      body: { ...payload, deviceId: this.state.deviceId, deviceLabel: this.deviceLabel() },
      fetchImpl: this.fetchImpl,
      timeoutMs: 20_000,
    });
    if (!auth || typeof auth.token !== 'string' || !auth.user?.id) {
      throw new SyncHttpError(500, 'Réponse du serveur invalide.');
    }
    sanitizeUser(auth.user);
    return auth;
  }

  async register(input: RegisterInput): Promise<AccountState> {
    this.lastError = null;
    const auth = await this.callAuth('/api/auth/register', { email: input.email, password: input.password, name: input.name ?? '' }, input.serverUrl);
    const user = sanitizeUser(auth.user);
    // Nouveau compte : on conserve les données locales sans compte, mais jamais celles d'un compte précédent.
    if (this.state.lastUserId) this.wipeLocalData();
    this.generation += 1;
    const engine = this.opts.host.getEngine();
    clearSyncTracking(engine.db);
    applyDeviceIdRange(engine.db, Number(auth.slot) || 0);
    this.state.session = { token: auth.token, user };
    this.state.lastUserId = user.id;
    this.state.slot = Number.isInteger(auth.slot) ? auth.slot : this.state.slot;
    this.state.lastRev = 0;
    this.state.lastSyncAt = null;
    this.phase = 'idle';
    this.saveState();
    await this.syncNow('register');
    return this.getState();
  }

  async login(input: LoginInput): Promise<AccountState> {
    this.lastError = null;
    const auth = await this.callAuth('/api/auth/login', { email: input.email, password: input.password }, input.serverUrl);
    const user = sanitizeUser(auth.user);
    const sameAccount = this.state.lastUserId === user.id;
    this.generation += 1;
    if (!sameAccount) {
      this.wipeLocalData();
      const freshEngine = this.opts.host.getEngine();
      seedShadowFromLocal(freshEngine.db);
      this.state.lastRev = 0;
      this.state.lastSyncAt = null;
    }
    const engine = this.opts.host.getEngine();
    applyDeviceIdRange(engine.db, Number(auth.slot) || 0);
    this.state.session = { token: auth.token, user };
    this.state.lastUserId = user.id;
    this.state.slot = Number.isInteger(auth.slot) ? auth.slot : this.state.slot;
    this.phase = 'idle';
    this.saveState();
    await this.syncNow('login');
    return this.getState();
  }

  async logout(): Promise<AccountState> {
    const token = this.state.session?.token;
    const baseUrl = this.state.serverUrl;
    this.generation += 1;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.state.session = null;
    this.state.lastUserId = null;
    this.state.lastRev = 0;
    this.state.slot = null;
    this.state.lastSyncAt = null;
    this.phase = 'idle';
    this.lastError = null;
    if (token && baseUrl) {
      try {
        await requestJson(baseUrl, '/api/auth/logout', { method: 'POST', token, fetchImpl: this.fetchImpl, timeoutMs: 4000 });
      } catch {
        /* hors ligne : la session expirera d'elle-même côté serveur */
      }
    }
    this.wipeLocalData();
    try {
      seedShadowFromLocal(this.opts.host.getEngine().db);
    } catch {
      /* ignore */
    }
    this.saveState();
    this.emit();
    return this.getState();
  }

  async changePassword(input: AccountPasswordInput): Promise<AccountState> {
    const session = this.state.session;
    if (!session) throw new SyncHttpError(401, 'Connectez-vous pour modifier votre mot de passe.');
    try {
      await requestJson(this.state.serverUrl, '/api/auth/password', {
        method: 'POST',
        token: session.token,
        body: { currentPassword: String(input?.currentPassword ?? ''), newPassword: String(input?.newPassword ?? '') },
        fetchImpl: this.fetchImpl,
        timeoutMs: 20_000,
      });
    } catch (error) {
      if (error instanceof SyncHttpError && (error.status === 401 || error.offline || error.status === 0 || error.status >= 502)) {
        this.handleSyncError(error);
      }
      throw error;
    }
    this.emit();
    return this.getState();
  }

  async deleteAccount(input: AccountDeleteInput): Promise<AccountState> {
    const session = this.state.session;
    if (!session) throw new SyncHttpError(401, 'Connectez-vous pour supprimer votre compte.');
    try {
      await requestJson(this.state.serverUrl, '/api/auth/delete', {
        method: 'POST',
        token: session.token,
        body: { password: String(input?.password ?? '') },
        fetchImpl: this.fetchImpl,
        timeoutMs: 20_000,
      });
    } catch (error) {
      if (error instanceof SyncHttpError && (error.status === 401 || error.offline || error.status === 0 || error.status >= 502)) {
        this.handleSyncError(error);
      }
      throw error;
    }
    this.clearSessionAndLocalData();
    return this.getState();
  }

  /** Appel authentifié vers une route de gestion du compte ; une session expirée (401) repasse à l’écran de connexion. */
  private async accountRequest<T>(route: string, opts: { method?: 'GET' | 'POST'; body?: unknown } = {}): Promise<T> {
    const session = this.state.session;
    if (!session) throw new SyncHttpError(401, 'Connectez-vous à votre compte.');
    try {
      return await requestJson<T>(this.state.serverUrl, route, {
        method: opts.method ?? 'GET',
        body: opts.body,
        token: session.token,
        fetchImpl: this.fetchImpl,
        timeoutMs: 10_000,
      });
    } catch (error) {
      if (error instanceof SyncHttpError && error.status === 401) this.handleSyncError(error);
      throw error;
    }
  }

  /** Liste les appareils actuellement connectés au compte (session courante marquée `current`). */
  async listSessions(): Promise<AccountSession[]> {
    const res = await this.accountRequest<{ sessions?: any[] }>('/api/auth/sessions');
    const raw = Array.isArray(res?.sessions) ? res.sessions : [];
    return raw
      .filter((r) => r && typeof r.deviceId === 'string')
      .map((r) => ({
        deviceId: String(r.deviceId),
        label: typeof r.label === 'string' ? r.label : '',
        current: Boolean(r.current),
        lastSeenAt: typeof r.lastSeenAt === 'string' ? r.lastSeenAt : '',
        sessions: Number.isFinite(Number(r.sessions)) ? Math.max(1, Math.floor(Number(r.sessions))) : 1,
      }));
  }

  /** Déconnecte un autre appareil (par identifiant) ou tous les autres appareils du compte. */
  async revokeSessions(input: AccountSessionRevokeInput): Promise<AccountSessionRevokeResult> {
    const allOthers = Boolean(input?.allOthers);
    const deviceId = typeof input?.deviceId === 'string' ? input.deviceId.trim() : '';
    if (!allOthers && !deviceId) throw new SyncHttpError(400, 'Appareil à déconnecter manquant.');
    const payload = allOthers ? { allOthers: true } : { deviceId };
    const res = await this.accountRequest<{ revoked?: number }>('/api/auth/sessions/revoke', { method: 'POST', body: payload });
    return { revoked: Number.isFinite(Number(res?.revoked)) ? Math.max(0, Math.floor(Number(res.revoked))) : 0 };
  }

  /** Fin de session locale : état remis à zéro, base/fichiers/sauvegardes Pilotis effacés de l'appareil. */
  private clearSessionAndLocalData(): void {
    this.generation += 1;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.state.session = null;
    this.state.lastUserId = null;
    this.state.lastRev = 0;
    this.state.slot = null;
    this.state.lastSyncAt = null;
    this.phase = 'idle';
    this.lastError = null;
    this.wipeLocalData();
    try {
      seedShadowFromLocal(this.opts.host.getEngine().db);
    } catch {
      /* ignore */
    }
    this.saveState();
    this.emit();
  }

  // ------------------------------------------------------------------
  // Synchronisation
  // ------------------------------------------------------------------
  private async performSync(): Promise<void> {
    const session = this.state.session;
    if (!session) return;
    const gen = this.generation;
    const engine = this.opts.host.getEngine();
    const protocol = new SyncProtocol({
      baseUrl: this.state.serverUrl,
      token: session.token,
      deviceId: this.state.deviceId,
      db: engine.db,
      docsDir: engine.docsDir,
      since: this.state.lastRev,
      fetchImpl: this.fetchImpl,
    });
    const result = await protocol.syncOnce();
    if (gen !== this.generation || !this.state.session) return;
    this.state.lastRev = Math.max(this.state.lastRev, result.revision);
    this.state.lastSyncAt = nowIso();
    this.saveState();
    this.phase = 'synced';
    this.lastError = result.warnings.length ? result.warnings[0] : null;
    if (result.remoteChanges > 0) {
      try {
        this.opts.host.getEngine().refreshAllProgress(false);
      } catch {
        /* ignore */
      }
      try {
        this.opts.onRemoteChange?.();
      } catch {
        /* ignore */
      }
    }
    this.emit();
  }

  private handleSyncError(error: any): void {
    if (!this.state.session) return;
    if (error instanceof SyncHttpError && error.status === 401) {
      // Session expirée ou révoquée : on redemande la connexion (les données locales restent masquées).
      this.state.session = null;
      this.phase = 'idle';
      this.lastError = 'Votre session a expiré. Reconnectez-vous pour retrouver vos données.';
      this.saveState();
      this.emit();
      return;
    }
    const offline = error instanceof SyncHttpError && (error.offline || error.status === 0 || error.status >= 502);
    this.phase = offline ? 'offline' : 'error';
    this.lastError = error?.message ? String(error.message) : 'Erreur de synchronisation.';
    this.emit();
  }

  syncNow(_reason = 'manual'): Promise<AccountState> {
    if (!this.state.session) return Promise.resolve(this.getState());
    if (this.active) {
      this.queued = true;
      return this.active;
    }
    const run = (async (): Promise<AccountState> => {
      do {
        this.queued = false;
        if (!this.state.session) break;
        this.phase = 'syncing';
        this.lastError = null;
        this.emit();
        try {
          await this.performSync();
        } catch (error) {
          this.handleSyncError(error);
          if (!this.state.session) break;
        }
      } while (this.queued);
      return this.getState();
    })().finally(() => {
      this.active = null;
    });
    this.active = run;
    return run;
  }

  schedule(delay = 1200): void {
    if (!this.state.session) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.syncNow('mutation');
    }, Math.max(50, delay));
    this.debounceTimer.unref?.();
  }

  /** Retour sur la fenêtre : synchronise au plus une fois toutes les 15 secondes (quota serveur). */
  scheduleOnFocus(): void {
    if (!this.state.session) return;
    // Au lancement, la synchronisation de démarrage est déjà programmée : ne pas en lancer une seconde.
    if (this.startupTimer) return;
    const last = this.state.lastSyncAt ? Date.parse(this.state.lastSyncAt) : 0;
    if (Number.isFinite(last) && Date.now() - last < 15_000) return;
    this.schedule(400);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    if (this.state.session) {
      try {
        const engine = this.opts.host.getEngine();
        if (this.state.slot) applyDeviceIdRange(engine.db, this.state.slot);
      } catch {
        /* ignore */
      }
    }
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      if (this.state.session) void this.syncNow('startup');
    }, 1200);
    this.startupTimer.unref?.();
    this.intervalTimer = setInterval(() => {
      if (this.state.session && !this.active) void this.syncNow('periodic');
    }, PERIODIC_SYNC_MS);
    this.intervalTimer.unref?.();
  }

  stop(): void {
    this.started = false;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.startupTimer) clearTimeout(this.startupTimer);
    if (this.intervalTimer) clearInterval(this.intervalTimer);
    this.debounceTimer = null;
    this.startupTimer = null;
    this.intervalTimer = null;
  }
}
