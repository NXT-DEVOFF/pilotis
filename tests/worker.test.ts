import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Engine } from '../electron/engine';
import { SyncManager, type SyncHost } from '../electron/sync';
import { startWorkerServer, type WorkerTestServer } from './worker-harness';
import { todayStr } from '../shared/date';

function makeHost(root: string) {
  const paths = {
    userData: path.join(root, 'userData'),
    configFile: path.join(root, 'userData', 'config.json'),
    dataDir: path.join(root, 'data'),
    backupDir: path.join(root, 'backups'),
    dbPath: path.join(root, 'data', 'pilotis.db'),
    docsDir: path.join(root, 'data', 'fichiers'),
    initialDbPath: path.join(root, 'absent-initial.db'),
    docsFolder: path.join(root, 'docs'),
  };
  const open = () => {
    const e = new Engine({ dbPath: paths.dbPath, docsDir: paths.docsDir });
    e.suppressNotifications = true;
    return e;
  };
  let engine = open();
  const host: SyncHost = {
    getEngine: () => engine,
    closeEngine: () => {
      engine.close();
    },
    openEngine: () => {
      engine = open();
      return engine;
    },
    getPaths: () => paths,
  };
  return { host, paths, engine: () => engine };
}

async function post(url: string, route: string, body: any, token?: string): Promise<{ status: number; json: any }> {
  const res = await fetch(`${url}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

function tokenFromSyncFile(root: string, device: string): string {
  const file = path.join(root, device, 'userData', 'sync.json');
  return JSON.parse(fs.readFileSync(file, 'utf8')).session.token;
}

describe('Pilotis Cloud — serveur Worker (D1 + R2)', () => {
  let tmp: string;
  let server: WorkerTestServer;
  const devices: { close: () => void }[] = [];

  beforeEach(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pilotis-worker-test-'));
    server = await startWorkerServer();
  });

  afterEach(async () => {
    for (const d of devices.splice(0)) {
      try {
        d.close();
      } catch {
        /* ignore */
      }
    }
    try {
      await server.close();
    } catch {
      /* ignore */
    }
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  function device(name: string) {
    const root = path.join(tmp, name);
    const hostInfo = makeHost(root);
    const manager = new SyncManager({ host: hostInfo.host, defaultServerUrl: server.url });
    const dev = {
      ...hostInfo,
      sync: manager,
      close: () => {
        manager.stop();
        try {
          hostInfo.engine().close();
        } catch {
          /* ignore */
        }
      },
    };
    devices.push(dev);
    return dev;
  }

  it('crée un compte, synchronise les données et les fichiers, et les retrouve sur un second appareil', async () => {
    const a = device('nuage-a');
    const project = a.engine().projects.create({ name: 'Chantier cloud', objective: 'Livrer partout' });
    const phase = a.engine().projects.savePhase({ projectId: project.id, name: 'Préparation' });
    const task = a.engine().tasks.save({ projectId: project.id, phaseId: phase.id, name: 'Étude', status: 'in_progress', progress: 25 });
    a.engine().tasks.save({ id: task.id, projectId: project.id, phaseId: phase.id, name: 'Étude', status: 'in_progress', progress: 50 });
    a.engine().content.saveNote({ projectId: project.id, title: 'Note cloud', content: 'Contenu synchronisé' });
    const tx = a.engine().tracking.saveTransaction({ projectId: project.id, type: 'expense', label: 'Hébergement', amount: 12.5, date: todayStr() });

    const srcDir = path.join(tmp, 'sources');
    fs.mkdirSync(srcDir, { recursive: true });
    const docSrc = path.join(srcDir, 'plan.txt');
    fs.writeFileSync(docSrc, 'Plan du projet — version cloud', 'utf8');
    const receiptSrc = path.join(srcDir, 'justificatif.txt');
    fs.writeFileSync(receiptSrc, 'Justificatif de test', 'utf8');
    const doc = a.engine().content.addDocumentFromPath(docSrc, { projectId: project.id, folder: 'Cadrage' });
    const txWithReceipt = a.engine().tracking.setTransactionAttachment(tx.id, receiptSrc);

    const stateA = await a.sync.register({ email: 'Alice@Exemple.fr', password: 'motdepasse123', name: 'Alice' });
    expect(stateA.signedIn).toBe(true);
    expect(stateA.user?.email).toBe('alice@exemple.fr');
    expect(stateA.phase).toBe('synced');

    // Second appareil : tout est téléchargé depuis D1 et R2.
    const b = device('nuage-b');
    const stateB = await b.sync.login({ email: 'alice@exemple.fr', password: 'motdepasse123' });
    expect(stateB.signedIn).toBe(true);
    expect(stateB.phase).toBe('synced');
    const engB = b.engine();
    const projectsB = engB.projects.list();
    const projectB = projectsB.find((p) => p.name === 'Chantier cloud');
    expect(projectB?.id).toBe(project.id);
    expect(engB.tasks.list({ projectId: project.id }).some((t) => t.name === 'Étude' && t.progress === 50)).toBe(true);
    expect(engB.content.listNotes({ projectId: project.id }).some((n) => n.title === 'Note cloud')).toBe(true);
    expect(engB.tracking.listTransactions({ projectId: project.id }).some((t) => t.label === 'Hébergement')).toBe(true);
    const docB = engB.content.listDocuments({ projectId: project.id }).find((d) => d.name === 'plan.txt');
    expect(docB?.filePath).toBe(doc.filePath);
    expect(fs.readFileSync(engB.resolveManaged(docB!.filePath!), 'utf8')).toBe('Plan du projet — version cloud');
    const txB = engB.tracking.listTransactions({ projectId: project.id }).find((t) => t.label === 'Hébergement')!;
    expect(txB.attachmentPath).toBe(txWithReceipt.attachmentPath);
    expect(fs.readFileSync(engB.resolveManaged(txB.attachmentPath!), 'utf8')).toBe('Justificatif de test');

    // Modification sur B, nouveau document, puis retour sur A.
    b.engine().projects.update(project.id, { name: 'Chantier cloud (modifié sur B)' });
    const docSrc2 = path.join(srcDir, 'avenant.txt');
    fs.writeFileSync(docSrc2, 'Avenant ajouté sur B', 'utf8');
    const doc2 = b.engine().content.addDocumentFromPath(docSrc2, { projectId: project.id });
    expect((await b.sync.syncNow('test')).phase).toBe('synced');

    expect((await a.sync.syncNow('test')).phase).toBe('synced');
    expect(a.engine().projects.list().find((p) => p.id === project.id)?.name).toBe('Chantier cloud (modifié sur B)');
    const doc2A = a.engine().content.listDocuments({ projectId: project.id }).find((d) => d.name === 'avenant.txt');
    expect(doc2A?.filePath).toBe(doc2.filePath);
    expect(fs.existsSync(a.engine().resolveManaged(doc2!.filePath!))).toBe(true);
    expect(fs.readFileSync(a.engine().resolveManaged(doc2!.filePath!), 'utf8')).toBe('Avenant ajouté sur B');

    // La liste des appareils connectés indique le nom lisible de chaque poste.
    const sessionsA = await a.sync.listSessions();
    expect(sessionsA.length).toBe(2);
    expect(sessionsA.filter((s) => s.current).length).toBe(1);
    expect(sessionsA.every((s) => s.label.length > 0)).toBe(true);
  });

  it('isole les comptes, valide les requêtes et applique la dernière écriture gagnante', async () => {
    const health = await fetch(`${server.url}/api/health`).then((r) => r.json() as any);
    expect(health).toMatchObject({ ok: true, service: 'pilotis-cloud', version: 1 });

    // Validation de l'inscription.
    expect((await post(server.url, '/api/auth/register', { email: 'pas-un-email', password: 'motdepasse123' })).status).toBe(400);
    expect((await post(server.url, '/api/auth/register', { email: 'a\u001b[31m@exemple.fr', password: 'motdepasse123' })).status).toBe(400);
    expect((await post(server.url, '/api/auth/register', { email: 'ok@exemple.fr', password: 'court' })).status).toBe(400);
    const regName = await post(server.url, '/api/auth/register', {
      email: 'alice@exemple.fr',
      password: 'motdepasse123',
      name: '  Alice\u001b[2J\u001b]52;c;AAAA\u0007 Martin\u202e ',
      deviceId: 'device-alice-0001',
      deviceLabel: 'Poste Alice\u001b[31m · Windows',
    });
    expect(regName.status).toBe(201);
    expect(regName.json.user.name).toContain('Alice');
    expect(regName.json.user.name).not.toMatch(/[\x00-\x1f\x7f-\x9f\u202a-\u202e]/);
    expect((await post(server.url, '/api/auth/register', { email: 'alice@exemple.fr', password: 'motdepasse123' })).status).toBe(409);
    expect((await post(server.url, '/api/auth/login', { email: 'alice@exemple.fr', password: 'mauvais-mdp' })).status).toBe(401);
    const tokenAlice: string = regName.json.token;
    expect(tokenAlice).toMatch(/^[a-f0-9]{64}$/);

    const sessions = await fetch(`${server.url}/api/auth/sessions`, { headers: { Authorization: `Bearer ${tokenAlice}` } }).then((r) => r.json() as any);
    expect(sessions.sessions.length).toBe(1);
    expect(sessions.sessions[0].label).not.toMatch(/[\x00-\x1f\x7f-\x9f]/);
    expect(sessions.sessions[0].label).toContain('Poste Alice');

    const me = await fetch(`${server.url}/api/auth/me`, { headers: { Authorization: `Bearer ${tokenAlice}` } });
    expect(me.status).toBe(200);
    expect((await me.json() as any).user.email).toBe('alice@exemple.fr');

    // Accès sans jeton et requêtes invalides.
    expect((await post(server.url, '/api/sync', { since: 0, changes: [] })).status).toBe(401);
    expect((await fetch(`${server.url}/api/auth/sessions`)).status).toBe(401);
    expect((await post(server.url, '/api/auth/sessions/revoke', {}, tokenAlice)).status).toBe(400);
    const badTable = await post(
      server.url,
      '/api/sync',
      { deviceId: 'device-alice-0001', since: 0, changes: [{ table: 'sqlite_master', key: '1', op: 'upsert', data: { a: 1 }, updatedAt: new Date().toISOString() }] },
      tokenAlice,
    );
    expect(badTable.status).toBe(400);
    const badPath = await fetch(`${server.url}/api/files?path=${encodeURIComponent('../evil.txt')}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${tokenAlice}`, 'Content-Type': 'application/octet-stream' },
      body: 'x',
    });
    expect(badPath.status).toBe(400);

    // Fichier valide (PUT/GET) puis isolation : un autre compte ne peut pas le lire.
    const rel = 'documents/123-alice.txt';
    const put = await fetch(`${server.url}/api/files?path=${encodeURIComponent(rel)}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${tokenAlice}`, 'Content-Type': 'application/octet-stream' },
      body: 'contenu d’Alice',
    });
    expect(put.status).toBe(200);
    const get = await fetch(`${server.url}/api/files?path=${encodeURIComponent(rel)}`, { headers: { Authorization: `Bearer ${tokenAlice}` } });
    expect(get.status).toBe(200);
    expect(await get.text()).toBe('contenu d’Alice');
    const regBob = await post(server.url, '/api/auth/register', { email: 'bob@exemple.fr', password: 'motdepasse123', deviceId: 'device-bob-0001' });
    expect(regBob.status).toBe(201);
    const bobToken: string = regBob.json.token;
    expect((await fetch(`${server.url}/api/files?path=${encodeURIComponent(rel)}`, { headers: { Authorization: `Bearer ${bobToken}` } })).status).toBe(404);

    // Données isolées entre Alice et Bob.
    const a = device('iso-alice');
    await a.sync.login({ email: 'alice@exemple.fr', password: 'motdepasse123' });
    a.engine().projects.create({ name: 'Projet Alice' });
    await a.sync.syncNow('test');
    const b = device('iso-bob');
    await b.sync.login({ email: 'bob@exemple.fr', password: 'motdepasse123' });
    expect(b.engine().projects.list().length).toBe(0);
    b.engine().projects.create({ name: 'Projet Bob' });
    await b.sync.syncNow('test');
    expect((await a.sync.syncNow('test')).phase).toBe('synced');
    const aliceNames = a.engine().projects.list().map((p) => p.name);
    expect(aliceNames).toContain('Projet Alice');
    expect(aliceNames).not.toContain('Projet Bob');
    expect(b.engine().projects.list().map((p) => p.name)).toEqual(['Projet Bob']);

    // Dernière écriture gagnante : une modification plus ancienne est refusée en conflit.
    const future = new Date(Date.now() + 60_000).toISOString();
    const past = new Date(Date.now() - 60_000).toISOString();
    const newer = await post(
      server.url,
      '/api/sync',
      { since: 999999, changes: [{ table: 'projects', key: '77', op: 'upsert', data: { id: 77, name: 'Récent' }, updatedAt: future }] },
      tokenAlice,
    );
    expect(newer.status).toBe(200);
    const stale = await post(
      server.url,
      '/api/sync',
      { since: 999999, changes: [{ table: 'projects', key: '77', op: 'upsert', data: { id: 77, name: 'Ancien' }, updatedAt: past }] },
      tokenAlice,
    );
    expect(stale.status).toBe(200);
    expect(stale.json.applied).toBe(0);
    expect(stale.json.conflicts.length).toBe(1);
    expect(stale.json.conflicts[0].data.name).toBe('Récent');
    const pull = await post(server.url, '/api/sync', { since: 0, changes: [] }, tokenAlice);
    const row77 = pull.json.changes.find((c: any) => c.table === 'projects' && c.key === '77');
    expect(row77.data.name).toBe('Récent');

    // Deux écritures de la même clé dans un même lot : la plus ancienne est écartée par la
    // clause WHERE de l’upsert, n’est pas comptée comme appliquée et revient en conflit.
    const newer2 = new Date(Date.now() + 120_000).toISOString();
    const older2 = new Date(Date.now() + 90_000).toISOString();
    const dup = await post(
      server.url,
      '/api/sync',
      {
        since: 999_999,
        changes: [
          { table: 'projects', key: '78', op: 'upsert', data: { id: 78, name: 'Gagnant' }, updatedAt: newer2 },
          { table: 'projects', key: '78', op: 'upsert', data: { id: 78, name: 'Perdant' }, updatedAt: older2 },
        ],
      },
      tokenAlice,
    );
    expect(dup.status).toBe(200);
    expect(dup.json.applied).toBe(1);
    expect(dup.json.changes.length).toBe(0);
    expect(dup.json.conflicts.length).toBe(1);
    expect(dup.json.conflicts[0].data.name).toBe('Gagnant');
    const pull78 = await post(server.url, '/api/sync', { since: 0, changes: [] }, tokenAlice);
    expect(pull78.json.changes.find((c: any) => c.table === 'projects' && c.key === '78').data.name).toBe('Gagnant');
  });

  it('gère les appareils, le mot de passe et la suppression complète du compte (fichiers R2 compris)', async () => {
    const a = device('sec-a');
    const b = device('sec-b');
    const c = device('sec-c');
    const stateA = await a.sync.register({ email: 'securite@exemple.fr', password: 'motdepasse123', name: 'Sécu' });
    const userId = stateA.user!.id;
    const project = a.engine().projects.create({ name: 'Projet secret' });
    await a.sync.syncNow('test');
    await b.sync.login({ email: 'securite@exemple.fr', password: 'motdepasse123' });

    // Appareils connectés : révocation d'un appareil puis des autres.
    const listA = await a.sync.listSessions();
    expect(listA.length).toBe(2);
    const other = listA.find((s) => !s.current)!;
    expect((await a.sync.revokeSessions({ deviceId: other.deviceId })).revoked).toBe(1);
    const bState = await b.sync.syncNow('test');
    expect(bState.signedIn).toBe(false);
    expect(bState.lastError).toMatch(/expiré/i);
    await c.sync.login({ email: 'securite@exemple.fr', password: 'motdepasse123' });
    expect((await a.sync.listSessions()).length).toBe(2);
    expect((await a.sync.revokeSessions({ allOthers: true })).revoked).toBe(1);
    expect((await c.sync.syncNow('test')).signedIn).toBe(false);
    expect((await a.sync.listSessions()).length).toBe(1);
    expect((await a.sync.syncNow('test')).phase).toBe('synced');

    // Mot de passe : erreurs puis succès (déconnecte les autres appareils).
    await expect(a.sync.changePassword({ currentPassword: 'mauvais-mdp', newPassword: 'nouveau-mdp-456' })).rejects.toThrow(/actuel incorrect/);
    await expect(a.sync.changePassword({ currentPassword: 'motdepasse123', newPassword: 'court' })).rejects.toThrow(/au moins 8 caractères/);
    await expect(a.sync.changePassword({ currentPassword: 'motdepasse123', newPassword: 'motdepasse123' })).rejects.toThrow(/différent/);
    await b.sync.login({ email: 'securite@exemple.fr', password: 'motdepasse123' });
    const changed = await a.sync.changePassword({ currentPassword: 'motdepasse123', newPassword: 'nouveau-mdp-456' });
    expect(changed.signedIn).toBe(true);
    expect((await b.sync.syncNow('test')).signedIn).toBe(false);
    expect((await post(server.url, '/api/auth/login', { email: 'securite@exemple.fr', password: 'motdepasse123' })).status).toBe(401);
    const login = await c.sync.login({ email: 'securite@exemple.fr', password: 'nouveau-mdp-456' });
    expect(login.phase).toBe('synced');
    expect(c.engine().projects.list().some((p) => p.id === project.id)).toBe(true);

    // Fichier géré déposé dans R2.
    const src = path.join(tmp, 'secret.txt');
    fs.writeFileSync(src, 'contenu privé', 'utf8');
    c.engine().content.addDocumentFromPath(src, { projectId: project.id });
    await c.sync.syncNow('test');
    const stored = await server.r2.list({ prefix: `u/${userId}/` });
    expect(stored.objects.length).toBe(1);
    expect(stored.objects[0].key.startsWith(`u/${userId}/documents/`)).toBe(true);

    // Suppression : mauvais mot de passe refusé, bon mot de passe accepté.
    await expect(c.sync.deleteAccount({ password: 'incorrect' })).rejects.toThrow(/incorrect/i);
    expect(c.sync.getState().signedIn).toBe(true);
    const deleted = await c.sync.deleteAccount({ password: 'nouveau-mdp-456' });
    expect(deleted.signedIn).toBe(false);
    expect(c.engine().projects.list().length).toBe(0);
    // Plus aucun fichier ni ligne pour ce compte.
    expect((await server.r2.list({ prefix: `u/${userId}/` })).objects.length).toBe(0);
    expect((await server.d1.prepare('SELECT COUNT(*) AS n FROM sync_rows').first<{ n: number }>())?.n).toBe(0);
    expect((await server.d1.prepare('SELECT COUNT(*) AS n FROM sync_users').first<{ n: number }>())?.n).toBe(0);
    expect((await post(server.url, '/api/auth/login', { email: 'securite@exemple.fr', password: 'nouveau-mdp-456' })).status).toBe(401);

    // L'adresse redevient libre pour un nouveau compte, sans les anciennes données.
    const fresh = device('sec-fresh');
    await fresh.sync.register({ email: 'securite@exemple.fr', password: 'motdepasse123' });
    expect(fresh.engine().projects.list().length).toBe(0);
    expect((await fresh.sync.getState()).phase).toBe('synced');
  }, 30_000);

  it('limite les tentatives d’authentification par adresse e-mail', async () => {
    for (let i = 0; i < 41; i += 1) {
      const r = await post(server.url, '/api/auth/login', { email: 'cible@exemple.fr', password: 'mauvais-mdp' });
      expect(r.status).toBe(i < 40 ? 401 : 429);
    }
    // Une autre adresse n'est pas bloquée.
    expect((await post(server.url, '/api/auth/login', { email: 'autre@exemple.fr', password: 'mauvais-mdp' })).status).toBe(401);
  }, 30_000);

  it('refuse les lignes qui dépasseraient la taille maximale d’une ligne D1', async () => {
    const reg = await post(server.url, '/api/auth/register', { email: 'volumineux@exemple.fr', password: 'motdepasse123', deviceId: 'device-volumineux-1' });
    const token: string = reg.json.token;
    const huge = await post(
      server.url,
      '/api/sync',
      { since: 0, changes: [{ table: 'notes', key: '1', op: 'upsert', data: { id: 1, content: 'x'.repeat(1_900_000) }, updatedAt: new Date().toISOString() }] },
      token,
    );
    expect(huge.status).toBe(413);
    expect(huge.json.error).toMatch(/trop volumineuse/i);
    // Rien n'a été écrit.
    const pull = await post(server.url, '/api/sync', { since: 0, changes: [] }, token);
    expect(pull.status).toBe(200);
    expect(pull.json.changes.length).toBe(0);
  });

  it('refuse un corps JSON trop volumineux même sans en-tête Content-Length', async () => {
    const payload = JSON.stringify({ email: 'flot@exemple.fr', password: 'x'.repeat(80 * 1024) });
    const result = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port: server.port,
          path: '/api/auth/login',
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' },
        },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => (body += chunk));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        },
      );
      req.on('error', reject);
      req.write(payload);
      req.end();
    });
    expect(result.status).toBe(413);
    expect(result.body).toMatch(/trop volumineux/i);
  });

  it('ignore côté client les lignes trop volumineuses sans bloquer la synchronisation', async () => {
    const a = device('gros-client-a');
    const b = device('gros-client-b');
    const project = a.engine().projects.create({ name: 'Projet normal' });
    a.engine().content.saveNote({ projectId: project.id, title: 'Note énorme', content: 'x'.repeat(1_800_500) });
    const stateA = await a.sync.register({ email: 'gros-client@exemple.fr', password: 'motdepasse123' });
    expect(stateA.phase).toBe('synced');
    expect(stateA.lastError || '').toMatch(/taille maximale/i);
    expect(stateA.signedIn).toBe(true);
    await b.sync.login({ email: 'gros-client@exemple.fr', password: 'motdepasse123' });
    expect(b.engine().projects.list().some((p) => p.name === 'Projet normal')).toBe(true);
    expect(b.engine().content.listNotes({ projectId: project.id }).some((n) => n.title === 'Note énorme')).toBe(false);
    // La synchronisation suivante continue de fonctionner (pas de blocage permanent).
    a.engine().projects.update(project.id, { name: 'Projet normal (modifié)' });
    const next = await a.sync.syncNow('test');
    expect(next.phase).toBe('synced');
    expect(next.lastError || '').toMatch(/taille maximale/i);
    await b.sync.syncNow('test');
    expect(b.engine().projects.list().find((p) => p.id === project.id)?.name).toBe('Projet normal (modifié)');
  }, 20_000);

  it('pagine un compte de plus de 2 000 lignes et attribue des révisions uniques', async () => {
    const reg = await post(server.url, '/api/auth/register', { email: 'gros@exemple.fr', password: 'motdepasse123', deviceId: 'device-gros-0001' });
    expect(reg.status).toBe(201);
    const token: string = reg.json.token;
    const TOTAL = 2050;
    for (let start = 0; start < TOTAL; start += 200) {
      const count = Math.min(200, TOTAL - start);
      const changes = Array.from({ length: count }, (_, i) => {
        const n = start + i + 1;
        return { table: 'notes', key: String(n), op: 'upsert', data: { id: n, title: `Note ${n}` }, updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString() };
      });
      const push = await post(server.url, '/api/sync', { since: 999_999_999, changes }, token);
      expect(push.status).toBe(200);
    }
    const keys: string[] = [];
    let since = 0;
    let pages = 0;
    for (;;) {
      const page = await post(server.url, '/api/sync', { since, changes: [] }, token);
      expect(page.status).toBe(200);
      pages += 1;
      for (const c of page.json.changes) keys.push(c.key);
      since = page.json.revision;
      if (!page.json.hasMore) break;
    }
    expect(pages).toBe(2);
    expect(keys.length).toBe(TOTAL);
    expect(new Set(keys).size).toBe(TOTAL);
    expect(keys[0]).toBe('1');
    expect(keys[TOTAL - 1]).toBe(String(TOTAL));
    const me = await fetch(`${server.url}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json() as any);
    expect(me.revision).toBe(Number(since));
  }, 60_000);
});
