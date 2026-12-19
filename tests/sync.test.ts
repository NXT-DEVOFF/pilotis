import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { Engine } from '../electron/engine';
import { SyncManager, type SyncHost, type SyncManagerOptions } from '../electron/sync';
import { requestJson } from '../electron/sync-core';
import { createCloudServer, type CloudServer } from '../server/app';
import { listServerAccounts, resetAccountPassword } from '../server/admin';
import { displaySafe, runCli, type CliIO } from '../server/cli';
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

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Faux terminal interactif (TTY) pour tester la saisie masquée du mot de passe sans interface réelle. */
class FakeTty extends EventEmitter {
  isTTY = true;
  isRaw = false;
  setRawMode(value: boolean) {
    this.isRaw = value;
    return this;
  }
  setEncoding() {
    return this;
  }
  resume() {
    return this;
  }
  pause() {
    return this;
  }
  send(text: string) {
    this.emit('data', Buffer.from(text, 'utf8'));
  }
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

describe('Pilotis — comptes & synchronisation multi-appareils', () => {
  let tmp: string;
  let serverDir: string;
  let cloud: CloudServer;
  let url: string;
  let port: number;
  const devices: { close: () => void }[] = [];

  beforeEach(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pilotis-sync-'));
    serverDir = path.join(tmp, 'server');
    cloud = createCloudServer({ dataDir: serverDir, quiet: true });
    const info = await cloud.listen(0, '127.0.0.1');
    url = info.url;
    port = info.port;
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
      await cloud.close();
    } catch {
      /* ignore */
    }
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  function device(name: string, extra: Partial<SyncManagerOptions> = {}) {
    const root = path.join(tmp, name);
    const hostInfo = makeHost(root);
    const manager = new SyncManager({ host: hostInfo.host, defaultServerUrl: url, ...extra });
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

  it('crée un compte, synchronise les données et fichiers, et les retrouve sur un second appareil', async () => {
    const eventsA: string[] = [];
    const a = device('poste-a', { onStateChange: (state) => eventsA.push(state.phase) });

    // Données locales créées avant la création du compte : elles doivent être envoyées dans le compte.
    const project = a.engine().projects.create({ name: 'Refonte du site', objective: 'Livrer la v2' });
    const phase = a.engine().projects.savePhase({ projectId: project.id, name: 'Conception' });
    const task = a.engine().tasks.save({ projectId: project.id, phaseId: phase.id, name: 'Maquettes', status: 'in_progress', progress: 40 });
    a.engine().tasks.save({ id: task.id, projectId: project.id, phaseId: phase.id, name: 'Maquettes', status: 'in_progress', progress: 40 });
    const note = a.engine().content.saveNote({ projectId: project.id, title: 'Notes de cadrage', content: 'Contenu important' });
    const tx = a.engine().tracking.saveTransaction({ projectId: project.id, type: 'expense', label: 'Hébergement', amount: 49.9, date: todayStr() });

    const srcDir = path.join(tmp, 'sources');
    fs.mkdirSync(srcDir, { recursive: true });
    const docSrc = path.join(srcDir, 'cahier-des-charges.txt');
    fs.writeFileSync(docSrc, 'Cahier des charges — version 1', 'utf8');
    const receiptSrc = path.join(srcDir, 'recu.txt');
    fs.writeFileSync(receiptSrc, 'Justificatif de paiement', 'utf8');
    const doc = a.engine().content.addDocumentFromPath(docSrc, { projectId: project.id, folder: 'Cadrage' });
    const txWithReceipt = a.engine().tracking.setTransactionAttachment(tx.id, receiptSrc);
    expect(doc.filePath).toBeTruthy();
    expect(txWithReceipt.attachmentPath).toBeTruthy();

    const stateA = await a.sync.register({ email: 'Alice@Exemple.fr', password: 'motdepasse123', name: 'Alice' });
    expect(stateA.signedIn).toBe(true);
    expect(stateA.user?.email).toBe('alice@exemple.fr');
    expect(stateA.user?.name).toBe('Alice');
    expect(stateA.phase).toBe('synced');
    expect(eventsA).toContain('syncing');
    expect(eventsA).toContain('synced');

    // Second appareil : connexion au même compte -> toutes les données arrivent.
    const bChanged: number[] = [];
    const b2 = device('poste-b2', { onRemoteChange: () => bChanged.push(1) });
    const stateB = await b2.sync.login({ email: 'alice@exemple.fr', password: 'motdepasse123' });
    expect(stateB.signedIn).toBe(true);
    expect(stateB.phase).toBe('synced');
    expect(bChanged.length).toBeGreaterThan(0);

    const bEngine = b2.engine();
    const projectsB = bEngine.projects.list();
    expect(projectsB.map((p) => p.name)).toContain('Refonte du site');
    const projectB = projectsB.find((p) => p.name === 'Refonte du site')!;
    expect(projectB.id).toBe(project.id);
    const tasksB = bEngine.tasks.list({ projectId: projectB.id });
    expect(tasksB.some((t) => t.name === 'Maquettes' && t.progress === 40)).toBe(true);
    expect(bEngine.content.listNotes({ projectId: projectB.id }).some((n) => n.title === 'Notes de cadrage')).toBe(true);
    expect(bEngine.content.listNotes({ projectId: projectB.id })[0].id).toBe(note.id);
    expect(bEngine.tracking.listTransactions({ projectId: projectB.id }).some((t) => t.label === 'Hébergement')).toBe(true);
    const docB = bEngine.content.listDocuments({ projectId: projectB.id }).find((d) => d.name === 'cahier-des-charges.txt');
    expect(docB?.filePath).toBe(doc.filePath);
    expect(fs.readFileSync(bEngine.resolveManaged(docB!.filePath!), 'utf8')).toBe('Cahier des charges — version 1');
    const txB = bEngine.tracking.listTransactions({ projectId: projectB.id }).find((t) => t.label === 'Hébergement')!;
    expect(txB.attachmentPath).toBe(txWithReceipt.attachmentPath);
    expect(fs.readFileSync(bEngine.resolveManaged(txB.attachmentPath!), 'utf8')).toBe('Justificatif de paiement');

    // Modification sur B -> remonte sur A après synchronisation.
    const taskB = bEngine.tasks.save({ projectId: projectB.id, name: 'Développement', priority: 'high' });
    bEngine.projects.update(projectB.id, { name: 'Refonte du site v2' });
    await b2.sync.syncNow('test');
    expect(b2.sync.getState().phase).toBe('synced');
    await a.sync.syncNow('test');
    expect(a.sync.getState().phase).toBe('synced');
    const aEngine = a.engine();
    expect(aEngine.projects.list().find((p) => p.id === project.id)?.name).toBe('Refonte du site v2');
    expect(aEngine.tasks.list({ projectId: project.id }).some((t) => t.name === 'Développement' && t.priority === 'high')).toBe(true);
    expect(aEngine.tasks.list({ projectId: project.id }).some((t) => t.id === taskB.id)).toBe(true);

    // Suppression sur A (corbeille) -> disparaît sur B.
    aEngine.content.deleteNote(note.id);
    await a.sync.syncNow('test');
    await b2.sync.syncNow('test');
    expect(b2.engine().content.listNotes({ projectId: projectB.id }).some((n) => n.id === note.id)).toBe(false);

    // Déconnexion : les données locales sont supprimées de l'appareil.
    const outState = await b2.sync.logout();
    expect(outState.signedIn).toBe(false);
    expect(outState.phase).toBe('signed_out');
    expect(b2.engine().projects.list().length).toBe(0);
    expect(b2.engine().tasks.list({ includeArchived: true }).length).toBe(0);
    const leftoverFiles = ['documents', 'justificatifs'].flatMap((sub) => {
      const dir = path.join(b2.paths.docsDir, sub);
      return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    });
    expect(leftoverFiles).toEqual([]);

    // Reconnexion sur le même appareil : tout revient depuis le compte.
    const again = await b2.sync.login({ email: 'alice@exemple.fr', password: 'motdepasse123' });
    expect(again.signedIn).toBe(true);
    expect(b2.engine().projects.list().some((p) => p.name === 'Refonte du site v2')).toBe(true);
    expect(fs.existsSync(b2.paths.docsDir)).toBe(true);
  });

  it('affiche un message clair quand le serveur répond 429 sans corps JSON', async () => {
    const textOnly: typeof fetch = async () => new Response('Too Many Requests', { status: 429 });
    await expect(requestJson('http://127.0.0.1:1', '/api/sync', { fetchImpl: textOnly })).rejects.toThrow(/Trop de requêtes.*quota/i);
    const withJson: typeof fetch = async () =>
      new Response(JSON.stringify({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });
    await expect(requestJson('http://127.0.0.1:1', '/api/sync', { fetchImpl: withJson })).rejects.toThrow('Trop de tentatives. Réessayez dans quelques minutes.');
  });

  it('n’envoie qu’une requête par synchronisation sans changement local', async () => {
    const calls: string[] = [];
    const countingFetch: typeof fetch = (input, init) => {
      calls.push(`${init?.method ?? 'GET'} ${String(input).replace(url, '')}`);
      return fetch(input, init);
    };
    const a = device('requetes-a', { fetchImpl: countingFetch });
    const registered = await a.sync.register({ email: 'requetes@exemple.fr', password: 'motdepasse123' });
    expect(registered.phase).toBe('synced');

    // Synchronisation à vide : une seule lecture (pas de second rattrapage inutile).
    calls.length = 0;
    const idle = await a.sync.syncNow('test');
    expect(idle.phase).toBe('synced');
    expect(calls).toEqual(['POST /api/sync']);

    // Modification locale : lecture, envoi, puis rattrapage (au plus 3 requêtes de synchronisation).
    calls.length = 0;
    a.engine().projects.create({ name: 'Projet requêtes' });
    const changed = await a.sync.syncNow('test');
    expect(changed.phase).toBe('synced');
    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(calls.length).toBeLessThanOrEqual(3);
    expect(calls.every((c) => c === 'POST /api/sync')).toBe(true);

    calls.length = 0;
    const idleAgain = await a.sync.syncNow('test');
    expect(idleAgain.phase).toBe('synced');
    expect(calls).toEqual(['POST /api/sync']);
  });

  it('limite la synchronisation au retour sur la fenêtre à une fois toutes les 15 secondes', async () => {
    const calls: string[] = [];
    const countingFetch: typeof fetch = (input, init) => {
      calls.push(`${init?.method ?? 'GET'} ${String(input).replace(url, '')}`);
      return fetch(input, init);
    };
    const a = device('focus-a', { fetchImpl: countingFetch });
    const registered = await a.sync.register({ email: 'focus@exemple.fr', password: 'motdepasse123' });
    expect(registered.phase).toBe('synced');

    // Dernière synchronisation à l’instant : un retour sur la fenêtre ne relance rien.
    calls.length = 0;
    a.sync.scheduleOnFocus();
    await wait(650);
    expect(calls.length).toBe(0);

    // Plus de 15 secondes après la dernière synchronisation : le retour sur la fenêtre synchronise.
    const realNow = Date.now;
    Date.now = () => realNow() + 20_000;
    try {
      a.sync.scheduleOnFocus();
      await wait(250);
      expect(calls.length).toBe(0); // délai de 400 ms pas encore écoulé
      await wait(700);
      expect(calls).toEqual(['POST /api/sync']);
    } finally {
      Date.now = realNow;
    }
  });

  it('ne double pas la synchronisation au lancement (focus + démarrage)', async () => {
    const calls: string[] = [];
    const countingFetch: typeof fetch = (input, init) => {
      calls.push(`${init?.method ?? 'GET'} ${String(input).replace(url, '')}`);
      return fetch(input, init);
    };
    const a = device('lancement-a', { fetchImpl: countingFetch });
    const registered = await a.sync.register({ email: 'lancement@exemple.fr', password: 'motdepasse123' });
    expect(registered.phase).toBe('synced');
    calls.length = 0;

    // Dernière synchro ancienne : sans protection, le focus lancerait une synchro avant celle de démarrage.
    const realNow = Date.now;
    Date.now = () => realNow() + 20_000;
    try {
      a.sync.start();
      a.sync.scheduleOnFocus();
      await wait(500);
      expect(calls.length).toBe(0); // la synchro de démarrage (1,2 s) n’a pas encore eu lieu
      await wait(1400);
      expect(calls).toEqual(['POST /api/sync']);
    } finally {
      Date.now = realNow;
      a.sync.stop();
    }
  });

  it('garde la modification la plus récente en cas de conflit et crée des identifiants distincts par appareil', async () => {
    const a = device('conflit-a');
    const b = device('conflit-b');
    await a.sync.register({ email: 'conflit@exemple.fr', password: 'motdepasse123' });
    await b.sync.login({ email: 'conflit@exemple.fr', password: 'motdepasse123' });

    const project = a.engine().projects.create({ name: 'Version initiale' });
    await a.sync.syncNow('test');
    await b.sync.syncNow('test');
    const projectOnB = b.engine().projects.list().find((p) => p.id === project.id)!;
    expect(projectOnB.name).toBe('Version initiale');

    // A modifie en premier, B modifie ensuite (plus récent) : la version de B doit gagner partout.
    a.engine().projects.update(project.id, { name: 'Version de A (ancienne)' });
    await wait(30);
    b.engine().projects.update(projectOnB.id, { name: 'Version de B (récente)' });
    await b.sync.syncNow('test');
    await a.sync.syncNow('test');
    expect(a.engine().projects.list().find((p) => p.id === project.id)?.name).toBe('Version de B (récente)');
    await b.sync.syncNow('test');
    expect(b.engine().projects.list().find((p) => p.id === project.id)?.name).toBe('Version de B (récente)');

    // Modification de A postérieure : elle gagne à son tour.
    await wait(30);
    a.engine().projects.update(project.id, { name: 'Version finale de A' });
    await a.sync.syncNow('test');
    await b.sync.syncNow('test');
    expect(b.engine().projects.list().find((p) => p.id === project.id)?.name).toBe('Version finale de A');

    // Créations hors ligne simultanées : aucun identifiant ne doit entrer en collision.
    const pa = a.engine().projects.create({ name: 'Créé sur A hors ligne' });
    const pb = b.engine().projects.create({ name: 'Créé sur B hors ligne' });
    expect(pa.id).not.toBe(pb.id);
    await a.sync.syncNow('test');
    await b.sync.syncNow('test');
    await a.sync.syncNow('test');
    const namesA = a.engine().projects.list().map((p) => p.name);
    const namesB = b.engine().projects.list().map((p) => p.name);
    for (const list of [namesA, namesB]) {
      expect(list).toContain('Créé sur A hors ligne');
      expect(list).toContain('Créé sur B hors ligne');
      expect(list).toContain('Version finale de A');
    }
    expect(a.engine().projects.list().length).toBe(3);
    expect(b.engine().projects.list().length).toBe(3);
  });

  it('isole les comptes, refuse les mauvais identifiants et gère la perte de connexion', async () => {
    const alice = device('iso-alice');
    const bob = device('iso-bob');
    await alice.sync.register({ email: 'alice2@exemple.fr', password: 'motdepasse123', name: 'Alice' });
    alice.engine().projects.create({ name: 'Secret Alice' });
    await alice.sync.syncNow('test');

    await expect(alice.sync.register({ email: 'alice2@exemple.fr', password: 'motdepasse123' })).rejects.toThrow(/existe déjà/);
    await expect(bob.sync.login({ email: 'alice2@exemple.fr', password: 'mauvais-mdp' })).rejects.toThrow(/incorrect/);
    await expect(alice.sync.login({ email: 'alice2@exemple.fr', password: 'mauvais-mdp' })).rejects.toThrow(/incorrect/);

    await bob.sync.register({ email: 'bob@exemple.fr', password: 'motdepasse123', name: 'Bob' });
    bob.engine().projects.create({ name: 'Projet Bob' });
    await bob.sync.syncNow('test');
    await bob.sync.syncNow('test');
    const bobNames = bob.engine().projects.list().map((p) => p.name);
    expect(bobNames).toEqual(['Projet Bob']);
    expect(bobNames).not.toContain('Secret Alice');
    // Alice n'a pas reçu les données de Bob.
    await alice.sync.syncNow('test');
    expect(alice.engine().projects.list().map((p) => p.name)).toEqual(['Secret Alice']);

    // Perte de connexion : le logiciel reste utilisable et repasse « hors ligne ».
    await cloud.close();
    const offline = await alice.sync.syncNow('test');
    expect(offline.signedIn).toBe(true);
    expect(offline.phase).toBe('offline');
    expect(offline.lastError).toBeTruthy();
    expect(alice.engine().projects.list().map((p) => p.name)).toEqual(['Secret Alice']);
    // Une modification locale faite hors ligne part dès le retour du serveur.
    alice.engine().projects.create({ name: 'Créé hors ligne' });
    cloud = createCloudServer({ dataDir: serverDir, quiet: true });
    await cloud.listen(port, '127.0.0.1');
    const back = await alice.sync.syncNow('test');
    expect(back.phase).toBe('synced');
    const aliceAgain = device('iso-alice-2');
    await aliceAgain.sync.login({ email: 'alice2@exemple.fr', password: 'motdepasse123' });
    const aliceNames = aliceAgain.engine().projects.list().map((p) => p.name);
    expect(aliceNames).toContain('Créé hors ligne');
    expect(aliceNames).toContain('Secret Alice');
    expect(aliceNames).not.toContain('Projet Bob');
  });

  it('valide les requêtes du serveur (inscription, session, fichiers, table inconnue)', async () => {
    const health = await fetch(`${url}/api/health`).then((r) => r.json() as any);
    expect(health.ok).toBe(true);

    expect((await post(url, '/api/auth/register', { email: 'pas-un-email', password: 'motdepasse123' })).status).toBe(400);
    // Séquences d’échappement / caractères de contrôle dans l’e-mail : refusés.
    expect((await post(url, '/api/auth/register', { email: 'a\u001b[31m@exemple.fr', password: 'motdepasse123' })).status).toBe(400);
    expect((await post(url, '/api/auth/register', { email: 'ligne\n@exemple.fr', password: 'motdepasse123' })).status).toBe(400);
    // Nom contenant des caractères de contrôle et de direction : nettoyé avant enregistrement.
    const regName = await post(url, '/api/auth/register', {
      email: 'nom-propre@exemple.fr',
      password: 'motdepasse123',
      name: '  Alice\u001b[2J\u001b]52;c;AAAA\u0007  Martin\u202e ',
    });
    expect(regName.status).toBe(201);
    expect(regName.json.user.name).toContain('Alice');
    expect(regName.json.user.name).toContain('Martin');
    expect(regName.json.user.name).not.toMatch(/[\x00-\x1f\x7f-\x9f\u202a-\u202e]/);
    expect((await post(url, '/api/auth/register', { email: 'ok@exemple.fr', password: 'court' })).status).toBe(400);
    const reg = await post(url, '/api/auth/register', { email: 'ok@exemple.fr', password: 'motdepasse123', name: 'Ok' });
    expect(reg.status).toBe(201);
    const token: string = reg.json.token;
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect((await post(url, '/api/auth/register', { email: 'ok@exemple.fr', password: 'motdepasse123' })).status).toBe(409);
    expect((await post(url, '/api/auth/login', { email: 'ok@exemple.fr', password: 'mauvais-mdp' })).status).toBe(401);

    const me = await fetch(`${url}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
    expect(me.status).toBe(200);
    expect((await me.json() as any).user.email).toBe('ok@exemple.fr');

    // Sans jeton : refusé.
    expect((await post(url, '/api/sync', { since: 0, changes: [] })).status).toBe(401);
    // Table inconnue : refusée.
    const badTable = await post(url, '/api/sync', { deviceId: 'device-test-1', since: 0, changes: [{ table: 'sqlite_master', key: '1', op: 'upsert', data: { a: 1 }, updatedAt: new Date().toISOString() }] }, token);
    expect(badTable.status).toBe(400);

    // Chemin de fichier interdit.
    const badFile = await fetch(`${url}/api/files?path=${encodeURIComponent('../evil.txt')}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
      body: 'x',
    });
    expect(badFile.status).toBe(400);

    // Fichier valide : aller-retour.
    const rel = 'documents/123-test.txt';
    const put = await fetch(`${url}/api/files?path=${encodeURIComponent(rel)}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
      body: 'contenu serveur',
    });
    expect(put.status).toBe(200);
    const get = await fetch(`${url}/api/files?path=${encodeURIComponent(rel)}`, { headers: { Authorization: `Bearer ${token}` } });
    expect(get.status).toBe(200);
    expect(await get.text()).toBe('contenu serveur');
    // Un autre compte ne peut pas lire ce fichier.
    const other = await post(url, '/api/auth/register', { email: 'autre@exemple.fr', password: 'motdepasse123' });
    const otherGet = await fetch(`${url}/api/files?path=${encodeURIComponent(rel)}`, { headers: { Authorization: `Bearer ${other.json.token}` } });
    expect(otherGet.status).toBe(404);

    // Déconnexion : la session n'est plus valide.
    const logout = await post(url, '/api/auth/logout', {}, token);
    expect(logout.status).toBe(200);
    expect((await fetch(`${url}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })).status).toBe(401);
  });

  it('rattrape un compte de plus de 2 000 lignes sans perdre les enfants quand le parent arrive dans une page ultérieure', async () => {
    const a = device('gros-a');
    await a.sync.register({ email: 'gros@exemple.fr', password: 'motdepasse123', name: 'Gros' });
    const engA = a.engine();
    const project = engA.projects.create({ name: 'Gros projet' });
    const now = new Date().toISOString();
    const insert = engA.db.raw.prepare(
      'INSERT INTO transactions (project_id, type, category, label, amount, date, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    const TOTAL = 2100;
    engA.db.transaction(() => {
      for (let i = 0; i < TOTAL; i += 1) {
        insert.run(project.id, i % 2 === 0 ? 'expense' : 'income', 'Test', `Ligne ${i}`, 10 + i, todayStr(), '', now, now);
      }
    });
    // Premier envoi : le projet est enregistré avant ses transactions.
    await a.sync.syncNow('test');
    expect(a.sync.getState().phase).toBe('synced');
    // Puis le projet est modifié : son server_seq devient postérieur à celui de ses 2 100 transactions.
    engA.projects.update(project.id, { name: 'Gros projet (modifié)' });
    await a.sync.syncNow('test');
    expect(a.engine().tracking.listTransactions({ projectId: project.id }).length).toBe(TOTAL);

    // Nouvel appareil : le rattrapage arrive sur plusieurs pages, le projet dans la dernière.
    const c = device('gros-c');
    const stateC = await c.sync.login({ email: 'gros@exemple.fr', password: 'motdepasse123' });
    expect(stateC.phase).toBe('synced');
    const engC = c.engine();
    expect(engC.projects.list().find((p) => p.id === project.id)?.name).toBe('Gros projet (modifié)');
    expect(engC.tracking.listTransactions({ projectId: project.id }).length).toBe(TOTAL);

    // Rien n'a été supprimé côté serveur ni sur l'appareil A après une nouvelle synchronisation.
    await a.sync.syncNow('test');
    await c.sync.syncNow('test');
    expect(a.engine().tracking.listTransactions({ projectId: project.id }).length).toBe(TOTAL);
    expect(c.engine().tracking.listTransactions({ projectId: project.id }).length).toBe(TOTAL);
    const row = c.engine().db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions WHERE project_id = ?', project.id);
    expect(row?.n).toBe(TOTAL);
  }, 60_000);

  it('ne ressuscite pas une suppression locale en attente lorsqu’une modification distante arrive', async () => {
    const a = device('suppr-a');
    const b = device('suppr-b');
    await a.sync.register({ email: 'suppr@exemple.fr', password: 'motdepasse123' });
    await b.sync.login({ email: 'suppr@exemple.fr', password: 'motdepasse123' });
    const project = a.engine().projects.create({ name: 'Projet jalons' });
    const milestone = a.engine().projects.saveMilestone({ projectId: project.id, name: 'Jalon à supprimer' });
    await a.sync.syncNow('test');
    await b.sync.syncNow('test');
    expect(b.engine().projects.listMilestones(project.id).some((m) => m.id === milestone.id)).toBe(true);

    // B supprime le jalon hors ligne (pas encore synchronisé).
    b.engine().projects.deleteMilestone(milestone.id);
    // A modifie le même jalon et synchronise avant B.
    await wait(25);
    a.engine().projects.saveMilestone({ id: milestone.id, projectId: project.id, name: 'Jalon renommé sur A' });
    await a.sync.syncNow('test');

    // B synchronise : la modification distante ne doit pas ressusciter le jalon supprimé localement.
    await b.sync.syncNow('test');
    expect(b.sync.getState().phase).toBe('synced');
    expect(b.engine().projects.listMilestones(project.id).some((m) => m.id === milestone.id)).toBe(false);
    // La suppression se propage à A.
    await a.sync.syncNow('test');
    expect(a.engine().projects.listMilestones(project.id).some((m) => m.id === milestone.id)).toBe(false);
  });

  it('ignore les fichiers de plus de 100 Mo sans bloquer la synchronisation', async () => {
    const a = device('gros-fichier-a');
    await a.sync.register({ email: 'fichier@exemple.fr', password: 'motdepasse123' });
    const engA = a.engine();
    const project = engA.projects.create({ name: 'Projet fichier' });
    const rel = 'documents/fichier-volumineux.bin';
    const abs = engA.resolveManaged(rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const fd = fs.openSync(abs, 'w');
    fs.ftruncateSync(fd, 101 * 1024 * 1024);
    fs.closeSync(fd);
    engA.db.insert('documents', {
      projectId: project.id,
      name: 'fichier-volumineux.bin',
      type: 'file',
      filePath: rel,
      fileSize: 101 * 1024 * 1024,
      createdAt: new Date().toISOString(),
    });

    await a.sync.syncNow('test');
    const state = a.sync.getState();
    expect(state.phase).toBe('synced');
    expect(state.lastError).toContain('dépasse 100 Mo');
    // Les autres données sont bien synchronisées et la synchronisation suivante reste fonctionnelle.
    const again = await a.sync.syncNow('test');
    expect(again.phase).toBe('synced');
    const b = device('gros-fichier-b');
    await b.sync.login({ email: 'fichier@exemple.fr', password: 'motdepasse123' });
    expect(b.engine().projects.list().some((x) => x.id === project.id)).toBe(true);
  });

  it('sauvegarde automatiquement la base du serveur, limite les sauvegardes et purge le compte supprimé', async () => {
    const dir = path.join(tmp, 'srv-backup');
    const srv = createCloudServer({ dataDir: dir, quiet: true, autoBackup: true, backupIntervalMs: 40, backupKeep: 2 });
    try {
      const info = await srv.listen(0, '127.0.0.1');
      const reg = await post(info.url, '/api/auth/register', { email: 'backup@exemple.fr', password: 'motdepasse123' });
      expect(reg.status).toBe(201);
      const token = reg.json.token;
      const push = await post(
        info.url,
        '/api/sync',
        {
          deviceId: 'device-backup-1',
          since: 0,
          changes: [{ table: 'projects', key: '1', op: 'upsert', data: { id: 1, name: 'Projet sauvegardé' }, updatedAt: new Date().toISOString() }],
        },
        token,
      );
      expect(push.status).toBe(200);
      await wait(260);
      const bdir = path.join(dir, 'backups');
      const files = fs
        .readdirSync(bdir)
        .filter((f) => /^pilotis-cloud-.*\.db$/.test(f))
        .sort();
      expect(files.length).toBeGreaterThanOrEqual(1);
      expect(files.length).toBeLessThanOrEqual(2);
      // La sauvegarde la plus récente est une base SQLite valide contenant le compte et sa ligne.
      const check = new DatabaseSync(path.join(bdir, files[files.length - 1]), { readOnly: true });
      try {
        const integrity = check.prepare('PRAGMA integrity_check').get() as any;
        expect(integrity.integrity_check).toBe('ok');
        expect((check.prepare('SELECT COUNT(*) AS n FROM sync_users').get() as any).n).toBe(1);
        expect((check.prepare('SELECT COUNT(*) AS n FROM sync_rows').get() as any).n).toBe(1);
      } finally {
        check.close();
      }
      // Suppression du compte : les sauvegardes ne doivent plus contenir aucune donnée du compte.
      const del = await post(info.url, '/api/auth/delete', { password: 'motdepasse123' }, token);
      expect(del.status).toBe(200);
    } finally {
      await srv.close();
    }
    const bdir = path.join(dir, 'backups');
    const after = fs
      .readdirSync(bdir)
      .filter((f) => /^pilotis-cloud-.*\.db$/.test(f))
      .sort();
    expect(after.length).toBeGreaterThanOrEqual(1);
    // D'éventuelles sauvegardes plus récentes (vides) peuvent s'ajouter ; toutes doivent être purgées.
    for (const f of after) {
      const check = new DatabaseSync(path.join(bdir, f), { readOnly: true });
      try {
        expect((check.prepare('SELECT COUNT(*) AS n FROM sync_users').get() as any).n).toBe(0);
        expect((check.prepare('SELECT COUNT(*) AS n FROM sync_rows').get() as any).n).toBe(0);
      } finally {
        check.close();
      }
    }
  });

  it('limite les tentatives d’authentification par adresse e-mail sans bloquer les autres comptes', async () => {
    for (let i = 0; i < 41; i += 1) {
      const r = await post(url, '/api/auth/login', { email: 'cible@exemple.fr', password: 'mauvais-mdp' });
      expect(r.status).toBe(i < 40 ? 401 : 429);
    }
    // Une autre adresse (autre utilisateur derrière le même reverse proxy) n’est pas bloquée.
    const other = await post(url, '/api/auth/login', { email: 'autre-personne@exemple.fr', password: 'mauvais-mdp' });
    expect(other.status).toBe(401);
  }, 30_000);

  it('change le mot de passe, déconnecte les autres appareils et supprime le compte', async () => {
    const a = device('sec-a');
    const b = device('sec-b');
    await a.sync.register({ email: 'securite@exemple.fr', password: 'motdepasse123', name: 'Sécu' });
    const project = a.engine().projects.create({ name: 'Projet secret' });
    await a.sync.syncNow('test');
    await b.sync.login({ email: 'securite@exemple.fr', password: 'motdepasse123' });
    expect(b.engine().projects.list().some((p) => p.id === project.id)).toBe(true);

    // Mauvais mot de passe actuel ou nouveau mot de passe trop court : refusé, session conservée.
    await expect(a.sync.changePassword({ currentPassword: 'mauvais-mdp', newPassword: 'nouveau-mdp-456' })).rejects.toThrow(/actuel incorrect/);
    await expect(a.sync.changePassword({ currentPassword: 'motdepasse123', newPassword: 'court' })).rejects.toThrow(/au moins 8 caractères/);
    expect(a.sync.getState().signedIn).toBe(true);

    // Modification réussie : l'ancien mot de passe ne fonctionne plus, le nouveau oui.
    const afterChange = await a.sync.changePassword({ currentPassword: 'motdepasse123', newPassword: 'nouveau-mdp-456' });
    expect(afterChange.signedIn).toBe(true);
    const other = device('sec-other');
    await expect(other.sync.login({ email: 'securite@exemple.fr', password: 'motdepasse123' })).rejects.toThrow(/incorrect/);
    // L'autre appareil déjà connecté (B) est déconnecté à sa prochaine synchronisation.
    const bState = await b.sync.syncNow('test');
    expect(bState.signedIn).toBe(false);
    expect(bState.lastError).toMatch(/expiré/i);

    // Un appareil se connecte avec le nouveau mot de passe et retrouve les données.
    const c = device('sec-c');
    const cState = await c.sync.login({ email: 'securite@exemple.fr', password: 'nouveau-mdp-456' });
    expect(cState.phase).toBe('synced');
    expect(c.engine().projects.list().some((p) => p.name === 'Projet secret')).toBe(true);

    // Fichier géré envoyé au serveur pour vérifier sa suppression avec le compte.
    const src = path.join(tmp, 'secret.txt');
    fs.writeFileSync(src, 'contenu privé', 'utf8');
    c.engine().content.addDocumentFromPath(src, { projectId: project.id });
    await c.sync.syncNow('test');
    expect(fs.existsSync(path.join(serverDir, 'files', cState.user!.id))).toBe(true);

    // Suppression du compte : mauvais mot de passe refusé, bon mot de passe accepté.
    await expect(c.sync.deleteAccount({ password: 'incorrect' })).rejects.toThrow(/incorrect/i);
    expect(c.sync.getState().signedIn).toBe(true);
    const deleted = await c.sync.deleteAccount({ password: 'nouveau-mdp-456' });
    expect(deleted.signedIn).toBe(false);
    expect(deleted.phase).toBe('signed_out');
    expect(c.engine().projects.list().length).toBe(0);
    // Les fichiers du compte sont supprimés côté serveur.
    expect(fs.existsSync(path.join(serverDir, 'files', cState.user!.id))).toBe(false);

    // Le compte n'existe plus : connexion refusée, réinscription possible sans les anciennes données.
    await expect(other.sync.login({ email: 'securite@exemple.fr', password: 'nouveau-mdp-456' })).rejects.toThrow(/incorrect/);
    const fresh = device('sec-fresh');
    await fresh.sync.register({ email: 'securite@exemple.fr', password: 'motdepasse123' });
    expect(fresh.engine().projects.list().length).toBe(0);
    expect((await fresh.sync.getState()).phase).toBe('synced');
  });

  it('liste les appareils connectés et permet d’en déconnecter un ou tous les autres', async () => {
    const a = device('dev-a');
    const b = device('dev-b');
    const c = device('dev-c');
    await a.sync.register({ email: 'appareils@exemple.fr', password: 'motdepasse123', name: 'Camille' });
    await b.sync.login({ email: 'appareils@exemple.fr', password: 'motdepasse123' });
    expect(b.sync.getState().signedIn).toBe(true);

    const listA = await a.sync.listSessions();
    expect(listA.length).toBe(2);
    expect(listA.filter((s) => s.current).length).toBe(1);
    // Le nom lisible de l’appareil est renseigné (nom de l’ordinateur · système).
    expect(listA.every((s) => s.label.length > 0)).toBe(true);
    const otherOnA = listA.find((s) => !s.current)!;
    expect(otherOnA).toBeTruthy();

    // Déconnecter l’autre appareil : sa session est révoquée à sa prochaine synchronisation.
    expect((await a.sync.revokeSessions({ deviceId: otherOnA.deviceId })).revoked).toBe(1);
    const bState = await b.sync.syncNow('test');
    expect(bState.signedIn).toBe(false);
    expect(bState.lastError).toMatch(/expiré/i);
    expect((await a.sync.syncNow('test')).signedIn).toBe(true);
    expect((await a.sync.listSessions()).length).toBe(1);

    // « Déconnecter les autres appareils » conserve l’appareil courant.
    await c.sync.login({ email: 'appareils@exemple.fr', password: 'motdepasse123' });
    expect((await a.sync.listSessions()).length).toBe(2);
    expect((await a.sync.revokeSessions({ allOthers: true })).revoked).toBe(1);
    const cState = await c.sync.syncNow('test');
    expect(cState.signedIn).toBe(false);
    const after = await a.sync.listSessions();
    expect(after.length).toBe(1);
    expect(after[0].current).toBe(true);
    expect((await a.sync.syncNow('test')).signedIn).toBe(true);

    // Un autre compte ne peut ni voir ni révoquer les appareils de ce compte.
    const d = device('dev-d');
    await d.sync.register({ email: 'autre-compte@exemple.fr', password: 'motdepasse123' });
    expect((await d.sync.listSessions()).length).toBe(1);
    const tokenD = JSON.parse(fs.readFileSync(path.join(tmp, 'dev-d', 'userData', 'sync.json'), 'utf8')).session.token;
    const cross = await post(url, '/api/auth/sessions/revoke', { deviceId: after[0].deviceId }, tokenD);
    expect(cross.status).toBe(200);
    expect(cross.json.revoked).toBe(0);
    expect((await a.sync.syncNow('test')).signedIn).toBe(true);

    // Requêtes invalides ou non authentifiées.
    const noAuth = await fetch(`${url}/api/auth/sessions`);
    expect(noAuth.status).toBe(401);
    const tokenA = JSON.parse(fs.readFileSync(path.join(tmp, 'dev-a', 'userData', 'sync.json'), 'utf8')).session.token;
    const bad = await post(url, '/api/auth/sessions/revoke', {}, tokenA);
    expect(bad.status).toBe(400);
  });

  it('réinitialise un mot de passe oublié côté serveur et liste les comptes (commandes d’administration)', async () => {
    const a = device('reset-a');
    const b = device('reset-b');
    await a.sync.register({ email: 'oubli@exemple.fr', password: 'ancien-mdp-123', name: 'Oubli' });
    const project = a.engine().projects.create({ name: 'Projet conservé' });
    await a.sync.syncNow('test');
    await b.sync.login({ email: 'oubli@exemple.fr', password: 'ancien-mdp-123' });
    expect(b.engine().projects.list().some((p) => p.id === project.id)).toBe(true);

    // Erreurs explicites.
    expect(() => resetAccountPassword(serverDir, 'inconnu@exemple.fr', 'nouveau-mdp-456')).toThrow(/Aucun compte/);
    expect(() => resetAccountPassword(serverDir, 'oubli@exemple.fr', 'court')).toThrow(/au moins 8 caractères/);
    expect(() => listServerAccounts(path.join(tmp, 'dossier-vide'))).toThrow(/Aucune base/);

    const accounts = listServerAccounts(serverDir);
    expect(accounts.length).toBe(1);
    expect(accounts[0]).toMatchObject({ email: 'oubli@exemple.fr', name: 'Oubli' });
    expect(accounts[0].sessions).toBe(2);
    expect(accounts[0].devices).toBe(2);
    expect(accounts[0].rows).toBeGreaterThanOrEqual(1);

    // Réinitialisation : toutes les sessions sont révoquées, ancien mot de passe refusé, données intactes.
    const result = resetAccountPassword(serverDir, 'Oubli@Exemple.fr', 'nouveau-mdp-456');
    expect(result.email).toBe('oubli@exemple.fr');
    expect(result.revokedSessions).toBe(2);
    expect((await a.sync.syncNow('test')).signedIn).toBe(false);
    expect((await b.sync.syncNow('test')).signedIn).toBe(false);
    const fresh = device('reset-fresh');
    await expect(fresh.sync.login({ email: 'oubli@exemple.fr', password: 'ancien-mdp-123' })).rejects.toThrow(/incorrect/);
    const login = await fresh.sync.login({ email: 'oubli@exemple.fr', password: 'nouveau-mdp-456' });
    expect(login.phase).toBe('synced');
    expect(fresh.engine().projects.list().some((p) => p.id === project.id && p.name === 'Projet conservé')).toBe(true);
    const after = listServerAccounts(serverDir);
    expect(after[0].sessions).toBe(1);
    expect(after[0].devices).toBe(3);

    // Commandes en ligne de commande (aide, liste, réinitialisation via variable d’environnement).
    const out: string[] = [];
    const errs: string[] = [];
    const io: CliIO = {
      dataDir: serverDir,
      stdout: { write: (chunk: string) => { out.push(chunk); return true; } } as any,
      stderr: { write: (chunk: string) => { errs.push(chunk); return true; } } as any,
    };
    expect(await runCli(['--help'], io)).toBe(0);
    expect(out.join('')).toContain('reset-password');
    out.length = 0;
    expect(await runCli(['list-accounts'], io)).toBe(0);
    expect(out.join('')).toContain('oubli@exemple.fr');
    expect(out.join('')).toContain('appareil(s) enregistré(s)');
    out.length = 0;
    // Défense en profondeur : même un nom déjà présent en base avec des séquences d’échappement
    // est nettoyé avant d’être écrit dans le terminal de l’administrateur.
    cloud.db.prepare('UPDATE sync_users SET name = ? WHERE email = ?').run('Evil\u001b[2J\u001b]52;c;AAAA\u0007', 'oubli@exemple.fr');
    expect(await runCli(['list-accounts'], io)).toBe(0);
    const listedLines = out.join('').split('\n');
    expect(listedLines.some((line) => line.includes('Evil'))).toBe(true);
    for (const line of listedLines) expect(line).not.toMatch(/[\x00-\x1f\x7f-\x9f\u202a-\u202e]/);
    expect(displaySafe('Alice\u001b[2J\u001b]52;c;AAAA\u0007')).not.toMatch(/[\x00-\x1f\x7f-\x9f]/);
    cloud.db.prepare('UPDATE sync_users SET name = ? WHERE email = ?').run('Oubli', 'oubli@exemple.fr');
    out.length = 0;
    process.env.PILOTIS_NEW_PASSWORD = 'mdp-cli-123456';
    try {
      expect(await runCli(['reset-password', 'oubli@exemple.fr'], io)).toBe(0);
      expect(out.join('')).toContain('Mot de passe réinitialisé');
      expect(out.join('')).toContain('session(s) déconnectée(s)');
      expect(await runCli(['reset-password'], io)).toBe(1);
      expect(errs.join('')).toContain('Usage');
      expect(await runCli(['commande-inconnue'], io)).toBe(1);
    } finally {
      delete process.env.PILOTIS_NEW_PASSWORD;
    }
    expect((await a.sync.syncNow('test')).signedIn).toBe(false);
    const cliLogin = await post(url, '/api/auth/login', { email: 'oubli@exemple.fr', password: 'mdp-cli-123456' });
    expect(cliLogin.status).toBe(200);

    // Compte inconnu : la commande échoue avant de demander un mot de passe (aucune saisie attendue).
    out.length = 0;
    errs.length = 0;
    const unknownTty = new FakeTty();
    const unknownIO: CliIO = { dataDir: serverDir, stdin: unknownTty as any, stdout: io.stdout, stderr: io.stderr };
    expect(await runCli(['reset-password', 'inconnu@exemple.fr'], unknownIO)).toBe(1);
    expect(errs.join('')).toContain('Aucun compte');

    // Terminal interactif : saisie masquée, flèche gauche ignorée, retour arrière effectif, confirmation.
    out.length = 0;
    errs.length = 0;
    const tty = new FakeTty();
    const ttyIO: CliIO = { dataDir: serverDir, stdin: tty as any, stdout: io.stdout, stderr: io.stderr };
    const pending = runCli(['reset-password', 'oubli@exemple.fr'], ttyIO);
    await wait(30);
    expect(out.join('')).toContain('Nouveau mot de passe');
    expect(out.join('')).not.toContain('Confirmez');
    tty.send('tty-mdp-AB');
    tty.send('\u001b[D'); // flèche gauche : ignorée (ne doit pas ajouter « [D »)
    tty.send('\u007f'); // retour arrière : efface « B »
    tty.send('C');
    tty.send('\r');
    await wait(30);
    expect(out.join('')).toContain('Confirmez le nouveau mot de passe');
    // Le mot de passe n’est jamais affiché en clair.
    expect(out.join('')).not.toContain('tty-mdp-AC');
    tty.send('tty-mdp-AC\r');
    expect(await pending).toBe(0);
    expect(out.join('')).toContain('Mot de passe réinitialisé');
    expect(out.join('')).toContain('session(s) déconnectée(s)');
    expect(tty.isRaw).toBe(false);
    const ttyLogin = await post(url, '/api/auth/login', { email: 'oubli@exemple.fr', password: 'tty-mdp-AC' });
    expect(ttyLogin.status).toBe(200);

    // Confirmation différente : refusée, mot de passe inchangé.
    out.length = 0;
    errs.length = 0;
    const mismatch = new FakeTty();
    const mismatchIO: CliIO = { dataDir: serverDir, stdin: mismatch as any, stdout: io.stdout, stderr: io.stderr };
    const pendingMismatch = runCli(['reset-password', 'oubli@exemple.fr'], mismatchIO);
    await wait(30);
    mismatch.send('premier-mdp-1\r');
    await wait(30);
    mismatch.send('second-mdp-22\r');
    expect(await pendingMismatch).toBe(1);
    expect(errs.join('')).toContain('ne correspondent pas');
    const stillWorks = await post(url, '/api/auth/login', { email: 'oubli@exemple.fr', password: 'tty-mdp-AC' });
    expect(stillWorks.status).toBe(200);
  });

  it('fait évoluer une base serveur existante (ajout du nom des appareils)', async () => {
    const dir = path.join(tmp, 'legacy');
    fs.mkdirSync(dir, { recursive: true });
    const legacy = new DatabaseSync(path.join(dir, 'pilotis-cloud.db'));
    legacy.exec(
      'CREATE TABLE sync_devices (user_id TEXT NOT NULL, device_id TEXT NOT NULL, slot INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (user_id, device_id), UNIQUE (user_id, slot));',
    );
    legacy.close();
    const srv = createCloudServer({ dataDir: dir, quiet: true });
    try {
      const cols = (srv.db.prepare('PRAGMA table_info(sync_devices)').all() as { name: string }[]).map((c) => c.name);
      expect(cols).toContain('label');
    } finally {
      await srv.close();
    }
  });
});
