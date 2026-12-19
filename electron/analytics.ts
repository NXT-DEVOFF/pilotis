import type {
  ActivityLog,
  AppSettings,
  BudgetStats,
  CockpitData,
  CockpitStats,
  DailyReviewData,
  HealthInfo,
  HealthReason,
  Milestone,
  NextAction,
  Objective,
  ProductivityResult,
  ProjectRanking,
  ProjectStatus,
  ProjectSummary,
  ProgressSnapshot,
  RankedProject,
  Risk,
  ScoreComponent,
  Task,
  TimeEntry,
  Transaction,
  WeeklyReviewData,
} from '../shared/types';
import {
  priorityLabel,
  priorityScore,
  taskStatusLabel,
} from '../shared/constants';
import {
  addDays,
  clamp,
  diffDays,
  isoDatePart,
  startOfWeek,
  todayStr,
  toDateStr,
} from '../shared/date';

const ACTIVE_HEALTH_STATUSES: ProjectStatus[] = ['ready', 'in_progress', 'paused', 'waiting', 'watch', 'difficulty'];
const GLOBAL_STATUSES_EXCLUDED: ProjectStatus[] = ['archived', 'abandoned'];
const NON_TERMINAL: ProjectStatus[] = ['idea', 'to_plan', 'ready', 'in_progress', 'paused', 'waiting', 'watch', 'difficulty'];
const FOCUS_STATUSES: ProjectStatus[] = ['in_progress', 'watch', 'difficulty', 'ready'];

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function weightedAverage<T>(items: T[], valueFn: (item: T) => number, weightFn: (item: T) => number): number {
  let sum = 0;
  let weight = 0;
  for (const item of items) {
    const w = Math.max(0, Number(weightFn(item)) || 0) || 1;
    sum += clamp(Number(valueFn(item)) || 0, 0, 100) * w;
    weight += w;
  }
  return weight > 0 ? sum / weight : 0;
}

export interface HealthInput {
  status: ProjectStatus;
  progress: number;
  theoreticalProgress: number;
  taskCounts: { overdue: number; blocked: number };
  budget: BudgetStats;
  inactiveDays: number;
  highRisks: number;
  missedMilestones: number;
  isLate: boolean;
  settings: AppSettings;
}

export function computeHealth(input: HealthInput): HealthInfo {
  const rules = input.settings.healthRules;
  const status = input.status;
  if (status === 'done' || status === 'archived') {
    return { score: 100, status: 'excellent', reasons: [] };
  }
  if (status === 'abandoned') {
    return { score: 10, status: 'critical', reasons: [{ label: 'Projet abandonné', penalty: 90 }] };
  }

  let score = 100;
  const reasons: HealthReason[] = [];
  const penalize = (label: string, penalty: number) => {
    const p = Math.max(0, Math.round(penalty));
    if (p <= 0) return;
    score -= p;
    reasons.push({ label, penalty: -p });
  };

  if (input.taskCounts.overdue > 0) {
    const penalty = Math.min(30, input.taskCounts.overdue * rules.lateTaskPenalty);
    penalize(
      `${input.taskCounts.overdue} tâche${input.taskCounts.overdue > 1 ? 's' : ''} en retard`,
      penalty,
    );
  }
  if (input.isLate) {
    penalize('Échéance du projet dépassée', rules.overdueProjectPenalty);
  }
  if (input.taskCounts.blocked > 0) {
    const penalty = Math.min(rules.blockedTaskCap, input.taskCounts.blocked * rules.blockedTaskPenalty);
    penalize(
      `${input.taskCounts.blocked} tâche${input.taskCounts.blocked > 1 ? 's' : ''} bloquée${input.taskCounts.blocked > 1 ? 's' : ''}`,
      penalty,
    );
  }
  if (input.budget.overBudget) {
    penalize('Budget dépassé', rules.budgetOverrunPenalty);
  } else if (
    input.budget.planned > 0 &&
    input.budget.percent >= rules.budgetWarningPercent &&
    ACTIVE_HEALTH_STATUSES.includes(status)
  ) {
    penalize(`Budget consommé à ${Math.round(input.budget.percent)} %`, rules.budgetWarningPenalty);
  }
  if (ACTIVE_HEALTH_STATUSES.includes(status) && input.inactiveDays >= input.settings.inactivityDays) {
    penalize(`Aucune activité depuis ${input.inactiveDays} jours`, rules.inactivityPenalty);
  }
  if (input.highRisks > 0) {
    penalize(
      `${input.highRisks} risque${input.highRisks > 1 ? 's' : ''} critique${input.highRisks > 1 ? 's' : ''} ouvert${input.highRisks > 1 ? 's' : ''}`,
      Math.min(24, input.highRisks * rules.riskPenalty),
    );
  }
  if (input.missedMilestones > 0) {
    penalize(
      `${input.missedMilestones} jalon${input.missedMilestones > 1 ? 's' : ''} manqué${input.missedMilestones > 1 ? 's' : ''}`,
      Math.min(20, input.missedMilestones * rules.missedMilestonePenalty),
    );
  }
  const behind = input.theoreticalProgress - input.progress;
  if (ACTIVE_HEALTH_STATUSES.includes(status) && input.theoreticalProgress > 0 && behind > 20) {
    penalize(`Retard de ${Math.round(behind)} points sur la progression prévue`, rules.behindPenalty);
  }

  score = clamp(Math.round(score), 0, 100);
  let label: HealthInfo['status'] = 'critical';
  if (score >= rules.excellent) label = 'excellent';
  else if (score >= rules.normal) label = 'normal';
  else if (score >= rules.watch) label = 'watch';
  else if (score >= rules.difficult) label = 'difficult';
  return { score, status: label, reasons };
}

export function theoreticalProgressAt(project: { startPlanned: string | null; startActual: string | null; endPlanned: string | null; endActual: string | null; status: ProjectStatus; createdAt: string }, date = todayStr()): number {
  if (project.status === 'done' || project.status === 'archived') return 100;
  const start = project.startActual || project.startPlanned || isoDatePart(project.createdAt);
  const end = project.endPlanned || project.endActual;
  if (!start || !end) return 0;
  if (diffDays(start, end) <= 0) return diffDays(date, end) >= 0 ? 100 : 0;
  if (date <= start) return 0;
  if (date >= end) return 100;
  return round1(clamp((diffDays(start, date) / diffDays(start, end)) * 100, 0, 100));
}

export function computeProductivity(input: {
  settings: AppSettings;
  tasks: Task[];
  objectives: Objective[];
  timeEntries: TimeEntry[];
  projects: ProjectSummary[];
  now?: Date;
}): ProductivityResult {
  const now = input.now ?? new Date();
  const today = toDateStr(now);
  const start7 = addDays(today, -6);
  const start30 = addDays(today, -29);
  const weights = input.settings.productivityWeights;
  const tasks = input.tasks.filter((t) => !t.deletedAt && !t.archived && t.projectId != null);

  const completedDate = (t: Task) => (t.completedAt ? isoDatePart(t.completedAt) : t.status === 'done' ? isoDatePart(t.updatedAt) : '');
  const doneLast7 = tasks.filter((t) => t.status === 'done' && completedDate(t) >= start7 && completedDate(t) <= today);
  const plannedScope = tasks.filter((t) => {
    const due = t.dueDate ?? '';
    const doneDate = completedDate(t);
    return (due >= start7 && due <= today) || (doneDate >= start7 && doneDate <= today);
  });
  const taskDenominator = Math.max(5, plannedScope.length, doneLast7.length);
  const tasksRaw = clamp((doneLast7.length / taskDenominator) * 100, 0, 100);

  const objectives = input.objectives.filter((o) => {
    if (o.period === 'day') return o.dateRef >= start7 && o.dateRef <= today;
    const ws = startOfWeek(o.dateRef, input.settings.weekStart);
    const currentWs = startOfWeek(today, input.settings.weekStart);
    const startWs = startOfWeek(start7, input.settings.weekStart);
    return ws >= startWs && ws <= currentWs;
  });
  const objectivesDone = objectives.filter((o) => o.completed).length;
  const objectivesRaw = objectives.length > 0 ? (objectivesDone / objectives.length) * 100 : 0;

  let estSum = 0;
  let actualSum = 0;
  let timeSamples = 0;
  for (const t of doneLast7) {
    if (t.estimatedMin > 0 && t.actualMin > 0) {
      estSum += t.estimatedMin;
      actualSum += t.actualMin;
      timeSamples += 1;
    }
  }
  const timeRaw = timeSamples > 0 ? clamp((estSum / actualSum) * 100, 0, 100) : 0;

  const activeDates = new Set<string>();
  for (const e of input.timeEntries) {
    const sec = e.elapsedSec ?? e.durationSec;
    if (e.date >= start7 && e.date <= today && sec > 0) activeDates.add(e.date);
  }
  for (const t of doneLast7) activeDates.add(completedDate(t));
  const regularityRaw = clamp((activeDates.size / 7) * 100, 0, 100);

  let deadlineTasks = tasks.filter((t) => t.dueDate && t.dueDate >= start30 && t.dueDate <= today);
  if (deadlineTasks.length === 0) {
    deadlineTasks = tasks.filter((t) => t.dueDate && t.dueDate <= today);
  }
  let onTime = 0;
  let lateDone = 0;
  let overdueOpen = 0;
  for (const t of deadlineTasks) {
    if (!t.dueDate) continue;
    if (t.status === 'done') {
      const d = completedDate(t);
      if (!d || d <= t.dueDate) onTime += 1;
      else lateDone += 1;
    } else if (t.dueDate < today) {
      overdueOpen += 1;
    }
  }
  const deadlineDenom = onTime + lateDone + overdueOpen;
  const deadlinesRaw = deadlineDenom > 0 ? (onTime / deadlineDenom) * 100 : 0;

  const breakdown: ScoreComponent[] = [
    {
      key: 'tasks',
      label: 'Tâches terminées',
      raw: round1(tasksRaw),
      weight: weights.tasks,
      points: round1((weights.tasks * tasksRaw) / 100),
      measurable: plannedScope.length > 0 || doneLast7.length > 0,
      explanation: `${doneLast7.length} tâche(s) terminée(s) sur 7 jours pour un objectif de ${taskDenominator} (base : 5 minimum ou tâches échues et terminées sur la période).`,
    },
    {
      key: 'objectives',
      label: 'Objectifs atteints',
      raw: round1(objectivesRaw),
      weight: weights.objectives,
      points: round1((weights.objectives * objectivesRaw) / 100),
      measurable: objectives.length > 0,
      explanation: objectives.length > 0 ? `${objectivesDone} objectif(s) atteint(s) sur ${objectives.length} sur la période.` : 'Aucun objectif défini sur les 7 derniers jours.',
    },
    {
      key: 'timeEfficiency',
      label: 'Efficacité du temps',
      raw: round1(timeRaw),
      weight: weights.timeEfficiency,
      points: round1((weights.timeEfficiency * timeRaw) / 100),
      measurable: timeSamples > 0,
      explanation: timeSamples > 0 ? `${timeSamples} tâche(s) terminée(s) avec estimation et temps réel : ${Math.round(estSum)} min estimées pour ${Math.round(actualSum)} min passées.` : 'Renseignez un temps estimé et réel sur les tâches terminées pour mesurer ce critère.',
    },
    {
      key: 'regularity',
      label: 'Régularité de l’activité',
      raw: round1(regularityRaw),
      weight: weights.regularity,
      points: round1((weights.regularity * regularityRaw) / 100),
      measurable: true,
      explanation: `${activeDates.size} jour(s) actif(s) sur les 7 derniers jours (temps pointé ou tâche terminée).`,
    },
    {
      key: 'deadlines',
      label: 'Respect des échéances',
      raw: round1(deadlinesRaw),
      weight: weights.deadlines,
      points: round1((weights.deadlines * deadlinesRaw) / 100),
      measurable: deadlineDenom > 0,
      explanation: deadlineDenom > 0 ? `${onTime} tâche(s) à l’heure, ${lateDone} en retard terminée(s), ${overdueOpen} encore en retard.` : 'Aucune échéance passée ou terminée à évaluer.',
    },
  ];

  const activeWeight = breakdown.filter((b) => b.measurable).reduce((s, b) => s + b.weight, 0);
  const weightedPoints = breakdown.filter((b) => b.measurable).reduce((s, b) => s + (b.weight * b.raw) / 100, 0);
  const score = activeWeight > 0 ? clamp(Math.round((weightedPoints / activeWeight) * 100), 0, 100) : 0;
  // Les points sont exprimés en base 100 pour rester lisibles dans le détail.
  for (const b of breakdown) {
    b.points = activeWeight > 0 ? round1((b.weight * b.raw) / 100) : 0;
  }

  return {
    score,
    breakdown,
    weights,
    metrics: {
      tasksDone7: doneLast7.length,
      objectivesDone,
      objectivesTotal: objectives.length,
      minutesActual7: input.timeEntries.filter((e) => e.date >= start7 && e.date <= today).reduce((s, e) => s + (e.elapsedSec ?? e.durationSec) / 60, 0),
      minutesEstimatedDone7: estSum,
      activeDays7: activeDates.size,
      deadlineRespect: round1(deadlinesRaw),
    },
  };
}

export function scoreNextActions(
  tasks: Task[],
  projects: Map<number, ProjectSummary>,
  today: string,
): NextAction[] {
  const active = tasks.filter((t) => t.status !== 'done' && !t.deletedAt && !t.archived);
  const byId = new Map(active.map((t) => [t.id, t]));
  const allById = new Map(tasks.map((t) => [t.id, t]));
  const blocksCount = new Map<number, number>();
  for (const t of active) {
    for (const dep of t.dependsOn ?? []) {
      if (byId.has(dep)) blocksCount.set(dep, (blocksCount.get(dep) ?? 0) + 1);
    }
  }
  const result: NextAction[] = [];

  for (const task of active) {
    const basePriority = priorityScore(task.priority);
    let score = basePriority;
    const reasons: string[] = [`Priorité ${priorityLabel(task.priority).toLowerCase()} (${basePriority})`];

    if (task.dueDate) {
      const lateDays = diffDays(task.dueDate, today);
      if (lateDays > 0) {
        const bonus = 26 + Math.min(14, lateDays * 2);
        score += bonus;
        reasons.push(`Échéance dépassée de ${lateDays} j (+${bonus})`);
      } else if (lateDays === 0) {
        score += 32;
        reasons.push('Échéance aujourd’hui (+32)');
      } else if (lateDays === -1) {
        score += 25;
        reasons.push('Échéance demain (+25)');
      } else if (lateDays >= -3) {
        score += 18;
        reasons.push(`Échéance dans ${-lateDays} j (+18)`);
      } else if (lateDays >= -7) {
        score += 10;
        reasons.push(`Échéance dans ${-lateDays} j (+10)`);
      }
    }

    const importanceBonus = clamp(task.importance, 1, 5) * 4;
    score += importanceBonus;
    reasons.push(`Importance ${task.importance}/5 (+${importanceBonus})`);

    const deps = task.dependsOn ?? [];
    const unfinishedDeps = deps.filter((id) => {
      const dep = allById.get(id);
      return dep && dep.status !== 'done' && !dep.deletedAt;
    });
    if (unfinishedDeps.length > 0) {
      const penalty = Math.min(30, unfinishedDeps.length * 20);
      score -= penalty;
      reasons.push(`${unfinishedDeps.length} dépendance(s) non terminée(s) (−${penalty})`);
    }

    const blocks = blocksCount.get(task.id) ?? 0;
    if (blocks > 0) {
      const bonus = Math.min(15, blocks * 5);
      score += bonus;
      reasons.push(`Débloque ${blocks} tâche(s) (+${bonus})`);
    }

    if (task.status === 'blocked') {
      score -= 15;
      reasons.push('Tâche bloquée (−15)');
    }

    if (task.projectId != null) {
      const project = projects.get(task.projectId);
      if (project) {
        const pp = Math.round(priorityScore(project.priority) * 0.2);
        if (pp > 0) {
          score += pp;
          reasons.push(`Priorité du projet ${project.name} (+${pp})`);
        }
        if (project.health.status === 'critical') {
          score += 8;
          reasons.push('Projet en santé critique (+8)');
        } else if (project.health.status === 'difficult') {
          score += 4;
          reasons.push('Projet en difficulté (+4)');
        }
      }
    }

    if (!byId.has(task.id)) continue;
    result.push({ ...task, score: Math.round(score), scoreReasons: reasons });
  }

  result.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const da = a.dueDate ?? '9999-12-31';
    const db = b.dueDate ?? '9999-12-31';
    if (da !== db) return da.localeCompare(db);
    return a.id - b.id;
  });
  return result;
}

function projectPriorityUrgency(project: ProjectSummary, actions: NextAction[]): { metric: number; label: string } {
  const own = actions.filter((a) => a.projectId === project.id);
  const maxScore = own.reduce((m, a) => Math.max(m, a.score), 0);
  const overdue = project.taskCounts.overdue;
  const metric = maxScore + overdue * 4 + (project.isLate ? 25 : 0);
  const parts: string[] = [];
  if (maxScore > 0) parts.push(`action ${maxScore}`);
  if (overdue > 0) parts.push(`${overdue} retard${overdue > 1 ? 's' : ''}`);
  if (project.isLate) parts.push('projet en retard');
  return { metric, label: parts.length ? parts.join(' · ') : 'priorité du projet' };
}

export function buildRankings(projects: ProjectSummary[], actions: NextAction[], today: string): ProjectRanking[] {
  const notArchived = projects.filter((p) => !p.archived && !p.deletedAt);
  const open = notArchived.filter((p) => p.status !== 'done' && p.status !== 'abandoned');
  const rankings: ProjectRanking[] = [];

  const urgentItems: RankedProject[] = notArchived
    .filter((p) => p.status !== 'done' && p.status !== 'abandoned')
    .map((p) => {
      const u = projectPriorityUrgency(p, actions);
      return { project: p, metric: u.metric, metricLabel: u.label };
    })
    .sort((a, b) => b.metric - a.metric);
  rankings.push({ id: 'urgent', title: 'Les plus urgents', description: 'Actions prioritaires, retards et priorité du projet.', items: urgentItems });

  rankings.push({
    id: 'advanced',
    title: 'Les plus avancés',
    description: 'Projets avec le meilleur avancement.',
    items: [...notArchived]
      .filter((p) => p.status !== 'abandoned')
      .sort((a, b) => b.progress - a.progress)
      .map((p) => ({ project: p, metric: p.progress, metricLabel: `${Math.round(p.progress)} %` })),
  });

  rankings.push({
    id: 'least_advanced',
    title: 'Les moins avancés',
    description: 'Projets actifs qui démarrent le plus lentement.',
    items: [...open]
      .sort((a, b) => a.progress - b.progress)
      .map((p) => ({ project: p, metric: p.progress, metricLabel: `${Math.round(p.progress)} %` })),
  });

  rankings.push({
    id: 'late',
    title: 'Projets en retard',
    description: 'Date de fin prévue dépassée.',
    items: [...open]
      .filter((p) => p.isLate)
      .map((p) => {
        const days = p.endPlanned ? diffDays(p.endPlanned, today) : 0;
        return { project: p, metric: days, metricLabel: `${days} j de retard` };
      })
      .sort((a, b) => b.metric - a.metric),
  });

  rankings.push({
    id: 'deadline',
    title: 'Proches de leur date limite',
    description: 'Échéances à venir, les plus proches en premier.',
    items: [...open]
      .filter((p) => p.endPlanned && p.daysRemaining != null && p.daysRemaining >= 0)
      .map((p) => ({
        project: p,
        metric: p.daysRemaining ?? 0,
        metricLabel: p.daysRemaining === 0 ? 'Aujourd’hui' : `Dans ${p.daysRemaining} j`,
      }))
      .sort((a, b) => a.metric - b.metric),
  });

  rankings.push({
    id: 'recent',
    title: 'Récemment modifiés',
    description: 'Dernières activités enregistrées.',
    items: [...notArchived]
      .sort((a, b) => (b.lastActivityAt || '').localeCompare(a.lastActivityAt || ''))
      .map((p) => ({ project: p, metric: p.inactiveDays, metricLabel: p.inactiveDays === 0 ? 'Aujourd’hui' : `Il y a ${p.inactiveDays} j` })),
  });

  rankings.push({
    id: 'inactive',
    title: 'Projets inactifs',
    description: 'Aucune activité depuis le seuil configuré.',
    items: [...open]
      .filter((p) => p.isInactive)
      .sort((a, b) => b.inactiveDays - a.inactiveDays)
      .map((p) => ({ project: p, metric: p.inactiveDays, metricLabel: `${p.inactiveDays} j sans activité` })),
  });

  rankings.push({
    id: 'attention',
    title: 'Nécessitent une attention',
    description: 'Santé à surveiller, en difficulté ou critique.',
    items: [...open]
      .filter((p) => ['watch', 'difficult', 'critical'].includes(p.health.status))
      .sort((a, b) => a.health.score - b.health.score)
      .map((p) => ({ project: p, metric: p.health.score, metricLabel: `Santé ${p.health.score}/100` })),
  });

  rankings.push({
    id: 'budget',
    title: 'Budget presque épuisé',
    description: 'Budget consommé à 80 % ou plus, ou dépassé.',
    items: [...open]
      .filter((p) => p.budget.planned > 0 && (p.budget.overBudget || p.budget.percent >= 80))
      .sort((a, b) => b.budget.percent - a.budget.percent)
      .map((p) => ({
        project: p,
        metric: p.budget.percent,
        metricLabel: p.budget.overBudget ? 'Budget dépassé' : `${Math.round(p.budget.percent)} % utilisé`,
      })),
  });

  return rankings;
}

export interface CockpitBuildInput {
  settings: AppSettings;
  now: Date;
  projects: ProjectSummary[];
  tasks: Task[];
  objectives: Objective[];
  milestones: Milestone[];
  timeEntries: TimeEntry[];
  transactions: Transaction[];
  risks: Risk[];
  progressHistory: ProgressSnapshot[];
  activity: ActivityLog[];
}

function localDate(iso: string | null | undefined): string {
  return iso ? isoDatePart(iso) : '';
}

function indexHistoryByProject(history: ProgressSnapshot[]): Map<number, ProgressSnapshot[]> {
  const map = new Map<number, ProgressSnapshot[]>();
  for (const h of history) {
    const list = map.get(h.projectId);
    if (list) list.push(h);
    else map.set(h.projectId, [h]);
  }
  for (const list of map.values()) list.sort((a, b) => a.date.localeCompare(b.date));
  return map;
}

function snapshotValueAt(historyByProject: Map<number, ProgressSnapshot[]>, projectId: number, date: string): number | null {
  const list = historyByProject.get(projectId);
  if (!list || list.length === 0) return null;
  let lo = 0;
  let hi = list.length - 1;
  let found: number | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].date <= date) {
      found = list[mid].progress;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

export function buildCockpitData(input: CockpitBuildInput): CockpitData {
  const { settings, now, projects, objectives, milestones, timeEntries, transactions, risks, progressHistory, activity } = input;
  const historyByProject = indexHistoryByProject(progressHistory);
  const today = toDateStr(now);
  const weekStart = startOfWeek(today, settings.weekStart);
  const weekEnd = addDays(weekStart, 6);
  const allProjects = projects.filter((p) => !p.deletedAt);
  const activeProjects = allProjects.filter((p) => !p.archived && !GLOBAL_STATUSES_EXCLUDED.includes(p.status));
  const tasks = input.tasks.filter((t) => !t.deletedAt && !t.archived);
  const projectIdsActive = new Set(activeProjects.map((p) => p.id));
  const scopedTasks = tasks.filter((t) => t.projectId == null || projectIdsActive.has(t.projectId));

  // ---- Statistiques globales ----
  const totalProjects = allProjects.length;
  const lateProjects = activeProjects.filter((p) => p.isLate).length;
  const blockedProjects = activeProjects.filter((p) => p.status === 'difficulty' || p.taskCounts.blocked > 0).length;
  const stats: CockpitStats = {
    totalProjects,
    inProgress: allProjects.filter((p) => p.status === 'in_progress').length,
    completed: allProjects.filter((p) => p.status === 'done').length,
    waiting: allProjects.filter((p) => p.status === 'waiting').length,
    paused: allProjects.filter((p) => p.status === 'paused').length,
    late: lateProjects,
    blocked: blockedProjects,
    abandoned: allProjects.filter((p) => p.status === 'abandoned').length,
    idea: allProjects.filter((p) => p.status === 'idea').length,
    archived: projects.filter((p) => p.archived === 1).length,
    avgProgress: round1(activeProjects.length ? activeProjects.reduce((s, p) => s + p.progress, 0) / activeProjects.length : 0),
    totalTasks: scopedTasks.length,
    doneTasks: scopedTasks.filter((t) => t.status === 'done').length,
    remainingTasks: scopedTasks.filter((t) => t.status !== 'done').length,
    urgentTasks: scopedTasks.filter((t) => t.status !== 'done' && t.priority === 'urgent').length,
    overdueTasks: scopedTasks.filter((t) => t.status !== 'done' && t.dueDate && t.dueDate < today).length,
    blockedTasks: scopedTasks.filter((t) => t.status === 'blocked').length,
  };

  // ---- Progression globale & évolution ----
  const currentGlobal = weightedAverage(activeProjects, (p) => p.progress, (p) => p.progressWeight);
  const plannedGlobal = weightedAverage(activeProjects, (p) => p.theoreticalProgress, (p) => p.progressWeight);
  const rawHistory: { date: string; actual: number | null; planned: number | null }[] = [];
  for (let i = 29; i >= 0; i -= 1) {
    const date = addDays(today, -i);
    if (i === 0) {
      rawHistory.push({ date, actual: round1(currentGlobal), planned: round1(plannedGlobal) });
      continue;
    }
    const values: { value: number; weight: number }[] = [];
    const plannedValues: { value: number; weight: number }[] = [];
    for (const p of activeProjects) {
      const snap = snapshotValueAt(historyByProject, p.id, date);
      const createdDate = isoDatePart(p.createdAt);
      if (snap !== null) {
        values.push({ value: snap, weight: p.progressWeight || 1 });
        plannedValues.push({ value: theoreticalProgressAt(p, date), weight: p.progressWeight || 1 });
      } else if (createdDate > date) {
        // Le projet n'existait pas encore.
        continue;
      }
    }
    if (values.length > 0) {
      const w = values.reduce((s, v) => s + v.weight, 0);
      rawHistory.push({
        date,
        actual: round1(values.reduce((s, v) => s + v.value * v.weight, 0) / w),
        planned: round1(plannedValues.reduce((s, v) => s + v.value * v.weight, 0) / w),
      });
    } else {
      rawHistory.push({ date, actual: null, planned: null });
    }
  }
  // Avant le premier instantané connu, on prolonge la première valeur disponible ;
  // les jours sans donnée sont comblés par la valeur connue la plus proche.
  const firstKnownIndex = rawHistory.findIndex((h) => h.actual !== null);
  const historyDays: { date: string; actual: number; planned: number }[] = [];
  let lastActual = firstKnownIndex >= 0 ? (rawHistory[firstKnownIndex].actual as number) : round1(currentGlobal);
  let lastPlanned = firstKnownIndex >= 0 ? (rawHistory[firstKnownIndex].planned as number) : round1(plannedGlobal);
  for (const h of rawHistory) {
    if (h.actual !== null && h.planned !== null) {
      lastActual = h.actual;
      lastPlanned = h.planned;
    }
    historyDays.push({ date: h.date, actual: lastActual, planned: lastPlanned });
  }
  const delta7 = round1(currentGlobal - historyDays[historyDays.length - 8].actual);
  const delta30 = round1(currentGlobal - historyDays[0].actual);

  // ---- Prochaines actions ----
  const actions = scoreNextActions(scopedTasks, new Map(allProjects.map((p) => [p.id, p])), today);
  const nextActions = actions.slice(0, 10);

  // ---- Classements & santé ----
  const rankings = buildRankings(allProjects, actions, today);
  const inactiveThreshold = settings.inactivityDays;
  const inactiveProjects = allProjects
    .filter((p) => !p.archived && NON_TERMINAL.includes(p.status) && p.inactiveDays >= inactiveThreshold)
    .sort((a, b) => b.inactiveDays - a.inactiveDays);
  const healthProjects = allProjects
    .filter((p) => !p.archived && p.status !== 'done' && p.status !== 'idea' && p.status !== 'abandoned')
    .sort((a, b) => a.health.score - b.health.score || a.progress - b.progress);

  // ---- Objectifs du jour ----
  const dailyObjectives = objectives.filter((o) => o.period === 'day' && o.dateRef === today);
  const tasksToday = scopedTasks
    .filter((t) => t.isToday === 1 || t.dueDate === today)
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || priorityScore(b.priority) - priorityScore(a.priority));
  const urgentTasks = scopedTasks.filter((t) => t.status !== 'done' && t.priority === 'urgent');
  const overdueTasks = scopedTasks
    .filter((t) => t.status !== 'done' && t.dueDate && t.dueDate < today)
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
  const timeToday = timeEntries.filter((e) => e.date === today);
  const doneMinToday = timeToday.reduce((s, e) => s + (e.elapsedSec ?? e.durationSec) / 60, 0);
  const plannedMinToday = tasksToday.reduce((s, t) => s + (t.estimatedMin || 0), 0);
  const dailyDone = dailyObjectives.filter((o) => o.completed).length + tasksToday.filter((t) => t.status === 'done').length;
  const dailyTotal = dailyObjectives.length + tasksToday.length;
  const dailyPercent = dailyTotal > 0 ? round1((dailyDone / dailyTotal) * 100) : 0;

  // ---- Semaine ----
  const weeklyObjectives = objectives.filter((o) => o.period === 'week' && o.dateRef === weekStart);
  const focusProjects = allProjects
    .filter((p) => !p.archived && FOCUS_STATUSES.includes(p.status))
    .sort((a, b) => (b.isPinned - a.isPinned) || priorityScore(b.priority) - priorityScore(a.priority) || a.progress - b.progress)
    .slice(0, 6);
  const weekTasks = scopedTasks.filter((t) => t.isWeek === 1 || (t.dueDate && t.dueDate >= weekStart && t.dueDate <= weekEnd));
  const importantTasks = scopedTasks
    .filter(
      (t) =>
        t.status !== 'done' &&
        (t.isWeek === 1 || t.priority === 'urgent' || t.priority === 'high' || (t.dueDate && t.dueDate >= weekStart && t.dueDate <= weekEnd)),
    )
    .sort((a, b) => priorityScore(b.priority) - priorityScore(a.priority));
  const scoredImportant = actions.filter((a) => importantTasks.some((t) => t.id === a.id));
  const importantSorted: Task[] = scoredImportant.length ? scoredImportant : importantTasks;
  const weekMilestones = milestones.filter(
    (m) => m.targetDate && m.targetDate >= weekStart && m.targetDate <= weekEnd && projectIdsActive.has(m.projectId),
  );
  const weekDeadlines = scopedTasks
    .filter((t) => t.status !== 'done' && t.dueDate && t.dueDate >= weekStart && t.dueDate <= weekEnd)
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
  const projectDeadlines = activeProjects
    .filter((p) => p.endPlanned && p.endPlanned >= weekStart && p.endPlanned <= weekEnd)
    .map((p) => ({ id: p.id, name: p.name, color: p.color, endPlanned: p.endPlanned as string }));
  const weekScopeTotal = weekTasks.length + weeklyObjectives.length;
  const weekScopeDone = weekTasks.filter((t) => t.status === 'done').length + weeklyObjectives.filter((o) => o.completed).length;
  const weeklyProgress = weekScopeTotal > 0 ? round1((weekScopeDone / weekScopeTotal) * 100) : 0;
  const weeklyPlannedMin = weekTasks.reduce((s, t) => s + (t.estimatedMin || 0), 0);

  // ---- Bilan quotidien ----
  const completedToday = scopedTasks.filter((t) => t.status === 'done' && localDate(t.completedAt) === today);
  const advancedIds = new Set<number>();
  for (const t of completedToday) if (t.projectId != null) advancedIds.add(t.projectId);
  for (const e of timeToday) if (e.projectId != null) advancedIds.add(e.projectId);
  for (const a of activity) {
    if (localDate(a.createdAt) === today && a.projectId != null && !a.action.startsWith('consult')) advancedIds.add(a.projectId);
  }
  const dailyReview: DailyReviewData = {
    completedTasks: completedToday.map((t) => ({ id: t.id, name: t.name, projectName: t.projectName ?? null })),
    minutesToday: Math.round(doneMinToday),
    objectivesReached: dailyObjectives.filter((o) => o.completed).length,
    objectivesMissed: dailyObjectives.filter((o) => !o.completed).length,
    projectsAdvanced: activeProjects.filter((p) => advancedIds.has(p.id)).map((p) => ({ id: p.id, name: p.name, color: p.color })),
    projectsNotAdvanced: activeProjects
      .filter((p) => FOCUS_STATUSES.includes(p.status) && !advancedIds.has(p.id))
      .map((p) => ({ id: p.id, name: p.name, color: p.color })),
    postponedTasks: overdueTasks.length,
    nextPriorities: actions.slice(0, 5),
  };

  // ---- Bilan hebdomadaire ----
  const completedWeek = scopedTasks.filter((t) => t.status === 'done' && localDate(t.completedAt) >= weekStart && localDate(t.completedAt) <= weekEnd);
  const weekTime = timeEntries.filter((e) => e.date >= weekStart && e.date <= weekEnd);
  const minutesSpent = weekTime.reduce((s, e) => s + (e.elapsedSec ?? e.durationSec) / 60, 0);
  const budgetSpent = transactions
    .filter((t) => !t.deletedAt && t.type === 'expense' && t.date >= weekStart && t.date <= weekEnd)
    .reduce((s, t) => s + t.amount, 0);
  const weekObjectivesAll = objectives.filter(
    (o) =>
      (o.period === 'week' && o.dateRef === weekStart) ||
      (o.period === 'day' && o.dateRef >= weekStart && o.dateRef <= weekEnd),
  );
  const openRisks = risks.filter((r) => r.status !== 'resolved' && projectIdsActive.has(r.projectId));
  const difficulties = openRisks
    .filter((r) => r.probability * r.impact >= 10)
    .map((r) => ({ title: r.title, projectName: r.projectName ?? '', severity: r.probability * r.impact }))
    .sort((a, b) => b.severity - a.severity);
  const blockers = [
    ...scopedTasks
      .filter((t) => t.status === 'blocked')
      .map((t) => ({ title: t.name, projectName: t.projectName ?? 'Boîte de réception', kind: 'Tâche bloquée' })),
    ...openRisks
      .filter((r) => r.type === 'blocker' || r.type === 'issue')
      .map((r) => ({ title: r.title, projectName: r.projectName ?? '', kind: r.type === 'blocker' ? 'Point bloquant' : 'Problème' })),
  ];
  const nextWeekStart = addDays(weekEnd, 1);
  const nextWeekEnd = addDays(weekEnd, 7);
  const nextWeekScoped = actions.filter((a) => a.dueDate && a.dueDate >= nextWeekStart && a.dueDate <= nextWeekEnd);
  const nextWeekPriorities: NextAction[] = [...nextWeekScoped];
  for (const a of actions) {
    if (nextWeekPriorities.length >= 5) break;
    if (!nextWeekPriorities.some((x) => x.id === a.id)) nextWeekPriorities.push(a);
  }
  const nextWeekFinal = nextWeekPriorities.slice(0, 5);
  const weeklyReview: WeeklyReviewData = {
    progressGlobal: round1(currentGlobal),
    progressDelta: delta7,
    perProject: activeProjects
      .filter((p) => p.status !== 'idea')
      .map((p) => {
        const before = snapshotValueAt(historyByProject, p.id, weekStart);
        return {
          id: p.id,
          name: p.name,
          color: p.color,
          progress: p.progress,
          delta: round1(p.progress - (before ?? p.progress)),
        };
      })
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)),
    tasksDone: completedWeek.length,
    tasksOverdue: scopedTasks.filter((t) => t.status !== 'done' && t.dueDate && t.dueDate < today).length,
    minutesSpent: Math.round(minutesSpent),
    budgetSpent: Math.round(budgetSpent * 100) / 100,
    objectivesReached: weekObjectivesAll.filter((o) => o.completed).length,
    objectivesMissed: weekObjectivesAll.filter((o) => !o.completed).length,
    difficulties: difficulties.slice(0, 8),
    blockers: blockers.slice(0, 8),
    nextWeekPriorities: nextWeekFinal,
  };

  // ---- Productivité ----
  const productivity = computeProductivity({ settings, tasks: scopedTasks, objectives, timeEntries, projects: activeProjects, now });

  return {
    generatedAt: now.toISOString(),
    stats,
    progress: {
      value: round1(currentGlobal),
      delta7,
      delta30,
      planned: round1(plannedGlobal),
      actual: round1(currentGlobal),
      diff: round1(currentGlobal - plannedGlobal),
      history: historyDays,
    },
    nextActions,
    rankings,
    healthProjects,
    inactiveProjects,
    inactiveThreshold,
    daily: {
      date: today,
      objectives: dailyObjectives,
      tasksToday,
      urgentTasks,
      overdueTasks,
      plannedMin: plannedMinToday,
      doneMin: Math.round(doneMinToday),
      percent: dailyPercent,
    },
    weekly: {
      weekStart,
      weekEnd,
      objectives: weeklyObjectives,
      focusProjects,
      importantTasks: importantSorted,
      milestones: weekMilestones,
      deadlines: weekDeadlines,
      projectDeadlines,
      plannedMin: weeklyPlannedMin,
      progress: weeklyProgress,
      review: weeklyReview,
    },
    dailyReview,
    weeklyReview,
    productivity,
    projects: allProjects,
  };
}
