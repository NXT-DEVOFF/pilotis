import { app, BrowserWindow, ipcMain, Menu, Notification, safeStorage, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Engine } from './engine';
import { createRoutes, createBackupNow, listBackupFiles } from './api';
import type { AppHost, AppPaths } from './api';
import { SyncManager } from './sync';
import { TeraBoxService } from './terabox';
import type { NotificationItem } from '../shared/types';
import { nowIso } from '../shared/date';

const IS_DEV = process.env.PILOTIS_DEV === '1' && !app.isPackaged;

app.setName('Pilotis');
if (process.env.PILOTIS_USER_DATA_DIR) {
  app.setPath('userData', path.resolve(process.env.PILOTIS_USER_DATA_DIR));
} else if (IS_DEV) {
  app.setPath('userData', path.join(app.getPath('appData'), 'Pilotis-Dev'));
} else {
  app.setPath('userData', path.join(app.getPath('appData'), 'Pilotis'));
}

interface RawConfig {
  dataDir?: string;
  backupDir?: string;
}

let rawConfig: RawConfig = {};
let engine: Engine | null = null;
let mainWindow: BrowserWindow | null = null;
let sync: SyncManager | null = null;
let terabox: TeraBoxService | null = null;
let defaultSyncUrl = 'http://127.0.0.1:8787';
const READ_ONLY_CALL = /^(?:bootstrap|terabox\.|account\.|projects\.(?:list|get|export)|phases\.listAll|milestones\.list|templates\.list|tasks\.(?:list|get)|kanban\.columns|objectives\.list|time\.(?:list|active)|transactions\.(?:list|openAttachment)|documents\.(?:list|open|reveal)|notes\.list|risks\.list|notifications\.(?:list|unreadCount)|automations\.data|search\.(?:query|saved)|archives\.list|trash\.list|system\.(?:info|listBackups|checkIntegrity|openBackupDir|openDataDir|toggleFullscreen|openExternal|openDocsFolder))/;
let automationTimer: NodeJS.Timeout | null = null;
let backupTimer: NodeJS.Timeout | null = null;
let lastAutomationRun = 0;
let lastBackupCheck = 0;

function getConfigFile(): string {
  return path.join(app.getPath('userData'), 'config.json');
}

function loadConfig(): RawConfig {
  try {
    const file = getConfigFile();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch (e) {
    console.error('Configuration illisible :', e);
  }
  return {};
}

function saveConfig(): void {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(getConfigFile(), JSON.stringify(rawConfig, null, 2), 'utf8');
  } catch (e) {
    console.error('Impossible d’enregistrer la configuration :', e);
  }
}

function appPaths(): AppPaths {
  const userData = app.getPath('userData');
  const dataDir = rawConfig.dataDir ? path.resolve(rawConfig.dataDir) : path.join(userData, 'data');
  const backupDir = rawConfig.backupDir ? path.resolve(rawConfig.backupDir) : path.join(userData, 'backups');
  const dbPath = path.join(dataDir, 'pilotis.db');
  const docsDir = path.join(dataDir, 'fichiers');
  const initialDbPath = app.isPackaged
    ? path.join(process.resourcesPath, 'database', 'pilotage_initial.db')
    : path.join(app.getAppPath(), 'database', 'pilotage_initial.db');
  const docsFolder = app.isPackaged ? path.join(process.resourcesPath, 'docs') : path.join(app.getAppPath(), 'docs');
  return { userData, configFile: getConfigFile(), dataDir, backupDir, dbPath, docsDir, initialDbPath, docsFolder };
}

function logError(scope: string, error: any): void {
  const line = `[${nowIso()}] ${scope}: ${error?.stack || error?.message || String(error)}\n`;
  console.error(line);
  try {
    const file = path.join(app.getPath('userData'), 'pilotis-errors.log');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, line, 'utf8');
  } catch {
    /* ignore */
  }
}

/** Chiffrement des secrets locaux (jetons, identifiants TeraBox) via DPAPI quand disponible. */
function sealText(text: string): string {
  try {
    if (safeStorage.isEncryptionAvailable()) return `enc:${safeStorage.encryptString(text).toString('base64')}`;
  } catch {
    /* repli en clair ci-dessous */
  }
  return `plain:${text}`;
}

function unsealText(value: string): string {
  if (value.startsWith('enc:')) {
    try {
      return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'));
    } catch {
      return '';
    }
  }
  if (value.startsWith('plain:')) return value.slice(6);
  return value;
}

function iconPath(file: 'icon.ico' | 'icon.png' = 'icon.ico'): string {
  return path.join(app.getAppPath(), 'build', file);
}

function showNativeNotification(item: NotificationItem): void {
  try {
    if (process.env.PILOTIS_DISABLE_NATIVE_NOTIF === '1') return;
    if (!Notification.isSupported()) return;
    const settings = engine?.getSettings();
    if (!settings?.windowsNotifications) return;
    const iconFile = iconPath('icon.png');
    const notification = new Notification({
      title: item.title,
      body: item.message,
      icon: fs.existsSync(iconFile) ? iconFile : undefined,
      silent: false,
    });
    notification.on('click', () => {
      if (!mainWindow) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      mainWindow.webContents.send('pilotis:navigate', 'notifications');
    });
    notification.show();
  } catch (e) {
    logError('notification', e);
  }
}

function openEngine(): Engine {
  if (engine) return engine;
  const paths = appPaths();
  fs.mkdirSync(paths.dataDir, { recursive: true });
  fs.mkdirSync(paths.backupDir, { recursive: true });
  fs.mkdirSync(paths.docsDir, { recursive: true });
  // Première utilisation : on copie la base initiale livrée avec l'application si elle existe.
  if (!fs.existsSync(paths.dbPath) && fs.existsSync(paths.initialDbPath)) {
    try {
      fs.copyFileSync(paths.initialDbPath, paths.dbPath);
    } catch (e) {
      logError('initialisation base', e);
    }
  }
  engine = new Engine({ dbPath: paths.dbPath, docsDir: paths.docsDir });
  engine.onNotification = showNativeNotification;
  return engine;
}

function closeEngine(): void {
  if (engine) {
    try {
      engine.close();
    } catch (e) {
      logError('fermeture base', e);
    }
    engine = null;
  }
}

const host: AppHost = {
  getEngine: () => openEngine(),
  closeEngine,
  openEngine,
  relaunch: (delayMs = 700) => {
    setTimeout(() => {
      closeEngine();
      app.relaunch();
      app.exit(0);
    }, delayMs);
  },
  getWindow: () => mainWindow,
  getPaths: appPaths,
  setBackupDir: (dir: string) => {
    rawConfig.backupDir = path.resolve(dir);
    saveConfig();
  },
  setDataDir: (dir: string) => {
    rawConfig.dataDir = path.resolve(dir);
    saveConfig();
  },
  getVersion: () => app.getVersion(),
  isDev: () => IS_DEV,
};

function createWindow(): void {
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    backgroundColor: '#f6f6f4',
    title: 'Pilotis',
    icon: fs.existsSync(iconPath('icon.ico')) ? iconPath('icon.ico') : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (IS_DEV && url.startsWith('http://127.0.0.1:5173')) return;
    if (url.startsWith('file://')) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      event.preventDefault();
      if (mainWindow) mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });

  mainWindow.on('focus', () => {
    sync?.scheduleOnFocus();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  if (IS_DEV) {
    void mainWindow.loadURL('http://127.0.0.1:5173');
  } else {
    const indexFile = path.join(__dirname, '..', 'dist', 'index.html');
    void mainWindow.loadFile(indexFile);
  }
}

function notifyRendererRefresh(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pilotis:refresh');
  }
}

function runAutomationTick(force = false): void {
  try {
    const current = host.getEngine();
    const settings = current.getSettings();
    const intervalMs = Math.max(1, Number(settings.automationIntervalMin) || 5) * 60_000;
    if (!force && Date.now() - lastAutomationRun < intervalMs) return;
    lastAutomationRun = Date.now();
    const res = current.automations.runNow();
    if (res.executed > 0) {
      notifyRendererRefresh();
      sync?.schedule();
    }
  } catch (e) {
    logError('automatisations', e);
  }
}

function runBackupTick(): void {
  try {
    const current = host.getEngine();
    const settings = current.getSettings();
    if (!settings.autoBackup) return;
    const frequencyMs = Math.max(1, Number(settings.autoBackupFrequencyHours) || 24) * 3_600_000;
    if (Date.now() - lastBackupCheck < 10 * 60_000) return;
    lastBackupCheck = Date.now();
    const counts = current.getCounts();
    if ((counts.projects ?? 0) === 0 && (counts.tasks ?? 0) === 0) return;
    const paths = appPaths();
    const backups = listBackupFiles(paths.backupDir).filter((b) => b.fileName.startsWith('pilotis-backup-') && !b.fileName.startsWith('pilotis-backup-avant'));
    const latest = backups[0]?.createdAt ? new Date(backups[0].createdAt).getTime() : 0;
    if (latest > 0 && Date.now() - latest < frequencyMs) return;
    createBackupNow(host, 'pilotis-backup', true);
    sync?.schedule();
  } catch (e) {
    logError('sauvegarde automatique', e);
  }
}

function startBackgroundTasks(): void {
  setTimeout(() => runAutomationTick(true), 2500);
  setTimeout(() => runBackupTick(), 12_000);
  automationTimer = setInterval(() => runAutomationTick(false), 30_000);
  backupTimer = setInterval(() => runBackupTick(), 15 * 60_000);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.pilotis.projects');
    rawConfig = loadConfig();
    try {
      openEngine();
    } catch (e) {
      logError('démarrage moteur', e);
    }
    defaultSyncUrl = (process.env.PILOTIS_SYNC_URL || process.env.PILOTIS_BUILD_SYNC_URL || defaultSyncUrl).replace(/\/+$/, '');
    sync = new SyncManager({
      host: { getEngine: () => openEngine(), closeEngine, openEngine, getPaths: appPaths },
      defaultServerUrl: defaultSyncUrl,
      seal: sealText,
      unseal: unsealText,
      onRemoteChange: () => notifyRendererRefresh(),
      onStateChange: (state) => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('pilotis:account', state);
      },
    });
    terabox = new TeraBoxService({
      userDataDir: () => app.getPath('userData'),
      baseUrl: process.env.PILOTIS_TERABOX_BASE || undefined,
      seal: sealText,
      unseal: unsealText,
    });
    const routes = createRoutes(host, sync, terabox);
    ipcMain.handle('pilotis:call', async (_event, method: string, args: any[] = []) => {
      const fn = routes[method];
      if (typeof fn !== 'function') throw new Error(`Action inconnue : ${method}`);
      try {
        const result = await fn(...(Array.isArray(args) ? args : []));
        if (sync && !READ_ONLY_CALL.test(method)) sync.schedule();
        return result;
      } catch (error: any) {
        // On ne transmet que le message métier lisible à l'interface.
        throw new Error(error?.message ? String(error.message) : String(error));
      }
    });
    sync.start();
    createWindow();
    startBackgroundTasks();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    if (automationTimer) clearInterval(automationTimer);
    if (backupTimer) clearInterval(backupTimer);
    sync?.stop();
    closeEngine();
  });

  process.on('uncaughtException', (error) => logError('uncaughtException', error));
  process.on('unhandledRejection', (error) => logError('unhandledRejection', error));
}
