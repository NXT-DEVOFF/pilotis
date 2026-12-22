import type {
  AccountAuthInput,
  AccountDeleteInput,
  AccountPasswordInput,
  AccountSession,
  AccountSessionRevokeInput,
  AccountSessionRevokeResult,
  AccountState,
  ActivityLog,
  AppSettings,
  AutomationLog,
  AutomationRule,
  BackupInfo,
  BootstrapData,
  CockpitData,
  DocumentItem,
  IntegrityResult,
  KanbanColumn,
  Milestone,
  Note,
  NotificationItem,
  Objective,
  Phase,
  Priority,
  ProjectDetail,
  ProjectInput,
  ProjectSummary,
  ProjectTemplateData,
  ProjectVersion,
  Risk,
  SavedSearch,
  SearchResults,
  SystemInfo,
  Task,
  TaskFilters,
  TaskInput,
  TaskStatus,
  TaskTemplateData,
  Template,
  TimeEntry,
  TrashItem,
  Transaction,
  TeraBoxCredentialsInput,
  TeraBoxDownloadResult,
  TeraBoxEntry,
  TeraBoxListing,
  TeraBoxLoginPoll,
  TeraBoxLoginStart,
  TeraBoxState,
  TeraBoxUploadResult,
} from './types';

export interface TaskDetailData {
  task: Task;
  activity: ActivityLog[];
  timeEntries: TimeEntry[];
  documents: DocumentItem[];
  risks: Risk[];
}

export interface ProjectListOptions {
  archived?: 'active' | 'archived' | 'all';
}

export interface ObjectiveInput {
  id?: number;
  title: string;
  description?: string;
  period?: 'day' | 'week';
  dateRef?: string;
  projectId?: number | null;
  completed?: number;
}

export interface MilestoneInput {
  id?: number;
  projectId: number;
  name: string;
  description?: string;
  targetDate?: string | null;
  status?: 'pending' | 'reached';
  importance?: number;
}

export interface PhaseInput {
  id?: number;
  projectId: number;
  name: string;
  description?: string;
  position?: number;
  weight?: number;
  startDate?: string | null;
  endDate?: string | null;
  color?: string;
}

export interface TransactionInput {
  id?: number;
  projectId: number;
  type: 'expense' | 'income';
  category?: string;
  label: string;
  amount: number;
  date?: string;
  notes?: string;
  attachmentPath?: string | null;
  attachmentName?: string | null;
}

export interface NoteInput {
  id?: number;
  projectId?: number | null;
  taskId?: number | null;
  title: string;
  content?: string;
  kind?: string;
  tags?: string[];
  isPinned?: number;
}

export interface RiskInput {
  id?: number;
  projectId: number;
  taskId?: number | null;
  title: string;
  description?: string;
  type?: string;
  probability?: number;
  impact?: number;
  status?: string;
  cause?: string;
  solution?: string;
  dueDate?: string | null;
}

export interface TemplateInput {
  id?: number;
  name: string;
  description?: string;
  kind: 'project' | 'task';
  data: ProjectTemplateData | TaskTemplateData;
}

export interface SavedSearchInput {
  name: string;
  query: string;
  filters?: Record<string, any>;
}

export interface AutomationsData {
  rules: AutomationRule[];
  logs: AutomationLog[];
}

export interface BackupResult {
  saved: boolean;
  path?: string;
}

export interface ImportResult {
  imported: boolean;
  relaunched?: boolean;
  cancelled?: boolean;
}

export interface DirectoryChangeResult {
  changed: boolean;
  path?: string;
  relaunching?: boolean;
}

export interface DocumentImportPayload {
  projectId?: number | null;
  taskId?: number | null;
  folder?: string;
  notes?: string;
}

export interface DocumentLinkPayload {
  name?: string;
  url: string;
  projectId?: number | null;
  taskId?: number | null;
  folder?: string;
  notes?: string;
}

export interface DocumentUpdatePayload {
  name?: string;
  folder?: string;
  projectId?: number | null;
  taskId?: number | null;
  notes?: string;
}

export interface ManualTimePayload {
  id?: number;
  projectId?: number | null;
  taskId?: number | null;
  description?: string;
  date: string;
  durationMin: number;
  startTime?: string;
}

export interface DocumentFilters {
  projectId?: number;
  taskId?: number;
  folder?: string;
}

export interface NoteFilters {
  projectId?: number;
  taskId?: number;
  kind?: string;
}

export interface RiskFilters {
  projectId?: number;
  taskId?: number;
}

export interface TransactionFilters {
  projectId?: number;
  type?: string;
  from?: string;
  to?: string;
}

export interface TimeFilters {
  from?: string;
  to?: string;
  projectId?: number;
  taskId?: number;
}

export interface ObjectiveFilters {
  period?: 'day' | 'week';
  from?: string;
  to?: string;
  projectId?: number;
}

export interface AutomationRuleInput {
  id?: number;
  name: string;
  description?: string;
  triggerType: string;
  triggerConfig?: Record<string, any>;
  conditionType?: string;
  conditionConfig?: Record<string, any>;
  actionType: string;
  actionConfig?: Record<string, any>;
  enabled?: number | boolean;
}

export interface TrashRef {
  type: TrashItem['type'];
  id: number;
  batch?: string | null;
}

/**
 * Contrat complet exposé par le préchargement Electron.
 * Chaque méthode renvoie une promesse résolue par le processus principal.
 */
export interface PilotisBridge {
  bootstrap(): Promise<BootstrapData>;

  // Compte & synchronisation
  'account.register'(input: AccountAuthInput): Promise<AccountState>;
  'account.login'(input: AccountAuthInput): Promise<AccountState>;
  'account.logout'(): Promise<AccountState>;
  'account.syncNow'(): Promise<AccountState>;
  'account.status'(): Promise<AccountState>;
  'account.changePassword'(input: AccountPasswordInput): Promise<AccountState>;
  'account.deleteAccount'(input: AccountDeleteInput): Promise<AccountState>;
  'account.sessions'(): Promise<AccountSession[]>;
  'account.revokeSessions'(input: AccountSessionRevokeInput): Promise<AccountSessionRevokeResult>;

  // TeraBox (API officielle Open Platform ; identifiants et jetons stockés sur cet ordinateur)
  'terabox.status'(): Promise<TeraBoxState>;
  'terabox.saveCredentials'(input: TeraBoxCredentialsInput): Promise<TeraBoxState>;
  'terabox.reset'(): Promise<TeraBoxState>;
  'terabox.disconnect'(): Promise<TeraBoxState>;
  'terabox.setFolder'(folder: string): Promise<TeraBoxState>;
  'terabox.startLogin'(): Promise<TeraBoxLoginStart>;
  'terabox.pollLogin'(): Promise<TeraBoxLoginPoll>;
  'terabox.refresh'(): Promise<TeraBoxState>;
  'terabox.list'(dir?: string): Promise<TeraBoxListing>;
  'terabox.upload'(dir?: string): Promise<TeraBoxUploadResult>;
  'terabox.download'(entry: TeraBoxEntry): Promise<TeraBoxDownloadResult>;
  'terabox.delete'(remotePath: string): Promise<TeraBoxState>;

  // Projets
  'projects.list'(opts?: ProjectListOptions): Promise<ProjectSummary[]>;
  'projects.get'(id: number): Promise<ProjectDetail>;
  'projects.create'(input: ProjectInput): Promise<ProjectSummary>;
  'projects.update'(id: number, patch: Partial<ProjectInput> & { archived?: number }): Promise<ProjectSummary>;
  'projects.delete'(id: number): Promise<void>;
  'projects.restore'(id: number): Promise<void>;
  'projects.archive'(id: number, archived: boolean): Promise<ProjectSummary>;
  'projects.setFlags'(id: number, flags: { isFavorite?: boolean; isPinned?: boolean }): Promise<ProjectSummary>;
  'projects.duplicate'(id: number): Promise<ProjectSummary>;
  'projects.export'(id: number): Promise<BackupResult>;
  'projects.import'(): Promise<ProjectSummary | null>;
  'projects.createVersion'(id: number, label: string, note: string): Promise<ProjectVersion>;
  'projects.restoreVersion'(versionId: number): Promise<ProjectSummary>;
  'projects.setManualProgress'(id: number, value: number): Promise<ProjectSummary>;
  'projects.saveAsTemplate'(id: number, name: string): Promise<Template>;

  // Phases, jalons, modèles
  'phases.listAll'(): Promise<(Phase & { projectName: string; projectColor: string })[]>;
  'phases.save'(input: PhaseInput): Promise<Phase>;
  'phases.delete'(id: number): Promise<void>;
  'milestones.list'(projectId?: number): Promise<Milestone[]>;
  'milestones.save'(input: MilestoneInput): Promise<Milestone>;
  'milestones.delete'(id: number): Promise<void>;
  'milestones.setReached'(id: number, reached: boolean): Promise<Milestone>;
  'templates.list'(kind?: 'project' | 'task'): Promise<Template[]>;
  'templates.save'(input: TemplateInput): Promise<Template>;
  'templates.delete'(id: number): Promise<void>;

  // Tâches
  'tasks.list'(filters?: TaskFilters & { includeArchived?: boolean }): Promise<Task[]>;
  'tasks.get'(id: number): Promise<TaskDetailData>;
  'tasks.save'(input: TaskInput): Promise<Task>;
  'tasks.quickAdd'(input: { name: string; projectId?: number | null; priority?: Priority; dueDate?: string | null }): Promise<Task>;
  'tasks.updateStatus'(id: number, status: TaskStatus): Promise<Task>;
  'tasks.updatePriority'(id: number, priority: Priority): Promise<Task>;
  'tasks.duplicate'(id: number): Promise<Task>;
  'tasks.delete'(id: number): Promise<void>;
  'tasks.archive'(id: number, archived: boolean): Promise<Task>;
  'tasks.setFlag'(ids: number[], flag: 'isToday' | 'isWeek', value: boolean): Promise<void>;
  'tasks.saveAsTemplate'(id: number, name: string): Promise<Template>;

  // Kanban
  'kanban.columns'(): Promise<KanbanColumn[]>;
  'kanban.addColumn'(input: { title: string; color?: string }): Promise<KanbanColumn>;
  'kanban.updateColumn'(id: number, patch: { title?: string; color?: string; position?: number }): Promise<KanbanColumn>;
  'kanban.deleteColumn'(id: number): Promise<KanbanColumn[]>;
  'kanban.move'(input: { taskId: number; columnId: number }): Promise<Task>;

  // Objectifs
  'objectives.list'(filters?: ObjectiveFilters): Promise<Objective[]>;
  'objectives.save'(input: ObjectiveInput): Promise<Objective>;
  'objectives.delete'(id: number): Promise<void>;
  'objectives.toggle'(id: number, completed: boolean): Promise<Objective>;

  // Temps
  'time.list'(filters?: TimeFilters): Promise<TimeEntry[]>;
  'time.active'(): Promise<TimeEntry | null>;
  'time.start'(input: { taskId?: number | null; projectId?: number | null; description?: string }): Promise<TimeEntry>;
  'time.pause'(): Promise<TimeEntry | null>;
  'time.resume'(): Promise<TimeEntry | null>;
  'time.stop'(): Promise<TimeEntry | null>;
  'time.saveManual'(input: ManualTimePayload): Promise<TimeEntry>;
  'time.delete'(id: number): Promise<void>;

  // Finances
  'transactions.list'(filters?: TransactionFilters): Promise<Transaction[]>;
  'transactions.save'(input: TransactionInput): Promise<Transaction>;
  'transactions.delete'(id: number): Promise<void>;
  'transactions.attach'(id: number): Promise<Transaction>;
  'transactions.removeAttachment'(id: number): Promise<Transaction>;
  'transactions.openAttachment'(id: number): Promise<void>;

  // Documents
  'documents.list'(filters?: DocumentFilters): Promise<DocumentItem[]>;
  'documents.importFiles'(payload?: DocumentImportPayload): Promise<DocumentItem[]>;
  'documents.addLink'(payload: DocumentLinkPayload): Promise<DocumentItem>;
  'documents.update'(id: number, patch: DocumentUpdatePayload): Promise<DocumentItem>;
  'documents.open'(id: number): Promise<void>;
  'documents.reveal'(id: number): Promise<void>;
  'documents.delete'(id: number): Promise<void>;

  // Notes & risques
  'notes.list'(filters?: NoteFilters): Promise<Note[]>;
  'notes.save'(input: NoteInput): Promise<Note>;
  'notes.delete'(id: number): Promise<void>;
  'risks.list'(filters?: RiskFilters): Promise<Risk[]>;
  'risks.save'(input: RiskInput): Promise<Risk>;
  'risks.delete'(id: number): Promise<void>;

  // Cockpit & notifications
  'cockpit.get'(): Promise<CockpitData>;
  'notifications.list'(): Promise<NotificationItem[]>;
  'notifications.unreadCount'(): Promise<number>;
  'notifications.markRead'(id: number): Promise<void>;
  'notifications.markAllRead'(): Promise<void>;
  'notifications.delete'(id: number): Promise<void>;
  'notifications.clearRead'(): Promise<void>;

  // Automatisations
  'automations.data'(): Promise<AutomationsData>;
  'automations.save'(input: AutomationRuleInput): Promise<AutomationRule>;
  'automations.delete'(id: number): Promise<void>;
  'automations.toggle'(id: number, enabled: boolean): Promise<AutomationRule>;
  'automations.runNow'(): Promise<{ executed: number }>;

  // Recherche
  'search.query'(query: string): Promise<SearchResults>;
  'search.saved'(): Promise<SavedSearch[]>;
  'search.save'(input: SavedSearchInput): Promise<SavedSearch>;
  'search.deleteSaved'(id: number): Promise<void>;

  // Archives & corbeille
  'archives.list'(): Promise<{ projects: ProjectSummary[]; tasks: Task[] }>;
  'trash.list'(): Promise<TrashItem[]>;
  'trash.restore'(item: TrashRef): Promise<void>;
  'trash.purge'(item: TrashRef): Promise<void>;
  'trash.empty'(): Promise<void>;

  // Réglages
  'settings.update'(patch: Partial<AppSettings>): Promise<AppSettings>;
  'settings.reset'(): Promise<AppSettings>;
  'settings.saveProfile'(name: string): Promise<AppSettings>;
  'settings.applyProfile'(id: string): Promise<AppSettings>;
  'settings.deleteProfile'(id: string): Promise<AppSettings>;

  // Système, sauvegardes, import/export
  'system.info'(): Promise<SystemInfo>;
  'system.chooseBackupDir'(): Promise<DirectoryChangeResult>;
  'system.chooseDataDir'(): Promise<DirectoryChangeResult>;
  'system.listBackups'(): Promise<BackupInfo[]>;
  'system.createBackup'(): Promise<BackupInfo>;
  'system.restoreBackup'(fileName: string): Promise<{ restored: boolean }>;
  'system.deleteBackup'(fileName: string): Promise<void>;
  'system.openBackupDir'(): Promise<void>;
  'system.openDataDir'(): Promise<void>;
  'system.exportAll'(): Promise<BackupResult>;
  'system.importAll'(): Promise<ImportResult>;
  'system.checkIntegrity'(): Promise<IntegrityResult>;
  'system.loadDemoData'(): Promise<void>;
  'system.resetData'(): Promise<void>;
  'system.toggleFullscreen'(): Promise<boolean>;
  'system.openExternal'(url: string): Promise<void>;
  'system.openDocsFolder'(): Promise<void>;
}

declare global {
  interface Window {
    pilotis: {
      call: (method: string, args: any[]) => Promise<any>;
      onNavigate: (callback: (page: string) => void) => () => void;
      onRefresh: (callback: () => void) => () => void;
      onAccount: (callback: (state: AccountState) => void) => () => void;
      platform: string;
    };
  }
}
