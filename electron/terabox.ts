import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type {
  TeraBoxCredentialsInput,
  TeraBoxEntry,
  TeraBoxListing,
  TeraBoxLoginPoll,
  TeraBoxLoginStart,
  TeraBoxState,
} from '../shared/types';

/**
 * Connexion TeraBox — API officielle « TeraBox Open Platform »
 * (https://www.terabox.com/integrations/docs).
 *
 * Prérequis : TeraBox doit avoir approuvé une demande d'intégration et fourni
 * `client_id`, `client_secret` et `private_secret`. L'API officielle limite les
 * opérations de fichiers au dossier réservé à l'application dans le compte
 * TeraBox (par défaut `/From: Other Applications/Pilotis`).
 *
 * Tout est exécuté dans le processus principal d'Electron : les identifiants et
 * les jetons sont stockés uniquement sur cet ordinateur (terabox.json dans le
 * dossier utilisateur, secrets chiffrés par safeStorage/DPAPI quand disponible)
 * et ne sont jamais envoyés au serveur de synchronisation Pilotis.
 *
 * Flux :
 *   - connexion par code QR (mode « device code ») : /oauth/devicecode puis
 *     interrogation de /oauth/gettoken jusqu'à l'autorisation ;
 *   - jetons : access_token 2 jours, refresh_token 30 jours, à usage unique
 *     (chaque rafraîchissement renvoie un nouveau refresh_token conservé) ;
 *   - domaines API et upload lus via /oauth/tokeninfo ;
 *   - fichiers : liste, envoi (precreate → superfile2 → create), téléchargement
 *     et suppression dans le dossier de l'application uniquement.
 */

export interface TeraBoxServiceOptions {
  /** Dossier utilisateur où écrire terabox.json (jamais synchronisé). */
  userDataDir: () => string;
  /** Chiffrement optionnel des secrets avant écriture sur disque (safeStorage). */
  seal?: (text: string) => string;
  unseal?: (value: string) => string;
  fetchImpl?: typeof fetch;
  /** Adresse de base de l'API (https://www.terabox.com par défaut ; surcharge de test). */
  baseUrl?: string;
  /** Taille des fragments d'envoi (8 Mio par défaut ; les fragments multiples doivent dépasser 4 Mo). */
  chunkSizeBytes?: number;
}

const TERABOX_FILE = 'terabox.json';
const DEFAULT_BASE = 'https://www.terabox.com';
export const DEFAULT_TERABOX_FOLDER = '/From: Other Applications/Pilotis';
/** Rafraîchit l'access_token 10 minutes avant son expiration (durée de vie : 2 jours). */
const REFRESH_MARGIN_MS = 10 * 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 120_000;
const DEFAULT_CHUNK_BYTES = 8 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024 * 1024;
const LIST_PAGE_SIZE = 100;
const LIST_MAX_PAGES = 20;
const USER_AGENT = 'Pilotis/1.2 (Windows; bureau)';

export class TeraBoxError extends Error {
  constructor(message: string, public code?: number) {
    super(message);
    this.name = 'TeraBoxError';
  }
}

interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  apiDomain: string;
  uploadDomain: string;
  userId: string;
  userName: string;
  vipType: number | null;
  quotaTotal: number | null;
  quotaUsed: number | null;
}

interface StoredConfig {
  clientId: string;
  clientSecret: string;
  privateSecret: string;
  appFolder: string;
  tokens: StoredTokens | null;
}

interface PendingLogin {
  deviceCode: string;
  expiresAt: number;
  intervalMs: number;
}

interface RawJson {
  [key: string]: any;
}

function md5Hex(text: string | Uint8Array): string {
  return crypto.createHash('md5').update(text).digest('hex');
}

function normalizeDomain(raw: string): string {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  const withScheme = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.origin + url.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function sanitizeRemoteName(name: string): string {
  const base = String(name || '').split(/[\\/]/).pop() ?? '';
  const cleaned = base.replace(/[<>:"|?*\x00-\x1f]/g, '_').trim().slice(0, 180);
  if (!cleaned || cleaned === '.' || cleaned === '..') throw new TeraBoxError('Nom de fichier refusé par TeraBox.');
  return cleaned;
}

function normalizeRemotePath(input: string): string {
  let p = String(input ?? '').trim().replace(/\\/g, '/');
  if (!p) return '';
  if (!p.startsWith('/')) p = `/${p}`;
  const parts: string[] = [];
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..' || /[\x00-\x1f]/.test(seg)) throw new TeraBoxError('Chemin TeraBox invalide.');
    parts.push(seg);
  }
  return `/${parts.join('/')}`;
}

function toIsoFromSeconds(value: unknown): string | null {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  const d = new Date(n * 1000);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function safeMessage(raw: unknown): string {
  const s = String(raw ?? '').replace(/[\x00-\x1f]/g, ' ').trim();
  return s.length > 180 ? `${s.slice(0, 177)}…` : s;
}

export class TeraBoxService {
  private cfg: StoredConfig = { clientId: '', clientSecret: '', privateSecret: '', appFolder: DEFAULT_TERABOX_FOLDER, tokens: null };
  private lastError: string | null = null;
  private pendingLogin: PendingLogin | null = null;
  private refreshPromise: Promise<void> | null = null;
  private fetchImpl: typeof fetch;
  private baseUrl: string;
  private chunkSize: number;
  private seal: (text: string) => string;
  private unseal: (value: string) => string;

  constructor(private opts: TeraBoxServiceOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
    const base = normalizeDomain(opts.baseUrl || DEFAULT_BASE);
    this.baseUrl = base || DEFAULT_BASE;
    this.chunkSize = Math.max(1, Math.floor(opts.chunkSizeBytes ?? DEFAULT_CHUNK_BYTES));
    this.seal = opts.seal ?? ((t) => t);
    this.unseal = opts.unseal ?? ((v) => v);
    this.load();
  }

  // ------------------------------------------------------------------
  // Persistance locale (terabox.json dans le dossier utilisateur)
  // ------------------------------------------------------------------
  private storeFile(): string {
    return path.join(this.opts.userDataDir(), TERABOX_FILE);
  }

  private unsealText(value: unknown): string {
    if (typeof value !== 'string' || !value) return '';
    try {
      return this.unseal(value) || '';
    } catch {
      return '';
    }
  }

  private load(): void {
    try {
      const file = this.storeFile();
      if (!fs.existsSync(file)) return;
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!raw || typeof raw !== 'object') return;
      const clientId = typeof raw.clientId === 'string' ? raw.clientId : '';
      const clientSecret = this.unsealText(raw.clientSecret);
      const privateSecret = this.unsealText(raw.privateSecret);
      let appFolder = DEFAULT_TERABOX_FOLDER;
      try {
        const normalized = normalizeRemotePath(typeof raw.appFolder === 'string' ? raw.appFolder : '');
        if (normalized && normalized !== '/') appFolder = normalized;
      } catch {
        appFolder = DEFAULT_TERABOX_FOLDER;
      }
      let tokens: StoredTokens | null = null;
      const t = raw.tokens;
      if (t && typeof t === 'object') {
        const accessToken = this.unsealText(t.accessToken);
        const refreshToken = this.unsealText(t.refreshToken);
        const apiDomain = normalizeDomain(String(t.apiDomain ?? ''));
        const uploadDomain = normalizeDomain(String(t.uploadDomain ?? '')) || apiDomain;
        const expiresAt = Number(t.expiresAt);
        if (accessToken && refreshToken && apiDomain && Number.isFinite(expiresAt)) {
          tokens = {
            accessToken,
            refreshToken,
            expiresAt,
            apiDomain,
            uploadDomain,
            userId: String(t.userId ?? ''),
            userName: typeof t.userName === 'string' ? t.userName : '',
            vipType: t.vipType === null || t.vipType === undefined ? null : Number.isFinite(Number(t.vipType)) ? Number(t.vipType) : null,
            quotaTotal: Number.isFinite(Number(t.quotaTotal)) && t.quotaTotal !== null ? Number(t.quotaTotal) : null,
            quotaUsed: Number.isFinite(Number(t.quotaUsed)) && t.quotaUsed !== null ? Number(t.quotaUsed) : null,
          };
        }
      }
      this.cfg = { clientId, clientSecret, privateSecret, appFolder, tokens };
    } catch {
      /* fichier absent ou illisible : configuration vierge */
    }
  }

  private save(): void {
    try {
      const dir = this.opts.userDataDir();
      fs.mkdirSync(dir, { recursive: true });
      const t = this.cfg.tokens;
      const payload = {
        clientId: this.cfg.clientId,
        clientSecret: this.cfg.clientSecret ? this.seal(this.cfg.clientSecret) : '',
        privateSecret: this.cfg.privateSecret ? this.seal(this.cfg.privateSecret) : '',
        appFolder: this.cfg.appFolder,
        tokens: t
          ? {
              accessToken: this.seal(t.accessToken),
              refreshToken: this.seal(t.refreshToken),
              expiresAt: t.expiresAt,
              apiDomain: t.apiDomain,
              uploadDomain: t.uploadDomain,
              userId: t.userId,
              userName: t.userName,
              vipType: t.vipType,
              quotaTotal: t.quotaTotal,
              quotaUsed: t.quotaUsed,
            }
          : null,
      };
      const file = this.storeFile();
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch {
      /* la configuration reste utilisable pour la session en cours */
    }
  }

  // ------------------------------------------------------------------
  // État exposé à l'interface
  // ------------------------------------------------------------------
  getState(): TeraBoxState {
    const t = this.cfg.tokens;
    return {
      configured: Boolean(this.cfg.clientId && this.cfg.clientSecret && this.cfg.privateSecret),
      connected: Boolean(t),
      clientId: this.cfg.clientId,
      appFolder: this.cfg.appFolder,
      userId: t?.userId || null,
      userName: t?.userName || null,
      vipType: t?.vipType ?? null,
      quotaTotal: t?.quotaTotal ?? null,
      quotaUsed: t?.quotaUsed ?? null,
      expiresAt: t ? new Date(t.expiresAt).toISOString() : null,
      lastError: this.lastError,
    };
  }

  saveCredentials(input: TeraBoxCredentialsInput): TeraBoxState {
    const clientId = String(input?.clientId ?? '').trim();
    const clientSecret = String(input?.clientSecret ?? '').trim();
    const privateSecret = String(input?.privateSecret ?? '').trim();
    if (!clientId || !clientSecret || !privateSecret) {
      throw new TeraBoxError('Renseignez le client_id, le client_secret et le private_secret fournis par TeraBox.');
    }
    if (clientId.length > 200 || clientSecret.length > 500 || privateSecret.length > 500 || /[\x00-\x1f\s]/.test(clientId)) {
      throw new TeraBoxError('Identifiants TeraBox invalides.');
    }
    this.cfg = { ...this.cfg, clientId, clientSecret, privateSecret, tokens: null };
    this.pendingLogin = null;
    this.lastError = null;
    this.save();
    return this.getState();
  }

  reset(): TeraBoxState {
    this.cfg = { clientId: '', clientSecret: '', privateSecret: '', appFolder: DEFAULT_TERABOX_FOLDER, tokens: null };
    this.pendingLogin = null;
    this.lastError = null;
    this.save();
    return this.getState();
  }

  disconnect(): TeraBoxState {
    this.cfg.tokens = null;
    this.pendingLogin = null;
    this.lastError = null;
    this.save();
    return this.getState();
  }

  setFolder(folder: string): TeraBoxState {
    const normalized = normalizeRemotePath(folder);
    if (!normalized || normalized === '/') {
      throw new TeraBoxError('Indiquez le dossier TeraBox réservé à l’application (par exemple /From: Other Applications/Pilotis).');
    }
    this.cfg.appFolder = normalized;
    this.lastError = null;
    this.save();
    return this.getState();
  }

  // ------------------------------------------------------------------
  // Requêtes HTTP & gestion des erreurs TeraBox
  // ------------------------------------------------------------------
  private describeErrno(json: RawJson | null, context: string): string {
    const code = Number(json?.errno ?? 0);
    const msg = safeMessage(json?.show_msg ?? json?.errmsg ?? json?.msg ?? '');
    switch (code) {
      case 2:
        return 'Paramètres manquants pour l’appel TeraBox.';
      case -7:
        return 'Nom de fichier refusé par TeraBox.';
      case -8:
        return 'Un fichier du même nom existe déjà dans TeraBox.';
      case -9:
        return 'Fichier ou dossier introuvable dans TeraBox.';
      case 100001:
        return 'Identifiants d’application TeraBox refusés (client_id ou client_secret invalide).';
      case 100002:
        return 'Code d’autorisation TeraBox invalide ou expiré.';
      case 200001:
        return 'Mode d’autorisation TeraBox non pris en charge.';
      case 300001:
        return 'Trop de tentatives de connexion TeraBox. Réessayez dans quelques minutes.';
      case 500001:
        return 'TeraBox a rencontré une erreur interne. Réessayez plus tard.';
      default:
        return `Erreur TeraBox (${context}${code ? `, code ${code}` : ''})${msg ? ` : ${msg}` : ''}.`;
    }
  }

  private async fetchJson(url: string, init: RequestInit, context: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<RawJson> {
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        ...init,
        headers: { 'User-Agent': USER_AGENT, ...(init.headers || {}) },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new TeraBoxError(`Impossible de joindre TeraBox (${context}). Vérifiez votre connexion Internet.`);
    }
    let text = '';
    try {
      text = await res.text();
    } catch {
      throw new TeraBoxError(`Réponse TeraBox interrompue (${context}).`);
    }
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!json || typeof json !== 'object') {
      if (!res.ok) throw new TeraBoxError(`TeraBox a refusé la demande (${context}, HTTP ${res.status}).`);
      throw new TeraBoxError(`Réponse TeraBox illisible (${context}).`);
    }
    return json;
  }

  private oauthPost(endpoint: string, fields: Record<string, string>, context: string): Promise<RawJson> {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    return this.fetchJson(`${this.baseUrl}${endpoint}`, { method: 'POST', body: form }, context);
  }

  private sign(timestamp: number): string {
    return md5Hex(`${this.cfg.clientId}${timestamp}${this.cfg.clientSecret}${this.cfg.privateSecret}`);
  }

  /** Ajoute le jeton aux paramètres : l'API officielle documente `access_token`, ses exemples utilisent `access_tokens`. */
  private tokenParams(token: string): URLSearchParams {
    const params = new URLSearchParams();
    params.set('access_token', token);
    params.set('access_tokens', token);
    return params;
  }

  private buildUrl(domain: string, apiPath: string, params?: URLSearchParams): string {
    const base = normalizeDomain(domain);
    if (!base) throw new TeraBoxError('Adresse du service TeraBox indisponible.');
    const qs = params && params.toString() ? `?${params.toString()}` : '';
    return `${base}${apiPath}${qs}`;
  }

  // ------------------------------------------------------------------
  // Jetons OAuth
  // ------------------------------------------------------------------
  private applyTokenData(data: any, keepRefreshToken = ''): void {
    if (!data || typeof data.access_token !== 'string' || !data.access_token) {
      throw new TeraBoxError('Réponse TeraBox invalide : jeton d’accès manquant.');
    }
    const expiresIn = Number(data.expires_in);
    const refreshToken = typeof data.refresh_token === 'string' && data.refresh_token ? data.refresh_token : keepRefreshToken;
    if (!refreshToken) throw new TeraBoxError('Réponse TeraBox invalide : jeton de renouvellement manquant.');
    const prev = this.cfg.tokens;
    this.cfg.tokens = {
      accessToken: data.access_token,
      refreshToken,
      expiresAt: Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 2 * 24 * 3600) * 1000,
      apiDomain: prev?.apiDomain || '',
      uploadDomain: prev?.uploadDomain || '',
      userId: prev?.userId || '',
      userName: prev?.userName || '',
      vipType: prev?.vipType ?? null,
      quotaTotal: prev?.quotaTotal ?? null,
      quotaUsed: prev?.quotaUsed ?? null,
    };
  }

  private async fetchTokenInfo(): Promise<void> {
    const t = this.cfg.tokens;
    if (!t) throw new TeraBoxError('Connectez d’abord votre compte TeraBox.');
    const json = await this.oauthPost('/oauth/tokeninfo', { access_token: t.accessToken }, 'informations du jeton');
    const code = Number(json.errno ?? 0);
    if (code !== 0) {
      if (code === 200002 || code === 200003) throw new TeraBoxError('Le jeton TeraBox a expiré. Reconnectez-vous.', code);
      throw new TeraBoxError(this.describeErrno(json, 'informations du jeton'), code);
    }
    const data = json.data ?? {};
    const apiDomain = normalizeDomain(String(data.api_domain ?? ''));
    const uploadDomain = normalizeDomain(String(data.upload_domain ?? '')) || apiDomain;
    if (!apiDomain) throw new TeraBoxError('TeraBox n’a pas fourni de domaine de service.');
    t.apiDomain = apiDomain;
    t.uploadDomain = uploadDomain;
    if (data.user_id !== undefined && data.user_id !== null) t.userId = String(data.user_id);
    const expiresIn = Number(data.expires_in);
    if (Number.isFinite(expiresIn) && expiresIn > 0) t.expiresAt = Date.now() + expiresIn * 1000;
  }

  private async doRefreshTokens(): Promise<void> {
    const t = this.cfg.tokens;
    if (!t) throw new TeraBoxError('Connectez d’abord votre compte TeraBox.');
    const timestamp = Math.floor(Date.now() / 1000);
    const json = await this.oauthPost(
      '/oauth/refreshtoken',
      {
        client_id: this.cfg.clientId,
        client_secret: this.cfg.clientSecret,
        refresh_token: t.refreshToken,
        timestamp: String(timestamp),
        sign: this.sign(timestamp),
      },
      'renouvellement du jeton',
    );
    const code = Number(json.errno ?? 0);
    if (code !== 0) {
      if (code === 200004 || code === 200005) {
        this.cfg.tokens = null;
        this.lastError = 'Votre connexion TeraBox a expiré (30 jours). Reconnectez-vous ci-dessous.';
        this.save();
        throw new TeraBoxError(this.lastError, code);
      }
      throw new TeraBoxError(this.describeErrno(json, 'renouvellement du jeton'), code);
    }
    this.applyTokenData(json.data ?? {}, t.refreshToken);
    // Les domaines et l'expiration exacte sont rafraîchis via tokeninfo (facultatif si déjà connus).
    try {
      await this.fetchTokenInfo();
    } catch (e) {
      if (!this.cfg.tokens?.apiDomain) throw e;
    }
    this.save();
  }

  private async refreshTokens(): Promise<void> {
    if (!this.refreshPromise) {
      this.refreshPromise = this.doRefreshTokens().finally(() => {
        this.refreshPromise = null;
      });
    }
    return this.refreshPromise;
  }

  private async ensureAccessToken(): Promise<StoredTokens> {
    const t = this.cfg.tokens;
    if (!t) throw new TeraBoxError('Connectez d’abord votre compte TeraBox.');
    if (!t.apiDomain) {
      await this.fetchTokenInfo();
      this.save();
    }
    if (Date.now() >= t.expiresAt - REFRESH_MARGIN_MS) await this.refreshTokens();
    const current = this.cfg.tokens;
    if (!current || !current.apiDomain) {
      throw new TeraBoxError(this.lastError || 'Votre session TeraBox a expiré. Reconnectez-vous.');
    }
    return current;
  }

  /** Appel JSON sur api_domain avec jeton, nouvel essai unique après renouvellement si le jeton est refusé. */
  private async apiJson(
    apiPath: string,
    params: URLSearchParams,
    opts: { method?: 'GET' | 'POST'; form?: URLSearchParams | FormData; context: string; timeoutMs?: number },
  ): Promise<RawJson> {
    let t = await this.ensureAccessToken();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const query = new URLSearchParams(params);
      for (const [k, v] of this.tokenParams(t.accessToken)) query.set(k, v);
      const url = this.buildUrl(t.apiDomain, apiPath, query);
      const init: RequestInit = { method: opts.method ?? 'GET' };
      if (opts.form) init.body = opts.form;
      const json = await this.fetchJson(url, init, opts.context, opts.timeoutMs);
      const code = Number(json.errno ?? 0);
      if ((code === 200002 || code === 200003) && attempt === 0) {
        await this.refreshTokens();
        const refreshed = this.cfg.tokens;
        if (!refreshed) throw new TeraBoxError(this.lastError || 'Le jeton TeraBox a expiré. Reconnectez-vous.');
        t = refreshed;
        continue;
      }
      if (code !== 0) throw new TeraBoxError(this.describeErrno(json, opts.context), code);
      return json;
    }
    throw new TeraBoxError('Le jeton TeraBox a été refusé. Reconnectez-vous.');
  }

  private mapEntry(item: any): TeraBoxEntry | null {
    if (!item || typeof item !== 'object') return null;
    const fsId = String(item.fs_id ?? '');
    const rawPath = typeof item.path === 'string' && item.path ? item.path : '';
    let p = '';
    try {
      p = normalizeRemotePath(rawPath);
    } catch {
      p = '';
    }
    const name = sanitizeLooseName(String(item.server_filename ?? (p ? p.split('/').pop() : '') ?? ''));
    if (!name) return null;
    return {
      fsId,
      name,
      path: p || name,
      isDir: Number(item.isdir) === 1,
      size: Number.isFinite(Number(item.size)) ? Math.max(0, Number(item.size)) : 0,
      modifiedAt: toIsoFromSeconds(item.server_mtime ?? item.local_mtime),
      category: Number.isFinite(Number(item.category)) ? Number(item.category) : 0,
    };
  }

  private assertUnderRoot(remotePath: string): string {
    const root = normalizeRemotePath(this.cfg.appFolder);
    const target = normalizeRemotePath(remotePath);
    if (!target) throw new TeraBoxError('Chemin TeraBox invalide.');
    if (target !== root && !target.startsWith(`${root}/`)) {
      throw new TeraBoxError('Chemin hors du dossier TeraBox de l’application.');
    }
    return target;
  }

  // ------------------------------------------------------------------
  // Connexion par code QR (device code)
  // ------------------------------------------------------------------
  async startLogin(): Promise<TeraBoxLoginStart> {
    if (!this.getState().configured) {
      throw new TeraBoxError('Enregistrez d’abord les identifiants fournis par TeraBox.');
    }
    const url = `${this.baseUrl}/oauth/devicecode?client_id=${encodeURIComponent(this.cfg.clientId)}`;
    const json = await this.fetchJson(url, { method: 'GET' }, 'génération du code QR');
    const code = Number(json.errno ?? 0);
    if (code !== 0) throw new TeraBoxError(this.describeErrno(json, 'génération du code QR'), code);
    const data = json.data ?? {};
    const deviceCode = typeof data.device_code === 'string' ? data.device_code : '';
    const qr = typeof data.qrcode_url === 'string' ? data.qrcode_url : '';
    if (!deviceCode || !/^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(qr) || qr.length > 1_500_000) {
      throw new TeraBoxError('TeraBox n’a pas fourni de code QR valide.');
    }
    const expiresIn = Math.min(900, Math.max(30, Number(data.expires_in) || 300));
    const interval = Math.min(30, Math.max(1, Number(data.interval) || 2));
    this.pendingLogin = { deviceCode, expiresAt: Date.now() + expiresIn * 1000, intervalMs: interval * 1000 };
    this.lastError = null;
    return { qrDataUrl: qr, expiresIn, interval };
  }

  async pollLogin(): Promise<TeraBoxLoginPoll> {
    const pending = this.pendingLogin;
    if (!pending) throw new TeraBoxError('Aucune connexion TeraBox en cours.');
    if (Date.now() > pending.expiresAt) {
      this.pendingLogin = null;
      throw new TeraBoxError('Le code QR a expiré. Relancez la connexion TeraBox.');
    }
    const timestamp = Math.floor(Date.now() / 1000);
    const json = await this.oauthPost(
      '/oauth/gettoken',
      {
        client_id: this.cfg.clientId,
        client_secret: this.cfg.clientSecret,
        grant_type: 'device_code',
        code: pending.deviceCode,
        timestamp: String(timestamp),
        sign: this.sign(timestamp),
      },
      'connexion du compte',
    );
    const code = Number(json.errno ?? 0);
    if (code === 400001) return { done: false, state: this.getState() };
    if (code !== 0) {
      this.pendingLogin = null;
      throw new TeraBoxError(this.describeErrno(json, 'connexion du compte'), code);
    }
    this.applyTokenData(json.data ?? {});
    try {
      await this.fetchTokenInfo();
    } catch (e) {
      this.cfg.tokens = null;
      this.pendingLogin = null;
      this.save();
      throw e;
    }
    await this.loadAccountDetails();
    this.pendingLogin = null;
    if (this.cfg.tokens) {
      this.lastError = null;
      this.save();
    }
    return { done: true, state: this.getState() };
  }

  // ------------------------------------------------------------------
  // Informations du compte (nom, formule, espace utilisé)
  // ------------------------------------------------------------------
  /**
   * Complète l'état avec le nom du compte et le quota (facultatif : une erreur est
   * ignorée sans invalider la connexion). Les jetons sont toujours relus depuis
   * `this.cfg.tokens` après chaque appel, car un renouvellement peut les remplacer.
   */
  private async loadAccountDetails(): Promise<void> {
    try {
      const info = await this.apiJson('/openapi/uinfo', new URLSearchParams(), { context: 'informations du compte' });
      const cur = this.cfg.tokens;
      if (cur) {
        if (typeof info.uname === 'string') cur.userName = safeMessage(info.uname);
        if (info.uk !== undefined && info.uk !== null && !cur.userId) cur.userId = String(info.uk);
        if (info.vip_type !== undefined && info.vip_type !== null) cur.vipType = Number(info.vip_type);
      }
    } catch {
      /* informations facultatives */
    }
    try {
      const quota = await this.apiJson('/openapi/api/quota', new URLSearchParams(), { context: 'espace de stockage' });
      const cur = this.cfg.tokens;
      if (cur) {
        if (quota.total !== undefined && quota.total !== null) cur.quotaTotal = Math.max(0, Number(quota.total) || 0);
        if (quota.used !== undefined && quota.used !== null) cur.quotaUsed = Math.max(0, Number(quota.used) || 0);
      }
    } catch {
      /* quota facultatif */
    }
  }

  /** Rafraîchit les informations du compte et le quota. Les erreurs réseau sont consignées sans déconnecter. */
  async refresh(): Promise<TeraBoxState> {
    if (!this.cfg.tokens) return this.getState();
    try {
      await this.ensureAccessToken();
      await this.loadAccountDetails();
      if (this.cfg.tokens) {
        this.lastError = null;
        this.save();
      }
    } catch (e: any) {
      this.lastError = e?.message ? String(e.message) : String(e);
    }
    return this.getState();
  }

  // ------------------------------------------------------------------
  // Fichiers : liste
  // ------------------------------------------------------------------
  async list(dir?: string): Promise<TeraBoxListing> {
    const root = normalizeRemotePath(this.cfg.appFolder);
    const target = dir ? this.assertUnderRoot(dir) : root;
    const entries: TeraBoxEntry[] = [];
    let page = 1;
    for (; page <= LIST_MAX_PAGES; page += 1) {
      const params = new URLSearchParams();
      params.set('dir', target === '/' ? '/' : `${target}/`);
      params.set('page', String(page));
      params.set('num', String(LIST_PAGE_SIZE));
      params.set('order', 'name');
      params.set('desc', '0');
      const json = await this.apiJson('/openapi/api/list', params, { context: 'liste des fichiers' });
      const rows = Array.isArray(json.list) ? json.list : Array.isArray(json.info) ? json.info : [];
      for (const row of rows) {
        const entry = this.mapEntry(row);
        if (entry) entries.push(entry);
      }
      if (Number(json.has_more) !== 1 || rows.length === 0) break;
    }
    entries.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name, 'fr', { sensitivity: 'base', numeric: true });
    });
    this.lastError = null;
    return { dir: target, entries };
  }

  // ------------------------------------------------------------------
  // Fichiers : envoi (precreate → superfile2 → create)
  // ------------------------------------------------------------------
  private readChunk(fd: number, offset: number, length: number): Buffer {
    const buf = Buffer.alloc(length);
    let done = 0;
    while (done < length) {
      const n = fs.readSync(fd, buf, done, length - done, offset + done);
      if (n <= 0) break;
      done += n;
    }
    return done === length ? buf : buf.subarray(0, done);
  }

  async uploadFile(localPath: string, dir?: string): Promise<TeraBoxEntry> {
    if (!localPath || !fs.existsSync(localPath)) throw new TeraBoxError('Fichier à envoyer introuvable.');
    const stat = fs.statSync(localPath);
    if (!stat.isFile()) throw new TeraBoxError('Seuls les fichiers peuvent être envoyés vers TeraBox.');
    if (stat.size > MAX_UPLOAD_BYTES) throw new TeraBoxError('Fichier trop volumineux : 4 Go maximum.');
    const root = normalizeRemotePath(this.cfg.appFolder);
    const targetDir = dir ? this.assertUnderRoot(dir) : root;
    const name = sanitizeRemoteName(path.basename(localPath));
    const remotePath = normalizeRemotePath(`${targetDir}/${name}`);
    if (!remotePath.startsWith(`${root}/`)) throw new TeraBoxError('Chemin hors du dossier TeraBox de l’application.');

    const size = stat.size;
    // Découpage régulier : au-delà d'un fragment, TeraBox impose des fragments de
    // plus de 4 Mo. partSize = ceil(size / N) avec N = ceil(size / 8 Mio) garantit
    // que chaque fragment (le dernier compris) reste au-dessus de 4 Mo.
    const chunkCount = size === 0 ? 1 : Math.ceil(size / this.chunkSize);
    const partSize = size === 0 ? 0 : Math.ceil(size / chunkCount);
    const expected: string[] = [];
    const fd = fs.openSync(localPath, 'r');
    try {
      if (size === 0) {
        expected.push(md5Hex(Buffer.alloc(0)));
      } else {
        for (let i = 0; i < chunkCount; i += 1) {
          const offset = i * partSize;
          const length = Math.min(partSize, size - offset);
          expected.push(md5Hex(this.readChunk(fd, offset, length)));
        }
      }
    } finally {
      fs.closeSync(fd);
    }
    // 1. Pré-envoi : déclare la taille (via les fragments MD5) et obtient l'identifiant d'envoi.
    const preForm = new URLSearchParams();
    preForm.set('autoinit', '1');
    preForm.set('block_list', JSON.stringify(expected));
    preForm.set('path', remotePath);
    const pre = await this.apiJson('/openapi/api/precreate', new URLSearchParams(), { method: 'POST', form: preForm, context: 'préparation de l’envoi' });

    if (Number(pre.return_type) === 2) {
      // Fichier identique déjà présent dans TeraBox : rien à envoyer.
      const info = pre.info && typeof pre.info === 'object' ? pre.info : null;
      const existing = info ? this.mapEntry({ ...info, path: info.path || remotePath, server_filename: info.server_filename || name }) : null;
      if (existing) return existing;
      const listing = await this.list(targetDir);
      const found = listing.entries.find((e) => e.path === remotePath);
      return found ?? { fsId: '', name, path: remotePath, isDir: false, size, modifiedAt: null, category: 0 };
    }

    const uploadId = String(pre.uploadid ?? '');
    if (!uploadId) throw new TeraBoxError('TeraBox n’a pas renvoyé d’identifiant d’envoi.');
    const needed = Array.isArray(pre.block_list) && pre.block_list.length > 0 ? pre.block_list.map((n: any) => Number(n)) : expected.map((_, i) => i);

    // 2. Envoi des fragments sur upload_domain.
    const tokens = this.cfg.tokens;
    if (!tokens) throw new TeraBoxError('Connectez d’abord votre compte TeraBox.');
    const uploadBase = normalizeDomain(tokens.uploadDomain) || normalizeDomain(tokens.apiDomain);
    if (!uploadBase) throw new TeraBoxError('Adresse d’envoi TeraBox indisponible.');
    const fd2 = fs.openSync(localPath, 'r');
    try {
      for (const partIndex of needed) {
        if (!Number.isInteger(partIndex) || partIndex < 0 || partIndex >= chunkCount) {
          throw new TeraBoxError('Réponse TeraBox invalide (fragments à envoyer).');
        }
        const offset = partIndex * partSize;
        const length = Math.min(partSize, size - offset);
        const chunk = size === 0 ? Buffer.alloc(0) : this.readChunk(fd2, offset, length);
        if (md5Hex(chunk) !== expected[partIndex]) throw new TeraBoxError('Lecture du fichier local incohérente. Réessayez.');
        const params = new URLSearchParams();
        params.set('method', 'upload');
        params.set('app_id', '250528');
        params.set('path', remotePath);
        params.set('uploadid', uploadId);
        params.set('partseq', String(partIndex));
        for (const [k, v] of this.tokenParams(tokens.accessToken)) params.set(k, v);
        const url = this.buildUrl(uploadBase, '/rest/2.0/pcs/superfile2', params);
        const form = new FormData();
        const arrayBuffer = chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) as ArrayBuffer;
        form.append('file', new Blob([arrayBuffer], { type: 'application/octet-stream' }), name);
        const part = await this.fetchJson(url, { method: 'POST', body: form }, 'envoi d’un fragment', UPLOAD_TIMEOUT_MS);
        if (part.errno !== undefined && Number(part.errno) !== 0) {
          throw new TeraBoxError(this.describeErrno(part, 'envoi d’un fragment'), Number(part.errno));
        }
        if (typeof part.md5 === 'string' && part.md5 && part.md5.toLowerCase() !== expected[partIndex]) {
          throw new TeraBoxError('Fragment refusé par TeraBox (empreinte différente). Réessayez.');
        }
      }
    } finally {
      fs.closeSync(fd2);
    }

    // 3. Création du fichier assemblé (rtype 1 : renommage en cas de conflit).
    const createForm = new URLSearchParams();
    createForm.set('path', remotePath);
    createForm.set('size', String(size));
    createForm.set('uploadid', uploadId);
    createForm.set('block_list', JSON.stringify(expected));
    createForm.set('rtype', '1');
    const created = await this.apiJson('/openapi/api/create', new URLSearchParams(), { method: 'POST', form: createForm, context: 'création du fichier', timeoutMs: UPLOAD_TIMEOUT_MS });
    const entry = this.mapEntry({ ...created, path: created.path || remotePath, server_filename: created.server_filename || name });
    this.lastError = null;
    return (
      entry ?? {
        fsId: String(created.fs_id ?? ''),
        name,
        path: remotePath,
        isDir: false,
        size,
        modifiedAt: toIsoFromSeconds(created.mtime ?? created.ctime),
        category: Number(created.category) || 0,
      }
    );
  }

  // ------------------------------------------------------------------
  // Fichiers : téléchargement
  // ------------------------------------------------------------------
  async downloadFile(entry: { fsId: string; path: string }, destPath: string): Promise<void> {
    if (!entry || typeof entry.fsId !== 'string' || !/^\d{1,30}$/.test(entry.fsId)) {
      throw new TeraBoxError('Fichier TeraBox invalide.');
    }
    if (!destPath || typeof destPath !== 'string') throw new TeraBoxError('Destination invalide.');
    const params = new URLSearchParams();
    params.set('fidlist', `[${entry.fsId}]`);
    params.set('type', 'dlink');
    const json = await this.apiJson('/openapi/api/download', params, { context: 'préparation du téléchargement' });
    const list: any[] = Array.isArray(json.dlink) ? json.dlink : [];
    const item = list.find((d) => String(d?.fs_id ?? '') === entry.fsId) ?? list[0];
    const rawLink = typeof item?.dlink === 'string' ? item.dlink : '';
    if (!rawLink) throw new TeraBoxError('TeraBox n’a pas fourni de lien de téléchargement.');
    let link: URL;
    try {
      link = new URL(rawLink);
    } catch {
      throw new TeraBoxError('Lien de téléchargement TeraBox invalide.');
    }
    if (link.protocol !== 'http:' && link.protocol !== 'https:') throw new TeraBoxError('Lien de téléchargement TeraBox invalide.');
    const t = this.cfg.tokens;
    if (!t) throw new TeraBoxError('Connectez d’abord votre compte TeraBox.');
    // Le lien TeraBox exige le jeton d'accès en paramètre (les deux noms sont envoyés par prudence).
    link.searchParams.set('access_token', t.accessToken);
    link.searchParams.set('access_tokens', t.accessToken);

    let res: Response;
    try {
      res = await this.fetchImpl(link.toString(), {
        method: 'GET',
        redirect: 'follow',
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(10 * 60_000),
      });
    } catch {
      throw new TeraBoxError('Téléchargement TeraBox interrompu. Vérifiez votre connexion Internet.');
    }
    const part = `${destPath}.part`;
    try {
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      if (!res.ok) {
        let reason = `TeraBox a refusé le téléchargement (HTTP ${res.status}).`;
        try {
          const parsed = JSON.parse(await res.text());
          if (parsed && typeof parsed === 'object' && parsed.errno !== undefined && Number(parsed.errno) !== 0) {
            reason = this.describeErrno(parsed, 'téléchargement');
          }
        } catch {
          /* message générique */
        }
        throw new TeraBoxError(reason);
      }
      const contentType = String(res.headers.get('content-type') ?? '').toLowerCase();
      if (contentType.includes('application/json')) {
        // Un fichier .json téléchargé arrive avec ce type : ce n'est une erreur que si
        // le corps contient un code d'erreur TeraBox non nul.
        const text = await res.text();
        let parsed: any = null;
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = null;
        }
        if (parsed && typeof parsed === 'object' && parsed.errno !== undefined && Number(parsed.errno) !== 0) {
          throw new TeraBoxError(this.describeErrno(parsed, 'téléchargement'), Number(parsed.errno));
        }
        fs.writeFileSync(part, text, 'utf8');
      } else {
        if (!res.body) throw new TeraBoxError('Réponse TeraBox vide.');
        await pipeline(Readable.fromWeb(res.body as any), fs.createWriteStream(part));
      }
      fs.renameSync(part, destPath);
    } catch (e) {
      try {
        fs.rmSync(part, { force: true });
      } catch {
        /* ignore */
      }
      if (e instanceof TeraBoxError) throw e;
      throw new TeraBoxError('Impossible d’enregistrer le fichier téléchargé. Vérifiez l’espace disque et les droits d’écriture.');
    }
  }

  // ------------------------------------------------------------------
  // Fichiers : suppression dans le dossier de l'application
  // ------------------------------------------------------------------
  async deleteEntry(remotePath: string): Promise<TeraBoxState> {
    const target = this.assertUnderRoot(remotePath);
    if (target === normalizeRemotePath(this.cfg.appFolder)) {
      throw new TeraBoxError('Le dossier de l’application ne peut pas être supprimé depuis Pilotis.');
    }
    const form = new URLSearchParams();
    form.set('opera', 'delete');
    form.set('async', '0');
    form.set('filelist', JSON.stringify([target]));
    const json = await this.apiJson('/openapi/api/filemanager', new URLSearchParams(), { method: 'POST', form, context: 'suppression' });
    const infos: any[] = Array.isArray(json.info) ? json.info : [];
    const failed = infos.find((row) => row && Number(row.errno ?? 0) !== 0);
    if (failed) {
      const code = Number(failed.errno);
      throw new TeraBoxError(this.describeErrno({ errno: code, show_msg: failed.show_msg }, 'suppression'), code);
    }
    this.lastError = null;
    return this.getState();
  }
}

/** Nom affichable : nettoyage léger sans lever d'erreur (les entrées distantes sont affichées telles quelles). */
function sanitizeLooseName(name: string): string {
  return String(name ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 300);
}
