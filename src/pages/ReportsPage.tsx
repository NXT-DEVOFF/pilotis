import React, { useEffect, useMemo, useState } from 'react';
import {
  ChartColumnBig,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Globe,
  RefreshCw,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { useApp } from '../context';
import { api, errText } from '../api';
import type { CockpitData, Milestone, ProjectSummary, Task, TimeEntry, Transaction } from '@shared/types';
import {
  PRIORITIES,
  TASK_STATUSES,
  healthInfo,
  priorityLabel,
  statusLabel,
  taskStatusLabel,
} from '@shared/constants';
import {
  addDays,
  endOfMonth,
  formatDate,
  formatMinutes,
  formatMoney,
  monthShort,
  startOfMonth,
  todayStr,
} from '@shared/date';
import { AreaProgressChart, BarSeriesChart, ChartLegend, DonutChart, PALETTE } from '../components/charts';
import {
  EmptyState,
  KpiCard,
  PageHeader,
  ProgressBar,
  ProgressRing,
  Spinner,
  cx,
} from '../components/ui';

type ReportType = 'overview' | 'projects' | 'tasks' | 'time_budget' | 'productivity';
type PeriodKey = 'all' | 'month' | '30d' | 'year' | 'custom';

interface ReportKpi { label: string; value: string }
interface ReportTable { title: string; columns: string[]; rows: (string | number)[][] }
interface ReportModel { name: string; subtitle: string; kpis: ReportKpi[]; tables: ReportTable[] }

const REPORT_TYPES: { id: ReportType; label: string }[] = [
  { id: 'overview', label: 'Synthèse générale' },
  { id: 'projects', label: 'Projets' },
  { id: 'tasks', label: 'Tâches' },
  { id: 'time_budget', label: 'Temps & budget' },
  { id: 'productivity', label: 'Productivité' },
];

function pdfSafe(text: string): string {
  return String(text ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0|\u202F|\u2009/g, ' ')
    .replace(/[^\x00-\xFF\u0152\u0153\u20AC]/g, '');
}
function escHtml(s: string): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function downloadBlob(fileName: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function ReportsPage() {
  const { dataVersion, settings, toast, projectsLite, navigate } = useApp();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [cockpit, setCockpit] = useState<CockpitData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [reportType, setReportType] = useState<ReportType>('overview');
  const [projectFilter, setProjectFilter] = useState('all');
  const [period, setPeriod] = useState<PeriodKey>('all');
  const [fromDate, setFromDate] = useState(addDays(todayStr(), -30));
  const [toDate, setToDate] = useState(todayStr());
  const [taskStatus, setTaskStatus] = useState('all');
  const [priority, setPriority] = useState('all');
  const [projectStatus, setProjectStatus] = useState('all');
  const [category, setCategory] = useState('all');

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const [p, t, e, tx, m, c] = await Promise.all([
        api['projects.list']({ archived: 'all' }),
        api['tasks.list'](),
        api['time.list'](),
        api['transactions.list'](),
        api['milestones.list'](),
        api['cockpit.get'](),
      ]);
      setProjects(p);
      setTasks(t);
      setEntries(e);
      setTransactions(tx);
      setMilestones(m);
      setCockpit(c);
    } catch (err) {
      toast(errText(err), 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void load(cockpit === null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of projects) if (p.category) set.add(p.category);
    for (const t of tasks) if (t.category) set.add(t.category);
    return Array.from(set).sort();
  }, [projects, tasks]);

  const range = useMemo(() => {
    const today = todayStr();
    if (period === 'month') return { from: startOfMonth(today), to: endOfMonth(today), label: `Mois en cours (${formatDate(startOfMonth(today), settings.dateFormat)} → ${formatDate(endOfMonth(today), settings.dateFormat)})` };
    if (period === '30d') return { from: addDays(today, -29), to: today, label: '30 derniers jours' };
    if (period === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31`, label: `Année ${today.slice(0, 4)}` };
    if (period === 'custom') return { from: fromDate || '0000-01-01', to: toDate || '9999-12-31', label: `Du ${formatDate(fromDate || today, settings.dateFormat)} au ${formatDate(toDate || today, settings.dateFormat)}` };
    return { from: null as string | null, to: null as string | null, label: 'Toutes périodes' };
  }, [period, fromDate, toDate, settings.dateFormat]);

  const inRange = (dateStr: string | null | undefined) => {
    if (!range.from || !range.to) return true;
    const d = (dateStr ?? '').slice(0, 10);
    return Boolean(d) && d >= range.from && d <= range.to;
  };

  const selectedProject = projectFilter !== 'all' ? projects.find((p) => p.id === Number(projectFilter)) : null;

  const data = useMemo(() => {
    const scopeProjects = projects.filter((p) => {
      if (projectFilter !== 'all' && p.id !== Number(projectFilter)) return false;
      if (projectStatus !== 'all' && p.status !== projectStatus) return false;
      if (priority !== 'all' && p.priority !== priority) return false;
      if (category !== 'all' && p.category !== category) return false;
      return true;
    });
    const projectLevelFilter = projectStatus !== 'all' || priority !== 'all' || category !== 'all';
    const scopeProjectIds = new Set(scopeProjects.map((p) => p.id));
    const scopeTasks = tasks.filter((t) => {
      if (t.archived) return false;
      if (projectFilter !== 'all') {
        if (t.projectId !== Number(projectFilter)) return false;
        if (projectLevelFilter && !scopeProjectIds.has(Number(projectFilter))) return false;
      } else if (projectLevelFilter) {
        if (t.projectId == null || !scopeProjectIds.has(t.projectId)) return false;
      }
      if (taskStatus === 'open' && t.status === 'done') return false;
      if (taskStatus !== 'all' && taskStatus !== 'open' && t.status !== taskStatus) return false;
      if (priority !== 'all' && t.priority !== priority) return false;
      if (category !== 'all' && t.category !== category) return false;
      return true;
    });
    const inProjectScope = (pid: number | null | undefined) => {
      if (projectFilter !== 'all') return pid === Number(projectFilter) && (!projectLevelFilter || scopeProjectIds.has(Number(projectFilter)));
      if (projectLevelFilter) return pid != null && scopeProjectIds.has(pid);
      return true;
    };
    const scopeEntries = entries.filter((e) => inProjectScope(e.projectId) && inRange(e.date));
    const scopeTx = transactions.filter((t) => inProjectScope(t.projectId) && inRange(t.date));
    const scopeMilestones = milestones.filter((m) => inProjectScope(m.projectId));
    return { scopeProjects, scopeTasks, scopeEntries, scopeTx, scopeMilestones };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, tasks, entries, transactions, milestones, projectFilter, projectStatus, priority, category, taskStatus, range.from, range.to]);

  const minutesOf = (e: TimeEntry) => (Number(e.elapsedSec ?? e.durationSec) || 0) / 60;

  const report = useMemo<ReportModel>(() => {
    const { scopeProjects, scopeTasks, scopeEntries, scopeTx, scopeMilestones } = data;
    const cur = settings.currency;
    const dFmt = (d: string | null | undefined) => (d ? formatDate(d, settings.dateFormat) : '—');
    const scopeName = selectedProject ? selectedProject.name : 'Tous les projets';
    const filtersLine = `Périmètre : ${scopeName} · Période : ${range.label}${taskStatus !== 'all' ? ` · Statut tâche : ${taskStatus === 'open' ? 'Non terminées' : taskStatusLabel(taskStatus)}` : ''}${priority !== 'all' ? ` · Priorité : ${priorityLabel(priority)}` : ''}${projectStatus !== 'all' ? ` · Statut projet : ${statusLabel(projectStatus)}` : ''}${category !== 'all' ? ` · Catégorie : ${category}` : ''}`;
    const donePeriod = scopeTasks.filter((t) => t.status === 'done' && (!range.from || inRange(t.completedAt ?? t.endDate ?? t.updatedAt.slice(0, 10))));
    const overdueOpen = scopeTasks.filter((t) => t.status !== 'done' && t.isOverdue);
    const totalMinPeriod = scopeEntries.reduce((s, e) => s + minutesOf(e), 0);
    const expensesPeriod = scopeTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
    const incomesPeriod = scopeTx.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const plannedBudget = scopeProjects.reduce((s, p) => s + p.budget.planned, 0);
    const allExpenses = scopeProjects.reduce((s, p) => s + p.budget.expenses, 0);
    const avgProgress = scopeProjects.length ? scopeProjects.reduce((s, p) => s + p.progress, 0) / scopeProjects.length : 0;
    const activeProjects = scopeProjects.filter((p) => !['done', 'abandoned', 'archived'].includes(p.status) && !p.archived);

    const projectSummaryRows: (string | number)[][] = scopeProjects.map((p) => [
      p.name,
      statusLabel(p.status),
      p.category || '—',
      priorityLabel(p.priority),
      `${Math.round(p.progress)} %`,
      `${Math.round(p.theoreticalProgress)} %`,
      `${p.taskCounts.done}/${p.taskCounts.total}`,
      p.taskCounts.overdue,
      formatMoney(p.budget.planned, cur),
      formatMoney(p.budget.expenses, cur),
      `${Math.round(p.budget.percent)} %`,
      formatMinutes(p.timeActualMin),
      dFmt(p.endPlanned),
      healthInfo(p.health.status).label,
    ]);
    const projectColumns = ['Projet', 'Statut', 'Catégorie', 'Priorité', 'Avancement', 'Prévu', 'Tâches terminées', 'Tâches en retard', 'Budget prévu', 'Dépenses', 'Budget utilisé', 'Temps réel', 'Échéance', 'Santé'];

    if (reportType === 'overview') {
      return {
        name: 'Rapport — Synthèse générale',
        subtitle: filtersLine,
        kpis: [
          { label: 'Projets suivis', value: String(scopeProjects.length) },
          { label: 'Projets actifs', value: String(activeProjects.length) },
          { label: 'Avancement moyen', value: `${Math.round(avgProgress)} %` },
          { label: 'Tâches terminées sur la période', value: String(donePeriod.length) },
          { label: 'Tâches en retard', value: String(overdueOpen.length) },
          { label: 'Temps consacré', value: formatMinutes(totalMinPeriod) },
          { label: 'Dépenses de la période', value: formatMoney(expensesPeriod, cur) },
          { label: 'Budget prévisionnel', value: formatMoney(plannedBudget, cur) },
        ],
        tables: [
          { title: 'Synthèse par projet', columns: ['Projet', 'Statut', 'Avancement', 'Tâches', 'En retard', 'Budget prévu', 'Dépenses', 'Temps réel', 'Santé'], rows: scopeProjects.map((p) => [p.name, statusLabel(p.status), `${Math.round(p.progress)} %`, `${p.taskCounts.done}/${p.taskCounts.total}`, p.taskCounts.overdue, formatMoney(p.budget.planned, cur), formatMoney(p.budget.expenses, cur), formatMinutes(p.timeActualMin), healthInfo(p.health.status).label]) },
          { title: `Tâches terminées sur la période (${donePeriod.length})`, columns: ['Tâche', 'Projet', 'Terminée le', 'Temps réel'], rows: donePeriod.map((t) => [t.name, t.projectName ?? 'Sans projet', dFmt(t.completedAt ?? t.endDate), formatMinutes(t.actualMin)]) },
          { title: `Tâches en retard (${overdueOpen.length})`, columns: ['Tâche', 'Projet', 'Priorité', 'Échéance', 'Retard (jours)'], rows: overdueOpen.slice(0, 100).map((t) => [t.name, t.projectName ?? 'Sans projet', priorityLabel(t.priority), dFmt(t.dueDate), 'En retard']) },
        ],
      };
    }
    if (reportType === 'projects') {
      const avgHealth = scopeProjects.length ? Math.round(scopeProjects.reduce((s, p) => s + p.health.score, 0) / scopeProjects.length) : 0;
      return {
        name: 'Rapport — Projets',
        subtitle: filtersLine,
        kpis: [
          { label: 'Projets', value: String(scopeProjects.length) },
          { label: 'En cours', value: String(scopeProjects.filter((p) => p.status === 'in_progress').length) },
          { label: 'Terminés', value: String(scopeProjects.filter((p) => p.status === 'done').length) },
          { label: 'En retard', value: String(scopeProjects.filter((p) => p.isLate).length) },
          { label: 'Avancement moyen', value: `${Math.round(avgProgress)} %` },
          { label: 'Santé moyenne', value: `${avgHealth}/100` },
          { label: 'Budget prévisionnel', value: formatMoney(plannedBudget, cur) },
          { label: 'Dépenses engagées', value: formatMoney(allExpenses, cur) },
        ],
        tables: [
          { title: 'Détail des projets', columns: projectColumns, rows: projectSummaryRows },
          { title: 'Jalons', columns: ['Jalon', 'Projet', 'Date cible', 'Statut', 'Importance'], rows: scopeMilestones.map((m) => [m.name, m.projectName ?? 'Projet', dFmt(m.targetDate), m.status === 'reached' ? 'Atteint' : m.isLate ? 'En retard' : 'À venir', `${m.importance}/5`]) },
        ],
      };
    }
    if (reportType === 'tasks') {
      const estimated = scopeTasks.reduce((s, t) => s + t.estimatedMin, 0);
      const actual = scopeTasks.reduce((s, t) => s + t.actualMin, 0);
      return {
        name: 'Rapport — Tâches',
        subtitle: filtersLine,
        kpis: [
          { label: 'Tâches (filtre)', value: String(scopeTasks.length) },
          { label: 'Terminées', value: String(scopeTasks.filter((t) => t.status === 'done').length) },
          { label: 'Restantes', value: String(scopeTasks.filter((t) => t.status !== 'done').length) },
          { label: 'En retard', value: String(overdueOpen.length) },
          { label: 'Urgentes', value: String(scopeTasks.filter((t) => t.priority === 'urgent' && t.status !== 'done').length) },
          { label: 'Bloquées', value: String(scopeTasks.filter((t) => t.status === 'blocked').length) },
          { label: 'Temps estimé', value: formatMinutes(estimated) },
          { label: 'Temps réel', value: formatMinutes(actual) },
        ],
        tables: [
          { title: 'Liste des tâches', columns: ['Tâche', 'Projet', 'Phase', 'Statut', 'Priorité', 'Importance', 'Échéance', 'Avancement', 'Temps estimé', 'Temps réel', 'Responsable'], rows: scopeTasks.map((t) => [t.name, t.projectName ?? 'Sans projet', t.phaseName ?? '—', taskStatusLabel(t.status), priorityLabel(t.priority), `${t.importance}/5`, dFmt(t.dueDate), `${Math.round(t.progress)} %`, formatMinutes(t.estimatedMin), formatMinutes(t.actualMin), t.assignee || '—']) },
          { title: 'Tâches terminées sur la période', columns: ['Tâche', 'Projet', 'Terminée le'], rows: donePeriod.map((t) => [t.name, t.projectName ?? 'Sans projet', dFmt(t.completedAt ?? t.endDate)]) },
        ],
      };
    }
    if (reportType === 'time_budget') {
      const timeByProject = scopeProjects.map((p) => {
        const periodMin = scopeEntries.filter((e) => e.projectId === p.id).reduce((s, e) => s + minutesOf(e), 0);
        return [p.name, formatMinutes(periodMin), formatMinutes(p.timeActualMin), p.timeEstimatedMin > 0 ? formatMinutes(p.timeEstimatedMin) : 'Non estimé', p.timeEstimatedMin > 0 ? formatMinutes(p.timeActualMin - p.timeEstimatedMin) : '—', formatMoney(p.budget.planned, cur), formatMoney(p.budget.expenses, cur), `${Math.round(p.budget.percent)} %`];
      });
      const catMap = new Map<string, number>();
      for (const t of scopeTx) if (t.type === 'expense') catMap.set(t.category || 'Divers', (catMap.get(t.category || 'Divers') ?? 0) + t.amount);
      const catTotal = Array.from(catMap.values()).reduce((s, v) => s + v, 0);
      return {
        name: 'Rapport — Temps & budget',
        subtitle: filtersLine,
        kpis: [
          { label: 'Temps sur la période', value: formatMinutes(totalMinPeriod) },
          { label: 'Temps total suivi (projets)', value: formatMinutes(scopeProjects.reduce((s, p) => s + p.timeActualMin, 0)) },
          { label: 'Dépenses de la période', value: formatMoney(expensesPeriod, cur) },
          { label: 'Revenus de la période', value: formatMoney(incomesPeriod, cur) },
          { label: 'Solde de la période', value: formatMoney(incomesPeriod - expensesPeriod, cur) },
          { label: 'Budget prévisionnel', value: formatMoney(plannedBudget, cur) },
          { label: 'Dépenses cumulées', value: formatMoney(allExpenses, cur) },
          { label: 'Taux de consommation', value: plannedBudget > 0 ? `${Math.round((allExpenses / plannedBudget) * 100)} %` : '—' },
        ],
        tables: [
          { title: 'Temps et budget par projet', columns: ['Projet', 'Temps période', 'Temps réel total', 'Temps estimé', 'Écart', 'Budget prévu', 'Dépenses', 'Budget utilisé'], rows: timeByProject },
          { title: 'Dépenses par catégorie', columns: ['Catégorie', 'Montant', 'Part'], rows: Array.from(catMap.entries()).sort((a, b) => b[1] - a[1]).map(([name, value]) => [name, formatMoney(value, cur), catTotal > 0 ? `${Math.round((value / catTotal) * 100)} %` : '—']) },
          { title: `Transactions de la période (${scopeTx.length})`, columns: ['Date', 'Projet', 'Type', 'Catégorie', 'Libellé', 'Montant'], rows: scopeTx.slice().sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')).map((t) => [dFmt(t.date), t.projectName ?? 'Projet', t.type === 'expense' ? 'Dépense' : 'Revenu', t.category, t.label, formatMoney(t.type === 'expense' ? -t.amount : t.amount, cur)]) },
        ],
      };
    }
    // productivity
    const prod = cockpit?.productivity;
    const weekly = cockpit?.weeklyReview;
    return {
      name: 'Rapport — Productivité',
      subtitle: `${filtersLine} · Indicateur de productivité calculé sur les 7 derniers jours (global).`,
      kpis: prod ? [
        { label: 'Score de productivité', value: `${prod.score}/100` },
        { label: 'Tâches terminées (7 j)', value: String(prod.metrics.tasksDone7) },
        { label: 'Objectifs atteints', value: `${prod.metrics.objectivesDone}/${prod.metrics.objectivesTotal}` },
        { label: 'Temps pointé (7 j)', value: formatMinutes(prod.metrics.minutesActual7) },
        { label: 'Jours actifs', value: `${prod.metrics.activeDays7}/7` },
        { label: 'Respect des échéances', value: `${Math.round(prod.metrics.deadlineRespect)} %` },
        { label: 'Progression globale', value: `${Math.round(cockpit?.progress.value ?? 0)} %` },
        { label: 'Temps sur la période', value: formatMinutes(totalMinPeriod) },
      ] : [],
      tables: [
        ...(prod ? [{ title: 'Détail du score de productivité', columns: ['Critère', 'Note brute', 'Poids', 'Contribution', 'Explication'], rows: prod.breakdown.map((b) => [b.label, b.measurable ? `${Math.round(b.raw)} %` : 'Non mesurable', String(b.weight), b.measurable ? `${b.points.toFixed(1)} pts` : '—', b.explanation]) }] : []),
        ...(weekly ? [{ title: 'Progression hebdomadaire par projet', columns: ['Projet', 'Progression', 'Évolution semaine'], rows: weekly.perProject.map((p) => [p.name, `${Math.round(p.progress)} %`, `${p.delta >= 0 ? '+' : ''}${p.delta.toFixed(1)} pts`]) }] : []),
        { title: 'Tâches terminées sur la période', columns: ['Tâche', 'Projet', 'Terminée le'], rows: donePeriod.map((t) => [t.name, t.projectName ?? 'Sans projet', dFmt(t.completedAt ?? t.endDate)]) },
      ],
    };
  }, [reportType, data, range.from, range.to, range.label, settings.currency, settings.dateFormat, selectedProject, taskStatus, priority, projectStatus, category, cockpit]);

  // ---------------------------------------------------------------- Charts data
  const chartData = useMemo(() => {
    const { scopeTasks, scopeEntries, scopeProjects, scopeTx } = data;
    const statusData = TASK_STATUSES.map((s) => ({ name: s.label, value: scopeTasks.filter((t) => t.status === s.value).length, color: s.color }));
    const priorityData = PRIORITIES.map((p, i) => ({ name: p.label, Tâches: scopeTasks.filter((t) => t.priority === p.value).length, color: p.color || PALETTE[i % PALETTE.length] }));
    const progressBars = scopeProjects.slice().sort((a, b) => b.progress - a.progress).slice(0, 10).map((p) => ({ name: p.name.replace(/^Démo — /, ''), Réel: Math.round(p.progress), Prévu: Math.round(p.theoreticalProgress) }));
    const budgetBars = scopeProjects.filter((p) => p.budget.planned > 0 || p.budget.expenses > 0).slice().sort((a, b) => b.budget.planned - a.budget.planned).slice(0, 8).map((p) => ({ name: p.name.replace(/^Démo — /, ''), Prévu: Math.round(p.budget.planned), Dépensé: Math.round(p.budget.expenses) }));
    const timeByProject = scopeProjects.map((p) => ({ name: p.name.replace(/^Démo — /, ''), Heures: Math.round((scopeEntries.filter((e) => e.projectId === p.id).reduce((s, e) => s + minutesOf(e), 0) / 60) * 10) / 10 })).filter((x) => x.Heures > 0).sort((a, b) => b.Heures - a.Heures).slice(0, 8);
    const catMap = new Map<string, number>();
    for (const t of scopeTx) if (t.type === 'expense') catMap.set(t.category || 'Divers', (catMap.get(t.category || 'Divers') ?? 0) + t.amount);
    const categoryData = Array.from(catMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([name, value], i) => ({ name, value: Math.round(value * 100) / 100, color: PALETTE[i % PALETTE.length] }));
    const today = todayStr();
    const daily = Array.from({ length: 14 }, (_, i) => {
      const d = addDays(today, -13 + i);
      const mins = scopeEntries.filter((e) => (e.date ?? '').slice(0, 10) === d).reduce((s, e) => s + minutesOf(e), 0);
      return { date: d, Minutes: Math.round(mins) };
    });
    return { statusData, priorityData, progressBars, budgetBars, timeByProject, categoryData, daily };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const resetFilters = () => {
    setProjectFilter('all'); setPeriod('all'); setTaskStatus('all'); setPriority('all'); setProjectStatus('all'); setCategory('all');
  };

  // ---------------------------------------------------------------- Exports
  const exportHtml = () => {
    const rowsHtml = report.tables.map((t) => `
      <h2>${escHtml(t.title)}</h2>
      <table><thead><tr>${t.columns.map((c) => `<th>${escHtml(c)}</th>`).join('')}</tr></thead>
      <tbody>${t.rows.length ? t.rows.map((r) => `<tr>${r.map((c) => `<td>${escHtml(String(c))}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${t.columns.length}" class="empty">Aucune donnée</td></tr>`}</tbody></table>`).join('');
    const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${escHtml(report.name)}</title>
<style>body{font-family:'Segoe UI',Arial,sans-serif;color:#10203a;margin:32px;line-height:1.5}h1{margin:0 0 4px;font-size:26px}h2{font-size:17px;margin:26px 0 8px;color:#0f766e}.sub{color:#64748b;margin-bottom:20px}.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:18px 0}.kpi{border:1px solid #dbe3ee;border-radius:10px;padding:12px;background:#f8fafc}.kpi span{display:block;font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:.04em}.kpi b{font-size:20px}table{width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:18px}th{background:#0f766e;color:white;text-align:left;padding:8px;font-weight:600}td{padding:7px 8px;border-bottom:1px solid #e2e8f0;vertical-align:top}tr:nth-child(even) td{background:#f8fafc}.empty{text-align:center;color:#94a3b8}.foot{margin-top:28px;font-size:11px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:10px}</style></head><body>
<h1>${escHtml(report.name)}</h1><div class="sub">${escHtml(report.subtitle)}</div>
<div class="kpis">${report.kpis.map((k) => `<div class="kpi"><span>${escHtml(k.label)}</span><b>${escHtml(k.value)}</b></div>`).join('')}</div>
${rowsHtml}
<div class="foot">Généré par Pilotis le ${escHtml(formatDate(todayStr(), settings.dateFormat))} à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}. Données de votre compte Pilotis.</div>
</body></html>`;
    downloadBlob(`Pilotis_Rapport_${reportType}_${todayStr()}.html`, new Blob([html], { type: 'text/html;charset=utf-8' }));
    toast('Rapport HTML exporté.', 'success');
  };

  const exportCsv = () => {
    const esc = (v: string | number) => {
      const s = String(v ?? '');
      return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines: string[] = [];
    lines.push(esc(report.name));
    lines.push(esc(report.subtitle));
    lines.push('');
    lines.push(esc('Indicateur') + ';' + esc('Valeur'));
    for (const k of report.kpis) lines.push(esc(k.label) + ';' + esc(k.value));
    for (const t of report.tables) {
      lines.push('');
      lines.push(esc(t.title));
      lines.push(t.columns.map(esc).join(';'));
      for (const r of t.rows) lines.push(r.map(esc).join(';'));
    }
    downloadBlob(`Pilotis_Rapport_${reportType}_${todayStr()}.csv`, new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    toast('Rapport CSV exporté (séparateur point-virgule, compatible Excel français).', 'success');
  };

  const exportXlsx = () => {
    const wb = XLSX.utils.book_new();
    const summaryAoa: (string | number)[][] = [[report.name], [report.subtitle], [], ['Indicateur', 'Valeur'], ...report.kpis.map((k) => [k.label, k.value])];
    const ws0 = XLSX.utils.aoa_to_sheet(summaryAoa);
    ws0['!cols'] = [{ wch: 38 }, { wch: 30 }];
    XLSX.utils.book_append_sheet(wb, ws0, 'Synthèse');
    const used = new Set<string>(['Synthèse']);
    report.tables.forEach((t, idx) => {
      const aoa = [[t.title], [], t.columns, ...t.rows];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = t.columns.map((c) => ({ wch: Math.min(44, Math.max(14, c.length + 4)) }));
      let base = t.title.replace(/[\\/?*[\]:]/g, '').slice(0, 28).trim() || `Tableau ${idx + 1}`;
      let name = base;
      let n = 2;
      while (used.has(name)) { name = `${base.slice(0, 26)} ${n}`; n += 1; }
      used.add(name);
      XLSX.utils.book_append_sheet(wb, ws, name);
    });
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    downloadBlob(`Pilotis_Rapport_${reportType}_${todayStr()}.xlsx`, new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    toast('Rapport Excel exporté.', 'success');
  };

  const exportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 11;
    doc.setFillColor(11, 11, 12);
    doc.rect(0, 0, pageW, 24, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text(pdfSafe('Pilotis — ' + report.name), margin, 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(205, 205, 208);
    doc.text(pdfSafe(report.subtitle).slice(0, 190), margin, 17.5);
    doc.text(pdfSafe(`Généré le ${formatDate(todayStr(), settings.dateFormat)}`), pageW - margin, 11, { align: 'right' });
    let y = 31;

    if (report.kpis.length > 0) {
      const pairs: { label: string; value: string }[] = report.kpis;
      const rows: string[][] = [];
      for (let i = 0; i < pairs.length; i += 4) rows.push(pairs.slice(i, i + 4).map((k) => `${k.label} : ${k.value}`));
      autoTable(doc, {
        startY: y,
        head: [rows[0] ?? []],
        body: rows.slice(1),
        theme: 'grid',
        styles: { fontSize: 8.5, cellPadding: 2.6, textColor: [24, 24, 26], lineColor: [222, 222, 222] },
        headStyles: { fillColor: [240, 240, 238], textColor: [24, 24, 26], fontStyle: 'bold' },
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 8;
    }

    for (const table of report.tables) {
      if (y > pageH - 35) { doc.addPage(); y = 16; }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(30, 30, 32);
      doc.text(pdfSafe(table.title), margin, y);
      autoTable(doc, {
        startY: y + 2.5,
        head: [table.columns.map(pdfSafe)],
        body: table.rows.length ? table.rows.map((r) => r.map((c) => pdfSafe(String(c)))) : [[pdfSafe('Aucune donnée')]],
        theme: 'striped',
        styles: { fontSize: 7.3, cellPadding: 1.9, overflow: 'linebreak', textColor: [25, 25, 27] },
        headStyles: { fillColor: [38, 38, 40], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [246, 246, 244] },
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 9;
    }
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i += 1) {
      doc.setPage(i);
      doc.setFontSize(7.5);
      doc.setTextColor(120, 120, 124);
      doc.text(`Pilotis — ${report.name}`, margin, pageH - 6);
      doc.text(`Page ${i} / ${pages}`, pageW - margin, pageH - 6, { align: 'right' });
    }
    doc.save(`Pilotis_Rapport_${reportType}_${todayStr()}.pdf`);
    toast('Rapport PDF exporté.', 'success');
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await load();
    toast('Données des rapports actualisées.', 'success');
  };

  if (loading && !cockpit) return <div className="page-container"><Spinner label="Chargement des rapports…" /></div>;

  const prod = cockpit?.productivity;

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Analyse & restitution"
        title="Rapports et statistiques"
        subtitle="Analysez votre activité par projet, période, statut, priorité et catégorie. Exportez vos rapports en PDF, Excel, CSV ou HTML."
        icon={ChartColumnBig}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={handleRefresh} disabled={refreshing}><RefreshCw size={15} className={refreshing ? 'spinning' : ''} /> Actualiser</button>
            <button type="button" className="btn btn-secondary" onClick={exportCsv}><Download size={15} /> CSV</button>
            <button type="button" className="btn btn-secondary" onClick={exportHtml}><Globe size={15} /> HTML</button>
            <button type="button" className="btn btn-secondary" onClick={exportXlsx}><FileSpreadsheet size={15} /> Excel</button>
            <button type="button" className="btn btn-primary" onClick={exportPdf}><FileText size={15} /> PDF</button>
          </>
        }
      />

      <div className="card mb-16">
        <div className="toolbar wrap">
          <div className="row wrap gap-6">
            {REPORT_TYPES.map((r) => (
              <button key={r.id} type="button" className={cx('chip-filter', reportType === r.id && 'active')} onClick={() => setReportType(r.id)}>{r.label}</button>
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }} onClick={resetFilters}><Filter size={14} /> Réinitialiser les filtres</button>
        </div>
        <div className="divider" />
        <div className="form-grid-4">
          <label className="field">
            <span className="field-label">Projet</span>
            <select className="select" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
              <option value="all">Tous les projets</option>
              {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Période</span>
            <select className="select" value={period} onChange={(e) => setPeriod(e.target.value as PeriodKey)}>
              <option value="all">Toutes périodes</option>
              <option value="month">Mois en cours</option>
              <option value="30d">30 derniers jours</option>
              <option value="year">Année en cours</option>
              <option value="custom">Période personnalisée…</option>
            </select>
          </label>
          {period === 'custom' ? (
            <>
              <label className="field"><span className="field-label">Du</span><input className="input" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></label>
              <label className="field"><span className="field-label">Au</span><input className="input" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></label>
            </>
          ) : (
            <div className="field full" style={{ gridColumn: 'span 2' }}>
              <span className="field-label">Période analysée</span>
              <div className="period-summary">{range.label} <span className="muted">— appliquée au temps, aux transactions et aux tâches terminées.</span></div>
            </div>
          )}
          <label className="field">
            <span className="field-label">Statut des tâches</span>
            <select className="select" value={taskStatus} onChange={(e) => setTaskStatus(e.target.value)}>
              <option value="all">Tous les statuts</option>
              <option value="open">Non terminées</option>
              {TASK_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Priorité</span>
            <select className="select" value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="all">Toutes priorités</option>
              {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Statut des projets</span>
            <select className="select" value={projectStatus} onChange={(e) => setProjectStatus(e.target.value)}>
              <option value="all">Tous les statuts</option>
              <option value="idea">Idée</option><option value="to_plan">À planifier</option><option value="ready">Prêt à démarrer</option>
              <option value="in_progress">En cours</option><option value="paused">En pause</option><option value="waiting">En attente</option>
              <option value="watch">À surveiller</option><option value="difficulty">En difficulté</option><option value="done">Terminé</option>
              <option value="archived">Archivé</option><option value="abandoned">Abandonné</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">Catégorie</span>
            <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="all">Toutes catégories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        </div>
      </div>

      {/* Aperçu du rapport */}
      <div className="card mb-16 report-header-card">
        <div className="row-between wrap gap-12">
          <div>
            <div className="eyebrow">Aperçu du rapport</div>
            <h2 style={{ fontSize: 20 }}>{report.name}</h2>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>{report.subtitle}</p>
          </div>
          <div className="row wrap gap-8">
            <span className="pill pill-soft" style={{ color: 'var(--accent)', backgroundColor: 'var(--active-bg)', borderColor: 'var(--border-accent)' }}><ChartColumnBig size={12} /> {report.tables.length} tableau(x)</span>
            <span className="pill pill-soft" style={{ color: '#94a3b8', backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)' }}>Données réelles de votre compte</span>
          </div>
        </div>
      </div>

      {report.kpis.length > 0 && (
        <div className="grid-kpi mb-16">
          {report.kpis.map((k) => (
            <div key={k.label} className="kpi-card compact tone-accent">
              <div className="kpi-top"><span className="kpi-label">{k.label}</span></div>
              <div className="kpi-value" style={{ fontSize: 22 }}>{k.value}</div>
            </div>
          ))}
        </div>
      )}

      {/* Graphiques */}
      <div className="grid-12 mb-16">
        {(reportType === 'overview' || reportType === 'productivity') && cockpit && (
          <div className="card span-7">
            <div className="row-between mb-8">
              <div><div className="card-title"><TrendingUp size={16} /> Évolution de la progression globale</div><div className="card-subtitle">Réel vs prévu sur 30 jours — {Math.round(cockpit.progress.value)} % actuel, écart {cockpit.progress.diff >= 0 ? '+' : ''}{cockpit.progress.diff.toFixed(1)} pts.</div></div>
            </div>
            <ChartLegend items={[{ label: 'Réel', color: 'var(--accent)' }, { label: 'Prévu', color: '#94a3b8', dashed: true }]} />
            <AreaProgressChart data={cockpit.progress.history} height={230} />
          </div>
        )}
        {reportType === 'productivity' && prod && (
          <div className="card span-5">
            <div className="card-title mb-8"><Zap size={16} /> Score de productivité</div>
            <div className="row gap-18">
              <ProgressRing value={prod.score} size={132} stroke={11} label={`${prod.score}`} sublabel="Score / 100" />
              <div className="grow stack gap-8">
                {prod.breakdown.map((b) => (
                  <div key={b.key}>
                    <div className="row-between" style={{ fontSize: 12 }}><span className="soft">{b.label}</span><span className="muted">{b.measurable ? `${Math.round(b.raw)} % × ${b.weight}` : 'Non mesurable'}</span></div>
                    <ProgressBar value={b.raw} height={5} color={b.measurable ? 'var(--accent)' : '#64748b'} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
        {reportType === 'overview' && (
          <div className="card span-5">
            <div className="card-title mb-8"><ChartColumnBig size={16} /> Répartition des tâches par statut</div>
            <DonutChart data={chartData.statusData} height={200} centerLabel={data.scopeTasks.length} centerSub="tâches" valueFormatter={(v) => `${v} tâche(s)`} />
          </div>
        )}
        {reportType === 'projects' && (
          <>
            <div className="card span-7">
              <div className="card-title mb-4"><TrendingUp size={16} /> Avancement réel vs prévu par projet</div>
              <div className="card-subtitle mb-8">Top 10 des projets du périmètre, en pourcentage.</div>
              {chartData.progressBars.length === 0 ? <EmptyState compact icon={ChartColumnBig} title="Aucun projet" text="Aucun projet ne correspond aux filtres." /> : (
                <>
                  <ChartLegend items={[{ label: 'Réel', color: 'var(--accent)' }, { label: 'Prévu', color: '#94a3b8' }]} />
                  <BarSeriesChart data={chartData.progressBars} xKey="name" series={[{ key: 'Réel', label: 'Réel', color: 'var(--accent)' }, { key: 'Prévu', label: 'Prévu', color: '#94a3b8' }]} height={240} domain={[0, 100]} valueFormatter={(v) => `${Math.round(v)} %`} xTickFormatter={(v) => String(v).length > 13 ? `${String(v).slice(0, 12)}…` : String(v)} />
                </>
              )}
            </div>
            <div className="card span-5">
              <div className="card-title mb-4"><Wallet size={16} /> Budget prévu vs dépenses</div>
              <div className="card-subtitle mb-8">Montants en {settings.currency}.</div>
              {chartData.budgetBars.length === 0 ? <EmptyState compact icon={Wallet} title="Aucun budget" text="Aucun projet du périmètre n’a de budget ou de dépense." /> : (
                <>
                  <ChartLegend items={[{ label: 'Budget prévu', color: '#60a5fa' }, { label: 'Dépensé', color: '#fbbf24' }]} />
                  <BarSeriesChart data={chartData.budgetBars} xKey="name" series={[{ key: 'Prévu', label: 'Budget prévu', color: '#60a5fa' }, { key: 'Dépensé', label: 'Dépensé', color: '#fbbf24' }]} height={240} valueFormatter={(v) => formatMoney(v, settings.currency)} xTickFormatter={(v) => String(v).length > 13 ? `${String(v).slice(0, 12)}…` : String(v)} />
                </>
              )}
            </div>
          </>
        )}
        {reportType === 'tasks' && (
          <>
            <div className="card span-5">
              <div className="card-title mb-8"><ChartColumnBig size={16} /> Répartition par statut</div>
              <DonutChart data={chartData.statusData} height={200} centerLabel={data.scopeTasks.length} centerSub="tâches" valueFormatter={(v) => `${v} tâche(s)`} />
            </div>
            <div className="card span-7">
              <div className="card-title mb-4"><ChartColumnBig size={16} /> Répartition par priorité</div>
              <div className="card-subtitle mb-8">Nombre de tâches filtrées par niveau de priorité.</div>
              {chartData.priorityData.length === 0 ? <EmptyState compact icon={ChartColumnBig} title="Aucune tâche" text="Aucune tâche ne correspond aux filtres." /> : (
                <BarSeriesChart data={chartData.priorityData} xKey="name" series={[{ key: 'Tâches', label: 'Tâches', color: 'var(--accent)' }]} height={220} valueFormatter={(v) => `${v}`} xTickFormatter={(v) => String(v)} />
              )}
            </div>
          </>
        )}
        {reportType === 'time_budget' && (
          <>
            <div className="card span-7">
              <div className="card-title mb-4"><Clock size={16} /> Temps consacré par projet sur la période</div>
              <div className="card-subtitle mb-8">{range.label} — en heures.</div>
              {chartData.timeByProject.length === 0 ? <EmptyState compact icon={Clock} title="Aucun temps sur la période" text="Aucune session de temps ne correspond aux filtres et à la période." /> : (
                <>
                  <ChartLegend items={[{ label: 'Heures travaillées', color: '#a78bfa' }]} />
                  <BarSeriesChart data={chartData.timeByProject} xKey="name" series={[{ key: 'Heures', label: 'Heures', color: '#a78bfa' }]} height={240} valueFormatter={(v) => `${v.toFixed(1).replace('.', ',')} h`} xTickFormatter={(v) => String(v).length > 13 ? `${String(v).slice(0, 12)}…` : String(v)} />
                </>
              )}
            </div>
            <div className="card span-5">
              <div className="card-title mb-4"><Wallet size={16} /> Dépenses par catégorie sur la période</div>
              <div className="card-subtitle mb-8">{range.label}.</div>
              <DonutChart data={chartData.categoryData} height={200} centerLabel={formatMoney(chartData.categoryData.reduce((s, c) => s + c.value, 0), settings.currency)} centerSub="dépenses" valueFormatter={(v) => formatMoney(v, settings.currency)} />
            </div>
          </>
        )}
        {reportType === 'productivity' && (
          <div className="card span-12">
            <div className="card-title mb-4"><TrendingUp size={16} /> Temps travaillé — 14 derniers jours</div>
            <div className="card-subtitle mb-8">Minutes quotidiennes sur le périmètre sélectionné.</div>
            <ChartLegend items={[{ label: 'Temps travaillé', color: 'var(--accent)' }]} />
            <BarSeriesChart data={chartData.daily} xKey="date" series={[{ key: 'Minutes', label: 'Temps travaillé', color: 'var(--accent)' }]} height={210} valueFormatter={(v) => formatMinutes(v)} xTickFormatter={(v) => formatDate(String(v)).slice(0, 5)} />
          </div>
        )}
      </div>

      {/* Tableaux du rapport */}
      <div className="stack gap-16">
        {report.tables.map((table) => (
          <div key={table.title} className="card table-card">
            <div className="row-between mb-12">
              <div className="card-title"><FileText size={16} /> {table.title}</div>
              <span className="muted" style={{ fontSize: 12 }}>{table.rows.length} ligne(s)</span>
            </div>
            {table.rows.length === 0 ? (
              <EmptyState compact icon={ChartColumnBig} title="Aucune donnée" text="Aucun élément ne correspond aux filtres sélectionnés pour ce tableau." />
            ) : (
              <div className="table-wrap" style={{ maxHeight: 460, overflowY: 'auto' }}>
                <table className="table table-compact">
                  <thead><tr>{table.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                  <tbody>
                    {table.rows.map((row, idx) => (
                      <tr key={idx}>{row.map((cell, ci) => <td key={ci}>{ci === 0 ? <span className="cell-main">{cell}</span> : String(cell)}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}
      </div>

      <p className="widget-note mt-16">Les exports PDF, Excel (.xlsx), CSV et HTML reprennent exactement les indicateurs et tableaux affichés pour le rapport et les filtres en cours. Les fichiers sont enregistrés dans le dossier de téléchargement configuré sur votre poste. En cas de doute, utilisez « Enregistrer sous » proposé par Windows.</p>
    </div>
  );
}

void monthShort;
void KpiCard;
