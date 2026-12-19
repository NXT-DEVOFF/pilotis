import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Db, defaultSettings, mergeSettings } from './db';
import { AutomationsService } from './services/automations';
import { ContentService } from './services/content';
import { ProjectsService } from './services/projects';
import { TasksService } from './services/tasks';
import { TrackingService } from './services/tracking';
import { buildCockpitData, computeHealth, theoreticalProgressAt, weightedAverage } from './analytics';
import {
  PROJECT_STATUSES,
  PROGRESS_MODES,
  statusLabel,
  priorityLabel,
} from '../shared/constants';
import {
  addDays,
  clamp,
  diffDays,
  isoDatePart,
  nowIso,
  todayStr,
  toDateStr,
} from '../shared/date';
import type {
  ActivityLog,
  AppSettings,
  BudgetStats,
  CockpitData,
  ConfigProfile,
  HealthInfo,
  Milestone,
  NotificationItem,
  Phase,
  Project,
  ProjectStatus,
  ProjectSummary,
  ProgressMode,
  Task,
  TimeEntry,
  Transaction,
  IntegrityResult,
} from '../shared/types';

export function entryElapsedSec(entry: Pick<TimeEntry, 'durationSec' | 'isRunning' | 'isPaused' | 'startTime'>, nowMs = Date.now()): number {
  let sec = Number(entry.durationSec) || 0;
  if (entry.isRunning && !entry.isPaused) {
    const start = new Date(entry.startTime).getTime();
    if (!Number.isNaN(start)) sec += Math.max(0, (nowMs - start) / 1000);
  }
  return sec;
}

export function effectiveTaskProgress(task: Task, byParent: Map<number | null, Task[]>, visited = new Set<number>()): number {
  if (task.status === 'done') return 100;
  const children = (byParent.get(task.id) ?? []).filter((c) => c.id !== task.id);
  if (children.length === 0) return clamp(Number(task.progress) || 0, 0, 100);
  if (visited.has(task.id)) return clamp(Number(task.progress) || 0, 0, 100);
  visited.add(task.id);
  // On ignore les tâches parentes sans enfant ; les enfants sont pondérés par leur poids.
  let sum = 0;
  let weight = 0;
  for (const child of children) {
    const w = Math.max(0.01, Number(child.weight) || 1);
    sum += effectiveTaskProgress(child, byParent, visited) * w;
    weight += w;
  }
  return weight > 0 ? sum / weight : clamp(Number(task.progress) || 0, 0, 100);
}

export function buildParentMap(tasks: Task[]): Map<number | null, Task[]> {
  const map = new Map<number | null, Task[]>();
  const ids = new Set(tasks.map((t) => t.id));
  for (const task of tasks) {
    const parentKey = task.parentId != null && ids.has(task.parentId) ? task.parentId : null;
    const list = map.get(parentKey) ?? [];
    list.push(task);
    map.set(parentKey, list);
  }
  return map;
}

export function computeProjectProgressValue(
  project: Pick<Project, 'status' | 'progressionMode' | 'manualProgress'>,
  tasks: Task[],
  phases: Phase[],
  milestones: Milestone[],
): number {
  if (project.status === 'done') return 100;
  const mode: ProgressMode = project.progressionMode || 'weighted';
  if (mode === 'manual') return clamp(Math.round(Number(project.manualProgress) || 0), 0, 100);

  const active = tasks.filter((t) => !t.deletedAt && !t.archived);
  const ids = new Set(active.map((t) => t.id));
  const childParentIds = new Set(active.map((t) => t.parentId).filter((id): id is number => id != null && ids.has(id)));
  const leaves = active.filter((t) => !childParentIds.has(t.id));
  const leafProgress = (t: Task) => (t.status === 'done' ? 100 : clamp(Number(t.progress) || 0, 0, 100));
  const weightedLeaves = (list: Task[]) => {
    let sum = 0;
    let weight = 0;
    for (const t of list) {
      const w = Math.max(0.01, Number(t.weight) || 1);
      sum += leafProgress(t) * w;
      weight += w;
    }
    return weight > 0 ? sum / weight : 0;
  };

  if (mode === 'tasks') {
    if (leaves.length === 0) return clamp(Number(project.manualProgress) || 0, 0, 100);
    return (leaves.filter((t) => t.status === 'done').length / leaves.length) * 100;
  }

  if (mode === 'milestones') {
    if (milestones.length > 0) {
      return (milestones.filter((m) => m.status === 'reached').length / milestones.length) * 100;
    }
    return leaves.length > 0 ? weightedLeaves(leaves) : clamp(Number(project.manualProgress) || 0, 0, 100);
  }

  if (mode === 'phases') {
    if (phases.length === 0) {
      return leaves.length > 0 ? weightedLeaves(leaves) : clamp(Number(project.manualProgress) || 0, 0, 100);
    }
    let sum = 0;
    let weight = 0;
    for (const phase of phases) {
      const phaseLeaves = leaves.filter((t) => t.phaseId === phase.id);
      const pw = Math.max(0.01, Number(phase.weight) || 1);
      sum += weightedLeaves(phaseLeaves) * pw;
      weight += pw;
    }
    const unassigned = leaves.filter((t) => t.phaseId == null || !phases.some((p) => p.id === t.phaseId));
    if (unassigned.length > 0) {
      const avgPhaseWeight = weight / phases.length;
      const pw = Math.max(0.01, avgPhaseWeight * 0.5);
      sum += weightedLeaves(unassigned) * pw;
      weight += pw;
    }
    return weight > 0 ? sum / weight : 0;
  }

  // Pondérée par importance (mode par défaut)
  if (leaves.length > 0) return weightedLeaves(leaves);
  return clamp(Number(project.manualProgress) || 0, 0, 100);
}

export class Engine {
  db: Db;
  docsDir: string;
  onNotification?: (n: NotificationItem) => void;
  suppressNotifications = false;

  projects: ProjectsService;
  tasks: TasksService;
  tracking: TrackingService;
  content: ContentService;
  automations: AutomationsService;

  constructor(opts: { dbPath: string; docsDir: string }) {
    this.docsDir = opts.docsDir;
    fs.mkdirSync(this.docsDir, { recursive: true });
    fs.mkdirSync(path.join(this.docsDir, 'documents'), { recursive: true });
    fs.mkdirSync(path.join(this.docsDir, 'justificatifs'), { recursive: true });
    this.db = new Db(opts.dbPath);
    this.projects = new ProjectsService(this);
    this.tasks = new TasksService(this);
    this.tracking = new TrackingService(this);
    this.content = new ContentService(this);
    this.automations = new AutomationsService(this);
    // Recalcule les progressions au démarrage (sans générer de notifications en rafale).
    this.refreshAllProgress(false);
  }

  // ------------------------------------------------------------------
  // Réglages & profils
  // ------------------------------------------------------------------
  getSettings(): AppSettings {
    return this.db.getSettings();
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const current = this.getSettings();
    const next = mergeSettings(current, patch);
    this.db.saveSettings(next);
    return next;
  }

  resetSettings(): AppSettings {
    const fresh = defaultSettings();
    this.db.saveSettings(fresh);
    return fresh;
  }

  saveProfile(name: string): AppSettings {
    const s = this.getSettings();
    const clean = name.trim() || `Profil ${s.profiles.length + 1}`;
    const profile: ConfigProfile = {
      id: crypto.randomUUID(),
      name: clean,
      createdAt: nowIso(),
      settings: { ...s, profiles: [] },
    };
    // On conserve les profils existants et on remplace un profil de même nom.
    const profiles = [...s.profiles.filter((p) => p.name !== clean), profile];
    return this.updateSettings({ profiles });
  }

  applyProfile(id: string): AppSettings {
    const s = this.getSettings();
    const profile = s.profiles.find((p) => p.id === id);
    if (!profile) throw new Error('Profil introuvable.');
    const profiles = s.profiles;
    const applied = mergeSettings(s, {
      ...profile.settings,
      profiles,
      cockpitLayouts: profile.settings.cockpitLayouts ?? s.cockpitLayouts,
      activeLayoutId: profile.settings.activeLayoutId ?? s.activeLayoutId,
    });
    this.db.saveSettings(applied);
    return applied;
  }

  deleteProfile(id: string): AppSettings {
    const s = this.getSettings();
    return this.updateSettings({ profiles: s.profiles.filter((p) => p.id !== id) });
  }

  // ------------------------------------------------------------------
  // Journal d'activité & notifications
  // ------------------------------------------------------------------
  log(entityType: string, entityId: number, action: string, detail = '', projectId: number | null = null): void {
    this.db.insert('activity_log', {
      entityType,
      entityId,
      projectId: projectId ?? null,
      action,
      detail,
      createdAt: nowIso(),
    });
  }

  touchProject(projectId: number | null | undefined): void {
    if (projectId == null) return;
    const now = nowIso();
    this.db.run('UPDATE projects SET last_activity_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', now, now, projectId);
  }

  notify(input: {
    type: string;
    title: string;
    message: string;
    projectId?: number | null;
    taskId?: number | null;
    severity?: 'info' | 'success' | 'warning' | 'danger';
    dedupeKey?: string | null;
  }): NotificationItem | null {
    if (input.dedupeKey) {
      const exists = this.db.get<{ id: number }>('SELECT id FROM notifications WHERE dedupe_key = ?', input.dedupeKey);
      if (exists) return null;
    }
    const id = this.db.insert('notifications', {
      type: input.type,
      title: input.title,
      message: input.message,
      projectId: input.projectId ?? null,
      taskId: input.taskId ?? null,
      severity: input.severity ?? 'info',
      dedupeKey: input.dedupeKey ?? null,
      isRead: 0,
      createdAt: nowIso(),
    });
    const notification = this.notifications.get(id);
    if (notification && this.onNotification && !this.suppressNotifications) {
      try {
        this.onNotification(notification);
      } catch {
        /* une notification native ne doit jamais bloquer le logiciel */
      }
    }
    return notification;
  }

  notifications = {
    list: (limit = 300): NotificationItem[] => {
      return this.db.all<NotificationItem>(
        `SELECT n.*, p.name AS project_name FROM notifications n
         LEFT JOIN projects p ON p.id = n.project_id
         ORDER BY n.created_at DESC, n.id DESC LIMIT ?`,
        limit,
      );
    },
    get: (id: number): NotificationItem | null => {
      return this.db.get<NotificationItem>(
        `SELECT n.*, p.name AS project_name FROM notifications n
         LEFT JOIN projects p ON p.id = n.project_id WHERE n.id = ?`,
        id,
      );
    },
    unreadCount: (): number => {
      return Number(this.db.get<{ c: number }>('SELECT COUNT(*) AS c FROM notifications WHERE is_read = 0')?.c ?? 0);
    },
    markRead: (id: number): void => {
      this.db.run('UPDATE notifications SET is_read = 1 WHERE id = ?', id);
    },
    markAllRead: (): void => {
      this.db.run('UPDATE notifications SET is_read = 1 WHERE is_read = 0');
    },
    delete: (id: number): void => {
      this.db.run('DELETE FROM notifications WHERE id = ?', id);
    },
    clearRead: (): void => {
      this.db.run('DELETE FROM notifications WHERE is_read = 1');
    },
  };

  // ------------------------------------------------------------------
  // Fichiers gérés (documents, justificatifs)
  // ------------------------------------------------------------------
  resolveManaged(filePath: string): string {
    const root = path.resolve(this.docsDir);
    const abs = path.resolve(path.isAbsolute(filePath) ? filePath : path.join(this.docsDir, filePath));
    if (abs !== root && !abs.startsWith(root + path.sep)) {
      throw new Error('Chemin de fichier non autorisé.');
    }
    return abs;
  }

  sanitizeFileName(name: string): string {
    const base = path.basename(name || 'fichier');
    const cleaned = base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
    return (cleaned || 'fichier').slice(0, 120);
  }

  copyIntoManaged(sourceAbs: string, subdir: 'documents' | 'justificatifs'): { relPath: string; size: number; name: string } {
    if (!fs.existsSync(sourceAbs)) throw new Error('Fichier source introuvable.');
    const originalName = this.sanitizeFileName(sourceAbs);
    const unique = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}-${originalName}`;
    const sub = subdir === 'justificatifs' ? 'justificatifs' : 'documents';
    const destDir = path.join(this.docsDir, sub);
    fs.mkdirSync(destDir, { recursive: true });
    const destAbs = path.join(destDir, unique);
    fs.copyFileSync(sourceAbs, destAbs);
    const stat = fs.statSync(destAbs);
    return { relPath: `${sub}/${unique}`, size: stat.size, name: originalName };
  }

  deleteManagedFile(filePath: string | null | undefined): void {
    if (!filePath) return;
    try {
      const abs = path.resolve(this.resolveManaged(filePath));
      const root = path.resolve(this.docsDir);
      if (!abs.startsWith(root + path.sep)) return;
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
    } catch {
      /* ignore */
    }
  }

  // ------------------------------------------------------------------
  // Progression, historique, résumés & santé
  // ------------------------------------------------------------------
  recomputeProject(projectId: number, opts: { fireEvents?: boolean } = {}): number {
    const project = this.db.get<Project>('SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL', projectId);
    if (!project) return 0;
    const tasks = this.db.all<Task>('SELECT * FROM tasks WHERE project_id = ? AND deleted_at IS NULL AND archived = 0', projectId);
    const phases = this.db.all<Phase>('SELECT * FROM phases WHERE project_id = ? ORDER BY position, id', projectId);
    const milestones = this.db.all<Milestone>('SELECT * FROM milestones WHERE project_id = ? ORDER BY target_date, id', projectId);
    const previous = Number(project.progress) || 0;
    let progress = computeProjectProgressValue(project, tasks, phases, milestones);
    if (project.status === 'done') progress = 100;
    progress = Math.round(clamp(progress, 0, 100) * 10) / 10;
    const today = todayStr();
    const planned = theoreticalProgressAt(project, today);
    if (Math.abs(previous - progress) > 0.0001) {
      this.db.run('UPDATE projects SET progress = ? WHERE id = ?', progress, projectId);
    }
    const todaySnapshot = this.db.get<{ progress: number; plannedProgress: number }>(
      'SELECT progress, planned_progress AS plannedProgress FROM progress_history WHERE project_id = ? AND date = ?',
      projectId,
      today,
    );
    if (
      !todaySnapshot ||
      Math.abs((Number(todaySnapshot.progress) || 0) - progress) > 0.001 ||
      Math.abs((Number(todaySnapshot.plannedProgress) || 0) - planned) > 0.001
    ) {
      this.db.run(
        `INSERT INTO progress_history (project_id, date, progress, planned_progress, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(project_id, date) DO UPDATE SET progress = excluded.progress, planned_progress = excluded.planned_progress`,
        projectId,
        today,
        progress,
        planned,
        nowIso(),
      );
    }
    if (opts.fireEvents !== false) {
      if (previous < 99.999 && progress >= 99.999 && !['archived', 'abandoned'].includes(project.status)) {
        this.automations.fireEvent('project_completed', { projectId, entityKey: `${projectId}:${todayStr()}` });
      }
    }
    return progress;
  }

  refreshAllProgress(fireEvents = false): void {
    const rows = this.db.all<{ id: number }>('SELECT id FROM projects WHERE deleted_at IS NULL');
    for (const row of rows) this.recomputeProject(row.id, { fireEvents });
  }

  computeTheoretical(project: Project, date = todayStr()): number {
    return theoreticalProgressAt(project, date);
  }

  buildSummaries(projectRows: Project[]): ProjectSummary[] {
    if (projectRows.length === 0) return [];
    const settings = this.getSettings();
    const today = todayStr();
    const nowMs = Date.now();
    const ids = projectRows.map((p) => p.id);
    const ph = ids.map(() => '?').join(',');
    const allTasks = this.db.all<Task>(`SELECT * FROM tasks WHERE deleted_at IS NULL AND project_id IN (${ph})`, ...ids);
    const allPhases = this.db.all<Phase>(`SELECT * FROM phases WHERE project_id IN (${ph}) ORDER BY position, id`, ...ids);
    const allMilestones = this.db.all<Milestone>(`SELECT * FROM milestones WHERE project_id IN (${ph})`, ...ids);
    const allTransactions = this.db.all<Transaction>(`SELECT * FROM transactions WHERE deleted_at IS NULL AND project_id IN (${ph})`, ...ids);
    const allTime = this.db.all<TimeEntry>(`SELECT * FROM time_entries WHERE project_id IN (${ph})`, ...ids);
    const allRisks = this.db.all<any>(`SELECT * FROM risks WHERE deleted_at IS NULL AND project_id IN (${ph})`, ...ids);

    const groupByProject = <T extends { projectId: number | null }>(items: T[]): Map<number, T[]> => {
      const map = new Map<number, T[]>();
      for (const item of items) {
        if (item.projectId == null) continue;
        const list = map.get(item.projectId) ?? [];
        list.push(item);
        map.set(item.projectId, list);
      }
      return map;
    };
    const taskGroup = groupByProject(allTasks);
    const milestonesByProject = groupByProject(allMilestones);
    const phasesByProject = groupByProject(allPhases);
    const transactionsByProject = groupByProject(allTransactions);
    const timeByProject = groupByProject(allTime);
    const risksByProject = groupByProject(allRisks);

    return projectRows.map((project) => {
      const projectTasksAll = taskGroup.get(project.id) ?? [];
      const activeTasks = projectTasksAll.filter((t) => !t.archived);
      const phases = phasesByProject.get(project.id) ?? [];
      const milestones = milestonesByProject.get(project.id) ?? [];
      const transactions = transactionsByProject.get(project.id) ?? [];
      const expenses = transactions.filter((t) => t.type === 'expense').reduce((s, t) => s + (Number(t.amount) || 0), 0);
      const incomes = transactions.filter((t) => t.type === 'income').reduce((s, t) => s + (Number(t.amount) || 0), 0);
      const plannedBudget = Number(project.budgetPlanned) || 0;
      const available = plannedBudget + incomes - expenses;
      const percent = plannedBudget > 0 ? (expenses / plannedBudget) * 100 : 0;
      const overBudget = available < -0.004;
      const budget: BudgetStats = {
        initial: Number(project.budgetInitial) || 0,
        planned: plannedBudget,
        expenses: Math.round(expenses * 100) / 100,
        incomes: Math.round(incomes * 100) / 100,
        available: Math.round(available * 100) / 100,
        percent: Math.round(percent * 10) / 10,
        overBudget,
        warning: !overBudget && plannedBudget > 0 && percent >= settings.notificationBudgetWarn,
      };
      const timeActualMin = (timeByProject.get(project.id) ?? []).reduce((s, e) => s + entryElapsedSec(e, nowMs) / 60, 0);

      const progress = project.status === 'archived' ? (Number(project.progress) || 0) : computeProjectProgressValue(project, projectTasksAll, phases, milestones);
      const theoreticalProgress = project.status === 'done' || project.status === 'archived' ? 100 : theoreticalProgressAt(project, today);
      const openTasks = activeTasks.filter((t) => t.status !== 'done');
      const taskCounts = {
        total: activeTasks.length,
        done: activeTasks.filter((t) => t.status === 'done').length,
        remaining: openTasks.length,
        overdue: openTasks.filter((t) => t.dueDate && t.dueDate < today).length,
        blocked: openTasks.filter((t) => t.status === 'blocked').length,
        urgent: openTasks.filter((t) => t.priority === 'urgent').length,
        inProgress: openTasks.filter((t) => t.status === 'in_progress').length,
      };
      const lastActivityDate = isoDatePart(project.lastActivityAt) || isoDatePart(project.createdAt) || today;
      const inactiveDays = Math.max(0, diffDays(lastActivityDate, today));
      const isLate = Boolean(project.endPlanned && project.endPlanned < today && ['ready', 'in_progress', 'paused', 'waiting', 'watch', 'difficulty'].includes(project.status));
      const endPlanned = project.endPlanned;
      const daysRemaining = endPlanned ? diffDays(today, endPlanned) : null;
      const highRisks = (risksByProject.get(project.id) ?? []).filter((r) => r.status !== 'resolved' && r.probability * r.impact >= 12).length;
      const missedMilestones = milestones.filter((m) => m.status !== 'reached' && m.targetDate && m.targetDate < today).length;
      const health: HealthInfo = computeHealth({
        status: project.status,
        progress: Math.round(progress * 10) / 10,
        theoreticalProgress,
        taskCounts,
        budget,
        inactiveDays,
        highRisks,
        missedMilestones,
        isLate,
        settings,
      });
      const isInactive = !['done', 'archived', 'abandoned'].includes(project.status) && inactiveDays >= settings.inactivityDays;

      return {
        ...project,
        progress: Math.round(progress * 10) / 10,
        health,
        taskCounts,
        budget,
        timeActualMin: Math.round(timeActualMin),
        theoreticalProgress,
        milestoneCount: milestones.length,
        milestoneReached: milestones.filter((m) => m.status === 'reached').length,
        milestoneLate: missedMilestones,
        phaseCount: phases.length,
        daysRemaining,
        isLate,
        inactiveDays,
        isInactive,
      };
    });
  }

  listSummaries(mode: 'active' | 'archived' | 'all' = 'all'): ProjectSummary[] {
    let where = 'deleted_at IS NULL';
    if (mode === 'active') where += ' AND archived = 0';
    else if (mode === 'archived') where += ' AND archived = 1';
    const rows = this.db.all<Project>(`SELECT * FROM projects WHERE ${where} ORDER BY is_pinned DESC, updated_at DESC, id DESC`);
    return this.buildSummaries(rows);
  }

  getSummaryById(id: number): ProjectSummary | null {
    const row = this.db.get<Project>('SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL', id);
    if (!row) return null;
    return this.buildSummaries([row])[0];
  }

  getActivity(limit = 200, entityType?: string, entityId?: number): ActivityLog[] {
    if (entityType && entityId != null) {
      return this.db.all<ActivityLog>(
        'SELECT * FROM activity_log WHERE entity_type = ? AND entity_id = ? ORDER BY created_at DESC, id DESC LIMIT ?',
        entityType,
        entityId,
        limit,
      );
    }
    return this.db.all<ActivityLog>('SELECT * FROM activity_log ORDER BY created_at DESC, id DESC LIMIT ?', limit);
  }

  // ------------------------------------------------------------------
  // Cockpit
  // ------------------------------------------------------------------
  getCockpit(): CockpitData {
    // Recalcul silencieux pour disposer de données fraîches et d'un instantané du jour.
    this.refreshAllProgress(false);
    const projectRows = this.db.all<Project>('SELECT * FROM projects WHERE deleted_at IS NULL ORDER BY is_pinned DESC, id DESC');
    const projects = this.buildSummaries(projectRows);
    const tasks = this.tasks.list({ includeArchived: true });
    const objectives = this.tracking.listObjectives();
    const milestones = this.projects.listMilestones();
    const timeEntries = this.tracking.listTime();
    const transactions = this.tracking.listTransactions();
    const risks = this.content.listRisks();
    const progressHistory = this.db.all<any>('SELECT * FROM progress_history ORDER BY date ASC, id ASC');
    const activity = this.getActivity(500);
    return buildCockpitData({
      settings: this.getSettings(),
      now: new Date(),
      projects,
      tasks,
      objectives,
      milestones,
      timeEntries,
      transactions,
      risks,
      progressHistory,
      activity,
    });
  }

  // ------------------------------------------------------------------
  // Maintenance & diagnostic
  // ------------------------------------------------------------------
  getCounts(): Record<string, number> {
    const tables = ['projects', 'tasks', 'phases', 'milestones', 'objectives', 'time_entries', 'transactions', 'documents', 'notes', 'risks', 'templates', 'notifications', 'automation_rules', 'progress_history', 'activity_log'];
    const counts: Record<string, number> = {};
    for (const table of tables) {
      const row = this.db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table}`);
      counts[table] = Number(row?.c ?? 0);
    }
    return counts;
  }

  checkIntegrity(): IntegrityResult {
    const messages: string[] = [];
    let ok = true;
    try {
      const result = this.db.raw.prepare('PRAGMA integrity_check').all() as { integrity_check?: string }[];
      const values = result.map((r) => r.integrity_check ?? Object.values(r)[0]);
      if (values.length === 1 && values[0] === 'ok') {
        messages.push('Intégrité SQLite : OK');
      } else {
        ok = false;
        messages.push(`Intégrité SQLite : ${values.join(' ; ')}`);
      }
    } catch (e: any) {
      ok = false;
      messages.push(`Erreur de vérification : ${e.message}`);
    }
    const fk = this.db.raw.prepare('PRAGMA foreign_key_check').all() as any[];
    if (fk.length > 0) {
      ok = false;
      messages.push(`${fk.length} anomalie(s) de clé étrangère détectée(s).`);
    } else {
      messages.push('Clés étrangères : OK');
    }
    const counts = this.getCounts();
    // Cohérence des progressions
    const projects = this.listSummaries('all');
    let drift = 0;
    for (const p of projects) {
      const stored = this.db.get<{ progress: number }>('SELECT progress FROM projects WHERE id = ?', p.id);
      if (stored && Math.abs((Number(stored.progress) || 0) - p.progress) > 0.15) drift += 1;
    }
    if (drift > 0) {
      messages.push(`${drift} progression(s) de projet seront recalculées automatiquement.`);
      this.refreshAllProgress(false);
    } else {
      messages.push('Progressions cohérentes.');
    }
    messages.push(`Données : ${counts.projects} projet(s), ${counts.tasks} tâche(s), ${counts.documents} document(s).`);
    return { ok, messages, counts };
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      /* ignore */
    }
  }
}

export function describeProjectStatus(status: ProjectStatus): string {
  return statusLabel(status) || PROJECT_STATUSES.find((s) => s.value === status)?.label || status;
}

export function describeProgressMode(mode: string): string {
  return PROGRESS_MODES.find((m) => m.value === mode)?.label || mode;
}

export function describePriority(p: string): string {
  return priorityLabel(p) || p;
}

export function describeProjectForLog(project: Project): string {
  return `${project.name} (${describeProjectStatus(project.status)})`;
}
