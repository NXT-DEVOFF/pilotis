import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dialog, shell } from 'electron';
import { Engine } from '../electron/engine';
import { createRoutes, type AccountService, type AppHost, type AppPaths } from '../electron/api';

vi.mock('electron', () => ({
  BrowserWindow: class {},
  clipboard: { writeText: vi.fn() },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  shell: {
    openExternal: vi.fn(async () => {}),
    openPath: vi.fn(async () => ''),
    showItemInFolder: vi.fn(),
  },
}));

describe('Pilotis — routes API', () => {
  let dir: string;
  let paths: AppPaths;
  let engine: Engine;
  let host: AppHost;
  let routes: Record<string, (...args: any[]) => any>;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilotis-api-'));
    paths = {
      userData: dir,
      configFile: path.join(dir, 'config.json'),
      dataDir: path.join(dir, 'data'),
      backupDir: path.join(dir, 'backups'),
      dbPath: path.join(dir, 'data', 'pilotis.db'),
      docsDir: path.join(dir, 'data', 'fichiers'),
      initialDbPath: path.join(dir, 'initial.db'),
      docsFolder: path.join(dir, 'Documents'),
    };
    const open = () => {
      const e = new Engine({ dbPath: paths.dbPath, docsDir: paths.docsDir });
      e.suppressNotifications = true;
      return e;
    };
    engine = open();
    host = {
      getEngine: () => engine,
      closeEngine: () => engine.close(),
      openEngine: () => {
        engine = open();
        return engine;
      },
      relaunch: () => {},
      getWindow: () => null,
      getPaths: () => paths,
      setBackupDir: (d) => {
        paths.backupDir = d;
      },
      setDataDir: (d) => {
        paths.dataDir = d;
      },
      getVersion: () => '1.3.0',
      isDev: () => false,
    };
    routes = createRoutes(host);
    vi.mocked(shell.openExternal).mockClear();
  });

  afterEach(() => {
    try {
      engine.close();
    } catch {
      /* ignore */
    }
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  it('phases.listAll renvoie les statistiques de chaque phase', () => {
    const p = engine.projects.create({ name: 'Projet API' });
    const ph = engine.projects.savePhase({ projectId: p.id, name: 'Phase API' });
    const t = engine.tasks.save({ projectId: p.id, phaseId: ph.id, name: 'Tâche API' });
    engine.tasks.save({ id: t.id, projectId: p.id, phaseId: ph.id, name: 'Tâche API', status: 'done' });
    const rows = routes['phases.listAll']();
    const row = rows.find((x: any) => x.id === ph.id);
    expect(row).toBeTruthy();
    expect(row.projectName).toBe('Projet API');
    expect(row.taskCount).toBe(1);
    expect(row.doneCount).toBe(1);
    expect(row.progress).toBe(100);
  });

  it('documents.open refuse les schémas non http(s) et ouvre les liens valides', async () => {
    const p = engine.projects.create({ name: 'Liens API' });
    const now = new Date().toISOString();
    const badId = engine.db.insert('documents', {
      projectId: p.id,
      name: 'Lien dangereux',
      type: 'link',
      externalUrl: 'javascript:alert(1)',
      createdAt: now,
    });
    await expect(routes['documents.open'](badId)).rejects.toThrow(/http et https/);
    expect(shell.openExternal).not.toHaveBeenCalled();

    const good = engine.content.addDocumentLink({ projectId: p.id, name: 'Site', url: 'example.com' });
    await routes['documents.open'](good.id);
    expect(shell.openExternal).toHaveBeenCalledWith('https://example.com/');
  });

  it('crée une sauvegarde cohérente et restaure son contenu', async () => {
    const p = engine.projects.create({ name: 'Avant sauvegarde' });
    const backup = routes['system.createBackup']();
    expect(fs.existsSync(backup.path)).toBe(true);
    const check = new DatabaseSync(backup.path, { readOnly: true });
    const integrity = check.prepare('PRAGMA integrity_check').all() as any[];
    expect(integrity[0].integrity_check).toBe('ok');
    check.close();

    engine.projects.create({ name: 'Après sauvegarde' });
    expect(engine.projects.list().some((x) => x.name === 'Après sauvegarde')).toBe(true);

    await routes['system.restoreBackup'](backup.fileName);
    const restored = host.getEngine().projects.list();
    expect(restored.some((x) => x.id === p.id && x.name === 'Avant sauvegarde')).toBe(true);
    expect(restored.some((x) => x.name === 'Après sauvegarde')).toBe(false);
    await expect(routes['system.restoreBackup']('../evil.db')).rejects.toThrow(/invalide/);
  });

  it('prévient la synchronisation après restauration et refuse l’import local pendant qu’un compte est connecté', async () => {
    let signedIn = true;
    const onLocalDataReplaced = vi.fn();
    const syncStub: AccountService = {
      getState: () => ({ signedIn } as any),
      register: async () => ({}) as any,
      login: async () => ({}) as any,
      logout: async () => ({}) as any,
      syncNow: async () => ({}) as any,
      changePassword: async () => ({}) as any,
      deleteAccount: async () => ({}) as any,
      listSessions: async () => [],
      revokeSessions: async () => ({ revoked: 0 }),
      onLocalDataReplaced,
    };
    const syncedRoutes = createRoutes(host, syncStub);

    // Import d'archive locale refusé tant qu'un compte est connecté, sans ouvrir de dialogue.
    vi.mocked(dialog.showOpenDialog).mockClear();
    await expect(syncedRoutes['system.importAll']()).rejects.toThrow(/Déconnectez-vous/);
    expect(dialog.showOpenDialog).not.toHaveBeenCalled();

    // Restauration d'une sauvegarde : la synchronisation est prévenue pour relancer un rattrapage complet.
    const backup = routes['system.createBackup']();
    await syncedRoutes['system.restoreBackup'](backup.fileName);
    expect(onLocalDataReplaced).toHaveBeenCalledTimes(1);

    // Hors connexion, l'import n'est plus bloqué par la synchronisation.
    signedIn = false;
    await expect(syncedRoutes['system.importAll']()).rejects.toThrow();
    expect(dialog.showOpenDialog).toHaveBeenCalled();
  });

  it('notifications.unreadCount reflète les notifications non lues sans charger la liste', () => {
    expect(routes['notifications.unreadCount']()).toBe(0);
    const created = engine.notify({ type: 'info', title: 'Test', message: 'Notification de test' });
    expect(created).toBeTruthy();
    expect(routes['notifications.unreadCount']()).toBe(1);
    routes['notifications.markRead'](created!.id);
    expect(routes['notifications.unreadCount']()).toBe(0);
  });

  it('refuse de restaurer une sauvegarde corrompue sans perdre la base courante', async () => {
    const p = engine.projects.create({ name: 'Base courante' });
    fs.mkdirSync(paths.backupDir, { recursive: true });
    const bad = path.join(paths.backupDir, 'pilotis-backup-corrompue.db');
    fs.writeFileSync(bad, 'pas une base sqlite');
    await expect(routes['system.restoreBackup']('pilotis-backup-corrompue.db')).rejects.toThrow(/invalide/);
    expect(host.getEngine().projects.list().some((x) => x.id === p.id)).toBe(true);
  });
});
