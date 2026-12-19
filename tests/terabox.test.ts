import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { dialog } from 'electron';
import { TeraBoxService, TeraBoxError, DEFAULT_TERABOX_FOLDER } from '../electron/terabox';
import { createRoutes } from '../electron/api';

vi.mock('electron', () => ({
  BrowserWindow: class {},
  clipboard: { writeText: vi.fn() },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  shell: { openExternal: vi.fn(async () => {}), openPath: vi.fn(async () => ''), showItemInFolder: vi.fn() },
}));

// ---------------------------------------------------------------------------
// Serveur TeraBox simulé (mêmes routes et formats que l'API Open Platform)
// ---------------------------------------------------------------------------
const CLIENT_ID = 'cid-test';
const CLIENT_SECRET = 'csecret-test';
const PRIVATE_SECRET = 'psecret-test';
const ROOT = '/From: Other Applications/Pilotis';
const QR_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function md5(data: string | Buffer): string {
  return crypto.createHash('md5').update(data).digest('hex');
}

interface MockFile {
  fsId: string;
  path: string;
  name: string;
  size: number;
  content: Buffer;
  md5: string;
  mtime: number;
  category: number;
}

const mock = {
  base: '',
  clientId: CLIENT_ID,
  clientSecret: CLIENT_SECRET,
  privateSecret: PRIVATE_SECRET,
  deviceCode: 'dev-code-1',
  authorized: false,
  qrDataUrl: QR_DATA_URL,
  tokenSeq: 1,
  currentAccess: 'acc-1',
  currentRefresh: 'ref-1',
  tokenExpiresIn: 172800,
  expiredTokens: new Set<string>(),
  refreshCalls: 0,
  pollCalls: 0,
  files: new Map<string, MockFile>(),
  uploads: new Map<string, { path: string; blockList: string[]; parts: Map<number, { md5: string; data: Buffer }>; partSizes: number[] }>(),
  forceErrno: new Map<string, number>(),
  badRequests: 0,
  fsSeq: 0,
  uploadSeq: 0,
  lastDelete: [] as string[],
  requestLog: [] as string[],
};

function resetMock(): void {
  mock.authorized = false;
  mock.qrDataUrl = QR_DATA_URL;
  mock.tokenSeq = 1;
  mock.currentAccess = 'acc-1';
  mock.currentRefresh = 'ref-1';
  mock.tokenExpiresIn = 172800;
  mock.expiredTokens.clear();
  mock.refreshCalls = 0;
  mock.pollCalls = 0;
  mock.files.clear();
  mock.uploads.clear();
  mock.forceErrno.clear();
  mock.badRequests = 0;
  mock.fsSeq = 0;
  mock.uploadSeq = 0;
  mock.lastDelete = [];
  mock.requestLog = [];
}

function normalizePath(raw: string): string {
  const parts = String(raw || '').replace(/\\/g, '/').split('/').filter((s) => s && s !== '.');
  return `/${parts.join('/')}`;
}

function tokenFrom(url: URL): string {
  return url.searchParams.get('access_token') || url.searchParams.get('access_tokens') || '';
}

function authError(url: URL, token: string): number {
  if (mock.expiredTokens.has(token)) return 200003;
  if (token !== mock.currentAccess) return 200002;
  void url;
  return 0;
}

function fileRow(f: MockFile) {
  return {
    fs_id: Number(f.fsId),
    path: f.path,
    server_filename: f.name,
    size: f.size,
    isdir: 0,
    category: f.category,
    server_mtime: f.mtime,
    local_mtime: f.mtime,
    md5: f.md5,
  };
}

function listRows(dirRaw: string): any[] {
  let dir = normalizePath(dirRaw);
  if (!dir.endsWith('/')) dir += '/';
  const dirs = new Map<string, any>();
  const rows: any[] = [];
  for (const f of mock.files.values()) {
    if (!f.path.startsWith(dir)) continue;
    const rest = f.path.slice(dir.length);
    if (!rest) continue;
    const slash = rest.indexOf('/');
    if (slash >= 0) {
      const folderName = rest.slice(0, slash);
      const folderPath = `${dir}${folderName}`;
      if (!dirs.has(folderPath)) {
        dirs.set(folderPath, { fs_id: `dir-${folderName}`, path: folderPath, server_filename: folderName, size: 0, isdir: 1, category: 6, server_mtime: 1700000000 });
      }
    } else {
      rows.push(fileRow(f));
    }
  }
  return [...dirs.values(), ...rows];
}

function readBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

function parseMultipart(buf: Buffer, contentType: string): Record<string, Buffer> {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  const out: Record<string, Buffer> = {};
  if (!m) return out;
  const boundary = `--${(m[1] || m[2]).trim()}`;
  const raw = buf.toString('latin1');
  for (const part of raw.split(boundary)) {
    if (!part.includes('Content-Disposition')) continue;
    const idx = part.indexOf('\r\n\r\n');
    if (idx < 0) continue;
    const headers = part.slice(0, idx);
    let body = part.slice(idx + 4);
    if (body.endsWith('\r\n')) body = body.slice(0, -2);
    const name = /name="([^"]+)"/.exec(headers);
    if (name) out[name[1]] = Buffer.from(body, 'latin1');
  }
  return out;
}

function json(res: http.ServerResponse, data: unknown, status = 200): void {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(body);
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = new URL(req.url || '/', mock.base || 'http://127.0.0.1');
  const pathname = url.pathname;
  mock.requestLog.push(`${req.method} ${pathname}`);
  const raw = await readBody(req);
  const ct = String(req.headers['content-type'] || '');
  const form = ct.includes('application/x-www-form-urlencoded') ? new URLSearchParams(raw.toString('utf8')) : null;
  const nowSec = Math.floor(Date.now() / 1000);

  // ---- OAuth ----
  if (pathname === '/oauth/devicecode') {
    if (url.searchParams.get('client_id') !== mock.clientId) {
      mock.badRequests += 1;
      return json(res, { errno: 100001, show_msg: 'invalid client' });
    }
    return json(res, { errno: 0, data: { device_code: mock.deviceCode, qrcode_url: mock.qrDataUrl, expires_in: 300, interval: 1 } });
  }
  if (pathname === '/oauth/gettoken') {
    mock.pollCalls += 1;
    const fields = parseMultipart(raw, ct);
    const get = (k: string) => (fields[k] ? fields[k].toString('utf8') : '');
    const timestamp = Number(get('timestamp'));
    const expectedSign = md5(`${get('client_id')}${get('timestamp')}${get('client_secret')}${mock.privateSecret}`);
    if (
      get('client_id') !== mock.clientId ||
      get('client_secret') !== mock.clientSecret ||
      get('sign') !== expectedSign ||
      Math.abs(nowSec - timestamp) > 120
    ) {
      mock.badRequests += 1;
      return json(res, { errno: 100001, show_msg: 'invalid client' });
    }
    if (get('grant_type') !== 'device_code' || get('code') !== mock.deviceCode) return json(res, { errno: 100002 });
    if (!mock.authorized) return json(res, { errno: 400001, show_msg: 'waiting for authorization' });
    return json(res, {
      errno: 0,
      data: { access_token: mock.currentAccess, refresh_token: mock.currentRefresh, expires_in: mock.tokenExpiresIn },
    });
  }
  if (pathname === '/oauth/tokeninfo') {
    const fields = parseMultipart(raw, ct);
    const token = fields['access_token'] ? fields['access_token'].toString('utf8') : '';
    if (mock.expiredTokens.has(token)) return json(res, { errno: 200003 });
    if (token !== mock.currentAccess) return json(res, { errno: 200002 });
    return json(res, {
      errno: 0,
      data: {
        client_id: mock.clientId,
        api_domain: mock.base,
        upload_domain: mock.base,
        expires_in: mock.tokenExpiresIn,
        create_time: nowSec,
        user_id: 127813130,
      },
    });
  }
  if (pathname === '/oauth/refreshtoken') {
    const fields = parseMultipart(raw, ct);
    const get = (k: string) => (fields[k] ? fields[k].toString('utf8') : '');
    const expectedSign = md5(`${get('client_id')}${get('timestamp')}${get('client_secret')}${mock.privateSecret}`);
    if (get('client_id') !== mock.clientId || get('client_secret') !== mock.clientSecret || get('sign') !== expectedSign) {
      mock.badRequests += 1;
      return json(res, { errno: 100001 });
    }
    if (get('refresh_token') !== mock.currentRefresh) return json(res, { errno: 200004 });
    mock.tokenSeq += 1;
    mock.currentAccess = `acc-${mock.tokenSeq}`;
    mock.currentRefresh = `ref-${mock.tokenSeq}`;
    mock.refreshCalls += 1;
    return json(res, { errno: 0, data: { access_token: mock.currentAccess, refresh_token: mock.currentRefresh, expires_in: mock.tokenExpiresIn } });
  }

  // ---- Téléchargement direct (lien dlink) ----
  if (pathname.startsWith('/dl/')) {
    const fsId = pathname.slice(4);
    const token = tokenFrom(url);
    const f = [...mock.files.values()].find((x) => x.fsId === fsId);
    if (token !== mock.currentAccess) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ errno: 200002 }));
      return;
    }
    if (!f) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ errno: -9 }));
      return;
    }
    const contentType = f.name.toLowerCase().endsWith('.json') ? 'application/json' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': String(f.content.length) });
    res.end(f.content);
    return;
  }

  // ---- API de base (jeton requis) ----
  const token = tokenFrom(url);
  if (!token) return json(res, { errno: 200002 });
  const authErr = authError(url, token);
  if (authErr) return json(res, { errno: authErr });

  const forced = mock.forceErrno.get(pathname);
  if (forced !== undefined) {
    mock.forceErrno.delete(pathname);
    return json(res, { errno: forced, show_msg: 'simulated error' });
  }

  if (pathname === '/openapi/uinfo') {
    return json(res, { errno: 0, uname: 'Compte TeraBox QA', uk: 4401178462138, vip_type: 1 });
  }
  if (pathname === '/openapi/api/quota') {
    return json(res, { errno: 0, total: 1_000_000_000, used: 250_000_000 });
  }
  if (pathname === '/openapi/api/list') {
    const dir = url.searchParams.get('dir') || '';
    const normalized = normalizePath(dir);
    if (normalized !== ROOT && !normalized.startsWith(`${ROOT}/`)) return json(res, { errno: -9 });
    return json(res, { errno: 0, has_more: 0, list: listRows(dir) });
  }
  if (pathname === '/openapi/api/precreate') {
    if (!form) return json(res, { errno: 2 });
    const target = normalizePath(form.get('path') || '');
    if (!form.get('autoinit') || !form.get('block_list') || !target.startsWith(`${ROOT}/`)) return json(res, { errno: 2 });
    let blockList: string[];
    try {
      blockList = JSON.parse(form.get('block_list') || '[]');
    } catch {
      return json(res, { errno: 2 });
    }
    if (!Array.isArray(blockList) || blockList.length === 0 || blockList.some((h) => !/^[0-9a-f]{32}$/.test(String(h)))) return json(res, { errno: 2 });
    mock.uploadSeq += 1;
    const uploadId = `up-${mock.uploadSeq}`;
    mock.uploads.set(uploadId, { path: target, blockList: blockList.map(String), parts: new Map(), partSizes: [] });
    return json(res, { errno: 0, path: target, uploadid: uploadId, return_type: 1, block_list: blockList.map((_, i) => i) });
  }
  if (pathname === '/rest/2.0/pcs/superfile2') {
    if (url.searchParams.get('method') !== 'upload' || url.searchParams.get('app_id') !== '250528') return json(res, { errno: 2 });
    const uploadId = url.searchParams.get('uploadid') || '';
    const partseq = Number(url.searchParams.get('partseq'));
    const target = normalizePath(url.searchParams.get('path') || '');
    const up = mock.uploads.get(uploadId);
    if (!up || up.path !== target) return json(res, { errno: -9 });
    const parts = parseMultipart(raw, ct);
    const data = parts['file'] ?? Buffer.alloc(0);
    const hash = md5(data);
    up.parts.set(partseq, { md5: hash, data });
    up.partSizes[partseq] = data.length;
    return json(res, { errno: 0, md5: hash, uploadid: uploadId, partseq });
  }
  if (pathname === '/openapi/api/create') {
    if (!form) return json(res, { errno: 2 });
    const target = normalizePath(form.get('path') || '');
    const uploadId = form.get('uploadid') || '';
    const up = mock.uploads.get(uploadId);
    if (!up || up.path !== target) return json(res, { errno: -9 });
    let blockList: string[];
    try {
      blockList = JSON.parse(form.get('block_list') || '[]');
    } catch {
      return json(res, { errno: 2 });
    }
    if (JSON.stringify(blockList) !== JSON.stringify(up.blockList)) return json(res, { errno: 2, show_msg: 'block_list mismatch' });
    const chunks: Buffer[] = [];
    for (let i = 0; i < blockList.length; i += 1) {
      const part = up.parts.get(i);
      if (!part || part.md5 !== blockList[i]) return json(res, { errno: 2, show_msg: 'missing part' });
      chunks.push(part.data);
    }
    const content = Buffer.concat(chunks);
    if (String(content.length) !== String(form.get('size'))) return json(res, { errno: 2, show_msg: 'size mismatch' });
    let finalPath = target;
    if (mock.files.has(finalPath)) {
      const ext = path.extname(target);
      const base = target.slice(0, target.length - ext.length);
      finalPath = `${base} (1)${ext}`;
    }
    mock.fsSeq += 1;
    const name = finalPath.split('/').pop() || 'fichier';
    const file: MockFile = { fsId: String(900000000000 + mock.fsSeq), path: finalPath, name, size: content.length, content, md5: md5(content), mtime: nowSec, category: 4 };
    mock.files.set(finalPath, file);
    return json(res, { errno: 0, ...fileRow(file), ctime: nowSec, mtime: nowSec, from_type: 1 });
  }
  if (pathname === '/openapi/api/download') {
    const fidlist = url.searchParams.get('fidlist') || '';
    if (url.searchParams.get('type') !== 'dlink') return json(res, { errno: 2 });
    let ids: string[] = [];
    try {
      ids = JSON.parse(fidlist).map(String);
    } catch {
      return json(res, { errno: 2 });
    }
    const dlink = ids
      .map((id) => [...mock.files.values()].find((f) => f.fsId === id))
      .filter((f): f is MockFile => Boolean(f))
      .map((f) => ({ fs_id: f.fsId, dlink: `${mock.base}/dl/${f.fsId}?fid=${f.fsId}&expires=1h` }));
    return json(res, { errno: 0, dlink });
  }
  if (pathname === '/openapi/api/filemanager') {
    if (!form) return json(res, { errno: 2 });
    const opera = form.get('opera');
    const listRaw = form.get('filelist') || '[]';
    let list: string[] = [];
    try {
      list = JSON.parse(listRaw);
    } catch {
      return json(res, { errno: 2 });
    }
    if (opera === 'delete') {
      const info = list.map((p) => {
        const target = normalizePath(p);
        if (target === ROOT || !target.startsWith(`${ROOT}/`)) return { errno: -9, path: p };
        if (!mock.files.has(target)) return { errno: -9, path: p };
        mock.files.delete(target);
        mock.lastDelete.push(target);
        return { errno: 0, path: p };
      });
      return json(res, { errno: 0, info });
    }
    return json(res, { errno: -7 });
  }
  return json(res, { errno: 404, show_msg: 'unknown route' }, 404);
}

let server: http.Server;
let dir: string;

function makeService(opts: { chunkSizeBytes?: number; baseUrl?: string } = {}): TeraBoxService {
  return new TeraBoxService({
    userDataDir: () => dir,
    baseUrl: opts.baseUrl ?? mock.base,
    fetchImpl: fetch,
    chunkSizeBytes: opts.chunkSizeBytes ?? 1024,
    seal: (text) => `enc:${Buffer.from(text, 'utf8').toString('base64')}`,
    unseal: (value) => (value.startsWith('enc:') ? Buffer.from(value.slice(4), 'base64').toString('utf8') : ''),
  });
}

async function connect(service: TeraBoxService): Promise<void> {
  service.saveCredentials({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, privateSecret: PRIVATE_SECRET });
  mock.authorized = true;
  await service.startLogin();
  const res = await service.pollLogin();
  expect(res.done).toBe(true);
}

function seedFile(relPath: string, content: string): MockFile {
  const full = `${ROOT}/${relPath}`;
  mock.fsSeq += 1;
  const f: MockFile = {
    fsId: String(800000000000 + mock.fsSeq),
    path: full,
    name: relPath.split('/').pop() || 'fichier',
    size: Buffer.byteLength(content),
    content: Buffer.from(content, 'utf8'),
    md5: md5(content),
    mtime: 1700000000,
    category: 4,
  };
  mock.files.set(full, f);
  return f;
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    void handle(req, res).catch((e) => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ errno: 500, show_msg: String(e) }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Adresse du serveur de test indisponible');
  mock.base = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  resetMock();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilotis-terabox-'));
});

describe('Pilotis — connexion TeraBox (API officielle Open Platform)', () => {
  it('connexion par code QR : attente, autorisation, quota et secrets chiffrés sur disque', async () => {
    const service = makeService();
    let state = service.saveCredentials({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, privateSecret: PRIVATE_SECRET });
    expect(state.configured).toBe(true);
    expect(state.connected).toBe(false);

    const start = await service.startLogin();
    expect(start.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(start.interval).toBe(1);

    const pending = await service.pollLogin();
    expect(pending.done).toBe(false);
    expect(pending.state.connected).toBe(false);

    mock.authorized = true;
    const done = await service.pollLogin();
    expect(done.done).toBe(true);
    state = done.state;
    expect(state.connected).toBe(true);
    expect(state.userName).toBe('Compte TeraBox QA');
    expect(state.userId).toBe('127813130');
    expect(state.quotaTotal).toBe(1_000_000_000);
    expect(state.quotaUsed).toBe(250_000_000);
    expect(state.expiresAt).toBeTruthy();
    expect(mock.badRequests).toBe(0);

    // Secrets et jetons chiffrés dans terabox.json, jamais en clair.
    const raw = fs.readFileSync(path.join(dir, 'terabox.json'), 'utf8');
    expect(raw).toContain('enc:');
    expect(raw).not.toContain(CLIENT_SECRET);
    expect(raw).not.toContain(PRIVATE_SECRET);
    expect(raw).not.toContain(mock.currentAccess);
    expect(raw).not.toContain(mock.currentRefresh);

    // Rechargement depuis le disque : la session TeraBox est retrouvée.
    const reloaded = makeService();
    const saved = reloaded.getState();
    expect(saved.connected).toBe(true);
    expect(saved.userName).toBe('Compte TeraBox QA');
    expect(saved.quotaTotal).toBe(1_000_000_000);
  });

  it('refuse les identifiants incomplets, les QR invalides et les chemins hors du dossier de l’application', async () => {
    const service = makeService();
    expect(() => service.saveCredentials({ clientId: '', clientSecret: 'x', privateSecret: 'y' })).toThrow(/client_id/);

    service.saveCredentials({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, privateSecret: PRIVATE_SECRET });
    mock.qrDataUrl = 'javascript:alert(1)';
    await expect(service.startLogin()).rejects.toThrow(/code QR valide/);
    expect(mock.badRequests).toBe(0);

    mock.qrDataUrl = QR_DATA_URL;
    mock.authorized = true;
    await service.startLogin();
    await service.pollLogin();

    expect(() => service.setFolder('/')).toThrow(/dossier TeraBox/);
    expect(service.setFolder('From: Other Applications/Pilotis/Sous\\').appFolder).toBe(`${ROOT}/Sous`);
    expect(service.setFolder(ROOT).appFolder).toBe(ROOT);

    await expect(service.list('/Autre dossier')).rejects.toThrow(TeraBoxError);
    await expect(service.deleteEntry(`${ROOT}/../Autre/fichier.txt`)).rejects.toThrow(TeraBoxError);
    await expect(service.deleteEntry(ROOT)).rejects.toThrow(/ne peut pas être supprimé/);
    await expect(service.deleteEntry('/Autre/fichier.txt')).rejects.toThrow(/hors du dossier/);
    expect(mock.lastDelete).toEqual([]);
  });

  it('explique un refus d’identifiants TeraBox (client_secret erroné)', async () => {
    const service = makeService();
    service.saveCredentials({ clientId: CLIENT_ID, clientSecret: 'mauvais-secret', privateSecret: PRIVATE_SECRET });
    await service.startLogin();
    mock.authorized = true;
    await expect(service.pollLogin()).rejects.toThrow(/Identifiants d’application TeraBox refusés/);
    expect(service.getState().connected).toBe(false);
  });

  it('liste les dossiers et fichiers, télécharge le contenu exact (y compris un fichier .json) puis supprime', async () => {
    const service = makeService();
    await connect(service);
    const rapport = seedFile('rapport.txt', 'bonjour terabox');
    const nested = seedFile('Dossier/sous/a.bin', 'contenu binaire');
    const jsonFile = seedFile('donnees.json', '{"hello":"terabox","n":1}');

    const root = await service.list();
    expect(root.dir).toBe(ROOT);
    expect(root.entries.map((e) => e.name)).toEqual(['Dossier', 'donnees.json', 'rapport.txt']);
    const folder = root.entries.find((e) => e.isDir)!;
    expect(folder.path).toBe(`${ROOT}/Dossier`);
    const file = root.entries.find((e) => e.name === 'rapport.txt')!;
    expect(file.fsId).toBe(rapport.fsId);
    expect(file.size).toBe(15);

    const sub = await service.list(`${ROOT}/Dossier`);
    expect(sub.entries.some((e) => e.name === 'sous' && e.isDir)).toBe(true);
    const deep = await service.list(`${ROOT}/Dossier/sous`);
    expect(deep.entries.map((e) => e.name)).toEqual(['a.bin']);
    expect(deep.entries[0].fsId).toBe(nested.fsId);

    const dest = path.join(dir, 'telecharges', 'a.bin');
    await service.downloadFile({ fsId: nested.fsId, path: nested.path }, dest);
    expect(fs.readFileSync(dest, 'utf8')).toBe('contenu binaire');
    expect(fs.existsSync(`${dest}.part`)).toBe(false);

    // Un fichier .json (servi avec Content-Type application/json) est enregistré tel quel.
    const jsonDest = path.join(dir, 'telecharges', 'donnees.json');
    await service.downloadFile({ fsId: jsonFile.fsId, path: jsonFile.path }, jsonDest);
    expect(fs.readFileSync(jsonDest, 'utf8')).toBe('{"hello":"terabox","n":1}');

    await service.deleteEntry(rapport.path);
    expect(mock.lastDelete).toEqual([rapport.path]);
    const after = await service.list();
    expect(after.entries.some((e) => e.name === 'rapport.txt')).toBe(false);
  });

  it('envoie un fichier en fragments réguliers, un petit fichier et un fichier vide, avec assemblage identique', async () => {
    const service = makeService({ chunkSizeBytes: 8 });
    await connect(service);
    const source = path.join(dir, 'source.bin');
    const content = Buffer.from('0123456789ABCDEFGHIJ-vingt', 'utf8'); // 26 octets
    fs.writeFileSync(source, content);

    const entry = await service.uploadFile(source, ROOT);
    expect(entry.name).toBe('source.bin');
    expect(entry.isDir).toBe(false);
    expect(entry.size).toBe(content.length);
    const stored = mock.files.get(`${ROOT}/source.bin`);
    expect(stored).toBeTruthy();
    expect(stored!.content.equals(content)).toBe(true);
    // 4 fragments envoyés (N = ceil(26 / 8) = 4), tailles régulières 7, 7, 7, 5
    // (partSize = ceil(26 / 4) = 7) : un découpage régulier garde chaque fragment
    // au-dessus de 4 Mo avec la taille par défaut de 8 Mio.
    expect(mock.requestLog.filter((r) => r.includes('/rest/2.0/pcs/superfile2')).length).toBe(4);
    const upload = [...mock.uploads.values()].find((u) => u.path === `${ROOT}/source.bin`);
    expect(upload!.partSizes).toEqual([7, 7, 7, 5]);
    expect(mock.badRequests).toBe(0);

    const small = path.join(dir, 'petit.txt');
    fs.writeFileSync(small, 'abc');
    const entry2 = await service.uploadFile(small, `${ROOT}/`);
    expect(entry2.name).toBe('petit.txt');
    expect(mock.files.get(`${ROOT}/petit.txt`)!.content.toString('utf8')).toBe('abc');

    const empty = path.join(dir, 'vide.txt');
    fs.writeFileSync(empty, Buffer.alloc(0));
    const entryEmpty = await service.uploadFile(empty, ROOT);
    expect(entryEmpty.name).toBe('vide.txt');
    expect(entryEmpty.size).toBe(0);
    expect(mock.files.get(`${ROOT}/vide.txt`)!.content.length).toBe(0);

    // Conflit de nom : TeraBox renomme, Pilotis renvoie le nom réel.
    const again = await service.uploadFile(small, ROOT);
    expect(again.name).toBe('petit (1).txt');
    expect(again.path).toBe(`${ROOT}/petit (1).txt`);
  });

  it('renouvelle automatiquement un jeton refusé et enregistre le nouveau refresh_token à usage unique', async () => {
    const service = makeService();
    await connect(service);
    const firstAccess = mock.currentAccess;
    const firstRefresh = mock.currentRefresh;

    mock.expiredTokens.add(firstAccess);
    const listing = await service.list();
    expect(listing.entries).toEqual([]);
    expect(mock.refreshCalls).toBe(1);
    expect(mock.currentAccess).not.toBe(firstAccess);
    expect(mock.currentRefresh).not.toBe(firstRefresh);

    const raw = fs.readFileSync(path.join(dir, 'terabox.json'), 'utf8');
    expect(raw).not.toContain(mock.currentRefresh);

    const reloaded = makeService();
    mock.expiredTokens.delete(mock.currentAccess);
    await expect(reloaded.list()).resolves.toBeTruthy();
    expect(reloaded.getState().connected).toBe(true);
  });

  it('rafraîchit le jeton expirant bientôt et déconnecte proprement si le refresh_token est invalide', async () => {
    mock.tokenExpiresIn = 60; // sous la marge de 10 minutes : renouvellement avant l'appel
    const service = makeService();
    await connect(service);
    const afterConnect = mock.refreshCalls;
    const first = await service.list();
    expect(first.entries).toEqual([]);
    expect(mock.refreshCalls).toBe(afterConnect + 1);

    // refresh_token devenu invalide (session de 30 jours expirée côté TeraBox).
    mock.currentRefresh = 'ref-invalide';
    const res = await service.refresh();
    expect(res.connected).toBe(false);
    expect(res.lastError).toMatch(/expiré \(30 jours\)/);
    await expect(service.list()).rejects.toThrow(/Connectez d’abord votre compte TeraBox/);
  });

  it('traduit les erreurs TeraBox en messages lisibles', async () => {
    const service = makeService();
    await connect(service);
    const f = seedFile('introuvable.txt', 'x');
    mock.forceErrno.set('/openapi/api/filemanager', -9);
    await expect(service.deleteEntry(f.path)).rejects.toThrow(/introuvable dans TeraBox/);

    await expect(service.downloadFile({ fsId: 'pas-un-numero', path: f.path }, path.join(dir, 'x.bin'))).rejects.toThrow(/invalide/);
    const missing = await service.list();
    expect(missing.entries.map((e) => e.name)).toContain('introuvable.txt');

    // Téléchargement d'un fichier supprimé entre-temps : le serveur renvoie une erreur JSON.
    mock.files.clear();
    await expect(service.downloadFile({ fsId: f.fsId, path: f.path }, path.join(dir, 'y.bin'))).rejects.toThrow();
  });

  it('routes IPC : statut, envoi, téléchargement et suppression via les boîtes de dialogue', async () => {
    const service = makeService();
    const routes = createRoutes({ getWindow: () => null } as any, undefined, service);
    expect(routes['terabox.status']().configured).toBe(false);
    routes['terabox.saveCredentials']({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, privateSecret: PRIVATE_SECRET });
    expect(routes['terabox.status']().configured).toBe(true);

    // Sans service TeraBox, les routes répondent proprement.
    const emptyRoutes = createRoutes({ getWindow: () => null } as any);
    expect(emptyRoutes['terabox.status']().configured).toBe(false);

    mock.authorized = true;
    await routes['terabox.startLogin']();
    const login = await routes['terabox.pollLogin']();
    expect(login.done).toBe(true);

    const localFile = path.join(dir, 'document.txt');
    fs.writeFileSync(localFile, 'contenu du document');
    vi.mocked(dialog.showOpenDialog).mockReset();
    vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: true, filePaths: [] } as any);
    const cancelled = await routes['terabox.upload'](ROOT);
    expect(cancelled.cancelled).toBe(true);
    expect(cancelled.uploaded).toBe(0);

    vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [localFile] } as any);
    const uploaded = await routes['terabox.upload'](ROOT);
    expect(uploaded.uploaded).toBe(1);
    expect(uploaded.entry.name).toBe('document.txt');
    const listed = await routes['terabox.list'](ROOT);
    expect(listed.entries.map((e: any) => e.name)).toContain('document.txt');

    const target = path.join(dir, 'recu.txt');
    vi.mocked(dialog.showSaveDialog).mockReset();
    vi.mocked(dialog.showSaveDialog).mockResolvedValueOnce({ canceled: false, filePath: target } as any);
    const entry = listed.entries.find((e: any) => e.name === 'document.txt');
    const dl = await routes['terabox.download'](entry);
    expect(dl.saved).toBe(true);
    expect(fs.readFileSync(target, 'utf8')).toBe('contenu du document');

    const state = await routes['terabox.delete'](entry.path);
    expect(state.connected).toBe(true);
    const after = await routes['terabox.list'](ROOT);
    expect(after.entries.map((e: any) => e.name)).not.toContain('document.txt');

    await routes['terabox.setFolder'](`${ROOT}/Sous`);
    expect(routes['terabox.status']().appFolder).toBe(`${ROOT}/Sous`);
    const reset = await routes['terabox.reset']();
    expect(reset.configured).toBe(false);
    expect(reset.appFolder).toBe(DEFAULT_TERABOX_FOLDER);
  });
});
