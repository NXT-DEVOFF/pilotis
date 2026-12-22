import { BrowserWindow, clipboard, dialog, shell } from 'electron';
import AdmZip from 'adm-zip';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Engine } from './engine';
import type { TeraBoxService } from './terabox';
import { DEFAULT_TERABOX_FOLDER } from './terabox';
import { loadDemoData } from './demo';
import { nowIso, todayStr } from '../shared/date';
import type {
  AutomationRuleInput,
  DocumentImportPayload,
  DocumentLinkPayload,
  DocumentUpdatePayload,
  ManualTimePayload,
  MilestoneInput,
  NoteInput,
  ObjectiveInput,
  PhaseInput,
  RiskInput,
  SavedSearchInput,
  TaskDetailData,
  TemplateInput,
  TransactionInput,
  TrashRef,
  ProjectListOptions,
} from '../shared/api';
import type {
  AppSettings,
  BackupInfo,
  BootstrapData,
  Phase,
  ProjectInput,
  SystemInfo,
  TaskInput,
  TaskStatus,
  Priority,
  AccountAuthInput,
  AccountDeleteInput,
  AccountPasswordInput,
  AccountSession,
  AccountSessionRevokeInput,
  AccountSessionRevokeResult,
  AccountState,
  TeraBoxCredentialsInput,
  TeraBoxEntry,
  TeraBoxState,
} from '../shared/types';
import { signedOutAccountState } from '../shared/sync';

export interface AppPaths {
  userData: string;
  configFile: string;
  dataDir: string;
  backupDir: string;
  dbPath: string;
  docsDir: string;
  initialDbPath: string;
  docsFolder: string;
}

export interface AppHost {
  getEngine(): Engine;
  closeEngine(): void;
  openEngine(): Engine;
  relaunch: (delayMs?: number) => void;
  getWindow: () => BrowserWindow | null;
  getPaths: () => AppPaths;
  setBackupDir: (dir: string) => void;
  setDataDir: (dir: string) => void;
  getVersion: () => string;
  isDev: () => boolean;
}

export interface AccountService {
  getState(): AccountState;
  register(input: AccountAuthInput): Promise<AccountState>;
  login(input: AccountAuthInput): Promise<AccountState>;
  logout(): Promise<AccountState>;
  syncNow(reason?: string): Promise<AccountState>;
  changePassword(input: AccountPasswordInput): Promise<AccountState>;
  deleteAccount(input: AccountDeleteInput): Promise<AccountState>;
  listSessions(): Promise<AccountSession[]>;
  revokeSessions(input: AccountSessionRevokeInput): Promise<AccountSessionRevokeResult>;
  /** Prévenir le service de synchronisation qu'un remplacement local (restauration) a eu lieu. */
  onLocalDataReplaced?(): void;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function stamp(): string {
  const d = new Date();
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
}

function slugify(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 60) || 'projet'
  );
}

function safeBackupName(fileName: string): string {
  const base = path.basename(String(fileName || ''));
  if (base !== fileName || !base.startsWith('pilotis-') || !base.endsWith('.db')) {
    throw new Error('Nom de sauvegarde invalide.');
  }
  return base;
}

function validateDbFile(filePath: string): void {
  let db: any = null;
  try {
    const Ctor: any = DatabaseSync;
    db = new Ctor(filePath, { readOnly: true });
    const rows = db.prepare('PRAGMA integrity_check').all() as any[];
    const values = rows.map((r) => r.integrity_check ?? Object.values(r)[0]);
    if (!(values.length === 1 && values[0] === 'ok')) throw new Error('Le fichier SQLite est corrompu.');
    const table = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'projects'").get();
    if (!table) throw new Error('Ce fichier n’est pas une base de données Pilotis.');
  } catch (e: any) {
    throw new Error(`Base de données invalide : ${e.message}`);
  } finally {
    try {
      db?.close();
    } catch {
      /* ignore */
    }
  }
}

export function listBackupFiles(backupDir: string): BackupInfo[] {
  if (!fs.existsSync(backupDir)) return [];
  const files = fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('pilotis-') && f.endsWith('.db'))
    .map((fileName) => {
      const full = path.join(backupDir, fileName);
      const stat = fs.statSync(full);
      return { fileName, path: full, size: stat.size, createdAt: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.fileName.localeCompare(a.fileName));
  return files;
}

function uniqueBackupPath(backupDir: string, prefix: string): string {
  const base = `${prefix}-${stamp()}`;
  let candidate = path.join(backupDir, `${base}.db`);
  let i = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(backupDir, `${base}-${i}.db`);
    i += 1;
  }
  return candidate;
}

export function createBackupNow(host: AppHost, prefix = 'pilotis-backup', rotate = true): BackupInfo {
  const engine = host.getEngine();
  const paths = host.getPaths();
  fs.mkdirSync(paths.backupDir, { recursive: true });
  const dest = uniqueBackupPath(paths.backupDir, prefix);
  // VACUUM INTO produit une copie cohérente sans dépendre des fichiers WAL/SHM.
  try {
    const escaped = dest.replace(/'/g, "''");
    engine.db.raw.exec(`VACUUM INTO '${escaped}'`);
  } catch {
    try {
      fs.rmSync(dest, { force: true });
    } catch {
      /* ignore */
    }
    try {
      engine.db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      /* ignore */
    }
    fs.copyFileSync(paths.dbPath, dest);
  }
  const stat = fs.statSync(dest);
  const info: BackupInfo = {
    fileName: path.basename(dest),
    path: dest,
    size: stat.size,
    createdAt: stat.mtime.toISOString(),
  };
  if (rotate) {
    const settings = engine.getSettings();
    const keep = Math.max(1, Number(settings.autoBackupKeep) || 10);
    const backups = listBackupFiles(paths.backupDir).filter((b) => b.fileName.startsWith('pilotis-backup-') && !b.fileName.startsWith('pilotis-backup-avant'));
    for (const old of backups.slice(keep)) {
      try {
        fs.unlinkSync(old.path);
      } catch {
        /* ignore */
      }
    }
  }
  try {
    engine.updateSettings({ lastBackupAt: nowIso() });
  } catch {
    /* ignore */
  }
  return info;
}

function ensureDirEmptyForMigration(target: string): void {
  if (!fs.existsSync(target)) {
    fs.mkdirSync(target, { recursive: true });
    return;
  }
  const entries = fs.readdirSync(target);
  if (entries.length > 0) {
    throw new Error('Le dossier choisi n’est pas vide. Choisissez un dossier vide pour déplacer les données.');
  }
}


function emptyTeraBoxState(): TeraBoxState {
  return {
    configured: false,
    connected: false,
    clientId: '',
    appFolder: DEFAULT_TERABOX_FOLDER,
    userId: null,
    userName: null,
    vipType: null,
    quotaTotal: null,
    quotaUsed: null,
    expiresAt: null,
    lastError: null,
  };
}

export function createRoutes(host: AppHost, sync?: AccountService, terabox?: TeraBoxService | null): Record<string, (...args: any[]) => any> {
  const win = () => host.getWindow();
  const tb = (): TeraBoxService => {
    if (!terabox) throw new Error('Service TeraBox indisponible.');
    return terabox;
  };

  const routes: Record<string, (...args: any[]) => any> = {
    // ----------------------------------------------------------------
    // Démarrage
    // ----------------------------------------------------------------
    bootstrap: (): BootstrapData => {
      const engine = host.getEngine();
      const paths = host.getPaths();
      const projectsLite = engine.listSummaries('active').map((p) => ({ id: p.id, name: p.name, color: p.color, status: p.status }));
      return {
        settings: engine.getSettings(),
        config: { dataDir: paths.dataDir, backupDir: paths.backupDir, dbPath: paths.dbPath, version: host.getVersion(), isDev: host.isDev() },
        columns: engine.tasks.columns(),
        activeTimer: engine.tracking.activeTimer(),
        unreadNotifications: engine.notifications.unreadCount(),
        projectsLite,
        account: sync ? sync.getState() : signedOutAccountState(),
      };
    },

    // ----------------------------------------------------------------
    // Compte & synchronisation
    // ----------------------------------------------------------------
    'account.register': async (input: AccountAuthInput) => {
      if (!sync) throw new Error('Service de compte indisponible.');
      return sync.register(input ?? ({} as AccountAuthInput));
    },
    'account.login': async (input: AccountAuthInput) => {
      if (!sync) throw new Error('Service de compte indisponible.');
      return sync.login(input ?? ({} as AccountAuthInput));
    },
    'account.logout': async (): Promise<AccountState> => {
      if (!sync) throw new Error('Service de compte indisponible.');
      const state = await sync.logout();
      // Par confidentialité, la déconnexion de Pilotis retire aussi l'autorisation TeraBox de cet ordinateur.
      try {
        terabox?.disconnect();
      } catch {
        /* ignore */
      }
      return state;
    },
    'account.syncNow': async (): Promise<AccountState> => {
      if (!sync) return signedOutAccountState();
      return sync.syncNow('manual');
    },
    'account.status': (): AccountState => (sync ? sync.getState() : signedOutAccountState()),
    'account.changePassword': async (input: AccountPasswordInput) => {
      if (!sync) throw new Error('Service de compte indisponible.');
      return sync.changePassword(input ?? ({ currentPassword: '', newPassword: '' } as AccountPasswordInput));
    },
    'account.deleteAccount': async (input: AccountDeleteInput) => {
      if (!sync) throw new Error('Service de compte indisponible.');
      const state = await sync.deleteAccount(input ?? ({ password: '' } as AccountDeleteInput));
      if (state && !state.signedIn) {
        try {
          terabox?.disconnect();
        } catch {
          /* ignore */
        }
      }
      return state;
    },
    'account.sessions': async (): Promise<AccountSession[]> => {
      if (!sync) return [];
      return sync.listSessions();
    },
    'account.revokeSessions': async (input: AccountSessionRevokeInput): Promise<AccountSessionRevokeResult> => {
      if (!sync) throw new Error('Service de compte indisponible.');
      return sync.revokeSessions(input ?? ({} as AccountSessionRevokeInput));
    },

    // ----------------------------------------------------------------
    // TeraBox (API officielle Open Platform)
    // ----------------------------------------------------------------
    'terabox.status': (): TeraBoxState => (terabox ? terabox.getState() : emptyTeraBoxState()),
    'terabox.saveCredentials': async (input: TeraBoxCredentialsInput) => tb().saveCredentials(input ?? ({} as TeraBoxCredentialsInput)),
    'terabox.reset': async () => tb().reset(),
    'terabox.disconnect': async () => tb().disconnect(),
    'terabox.setFolder': async (folder: string) => tb().setFolder(folder ?? ''),
    'terabox.startLogin': async () => tb().startLogin(),
    'terabox.pollLogin': async () => tb().pollLogin(),
    'terabox.refresh': async () => tb().refresh(),
    'terabox.list': async (dir?: string) => tb().list(dir),
    'terabox.upload': async (dir?: string) => {
      const service = tb();
      const res = await dialog.showOpenDialog(win()!, {
        title: 'Choisir un fichier à envoyer vers TeraBox',
        properties: ['openFile'],
        filters: [{ name: 'Tous les fichiers', extensions: ['*'] }],
      });
      if (res.canceled || res.filePaths.length === 0) return { uploaded: 0, cancelled: true, entry: null, state: service.getState() };
      const entry = await service.uploadFile(res.filePaths[0], dir);
      return { uploaded: 1, entry, state: service.getState() };
    },
    'terabox.download': async (entry: TeraBoxEntry) => {
      const service = tb();
      if (!entry || typeof entry.fsId !== 'string' || typeof entry.name !== 'string') throw new Error('Fichier TeraBox invalide.');
      const baseName = path.basename(entry.name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'fichier';
      const res = await dialog.showSaveDialog(win()!, { title: 'Enregistrer le fichier TeraBox', defaultPath: baseName });
      if (res.canceled || !res.filePath) return { saved: false, cancelled: true };
      await service.downloadFile({ fsId: entry.fsId, path: typeof entry.path === 'string' ? entry.path : '' }, res.filePath);
      return { saved: true, path: res.filePath };
    },
    'terabox.delete': async (remotePath: string) => tb().deleteEntry(remotePath),

    // ----------------------------------------------------------------
    // Projets
    // ----------------------------------------------------------------
    'projects.list': (opts?: ProjectListOptions) => host.getEngine().projects.list(opts ?? {}),
    'projects.get': (id: number) => host.getEngine().projects.get(id),
    'projects.create': (input: ProjectInput) => host.getEngine().projects.create(input),
    'projects.update': (id: number, patch: any) => host.getEngine().projects.update(id, patch),
    'projects.delete': (id: number) => {
      host.getEngine().projects.delete(id);
    },
    'projects.restore': (id: number) => {
      host.getEngine().projects.restore(id);
    },
    'projects.archive': (id: number, archived: boolean) => host.getEngine().projects.archive(id, archived),
    'projects.setFlags': (id: number, flags: any) => host.getEngine().projects.setFlags(id, flags),
    'projects.duplicate': (id: number) => host.getEngine().projects.duplicate(id),
    'projects.export': async (id: number) => {
      const engine = host.getEngine();
      const data = engine.projects.buildProjectExport(id);
      const res = await dialog.showSaveDialog(win()!, {
        title: 'Exporter le projet',
        defaultPath: `${slugify(data.project.name)}.pilotis.json`,
        filters: [{ name: 'Projet Pilotis (JSON)', extensions: ['json'] }],
      });
      if (res.canceled || !res.filePath) return { saved: false };
      fs.writeFileSync(res.filePath, JSON.stringify(data, null, 2), 'utf8');
      return { saved: true, path: res.filePath };
    },
    'projects.import': async () => {
      const res = await dialog.showOpenDialog(win()!, {
        title: 'Importer un projet Pilotis',
        properties: ['openFile'],
        filters: [{ name: 'Projet Pilotis (JSON)', extensions: ['json'] }],
      });
      if (res.canceled || res.filePaths.length === 0) return null;
      let payload: any;
      try {
        payload = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8'));
      } catch {
        throw new Error('Le fichier choisi n’est pas un JSON lisible.');
      }
      return host.getEngine().projects.importData(payload);
    },
    'projects.createVersion': (id: number, label: string, note: string) => host.getEngine().projects.createVersion(id, label, note),
    'projects.restoreVersion': (versionId: number) => host.getEngine().projects.restoreVersion(versionId),
    'projects.setManualProgress': (id: number, value: number) => host.getEngine().projects.setManualProgress(id, value),
    'projects.saveAsTemplate': (id: number, name: string) => host.getEngine().projects.saveAsTemplate(id, name),

    // ----------------------------------------------------------------
    // Phases, jalons, modèles
    // ----------------------------------------------------------------
    'phases.listAll': (): (Phase & { projectName: string; projectColor: string })[] => host.getEngine().projects.listAllPhases(),
    'phases.save': (input: PhaseInput) => host.getEngine().projects.savePhase(input),
    'phases.delete': (id: number) => {
      host.getEngine().projects.deletePhase(id);
    },
    'milestones.list': (projectId?: number) => host.getEngine().projects.listMilestones(projectId),
    'milestones.save': (input: MilestoneInput) => host.getEngine().projects.saveMilestone(input),
    'milestones.delete': (id: number) => {
      host.getEngine().projects.deleteMilestone(id);
    },
    'milestones.setReached': (id: number, reached: boolean) => host.getEngine().projects.setMilestoneReached(id, reached),
    'templates.list': (kind?: 'project' | 'task') => host.getEngine().projects.templates.list(kind),
    'templates.save': (input: TemplateInput) => host.getEngine().projects.templates.save(input),
    'templates.delete': (id: number) => {
      host.getEngine().projects.templates.delete(id);
    },

    // ----------------------------------------------------------------
    // Tâches & Kanban
    // ----------------------------------------------------------------
    'tasks.list': (filters?: any) => host.getEngine().tasks.list(filters ?? {}),
    'tasks.get': (id: number): TaskDetailData => host.getEngine().tasks.get(id),
    'tasks.save': (input: TaskInput) => host.getEngine().tasks.save(input),
    'tasks.quickAdd': (input: any) => host.getEngine().tasks.quickAdd(input),
    'tasks.updateStatus': (id: number, status: TaskStatus) => host.getEngine().tasks.updateStatus(id, status),
    'tasks.updatePriority': (id: number, priority: Priority) => host.getEngine().tasks.updatePriority(id, priority),
    'tasks.duplicate': (id: number) => host.getEngine().tasks.duplicate(id),
    'tasks.delete': (id: number) => {
      host.getEngine().tasks.delete(id);
    },
    'tasks.archive': (id: number, archived: boolean) => host.getEngine().tasks.archive(id, archived),
    'tasks.setFlag': (ids: number[], flag: 'isToday' | 'isWeek', value: boolean) => {
      host.getEngine().tasks.setFlag(ids, flag, value);
    },
    'tasks.saveAsTemplate': (id: number, name: string) => host.getEngine().tasks.saveAsTemplate(id, name),
    'kanban.columns': () => host.getEngine().tasks.columns(),
    'kanban.addColumn': (input: { title: string; color?: string }) => host.getEngine().tasks.addColumn(input),
    'kanban.updateColumn': (id: number, patch: any) => host.getEngine().tasks.updateColumn(id, patch),
    'kanban.deleteColumn': (id: number) => host.getEngine().tasks.deleteColumn(id),
    'kanban.move': (input: { taskId: number; columnId: number }) => host.getEngine().tasks.moveKanban(input),

    // ----------------------------------------------------------------
    // Objectifs
    // ----------------------------------------------------------------
    'objectives.list': (filters?: any) => host.getEngine().tracking.listObjectives(filters ?? {}),
    'objectives.save': (input: ObjectiveInput) => host.getEngine().tracking.saveObjective(input),
    'objectives.delete': (id: number) => {
      host.getEngine().tracking.deleteObjective(id);
    },
    'objectives.toggle': (id: number, completed: boolean) => host.getEngine().tracking.toggleObjective(id, completed),

    // ----------------------------------------------------------------
    // Temps & finances
    // ----------------------------------------------------------------
    'time.list': (filters?: any) => host.getEngine().tracking.listTime(filters ?? {}),
    'time.active': () => host.getEngine().tracking.activeTimer(),
    'time.start': (input: any) => host.getEngine().tracking.startTimer(input ?? {}),
    'time.pause': () => host.getEngine().tracking.pauseTimer(),
    'time.resume': () => host.getEngine().tracking.resumeTimer(),
    'time.stop': () => host.getEngine().tracking.stopTimer(),
    'time.saveManual': (input: ManualTimePayload) => host.getEngine().tracking.saveManualTime(input),
    'time.delete': (id: number) => {
      host.getEngine().tracking.deleteTime(id);
    },
    'transactions.list': (filters?: any) => host.getEngine().tracking.listTransactions(filters ?? {}),
    'transactions.save': (input: TransactionInput) => host.getEngine().tracking.saveTransaction(input),
    'transactions.delete': (id: number) => {
      host.getEngine().tracking.deleteTransaction(id);
    },
    'transactions.attach': async (id: number) => {
      const res = await dialog.showOpenDialog(win()!, {
        title: 'Choisir un justificatif',
        properties: ['openFile'],
        filters: [
          { name: 'Justificatifs', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'txt'] },
          { name: 'Tous les fichiers', extensions: ['*'] },
        ],
      });
      if (res.canceled || res.filePaths.length === 0) {
        return host.getEngine().tracking.listTransactions().find((t) => t.id === id) ?? null;
      }
      return host.getEngine().tracking.setTransactionAttachment(id, res.filePaths[0]);
    },
    'transactions.removeAttachment': (id: number) => host.getEngine().tracking.removeTransactionAttachment(id),
    'transactions.openAttachment': async (id: number) => {
      const engine = host.getEngine();
      const row = engine.db.get<any>('SELECT * FROM transactions WHERE id = ?', id);
      if (!row || !row.attachmentPath) throw new Error('Aucun justificatif joint à cette transaction.');
      const abs = engine.resolveManaged(row.attachmentPath);
      if (!fs.existsSync(abs)) throw new Error('Le fichier justificatif est introuvable.');
      const err = await shell.openPath(abs);
      if (err) throw new Error(err);
    },

    // ----------------------------------------------------------------
    // Documents, notes, risques
    // ----------------------------------------------------------------
    'documents.list': (filters?: any) => host.getEngine().content.listDocuments(filters ?? {}),
    'documents.importFiles': async (payload?: DocumentImportPayload) => {
      const res = await dialog.showOpenDialog(win()!, {
        title: 'Importer des documents',
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: 'Documents pris en charge', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'doc', 'docx', 'odt', 'txt', 'md', 'xls', 'xlsx', 'ods', 'csv', 'ppt', 'pptx', 'odp', 'zip'] },
          { name: 'Tous les fichiers', extensions: ['*'] },
        ],
      });
      if (res.canceled || res.filePaths.length === 0) return [];
      const engine = host.getEngine();
      const docs = [];
      for (const file of res.filePaths) {
        docs.push(engine.content.addDocumentFromPath(file, payload ?? {}));
      }
      return docs;
    },
    'documents.addLink': (payload: DocumentLinkPayload) => host.getEngine().content.addDocumentLink(payload),
    'documents.update': (id: number, patch: DocumentUpdatePayload) => host.getEngine().content.updateDocument(id, patch),
    'documents.open': async (id: number) => {
      const engine = host.getEngine();
      const doc = engine.content.getDocument(id);
      if (doc.type === 'link' && doc.externalUrl) {
        let parsed: URL;
        try {
          parsed = new URL(doc.externalUrl);
        } catch {
          throw new Error('Lien invalide.');
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new Error('Seuls les liens http et https peuvent être ouverts.');
        }
        await shell.openExternal(parsed.toString());
        return;
      }
      if (!doc.filePath) throw new Error('Ce document n’a pas de fichier associé.');
      const abs = engine.resolveManaged(doc.filePath);
      if (!fs.existsSync(abs)) throw new Error('Le fichier est introuvable dans le dossier de stockage.');
      const err = await shell.openPath(abs);
      if (err) throw new Error(err);
    },
    'documents.reveal': async (id: number) => {
      const engine = host.getEngine();
      const doc = engine.content.getDocument(id);
      if (doc.type === 'link' && doc.externalUrl) {
        clipboard.writeText(doc.externalUrl);
        return;
      }
      if (!doc.filePath) throw new Error('Aucun fichier à afficher.');
      const abs = engine.resolveManaged(doc.filePath);
      if (!fs.existsSync(abs)) throw new Error('Le fichier est introuvable dans le dossier de stockage.');
      shell.showItemInFolder(abs);
    },
    'documents.delete': (id: number) => {
      host.getEngine().content.deleteDocument(id);
    },
    'notes.list': (filters?: any) => host.getEngine().content.listNotes(filters ?? {}),
    'notes.save': (input: NoteInput) => host.getEngine().content.saveNote(input),
    'notes.delete': (id: number) => {
      host.getEngine().content.deleteNote(id);
    },
    'risks.list': (filters?: any) => host.getEngine().content.listRisks(filters ?? {}),
    'risks.save': (input: RiskInput) => host.getEngine().content.saveRisk(input),
    'risks.delete': (id: number) => {
      host.getEngine().content.deleteRisk(id);
    },

    // ----------------------------------------------------------------
    // Cockpit, notifications
    // ----------------------------------------------------------------
    'cockpit.get': () => host.getEngine().getCockpit(),
    'notifications.list': () => host.getEngine().notifications.list(),
    'notifications.unreadCount': () => host.getEngine().notifications.unreadCount(),
    'notifications.markRead': (id: number) => {
      host.getEngine().notifications.markRead(id);
    },
    'notifications.markAllRead': () => {
      host.getEngine().notifications.markAllRead();
    },
    'notifications.delete': (id: number) => {
      host.getEngine().notifications.delete(id);
    },
    'notifications.clearRead': () => {
      host.getEngine().notifications.clearRead();
    },

    // ----------------------------------------------------------------
    // Automatisations
    // ----------------------------------------------------------------
    'automations.data': () => host.getEngine().automations.data(),
    'automations.save': (input: AutomationRuleInput) => host.getEngine().automations.saveRule(input),
    'automations.delete': (id: number) => {
      host.getEngine().automations.deleteRule(id);
    },
    'automations.toggle': (id: number, enabled: boolean) => host.getEngine().automations.toggleRule(id, enabled),
    'automations.runNow': () => host.getEngine().automations.runNow(),

    // ----------------------------------------------------------------
    // Recherche
    // ----------------------------------------------------------------
    'search.query': (query: string) => host.getEngine().content.searchAll(query),
    'search.saved': () => host.getEngine().content.savedSearches.list(),
    'search.save': (input: SavedSearchInput) => host.getEngine().content.savedSearches.save(input),
    'search.deleteSaved': (id: number) => {
      host.getEngine().content.savedSearches.delete(id);
    },

    // ----------------------------------------------------------------
    // Archives & corbeille
    // ----------------------------------------------------------------
    'archives.list': () => host.getEngine().content.listArchives(),
    'trash.list': () => host.getEngine().content.listTrash(),
    'trash.restore': (item: TrashRef) => {
      host.getEngine().content.restoreTrash(item);
    },
    'trash.purge': (item: TrashRef) => {
      host.getEngine().content.purgeTrash(item);
    },
    'trash.empty': () => {
      host.getEngine().content.emptyTrash();
    },

    // ----------------------------------------------------------------
    // Réglages
    // ----------------------------------------------------------------
    'settings.update': (patch: Partial<AppSettings>) => host.getEngine().updateSettings(patch),
    'settings.reset': () => host.getEngine().resetSettings(),
    'settings.saveProfile': (name: string) => host.getEngine().saveProfile(name),
    'settings.applyProfile': (id: string) => host.getEngine().applyProfile(id),
    'settings.deleteProfile': (id: string) => host.getEngine().deleteProfile(id),

    // ----------------------------------------------------------------
    // Système, sauvegardes, export / import complet
    // ----------------------------------------------------------------
    'system.info': (): SystemInfo => {
      const engine = host.getEngine();
      const paths = host.getPaths();
      let dbSize = 0;
      for (const suffix of ['', '-wal', '-shm']) {
        try {
          dbSize += fs.statSync(paths.dbPath + suffix).size;
        } catch {
          /* ignore */
        }
      }
      return {
        version: host.getVersion(),
        dataDir: paths.dataDir,
        backupDir: paths.backupDir,
        dbPath: paths.dbPath,
        dbSize,
        userData: paths.userData,
        platform: process.platform,
        isDev: host.isDev(),
        counts: engine.getCounts(),
      };
    },
    'system.chooseBackupDir': async () => {
      const paths = host.getPaths();
      const res = await dialog.showOpenDialog(win()!, {
        title: 'Choisir le dossier de sauvegarde',
        defaultPath: paths.backupDir,
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || res.filePaths.length === 0) return { changed: false, path: paths.backupDir };
      host.setBackupDir(res.filePaths[0]);
      return { changed: true, path: res.filePaths[0] };
    },
    'system.chooseDataDir': async () => {
      const paths = host.getPaths();
      const res = await dialog.showOpenDialog(win()!, {
        title: 'Choisir le nouveau dossier de stockage des données',
        defaultPath: path.dirname(paths.dataDir),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || res.filePaths.length === 0) return { changed: false };
      const target = res.filePaths[0];
      if (path.resolve(target) === path.resolve(paths.dataDir)) return { changed: false, path: target };
      ensureDirEmptyForMigration(target);
      // Sauvegarde de sécurité avant déplacement.
      createBackupNow(host, 'pilotis-avant-deplacement', false);
      host.closeEngine();
      try {
        fs.cpSync(paths.dataDir, target, { recursive: true });
      } catch (e: any) {
        host.openEngine();
        throw new Error(`Le déplacement des données a échoué : ${e.message}`);
      }
      host.setDataDir(target);
      host.relaunch(900);
      return { changed: true, path: target, relaunching: true };
    },
    'system.listBackups': () => listBackupFiles(host.getPaths().backupDir),
    'system.createBackup': () => createBackupNow(host, 'pilotis-backup', true),
    'system.restoreBackup': async (fileName: string) => {
      const paths = host.getPaths();
      const name = safeBackupName(fileName);
      const src = path.join(paths.backupDir, name);
      if (!fs.existsSync(src)) throw new Error('Sauvegarde introuvable.');
      validateDbFile(src);
      const safety = createBackupNow(host, 'pilotis-avant-restauration', false);
      host.closeEngine();
      try {
        for (const suffix of ['', '-wal', '-shm']) {
          const f = paths.dbPath + suffix;
          if (fs.existsSync(f)) fs.unlinkSync(f);
        }
        fs.copyFileSync(src, paths.dbPath);
        host.openEngine();
      } catch (e: any) {
        try {
          for (const suffix of ['', '-wal', '-shm']) {
            const f = paths.dbPath + suffix;
            if (fs.existsSync(f)) fs.unlinkSync(f);
          }
          fs.copyFileSync(safety.path, paths.dbPath);
        } catch {
          /* ignore */
        }
        host.openEngine();
        throw new Error(`La restauration a échoué : ${e.message}`);
      }
      sync?.onLocalDataReplaced?.();
      return { restored: true };
    },
    'system.deleteBackup': (fileName: string) => {
      const paths = host.getPaths();
      const name = safeBackupName(fileName);
      const target = path.join(paths.backupDir, name);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    },
    'system.openBackupDir': async () => {
      const paths = host.getPaths();
      fs.mkdirSync(paths.backupDir, { recursive: true });
      const err = await shell.openPath(paths.backupDir);
      if (err) throw new Error(err);
    },
    'system.openDataDir': async () => {
      const paths = host.getPaths();
      fs.mkdirSync(paths.dataDir, { recursive: true });
      const err = await shell.openPath(paths.dataDir);
      if (err) throw new Error(err);
    },
    'system.exportAll': async () => {
      const engine = host.getEngine();
      const paths = host.getPaths();
      const res = await dialog.showSaveDialog(win()!, {
        title: 'Exporter toutes les données Pilotis',
        defaultPath: `Pilotis-export-complet-${todayStr()}.zip`,
        filters: [{ name: 'Archive ZIP', extensions: ['zip'] }],
      });
      if (res.canceled || !res.filePath) return { saved: false };
      try {
        engine.db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        /* ignore */
      }
      const zip = new AdmZip();
      zip.addLocalFile(paths.dbPath, '', 'pilotis.db');
      if (fs.existsSync(paths.docsDir)) zip.addLocalFolder(paths.docsDir, 'fichiers');
      zip.addFile(
        'manifest.json',
        Buffer.from(
          JSON.stringify(
            {
              format: 'pilotis-export',
              version: 1,
              app: `Pilotis ${host.getVersion()}`,
              exportedAt: nowIso(),
              counts: engine.getCounts(),
            },
            null,
            2,
          ),
          'utf8',
        ),
      );
      zip.writeZip(res.filePath);
      return { saved: true, path: res.filePath };
    },
    'system.importAll': async () => {
      if (sync?.getState().signedIn) {
        throw new Error('Déconnectez-vous d’abord : une archive locale ne peut pas être importée pendant que vous êtes connecté à un compte. Importez-la hors connexion, puis créez un compte pour y envoyer ces données.');
      }
      const paths = host.getPaths();
      const res = await dialog.showOpenDialog(win()!, {
        title: 'Importer une archive complète Pilotis',
        properties: ['openFile'],
        filters: [{ name: 'Archive ZIP Pilotis', extensions: ['zip'] }],
      });
      if (res.canceled || res.filePaths.length === 0) return { imported: false, cancelled: true };
      const zipPath = res.filePaths[0];
      let zip: AdmZip;
      try {
        zip = new AdmZip(zipPath);
      } catch {
        throw new Error('Archive ZIP illisible.');
      }
      const entries = zip.getEntries();
      for (const entry of entries) {
        const name = entry.entryName.replace(/\\/g, '/');
        if (name.startsWith('/') || name.includes('..') || /^[a-zA-Z]:/.test(name)) {
          throw new Error('Archive refusée : chemins de fichiers non sûrs.');
        }
      }
      if (!entries.some((e) => e.entryName === 'pilotis.db' && !e.isDirectory)) {
        throw new Error('Cette archive ne contient pas de base de données Pilotis.');
      }
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pilotis-import-'));
      try {
        zip.extractAllTo(tmp, true);
        const extractedDb = path.join(tmp, 'pilotis.db');
        validateDbFile(extractedDb);
        const safety = createBackupNow(host, 'pilotis-avant-import', false);
        host.closeEngine();
        const oldDocsBackup = path.join(tmp, 'anciens-fichiers');
        try {
          if (fs.existsSync(paths.docsDir)) fs.cpSync(paths.docsDir, oldDocsBackup, { recursive: true });
          for (const suffix of ['', '-wal', '-shm']) {
            const f = paths.dbPath + suffix;
            if (fs.existsSync(f)) fs.unlinkSync(f);
          }
          fs.copyFileSync(extractedDb, paths.dbPath);
          fs.rmSync(paths.docsDir, { recursive: true, force: true });
          const extractedFiles = path.join(tmp, 'fichiers');
          if (fs.existsSync(extractedFiles)) fs.cpSync(extractedFiles, paths.docsDir, { recursive: true });
          else fs.mkdirSync(paths.docsDir, { recursive: true });
          host.openEngine();
        } catch (e: any) {
          try {
            for (const suffix of ['', '-wal', '-shm']) {
              const f = paths.dbPath + suffix;
              if (fs.existsSync(f)) fs.unlinkSync(f);
            }
            fs.copyFileSync(safety.path, paths.dbPath);
            fs.rmSync(paths.docsDir, { recursive: true, force: true });
            if (fs.existsSync(oldDocsBackup)) fs.cpSync(oldDocsBackup, paths.docsDir, { recursive: true });
            else fs.mkdirSync(paths.docsDir, { recursive: true });
          } catch {
            /* ignore */
          }
          host.openEngine();
          throw new Error(`L’importation a échoué : ${e.message}`);
        }
      } finally {
        try {
          fs.rmSync(tmp, { recursive: true, force: true });
        } catch {
          /* ignore */
        }
      }
      host.relaunch(900);
      return { imported: true, relaunched: true };
    },
    'system.checkIntegrity': () => host.getEngine().checkIntegrity(),
    'system.loadDemoData': () => {
      loadDemoData(host.getEngine());
    },
    'system.resetData': () => {
      createBackupNow(host, 'pilotis-avant-reinitialisation', false);
      const engine = host.getEngine();
      const paths = host.getPaths();
      const tables = [
        'notifications',
        'automation_logs',
        'activity_log',
        'progress_history',
        'project_versions',
        'saved_searches',
        'task_dependencies',
        'objectives',
        'milestones',
        'time_entries',
        'transactions',
        'documents',
        'notes',
        'risks',
        'tasks',
        'phases',
        'projects',
      ];
      engine.db.transaction(() => {
        for (const table of tables) engine.db.run(`DELETE FROM ${table}`);
        engine.db.run(`DELETE FROM sqlite_sequence WHERE name IN (${tables.map(() => '?').join(',')})`, ...tables);
      });
      for (const sub of ['documents', 'justificatifs']) {
        const dir = path.join(paths.docsDir, sub);
        if (fs.existsSync(dir)) {
          for (const f of fs.readdirSync(dir)) {
            try {
              fs.rmSync(path.join(dir, f), { recursive: true, force: true });
            } catch {
              /* ignore */
            }
          }
        }
      }
      engine.refreshAllProgress(false);
    },
    'system.toggleFullscreen': () => {
      const w = win();
      if (!w) return false;
      const next = !w.isFullScreen();
      w.setFullScreen(next);
      return next;
    },
    'system.openExternal': async (url: string) => {
      if (!/^https?:\/\//i.test(url)) throw new Error('Seules les adresses http et https peuvent être ouvertes.');
      await shell.openExternal(url);
    },
    'system.openDocsFolder': async () => {
      const folder = host.getPaths().docsFolder;
      if (!fs.existsSync(folder)) throw new Error('Dossier de documentation introuvable.');
      const err = await shell.openPath(folder);
      if (err) throw new Error(err);
    },
  };

  return routes;
}
