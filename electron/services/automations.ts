import type { Engine } from '../engine';
import {
  ACTION_OPTIONS,
  TRIGGER_OPTIONS,
} from '../../shared/constants';
import {
  addDays,
  diffDays,
  formatDate,
  formatMoney,
  nowIso,
  startOfWeek,
  todayStr,
} from '../../shared/date';
import type {
  AppSettings,
  AutomationLog,
  AutomationRule,
  Milestone,
  ProjectSummary,
  Task,
} from '../../shared/types';

export interface AutomationContext {
  projectId?: number | null;
  taskId?: number | null;
  milestoneId?: number | null;
  entityKey?: string;
  extraMessage?: string;
}

type Severity = 'info' | 'success' | 'warning' | 'danger';

interface RuleInput {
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

const SCHEDULED_TRIGGERS = ['due_soon', 'task_overdue', 'budget_overrun', 'budget_near_limit', 'project_inactive'];

export class AutomationsService {
  private taskCache: Map<number, Task> | null = null;
  private summaryCache: Map<number, ProjectSummary> | null = null;
  private settingsCache: AppSettings | null = null;

  constructor(private engine: Engine) {}

  private db() {
    return this.engine.db;
  }

  listRules(): AutomationRule[] {
    return this.db().all<AutomationRule>('SELECT * FROM automation_rules ORDER BY builtin DESC, id ASC');
  }

  listLogs(limit = 120): AutomationLog[] {
    return this.db().all<AutomationLog>(
      `SELECT l.*, r.name AS rule_name FROM automation_logs l
       LEFT JOIN automation_rules r ON r.id = l.rule_id
       ORDER BY l.created_at DESC, l.id DESC LIMIT ?`,
      limit,
    );
  }

  data(): { rules: AutomationRule[]; logs: AutomationLog[] } {
    return { rules: this.listRules(), logs: this.listLogs() };
  }

  saveRule(input: RuleInput): AutomationRule {
    const db = this.db();
    const name = String(input.name ?? '').trim();
    if (!name) throw new Error('Le nom de la règle est obligatoire.');
    if (!TRIGGER_OPTIONS.some((t) => t.value === input.triggerType)) throw new Error('Déclencheur inconnu.');
    if (!ACTION_OPTIONS.some((a) => a.value === input.actionType)) throw new Error('Action inconnue.');
    const existing = input.id ? db.get<AutomationRule>('SELECT * FROM automation_rules WHERE id = ?', input.id) : null;
    if (input.id && !existing) throw new Error('Règle introuvable.');
    const data: Record<string, any> = {
      name,
      description: input.description ?? existing?.description ?? '',
      triggerType: input.triggerType,
      triggerConfig: input.triggerConfig ?? {},
      conditionType: input.conditionType ?? 'always',
      conditionConfig: input.conditionConfig ?? {},
      actionType: input.actionType,
      actionConfig: input.actionConfig ?? {},
      enabled: input.enabled !== undefined ? (input.enabled ? 1 : 0) : existing?.enabled ?? 1,
      updatedAt: nowIso(),
    };
    let id = input.id;
    if (id) {
      db.update('automation_rules', id, data);
    } else {
      data.builtin = 0;
      data.lastRunAt = null;
      data.createdAt = nowIso();
      id = db.insert('automation_rules', data);
    }
    return db.get<AutomationRule>('SELECT * FROM automation_rules WHERE id = ?', id)!;
  }

  deleteRule(id: number): void {
    const rule = this.db().get<AutomationRule>('SELECT * FROM automation_rules WHERE id = ?', id);
    if (!rule) return;
    if (rule.builtin) throw new Error('Une règle intégrée ne peut pas être supprimée. Vous pouvez la désactiver ou la modifier.');
    this.db().run('DELETE FROM automation_rules WHERE id = ?', id);
  }

  toggleRule(id: number, enabled: boolean): AutomationRule {
    const rule = this.db().get<AutomationRule>('SELECT * FROM automation_rules WHERE id = ?', id);
    if (!rule) throw new Error('Règle introuvable.');
    this.db().run('UPDATE automation_rules SET enabled = ?, updated_at = ? WHERE id = ?', enabled ? 1 : 0, nowIso(), id);
    return this.db().get<AutomationRule>('SELECT * FROM automation_rules WHERE id = ?', id)!;
  }

  // ------------------------------------------------------------------
  // Construction du message contextuel
  // ------------------------------------------------------------------
  private buildNotification(rule: AutomationRule, ctx: AutomationContext): { title: string; message: string; severity: Severity; projectId: number | null; taskId: number | null; dedupeKey: string } {
    const db = this.db();
    const settings = this.settingsCache ?? this.engine.getSettings();
    const today = todayStr();
    const task: Task | null = ctx.taskId != null ? this.taskCache?.get(ctx.taskId) ?? db.get<Task>('SELECT * FROM tasks WHERE id = ?', ctx.taskId) : null;
    const milestone: Milestone | null = ctx.milestoneId != null ? db.get<Milestone>('SELECT * FROM milestones WHERE id = ?', ctx.milestoneId) : null;
    const projectId = ctx.projectId ?? task?.projectId ?? milestone?.projectId ?? null;
    const project: ProjectSummary | null =
      projectId != null ? (this.summaryCache ? this.summaryCache.get(projectId) ?? null : this.engine.getSummaryById(projectId)) : null;
    const pName = project?.name ?? 'Boîte de réception';
    const taskName = task?.name ?? 'Tâche';
    const mName = milestone?.name ?? 'Jalon';
    const configuredSeverity = ['info', 'success', 'warning', 'danger'].includes(rule.actionConfig?.level) ? (rule.actionConfig.level as Severity) : null;
    const entityKey = ctx.entityKey ?? `${task?.id ?? milestone?.id ?? projectId ?? 'x'}:${today}`;
    const dedupeKey = `${rule.id}:${rule.triggerType}:${entityKey}`;
    const currency = settings.currency;

    let title = rule.name;
    let message = ctx.extraMessage ?? '';
    let severity: Severity = configuredSeverity ?? 'info';

    switch (rule.triggerType) {
      case 'due_soon': {
        const days = task?.dueDate ? diffDays(today, task.dueDate) : 0;
        title = `Échéance proche : ${taskName}`;
        message = `La tâche « ${taskName} » (${pName}) arrive à échéance ${days <= 0 ? 'aujourd’hui' : days === 1 ? 'demain' : `dans ${days} jours`}${task?.dueDate ? `, le ${formatDate(task.dueDate, settings.dateFormat)}` : ''}.`;
        severity = configuredSeverity ?? 'warning';
        break;
      }
      case 'task_overdue': {
        const days = task?.dueDate ? diffDays(task.dueDate, today) : 0;
        title = `Tâche en retard : ${taskName}`;
        message = `La tâche « ${taskName} » (${pName}) devait être terminée le ${formatDate(task?.dueDate, settings.dateFormat)} : ${days} jour${days > 1 ? 's' : ''} de retard.`;
        severity = configuredSeverity ?? 'danger';
        break;
      }
      case 'task_blocked': {
        title = `Tâche bloquée : ${taskName}`;
        message = `La tâche « ${taskName} » du projet « ${pName} » est bloquée. Consultez ses dépendances et points bloquants.`;
        severity = configuredSeverity ?? 'warning';
        break;
      }
      case 'task_completed': {
        const pct = project ? ` La progression du projet est maintenant de ${Math.round(project.progress)} %.` : '';
        title = `Tâche terminée : ${taskName}`;
        message = `La tâche « ${taskName} »${project ? ` (${pName})` : ''} a été terminée.${pct}`;
        severity = configuredSeverity ?? 'success';
        break;
      }
      case 'budget_overrun': {
        title = `Budget dépassé : ${pName}`;
        message = project
          ? `Le budget de « ${pName} » est dépassé : ${formatMoney(project.budget.expenses, currency)} de dépenses pour ${formatMoney(project.budget.planned, currency)} prévus (disponible : ${formatMoney(project.budget.available, currency)}).`
          : 'Un budget a été dépassé.';
        severity = configuredSeverity ?? 'danger';
        break;
      }
      case 'budget_near_limit': {
        const threshold = Number(rule.triggerConfig?.percent ?? settings.notificationBudgetWarn);
        title = `Budget presque épuisé : ${pName}`;
        message = project
          ? `Le budget de « ${pName} » est consommé à ${Math.round(project.budget.percent)} % (seuil d’alerte : ${threshold} %). Il reste ${formatMoney(project.budget.available, currency)}.`
          : 'Un budget approche de son plafond.';
        severity = configuredSeverity ?? 'warning';
        break;
      }
      case 'project_inactive': {
        const threshold = Number(rule.triggerConfig?.days ?? settings.inactivityDays);
        title = `Projet inactif : ${pName}`;
        message = project
          ? `Aucune activité sur le projet « ${pName} » depuis ${project.inactiveDays} jour${project.inactiveDays > 1 ? 's' : ''} (seuil : ${threshold} jours). Il reste ${project.taskCounts.remaining} tâche(s) à faire.`
          : `Un projet est inactif depuis plus de ${threshold} jours.`;
        severity = configuredSeverity ?? 'warning';
        break;
      }
      case 'project_completed': {
        title = `Projet terminé : ${pName}`;
        message = `Le projet « ${pName} » est arrivé à 100 %. Pensez à l’archiver pour conserver un Cockpit lisible.`;
        severity = configuredSeverity ?? 'success';
        break;
      }
      case 'milestone_reached': {
        title = `Jalon atteint : ${mName}`;
        message = `Le jalon « ${mName} » du projet « ${pName} » a été atteint.`;
        severity = configuredSeverity ?? 'success';
        break;
      }
      default:
        break;
    }
    if (ctx.extraMessage) message = ctx.extraMessage;
    return { title, message, severity, projectId, taskId: ctx.taskId ?? null, dedupeKey };
  }

  private conditionMatches(rule: AutomationRule, ctx: AutomationContext): boolean {
    const cfg = rule.conditionConfig ?? {};
    const db = this.db();
    const task = ctx.taskId != null ? this.taskCache?.get(ctx.taskId) ?? db.get<Task>('SELECT * FROM tasks WHERE id = ?', ctx.taskId) : null;
    const projectId = ctx.projectId ?? task?.projectId ?? (ctx.milestoneId != null ? db.get<Milestone>('SELECT * FROM milestones WHERE id = ?', ctx.milestoneId)?.projectId : null) ?? null;
    const project = projectId != null ? this.summaryCache?.get(projectId) ?? db.get<any>('SELECT * FROM projects WHERE id = ?', projectId) : null;
    if (cfg.priority && (task?.priority ?? project?.priority) !== cfg.priority) return false;
    if (cfg.projectId != null && cfg.projectId !== '' && Number(cfg.projectId) !== Number(projectId)) return false;
    if (rule.conditionType === 'priority_is' && !cfg.priority) return false;
    if (rule.conditionType === 'project_is' && (cfg.projectId == null || cfg.projectId === '')) return false;
    return true;
  }

  private logAction(rule: AutomationRule, message: string): void {
    const now = nowIso();
    this.db().insert('automation_logs', { ruleId: rule.id, message, createdAt: now });
    this.db().run('UPDATE automation_rules SET last_run_at = ? WHERE id = ?', now, rule.id);
  }

  private executeRule(rule: AutomationRule, ctx: AutomationContext): boolean {
    if (!rule.enabled) return false;
    if (!this.conditionMatches(rule, ctx)) return false;
    const db = this.db();
    const built = this.buildNotification(rule, ctx);
    const action = rule.actionType;

    if (action === 'log') {
      const message = `[${rule.name}] ${built.title} — ${built.message}`;
      const dup = db.get<{ id: number }>('SELECT id FROM automation_logs WHERE rule_id = ? AND message = ? LIMIT 1', rule.id, message);
      if (dup) return false;
      this.logAction(rule, message);
      return true;
    }

    if (action === 'notify') {
      const n = this.engine.notify({
        type: rule.triggerType,
        title: built.title,
        message: built.message,
        projectId: built.projectId,
        taskId: built.taskId,
        severity: built.severity,
        dedupeKey: built.dedupeKey,
      });
      if (!n) return false;
      this.logAction(rule, `[${rule.name}] Notification créée : ${built.title}`);
      return true;
    }

    if (action === 'flag_attention' || action === 'suggest_archive') {
      const n = this.engine.notify({
        type: rule.triggerType,
        title: built.title,
        message: built.message,
        projectId: built.projectId,
        taskId: built.taskId,
        severity: action === 'suggest_archive' ? 'success' : built.severity,
        dedupeKey: built.dedupeKey,
      });
      if (!n) return false;
      if (action === 'flag_attention' && built.projectId != null) {
        const project = db.get<any>('SELECT * FROM projects WHERE id = ?', built.projectId);
        const terminal = ['done', 'archived', 'abandoned', 'idea', 'to_plan'];
        if (project && !terminal.includes(project.status) && project.status !== 'watch' && project.status !== 'difficulty') {
          db.run('UPDATE projects SET status = ?, updated_at = ? WHERE id = ?', 'watch', nowIso(), project.id);
          this.engine.log('project', project.id, 'automation', `Projet signalé « À surveiller » par la règle « ${rule.name} ».`, project.id);
          this.engine.touchProject(project.id);
        }
        this.logAction(rule, `[${rule.name}] Projet signalé : ${built.title}`);
      } else {
        this.logAction(rule, `[${rule.name}] Archivage suggéré : ${built.title}`);
      }
      return true;
    }

    return false;
  }

  // ------------------------------------------------------------------
  // Événements immédiats
  // ------------------------------------------------------------------
  fireEvent(trigger: string, ctx: AutomationContext): void {
    const rules = this.db().all<AutomationRule>('SELECT * FROM automation_rules WHERE enabled = 1 AND trigger_type = ?', trigger);
    for (const rule of rules) {
      try {
        this.executeRule(rule, ctx);
      } catch (e) {
        // Une règle défaillante ne doit pas bloquer l'action métier.
        try {
          this.db().run('UPDATE automation_rules SET last_run_at = ? WHERE id = ?', nowIso(), rule.id);
        } catch {
          /* ignore */
        }
      }
    }
  }

  // ------------------------------------------------------------------
  // Balayage planifié (échéances, budgets, inactivité)
  // ------------------------------------------------------------------
  runScheduled(): number {
    const db = this.db();
    const settings = this.engine.getSettings();
    const today = todayStr();
    const rules = db.all<AutomationRule>('SELECT * FROM automation_rules WHERE enabled = 1');
    const scheduled = rules.filter((r) => SCHEDULED_TRIGGERS.includes(r.triggerType));
    if (scheduled.length === 0) return 0;

    const tasks = this.engine.tasks.list();
    const projects = this.engine.listSummaries('active');
    const openProjects = projects.filter((p) => !['done', 'archived', 'abandoned'].includes(p.status));
    const weekKey = startOfWeek(today, settings.weekStart);
    const monthKey = today.slice(0, 7);
    let executed = 0;
    this.taskCache = new Map(tasks.map((t) => [t.id, t]));
    this.summaryCache = new Map(projects.map((p) => [p.id, p]));
    this.settingsCache = settings;
    try {
    for (const rule of scheduled) {
      try {
        if (rule.triggerType === 'due_soon') {
          const days = Math.max(0, Number(rule.triggerConfig?.days ?? settings.notificationDueDays ?? 2));
          const limit = addDays(today, days);
          for (const task of tasks) {
            if (task.status === 'done') continue;
            if (!task.dueDate || task.dueDate < today || task.dueDate > limit) continue;
            if (this.executeRule(rule, { taskId: task.id, projectId: task.projectId, entityKey: `${task.id}:${task.dueDate}` })) executed += 1;
          }
        } else if (rule.triggerType === 'task_overdue') {
          for (const task of tasks) {
            if (task.status === 'done') continue;
            if (!task.dueDate || task.dueDate >= today) continue;
            if (this.executeRule(rule, { taskId: task.id, projectId: task.projectId, entityKey: `${task.id}:${today}` })) executed += 1;
          }
        } else if (rule.triggerType === 'budget_overrun') {
          for (const project of openProjects) {
            if (!project.budget.overBudget) continue;
            if (this.executeRule(rule, { projectId: project.id, entityKey: `${project.id}:${monthKey}` })) executed += 1;
          }
        } else if (rule.triggerType === 'budget_near_limit') {
          const threshold = Number(rule.triggerConfig?.percent ?? settings.notificationBudgetWarn ?? 80);
          for (const project of openProjects) {
            if (project.budget.planned <= 0) continue;
            if (project.budget.overBudget) continue;
            if (project.budget.percent < threshold) continue;
            if (this.executeRule(rule, { projectId: project.id, entityKey: `${project.id}:${monthKey}` })) executed += 1;
          }
        } else if (rule.triggerType === 'project_inactive') {
          const days = Math.max(1, Number(rule.triggerConfig?.days ?? settings.inactivityDays ?? 7));
          for (const project of openProjects) {
            if (project.inactiveDays < days) continue;
            if (this.executeRule(rule, { projectId: project.id, entityKey: `${project.id}:${weekKey}` })) executed += 1;
          }
        }
      } catch {
        /* continue avec les autres règles */
      }
    }
    } finally {
      this.taskCache = null;
      this.summaryCache = null;
      this.settingsCache = null;
    }
    return executed;
  }

  /** Évalue uniquement les règles budgétaires des projets concernés (sans scanner tâches et projets). */
  runBudgetChecks(projectIds: number[]): number {
    const ids = [...new Set(projectIds.filter((id) => Number.isFinite(id)))];
    if (ids.length === 0) return 0;
    const rules = this.db().all<AutomationRule>(
      "SELECT * FROM automation_rules WHERE enabled = 1 AND trigger_type IN ('budget_overrun','budget_near_limit')",
    );
    if (rules.length === 0) return 0;
    const settings = this.engine.getSettings();
    const monthKey = todayStr().slice(0, 7);
    const projects = ids
      .map((id) => this.engine.getSummaryById(id))
      .filter((p): p is ProjectSummary => !!p && !['done', 'archived', 'abandoned'].includes(p.status));
    if (projects.length === 0) return 0;
    let executed = 0;
    this.summaryCache = new Map(projects.map((p) => [p.id, p]));
    this.settingsCache = settings;
    try {
      for (const rule of rules) {
        try {
          for (const project of projects) {
            if (rule.triggerType === 'budget_overrun') {
              if (!project.budget.overBudget) continue;
            } else {
              const threshold = Number(rule.triggerConfig?.percent ?? settings.notificationBudgetWarn ?? 80);
              if (project.budget.planned <= 0 || project.budget.overBudget || project.budget.percent < threshold) continue;
            }
            if (this.executeRule(rule, { projectId: project.id, entityKey: `${project.id}:${monthKey}` })) executed += 1;
          }
        } catch {
          /* continue avec les autres règles */
        }
      }
    } finally {
      this.summaryCache = null;
      this.settingsCache = null;
    }
    return executed;
  }

  runNow(): { executed: number } {
    const executed = this.runScheduled();
    return { executed };
  }
}

export function ruleDescription(rule: AutomationRule): string {
  const trigger = TRIGGER_OPTIONS.find((t) => t.value === rule.triggerType);
  const action = ACTION_OPTIONS.find((a) => a.value === rule.actionType);
  return `${trigger?.label ?? rule.triggerType} → ${action?.label ?? rule.actionType}`;
}

export function triggerLabel(value: string): string {
  return TRIGGER_OPTIONS.find((t) => t.value === value)?.label ?? value;
}

export function actionLabel(value: string): string {
  return ACTION_OPTIONS.find((a) => a.value === value)?.label ?? value;
}
