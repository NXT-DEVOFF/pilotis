// Types partagés entre le processus principal Electron et l'interface React.

export type ProjectStatus =
  | 'idea'
  | 'to_plan'
  | 'ready'
  | 'in_progress'
  | 'paused'
  | 'waiting'
  | 'watch'
  | 'difficulty'
  | 'done'
  | 'archived'
  | 'abandoned';

export type Priority = 'very_low' | 'low' | 'normal' | 'high' | 'urgent';
export type TaskStatus = 'todo' | 'in_progress' | 'waiting' | 'blocked' | 'review' | 'done';
export type ProgressMode = 'tasks' | 'weighted' | 'phases' | 'milestones' | 'manual';
export type HealthStatus = 'excellent' | 'normal' | 'watch' | 'difficult' | 'critical';
export type NoteKind = 'note' | 'journal' | 'report' | 'idea' | 'private';
export type DocumentType = 'pdf' | 'image' | 'doc' | 'other' | 'link';
export type RiskType = 'risk' | 'issue' | 'blocker';
export type RiskStatus = 'open' | 'monitoring' | 'resolved';
export type ThemeMode = 'dark' | 'light';
export type AccentTheme = 'teal' | 'blue' | 'violet' | 'amber' | 'rose' | 'emerald';
export type WidgetSize = 'small' | 'third' | 'medium' | 'large' | 'full';
export type WidgetType =
  | 'stats'
  | 'globalProgress'
  | 'priorityActions'
  | 'daily'
  | 'weekly'
  | 'ranking'
  | 'health'
  | 'inactive'
  | 'dailyReview'
  | 'weeklyReview'
  | 'productivity';

export interface HealthReason {
  label: string;
  penalty: number;
}

export interface HealthInfo {
  score: number;
  status: HealthStatus;
  reasons: HealthReason[];
}

export interface HealthRules {
  excellent: number;
  normal: number;
  watch: number;
  difficult: number;
  lateTaskPenalty: number;
  overdueProjectPenalty: number;
  blockedTaskPenalty: number;
  blockedTaskCap: number;
  budgetOverrunPenalty: number;
  budgetWarningPercent: number;
  budgetWarningPenalty: number;
  inactivityPenalty: number;
  riskPenalty: number;
  missedMilestonePenalty: number;
  behindPenalty: number;
}

export interface ProductivityWeights {
  tasks: number;
  objectives: number;
  timeEfficiency: number;
  regularity: number;
  deadlines: number;
}

export interface CockpitWidget {
  id: string;
  type: WidgetType;
  title?: string;
  size: WidgetSize;
  visible: boolean;
  color?: string;
  options?: Record<string, boolean | string | number>;
}

export interface CockpitLayout {
  id: string;
  name: string;
  widgets: CockpitWidget[];
}

export interface ConfigProfile {
  id: string;
  name: string;
  createdAt: string;
  settings: Partial<AppSettings>;
}

export interface AppSettings {
  theme: ThemeMode;
  accent: AccentTheme;
  density: 'comfortable' | 'compact';
  currency: 'EUR' | 'USD' | 'GBP' | 'CHF' | 'CAD' | 'XAF';
  dateFormat: 'dd/MM/yyyy' | 'yyyy-MM-dd' | 'dd-MM-yyyy';
  weekStart: 0 | 1;
  defaultProgressMode: ProgressMode;
  inactivityDays: number;
  autoBackup: boolean;
  autoBackupFrequencyHours: number;
  autoBackupKeep: number;
  windowsNotifications: boolean;
  notificationDueDays: number;
  notificationBudgetWarn: number;
  automationIntervalMin: number;
  healthRules: HealthRules;
  productivityWeights: ProductivityWeights;
  cockpitLayouts: CockpitLayout[];
  activeLayoutId: string;
  profiles: ConfigProfile[];
  lastBackupAt?: string;
}

export interface Project {
  id: number;
  name: string;
  description: string;
  icon: string;
  color: string;
  category: string;
  type: string;
  status: ProjectStatus;
  priority: Priority;
  startPlanned: string | null;
  startActual: string | null;
  endPlanned: string | null;
  endActual: string | null;
  budgetInitial: number;
  budgetPlanned: number;
  objective: string;
  expectedResult: string;
  difficulty: number;
  timeEstimatedMin: number;
  notes: string;
  tags: string[];
  customFields: Record<string, string>;
  progressionMode: ProgressMode;
  manualProgress: number;
  progress: number;
  progressWeight: number;
  archived: number;
  deletedAt: string | null;
  isFavorite: number;
  isPinned: number;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  completedAt: string | null;
}

export interface BudgetStats {
  initial: number;
  planned: number;
  expenses: number;
  incomes: number;
  available: number;
  percent: number;
  overBudget: boolean;
  warning: boolean;
}

export interface ProjectTaskCounts {
  total: number;
  done: number;
  remaining: number;
  overdue: number;
  blocked: number;
  urgent: number;
  inProgress: number;
}

export interface ProjectSummary extends Project {
  health: HealthInfo;
  taskCounts: ProjectTaskCounts;
  budget: BudgetStats;
  timeActualMin: number;
  theoreticalProgress: number;
  milestoneCount: number;
  milestoneReached: number;
  milestoneLate: number;
  phaseCount: number;
  daysRemaining: number | null;
  isLate: boolean;
  inactiveDays: number;
  isInactive: boolean;
}

export interface Phase {
  id: number;
  projectId: number;
  name: string;
  description: string;
  position: number;
  weight: number;
  startDate: string | null;
  endDate: string | null;
  color: string;
  createdAt: string;
  updatedAt: string;
  progress?: number;
  taskCount?: number;
  doneCount?: number;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Task {
  id: number;
  projectId: number | null;
  phaseId: number | null;
  parentId: number | null;
  name: string;
  description: string;
  category: string;
  priority: Priority;
  status: TaskStatus;
  startDate: string | null;
  dueDate: string | null;
  endDate: string | null;
  estimatedMin: number;
  progress: number;
  notes: string;
  tags: string[];
  importance: number;
  weight: number;
  assignee: string;
  recurrenceRule: '' | 'daily' | 'weekly' | 'monthly';
  recurrenceEnd: string | null;
  checklist: ChecklistItem[];
  isToday: number;
  isWeek: number;
  archived: number;
  deletedAt: string | null;
  deletedBatch: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  // Champs calculés
  actualMin: number;
  dependsOn: number[];
  blocks?: number[];
  projectName?: string | null;
  projectColor?: string | null;
  phaseName?: string | null;
  parentName?: string | null;
  childCount?: number;
  isOverdue?: boolean;
  isBlockedByDeps?: boolean;
  kanbanColumnId?: number | null;
}

export interface Milestone {
  id: number;
  projectId: number;
  name: string;
  description: string;
  targetDate: string | null;
  status: 'pending' | 'reached';
  importance: number;
  reachedAt: string | null;
  createdAt: string;
  updatedAt: string;
  projectName?: string;
  projectColor?: string;
  isLate?: boolean;
}

export interface Objective {
  id: number;
  title: string;
  description: string;
  period: 'day' | 'week';
  dateRef: string;
  projectId: number | null;
  completed: number;
  completedAt: string | null;
  createdAt: string;
  projectName?: string | null;
  projectColor?: string | null;
}

export interface TimeEntry {
  id: number;
  projectId: number | null;
  taskId: number | null;
  description: string;
  date: string;
  startTime: string;
  endTime: string | null;
  durationSec: number;
  isRunning: number;
  isPaused: number;
  createdAt: string;
  projectName?: string | null;
  projectColor?: string | null;
  taskName?: string | null;
  elapsedSec?: number;
}

export interface Transaction {
  id: number;
  projectId: number;
  type: 'expense' | 'income';
  category: string;
  label: string;
  amount: number;
  date: string;
  notes: string;
  attachmentPath: string | null;
  attachmentName: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  projectName?: string;
  projectColor?: string;
}

export interface DocumentItem {
  id: number;
  projectId: number | null;
  taskId: number | null;
  name: string;
  folder: string;
  type: DocumentType;
  filePath: string | null;
  externalUrl: string | null;
  sizeBytes: number;
  notes: string;
  deletedAt: string | null;
  createdAt: string;
  projectName?: string | null;
  taskName?: string | null;
}

export interface Note {
  id: number;
  projectId: number | null;
  taskId: number | null;
  title: string;
  content: string;
  kind: NoteKind;
  tags: string[];
  isPinned: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  projectName?: string | null;
  projectColor?: string | null;
}

export interface Risk {
  id: number;
  projectId: number;
  taskId: number | null;
  title: string;
  description: string;
  type: RiskType;
  probability: number;
  impact: number;
  status: RiskStatus;
  cause: string;
  solution: string;
  dueDate: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  projectName?: string;
  projectColor?: string;
}

export interface ActivityLog {
  id: number;
  entityType: string;
  entityId: number;
  projectId: number | null;
  action: string;
  detail: string;
  createdAt: string;
}

export interface ProgressSnapshot {
  id: number;
  projectId: number;
  date: string;
  progress: number;
  plannedProgress: number;
  createdAt: string;
}

export interface KanbanColumn {
  id: number;
  key: string | null;
  title: string;
  color: string;
  position: number;
  isSystem: number;
}

export interface ProjectVersion {
  id: number;
  projectId: number;
  label: string;
  note: string;
  snapshot: string;
  createdAt: string;
}

export interface TaskTemplateData {
  name: string;
  description?: string;
  category?: string;
  priority?: Priority;
  estimatedMin?: number;
  importance?: number;
  weight?: number;
  tags?: string[];
  checklist?: { text: string; done?: boolean }[];
  subtasks?: { name: string; estimatedMin?: number; priority?: Priority }[];
}

export interface ProjectTemplateData {
  category?: string;
  type?: string;
  priority?: Priority;
  difficulty?: number;
  objective?: string;
  expectedResult?: string;
  tags?: string[];
  notes?: string;
  phases?: {
    name: string;
    description?: string;
    weight?: number;
    color?: string;
    startOffset?: number;
    endOffset?: number;
    tasks?: {
      name: string;
      description?: string;
      estimatedMin?: number;
      priority?: Priority;
      importance?: number;
      weight?: number;
      dueOffset?: number;
      startOffset?: number;
      subtasks?: { name: string; estimatedMin?: number }[];
      checklist?: { text: string }[];
    }[];
    milestones?: { name: string; targetOffset?: number; importance?: number }[];
  }[];
}

export interface Template {
  id: number;
  name: string;
  description: string;
  kind: 'project' | 'task';
  data: ProjectTemplateData | TaskTemplateData;
  createdAt: string;
  updatedAt: string;
}

export interface TaskInput {
  id?: number;
  projectId?: number | null;
  phaseId?: number | null;
  parentId?: number | null;
  name: string;
  description?: string;
  category?: string;
  priority?: Priority;
  status?: TaskStatus;
  startDate?: string | null;
  dueDate?: string | null;
  endDate?: string | null;
  estimatedMin?: number;
  progress?: number;
  notes?: string;
  tags?: string[];
  importance?: number;
  weight?: number;
  assignee?: string;
  recurrenceRule?: '' | 'daily' | 'weekly' | 'monthly';
  recurrenceEnd?: string | null;
  checklist?: ChecklistItem[];
  isToday?: number;
  isWeek?: number;
  dependsOn?: number[];
}

export interface ProjectInput {
  id?: number;
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  category?: string;
  type?: string;
  status?: ProjectStatus;
  priority?: Priority;
  startPlanned?: string | null;
  startActual?: string | null;
  endPlanned?: string | null;
  endActual?: string | null;
  budgetInitial?: number;
  budgetPlanned?: number;
  objective?: string;
  expectedResult?: string;
  difficulty?: number;
  timeEstimatedMin?: number;
  notes?: string;
  tags?: string[];
  customFields?: Record<string, string>;
  progressionMode?: ProgressMode;
  manualProgress?: number;
  progressWeight?: number;
  templateId?: number;
  templateStartDate?: string;
}

export interface TaskFilters {
  projectId?: number | null;
  includeDone?: boolean;
  includeArchived?: boolean;
}

export interface ScoreComponent {
  key: string;
  label: string;
  raw: number;
  weight: number;
  points: number;
  measurable: boolean;
  explanation: string;
}

export interface ProductivityResult {
  score: number;
  breakdown: ScoreComponent[];
  weights: ProductivityWeights;
  metrics: {
    tasksDone7: number;
    objectivesDone: number;
    objectivesTotal: number;
    minutesActual7: number;
    minutesEstimatedDone7: number;
    activeDays7: number;
    deadlineRespect: number;
  };
}

export interface RankedProject {
  project: ProjectSummary;
  metric: number;
  metricLabel: string;
}

export interface ProjectRanking {
  id: string;
  title: string;
  description: string;
  items: RankedProject[];
}

export interface NextAction extends Task {
  score: number;
  scoreReasons: string[];
}

export interface DailyReviewData {
  completedTasks: { id: number; name: string; projectName: string | null }[];
  minutesToday: number;
  objectivesReached: number;
  objectivesMissed: number;
  projectsAdvanced: { id: number; name: string; color: string }[];
  projectsNotAdvanced: { id: number; name: string; color: string }[];
  postponedTasks: number;
  nextPriorities: NextAction[];
}

export interface WeeklyReviewData {
  progressGlobal: number;
  progressDelta: number;
  perProject: { id: number; name: string; color: string; progress: number; delta: number }[];
  tasksDone: number;
  tasksOverdue: number;
  minutesSpent: number;
  budgetSpent: number;
  objectivesReached: number;
  objectivesMissed: number;
  difficulties: { title: string; projectName: string; severity: number }[];
  blockers: { title: string; projectName: string; kind: string }[];
  nextWeekPriorities: NextAction[];
}

export interface CockpitStats {
  totalProjects: number;
  inProgress: number;
  completed: number;
  waiting: number;
  paused: number;
  late: number;
  blocked: number;
  abandoned: number;
  idea: number;
  archived: number;
  avgProgress: number;
  totalTasks: number;
  doneTasks: number;
  remainingTasks: number;
  urgentTasks: number;
  overdueTasks: number;
  blockedTasks: number;
}

export interface CockpitData {
  generatedAt: string;
  stats: CockpitStats;
  progress: {
    value: number;
    delta7: number;
    delta30: number;
    planned: number;
    actual: number;
    diff: number;
    history: { date: string; actual: number; planned: number }[];
  };
  nextActions: NextAction[];
  rankings: ProjectRanking[];
  healthProjects: ProjectSummary[];
  inactiveProjects: ProjectSummary[];
  inactiveThreshold: number;
  daily: {
    date: string;
    objectives: Objective[];
    tasksToday: Task[];
    urgentTasks: Task[];
    overdueTasks: Task[];
    plannedMin: number;
    doneMin: number;
    percent: number;
  };
  weekly: {
    weekStart: string;
    weekEnd: string;
    objectives: Objective[];
    focusProjects: ProjectSummary[];
    importantTasks: Task[];
    milestones: Milestone[];
    deadlines: Task[];
    projectDeadlines: { id: number; name: string; color: string; endPlanned: string }[];
    plannedMin: number;
    progress: number;
    review: WeeklyReviewData;
  };
  dailyReview: DailyReviewData;
  weeklyReview: WeeklyReviewData;
  productivity: ProductivityResult;
  projects: ProjectSummary[];
}

export interface AutomationRule {
  id: number;
  name: string;
  description: string;
  triggerType: string;
  triggerConfig: Record<string, any>;
  conditionType: string;
  conditionConfig: Record<string, any>;
  actionType: string;
  actionConfig: Record<string, any>;
  enabled: number;
  builtin: number;
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationLog {
  id: number;
  ruleId: number | null;
  ruleName?: string;
  message: string;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  projectId: number | null;
  taskId: number | null;
  severity: 'info' | 'success' | 'warning' | 'danger';
  dedupeKey: string | null;
  isRead: number;
  createdAt: string;
  projectName?: string | null;
}

export interface SavedSearch {
  id: number;
  name: string;
  query: string;
  filters: Record<string, any>;
  createdAt: string;
}

export interface SearchResults {
  projects: { id: number; title: string; subtitle: string; meta: string; status?: string }[];
  tasks: { id: number; title: string; subtitle: string; meta: string; projectId: number | null }[];
  documents: { id: number; title: string; subtitle: string; meta: string; projectId: number | null }[];
  notes: { id: number; title: string; subtitle: string; meta: string; projectId: number | null }[];
  objectives: { id: number; title: string; subtitle: string; meta: string }[];
  milestones: { id: number; title: string; subtitle: string; meta: string; projectId: number }[];
  transactions: { id: number; title: string; subtitle: string; meta: string; projectId: number }[];
  events: { id: string; title: string; subtitle: string; meta: string; date: string }[];
}

export interface TrashItem {
  type: 'project' | 'task' | 'document' | 'note' | 'transaction' | 'risk';
  id: number;
  batch: string | null;
  title: string;
  subtitle: string;
  deletedAt: string;
  projectId: number | null;
  extraCount?: number;
}

export interface SystemInfo {
  version: string;
  dataDir: string;
  backupDir: string;
  dbPath: string;
  dbSize: number;
  userData: string;
  platform: string;
  isDev: boolean;
  counts: Record<string, number>;
}

export interface BackupInfo {
  fileName: string;
  path: string;
  size: number;
  createdAt: string;
}

export interface IntegrityResult {
  ok: boolean;
  messages: string[];
  counts: Record<string, number>;
}

export interface ProjectDetail {
  project: ProjectSummary;
  phases: Phase[];
  tasks: Task[];
  milestones: Milestone[];
  risks: Risk[];
  transactions: Transaction[];
  timeEntries: TimeEntry[];
  documents: DocumentItem[];
  notes: Note[];
  versions: ProjectVersion[];
  activity: ActivityLog[];
  progressHistory: ProgressSnapshot[];
  stats: {
    taskCounts: ProjectTaskCounts;
    budget: BudgetStats;
    health: HealthInfo;
  };
}

export interface AccountUser {
  id: string;
  email: string;
  name: string;
}

export type SyncPhase = 'signed_out' | 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface AccountState {
  signedIn: boolean;
  user: AccountUser | null;
  serverUrl: string;
  phase: SyncPhase;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface AccountAuthInput {
  email: string;
  password: string;
  name?: string;
  serverUrl?: string;
}

export interface AccountPasswordInput {
  currentPassword: string;
  newPassword: string;
}

export interface AccountDeleteInput {
  password: string;
}

export interface AccountSession {
  deviceId: string;
  label: string;
  current: boolean;
  lastSeenAt: string;
  sessions: number;
}

export interface AccountSessionRevokeInput {
  deviceId?: string;
  allOthers?: boolean;
}

export interface AccountSessionRevokeResult {
  revoked: number;
}

// ---------------------------------------------------------------- TeraBox
// Connexion au stockage TeraBox via l'API officielle Open Platform (jetons et
// identifiants stockés uniquement sur cet ordinateur, jamais synchronisés).

export interface TeraBoxCredentialsInput {
  clientId: string;
  clientSecret: string;
  privateSecret: string;
}

export interface TeraBoxState {
  /** Identifiants d'application (client_id, client_secret, private_secret) enregistrés. */
  configured: boolean;
  /** Compte TeraBox autorisé (jeton d'accès présent). */
  connected: boolean;
  clientId: string;
  /** Dossier TeraBox réservé à l'application (toutes les opérations restent dans ce dossier). */
  appFolder: string;
  userId: string | null;
  userName: string | null;
  vipType: number | null;
  quotaTotal: number | null;
  quotaUsed: number | null;
  expiresAt: string | null;
  lastError: string | null;
}

export interface TeraBoxLoginStart {
  /** Code QR fourni par TeraBox (image PNG encodée en data URL). */
  qrDataUrl: string;
  expiresIn: number;
  interval: number;
}

export interface TeraBoxLoginPoll {
  done: boolean;
  state: TeraBoxState;
}

export interface TeraBoxEntry {
  fsId: string;
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modifiedAt: string | null;
  category: number;
}

export interface TeraBoxListing {
  dir: string;
  entries: TeraBoxEntry[];
}

export interface TeraBoxUploadResult {
  uploaded: number;
  cancelled?: boolean;
  entry?: TeraBoxEntry | null;
  state: TeraBoxState;
}

export interface TeraBoxDownloadResult {
  saved: boolean;
  path?: string;
  cancelled?: boolean;
}

export interface BootstrapData {
  settings: AppSettings;
  config: { dataDir: string; backupDir: string; dbPath: string; version: string; isDev: boolean };
  columns: KanbanColumn[];
  activeTimer: TimeEntry | null;
  unreadNotifications: number;
  projectsLite: { id: number; name: string; color: string; status: ProjectStatus }[];
  account: AccountState;
}

export type ExportFormat = 'pdf' | 'xlsx' | 'csv' | 'html';
