import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  Clock,
  Columns3,
  Copy,
  Download,
  FileText,
  Flag,
  FolderOpen,
  GanttChart,
  History,
  Layers,
  LayoutDashboard,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  SquareCheckBig,
  StickyNote,
  Target,
  Timer,
  Trash2,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useApp } from '../context';
import { ProjectGlyph } from '../components/ProjectGlyph';
import { api, errText } from '../api';
import type { Milestone, Note, Phase, ProjectDetail, ProjectInput, ProjectStatus, ProgressMode, Risk, Task, TaskStatus, Transaction } from '@shared/types';
import {
  NOTE_KINDS,
  PRIORITIES,
  PROGRESS_MODES,
  PROJECT_ICONS,
  PROJECT_STATUSES,
  RISK_STATUSES,
  RISK_TYPES,
  TASK_STATUSES,
  noteKindLabel,
  priorityLabel,
  progressModeLabel,
  statusLabel,
  taskStatusLabel,
} from '@shared/constants';
import { addDays, formatDate, formatDateTime, formatMinutes, formatMoney, relativeDayLabel, todayStr } from '@shared/date';
import { AreaProgressChart, ChartLegend, DonutChart } from '../components/charts';
import { CalendarView } from '../components/CalendarView';
import { KanbanBoard } from '../components/KanbanBoard';
import { GanttView } from '../components/GanttView';
import {
  ActionMenu,
  ColorSwatches,
  EmojiPicker,
  EmptyState,
  Field,
  HealthBadge,
  KpiCard,
  Modal,
  Pill,
  PriorityBadge,
  ProgressBar,
  ProgressRing,
  Spinner,
  StatusBadge,
  TagInput,
  Tabs,
  cx,
} from '../components/ui';
import { PHASE_COLORS, riskScoreColor, riskScoreTone } from '../lib/palette';

const DETAIL_TABS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Vue d’ensemble', icon: LayoutDashboard },
  { id: 'tasks', label: 'Tâches', icon: SquareCheckBig },
  { id: 'phases', label: 'Phases & jalons', icon: Layers },
  { id: 'planning', label: 'Planning', icon: CalendarRange },
  { id: 'calendar', label: 'Calendrier', icon: CalendarDays },
  { id: 'kanban', label: 'Kanban', icon: Columns3 },
  { id: 'gantt', label: 'Gantt', icon: GanttChart },
  { id: 'budget', label: 'Budget', icon: Wallet },
  { id: 'time', label: 'Temps', icon: Timer },
  { id: 'documents', label: 'Documents', icon: FolderOpen },
  { id: 'notes', label: 'Notes', icon: StickyNote },
  { id: 'risks', label: 'Risques', icon: ShieldAlert },
  { id: 'history', label: 'Historique', icon: History },
  { id: 'versions', label: 'Versions', icon: Save },
  { id: 'settings', label: 'Paramètres', icon: Pencil },
];

function riskLevel(score: number): string {
  if (score >= 15) return 'Critique';
  if (score >= 9) return 'Élevé';
  if (score >= 4) return 'Modéré';
  return 'Faible';
}

export function ProjectDetailPage() {
  const app = useApp();
  const { selectedProjectId, projectTab, openProject, closeProject, dataVersion, refresh, toast, confirm, openTaskModal, navigate, settings } = app;
  const pid = selectedProjectId ?? 0;
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tplModal, setTplModal] = useState(false);
  const [tplName, setTplName] = useState('');

  const load = async (spinner = false) => {
    if (!pid) return;
    if (spinner) setLoading(true);
    try {
      const d = await api['projects.get'](pid);
      setDetail(d);
      setError('');
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setDetail(null);
    void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid]);

  useEffect(() => {
    if (pid) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  const tab = projectTab && DETAIL_TABS.some((t) => t.id === projectTab) ? projectTab : 'overview';
  const setTab = (id: string) => openProject(pid, id);
  const reload = async () => { await load(); };

  const duplicate = async () => {
    if (!detail) return;
    try {
      const copy = await api['projects.duplicate'](pid);
      await refresh();
      toast(`Projet dupliqué : « ${copy.name} ».`, 'success');
      openProject(copy.id);
    } catch (e) {
      toast(errText(e), 'error');
    }
  };
  const exportJson = async () => {
    try {
      const res = await api['projects.export'](pid);
      if (res.saved) toast('Projet exporté au format JSON.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };
  const saveAsTemplate = async () => {
    if (!tplName.trim()) return;
    try {
      await api['projects.saveAsTemplate'](pid, tplName.trim());
      toast(`Modèle « ${tplName.trim()} » enregistré.`, 'success');
      setTplModal(false);
      setTplName('');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };
  const archiveProject = async () => {
    if (!detail) return;
    const archived = Boolean(detail.project.archived);
    if (!archived) {
      const ok = await confirm({ title: 'Archiver ce projet ?', message: `« ${detail.project.name} » sera retiré des vues actives. Vous pourrez le restaurer depuis les Archives.`, confirmLabel: 'Archiver' });
      if (!ok) return;
    }
    try {
      await api['projects.archive'](pid, !archived);
      await refresh();
      if (!archived) { toast('Projet archivé.', 'success'); closeProject(); }
      else { toast('Projet restauré dans les projets actifs.', 'success'); await reload(); }
    } catch (e) {
      toast(errText(e), 'error');
    }
  };
  const deleteProject = async () => {
    if (!detail) return;
    const ok = await confirm({ title: 'Mettre le projet à la corbeille ?', message: `« ${detail.project.name} » et tous ses contenus seront placés dans la corbeille. Vous pourrez les restaurer depuis les Archives.`, confirmLabel: 'Mettre à la corbeille', danger: true });
    if (!ok) return;
    try {
      await api['projects.delete'](pid);
      await refresh();
      toast('Projet placé dans la corbeille.', 'success');
      closeProject();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  if (loading && !detail) {
    return <div className="page-container"><Spinner label="Chargement du projet…" /></div>;
  }
  if (error && !detail) {
    return (
      <div className="page-container">
        <div className="card"><EmptyState icon={TriangleAlert} title="Impossible de charger ce projet" text={error} action={<button type="button" className="btn btn-secondary" onClick={closeProject}>Retour aux projets</button>} /></div>
      </div>
    );
  }
  if (!detail) {
    return (
      <div className="page-container">
        <div className="card"><EmptyState icon={FolderOpen} title="Aucun projet sélectionné" text="Ouvrez un projet depuis « Mes projets »." action={<button type="button" className="btn btn-primary" onClick={closeProject}>Voir mes projets</button>} /></div>
      </div>
    );
  }

  const p = detail.project;
  const s = detail.stats;

  return (
    <div className="page-container project-detail-page">
      <div className="detail-topbar">
        <button type="button" className="btn btn-ghost btn-sm" onClick={closeProject}><ArrowLeft size={15} /> Mes projets</button>
        <div className="row gap-6">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openTaskModal(null, { projectId: pid })}><Plus size={14} /> Nouvelle tâche</button>
          <ActionMenu
            trigger={<MoreHorizontal size={17} />}
            items={[
              { label: p.archived ? 'Restaurer le projet' : 'Archiver le projet', icon: Archive, onClick: archiveProject },
              { label: 'Dupliquer le projet', icon: Copy, onClick: duplicate },
              { label: 'Enregistrer comme modèle', icon: Save, onClick: () => { setTplName(p.name); setTplModal(true); } },
              { label: 'Exporter le projet (JSON)', icon: Download, onClick: exportJson },
              { label: 'Mettre à la corbeille', icon: Trash2, danger: true, onClick: deleteProject, divider: true },
            ]}
          />
        </div>
      </div>

      <div className="card detail-hero" style={{ ['--proj-color' as any]: p.color }}>
        <div className="detail-hero-main">
          <div className="detail-hero-icon"><ProjectGlyph icon={p.icon} size={28} bare /></div>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="row wrap gap-8">
              <h1 className="detail-title">{p.name}</h1>
              {p.archived === 1 && <Pill label="Archivé" color="#94a3b8" icon={Archive} />}
            </div>
            <div className="row wrap gap-6 mt-6">
              <StatusBadge status={p.status} />
              <PriorityBadge priority={p.priority} />
              <HealthBadge health={s.health} />
              {p.category && <Pill label={p.category} color="#94a3b8" />}
              {p.type && <Pill label={p.type} color={p.color} />}
              {p.isLate && <Pill label="En retard" color="#ef4444" icon={TriangleAlert} />}
              {(p.tags ?? []).map((t) => <span key={t} className="task-inline-tag">#{t}</span>)}
            </div>
            {p.description && <p className="detail-desc clamp-2">{p.description}</p>}
          </div>
          <div className="detail-hero-progress">
            <ProgressRing value={p.progress} size={104} stroke={9} color={p.color} label={`${Math.round(p.progress)} %`} sublabel="Avancement" />
          </div>
        </div>
        <div className="detail-hero-stats">
          <div><span className="muted">Tâches</span><b>{s.taskCounts.done}/{s.taskCounts.total}</b></div>
          <div><span className="muted">En retard</span><b className={s.taskCounts.overdue > 0 ? 'danger' : ''}>{s.taskCounts.overdue}</b></div>
          <div><span className="muted">Budget utilisé</span><b className={s.budget.overBudget ? 'danger' : s.budget.warning ? 'warning' : ''}>{s.budget.planned > 0 ? `${Math.round(s.budget.percent)} %` : '—'}</b></div>
          <div><span className="muted">Temps passé</span><b>{formatMinutes(p.timeActualMin)}</b></div>
          <div><span className="muted">Échéance</span><b className={p.isLate ? 'danger' : ''}>{p.endPlanned ? relativeDayLabel(p.endPlanned) : 'Non définie'}</b></div>
          <div><span className="muted">Santé</span><b>{s.health.score}/100</b></div>
        </div>
      </div>

      <div className="detail-tabs-wrap">
        <Tabs active={tab} onChange={setTab} tabs={DETAIL_TABS} />
      </div>

      {tab === 'overview' && <OverviewTab detail={detail} onReload={reload} />}
      {tab === 'tasks' && <TasksTab detail={detail} onReload={reload} />}
      {tab === 'phases' && <PhasesTab detail={detail} onReload={reload} />}
      {tab === 'planning' && <div className="card"><CalendarView projectId={pid} initialMode="week" /></div>}
      {tab === 'calendar' && <div className="card"><CalendarView projectId={pid} initialMode="month" /></div>}
      {tab === 'kanban' && <KanbanBoard projectId={pid} />}
      {tab === 'gantt' && <GanttView projectId={pid} />}
      {tab === 'budget' && <BudgetTab detail={detail} />}
      {tab === 'time' && <TimeTab detail={detail} />}
      {tab === 'documents' && <DocumentsTab detail={detail} />}
      {tab === 'notes' && <NotesTab detail={detail} onReload={reload} />}
      {tab === 'risks' && <RisksTab detail={detail} onReload={reload} />}
      {tab === 'history' && <HistoryTab detail={detail} />}
      {tab === 'versions' && <VersionsTab detail={detail} onReload={reload} />}
      {tab === 'settings' && <ProjectSettingsTab detail={detail} />}

      {tplModal && (
        <Modal
          title="Enregistrer le projet comme modèle"
          icon={Save}
          size="sm"
          onClose={() => setTplModal(false)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setTplModal(false)}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={saveAsTemplate} disabled={!tplName.trim()}>Enregistrer le modèle</button>
            </>
          }
        >
          <Field label="Nom du modèle" hint="Phases, tâches, sous-tâches, checklists et jalons seront repris avec des échéances relatives au démarrage.">
            <input className="input" value={tplName} onChange={(e) => setTplName(e.target.value)} autoFocus onKeyDown={(e) => e.key === 'Enter' && saveAsTemplate()} />
          </Field>
        </Modal>
      )}
    </div>
  );
}

// ===========================================================================
// Vue d'ensemble
// ===========================================================================
function OverviewTab({ detail, onReload }: { detail: ProjectDetail; onReload: () => Promise<void> }) {
  const { settings, openProject, openTaskModal, toast } = useApp();
  const p = detail.project;
  const s = detail.stats;
  const [manual, setManual] = useState(Math.round(p.manualProgress));
  const [savingManual, setSavingManual] = useState(false);
  const history = detail.progressHistory.map((h) => ({ date: h.date, actual: h.progress, planned: h.plannedProgress }));
  const statusData = TASK_STATUSES.map((st) => ({ name: st.label, value: detail.tasks.filter((t) => t.status === st.value && !(t.childCount && t.childCount > 0 && t.progress === 0)).length, color: st.color }));
  const upcomingTasks = detail.tasks.filter((t) => t.status !== 'done' && t.dueDate).sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '')).slice(0, 6);
  const upcomingMilestones = detail.milestones.filter((m) => m.status !== 'reached').sort((a, b) => (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999')).slice(0, 6);
  const blockingRisks = detail.risks.filter((r) => r.status !== 'resolved' && r.probability * r.impact >= 9).slice(0, 5);
  const customEntries = Object.entries(p.customFields ?? {});

  const saveManual = async () => {
    setSavingManual(true);
    try {
      await api['projects.setManualProgress'](p.id, manual);
      toast('Avancement manuel enregistré.', 'success');
      await onReload();
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSavingManual(false);
    }
  };

  return (
    <div className="stack gap-16">
      <div className="grid-kpi">
        <KpiCard label="Avancement réel" value={`${Math.round(p.progress)} %`} sub={`Mode : ${progressModeLabel(p.progressionMode)}`} icon={Target} tone="accent" />
        <KpiCard label="Avancement prévu" value={`${Math.round(p.theoreticalProgress)} %`} sub={`${p.progress - p.theoreticalProgress >= 0 ? 'En avance de' : 'En retard de'} ${Math.abs(Math.round(p.progress - p.theoreticalProgress))} pts`} icon={CalendarClock} tone={p.progress >= p.theoreticalProgress ? 'green' : 'amber'} />
        <KpiCard label="Tâches terminées" value={`${s.taskCounts.done}/${s.taskCounts.total}`} sub={`${s.taskCounts.remaining} restante(s) · ${s.taskCounts.blocked} bloquée(s) · ${s.taskCounts.urgent} urgente(s)`} icon={SquareCheckBig} tone="blue" />
        <KpiCard label="Budget" value={formatMoney(s.budget.expenses, settings.currency)} sub={s.budget.planned > 0 ? `sur ${formatMoney(s.budget.planned, settings.currency)} (${Math.round(s.budget.percent)} %)` : 'Budget non défini'} icon={Wallet} tone={s.budget.overBudget ? 'red' : s.budget.warning ? 'amber' : 'green'} />
        <KpiCard label="Temps" value={formatMinutes(p.timeActualMin)} sub={p.timeEstimatedMin > 0 ? `sur ${formatMinutes(p.timeEstimatedMin)} estimé(s)` : 'Aucune estimation'} icon={Clock} tone="violet" />
        <KpiCard label="Santé du projet" value={`${s.health.score}/100`} sub={s.health.reasons[0]?.label ?? 'Aucun facteur de risque'} icon={ShieldAlert} tone={s.health.status === 'excellent' || s.health.status === 'normal' ? 'green' : s.health.status === 'watch' ? 'amber' : 'red'} />
      </div>

      <div className="grid-12">
        <div className="card span-7">
          <div className="row-between mb-8">
            <div>
              <div className="card-title">Évolution de la progression</div>
              <div className="card-subtitle">Historique réel et prévu enregistré à chaque recalcul du projet.</div>
            </div>
          </div>
          {history.length > 0 ? (
            <>
              <ChartLegend items={[{ label: 'Réel', color: 'var(--accent)' }, { label: 'Prévu', color: '#94a3b8', dashed: true }]} />
              <AreaProgressChart data={history} height={230} />
            </>
          ) : (
            <EmptyState compact icon={Target} title="Pas encore d’historique" text="L’historique se construit automatiquement à mesure que la progression du projet évolue." />
          )}
        </div>
        <div className="card span-5">
          <div className="card-title mb-8">Répartition des tâches</div>
          <DonutChart data={statusData} height={195} centerLabel={detail.tasks.length} centerSub="tâches" valueFormatter={(v) => `${v} tâche(s)`} />
        </div>
      </div>

      <div className="grid-12">
        <div className="card span-4">
          <div className="card-title mb-12">Pilotage de l’avancement</div>
          <div className="stack gap-10">
            <div className="row-between"><span className="muted">Mode de calcul</span><b>{progressModeLabel(p.progressionMode)}</b></div>
            <p className="muted" style={{ fontSize: 12.5 }}>{PROGRESS_MODES.find((m) => m.value === p.progressionMode)?.help} Le mode se modifie dans l’onglet « Paramètres » du projet.</p>
            <div className="row-between"><span className="muted">Poids dans la progression globale</span><b>{p.progressWeight}</b></div>
            <ProgressBar value={p.progress} color={p.color} height={9} showLabel />
            {p.progressionMode === 'manual' && (
              <div className="manual-progress-box">
                <Field label={`Avancement manuel : ${manual} %`}>
                  <div className="range-row"><input type="range" min={0} max={100} step={5} value={manual} onChange={(e) => setManual(Number(e.target.value))} /><span className="range-value">{manual} %</span></div>
                </Field>
                <button type="button" className="btn btn-secondary btn-sm" onClick={saveManual} disabled={savingManual || manual === Math.round(p.manualProgress)}><Save size={14} /> Enregistrer l’avancement</button>
              </div>
            )}
          </div>
          <div className="divider" />
          <div className="mini-section-title">Objectif principal</div>
          <p style={{ fontSize: 13 }}>{p.objective || <span className="muted">Non renseigné. Ajoutez-le dans les paramètres du projet.</span>}</p>
          <div className="mini-section-title mt-12">Résultat attendu</div>
          <p style={{ fontSize: 13 }}>{p.expectedResult || <span className="muted">Non renseigné.</span>}</p>
        </div>

        <div className="card span-4">
          <div className="card-title mb-12">Repères & informations</div>
          <div className="kv-grid">
            <span className="muted">Démarrage prévu</span><b>{p.startPlanned ? formatDate(p.startPlanned, settings.dateFormat) : '—'}</b>
            <span className="muted">Démarrage réel</span><b>{p.startActual ? formatDate(p.startActual, settings.dateFormat) : '—'}</b>
            <span className="muted">Fin prévue</span><b className={p.isLate ? 'danger' : ''}>{p.endPlanned ? formatDate(p.endPlanned, settings.dateFormat) : '—'}</b>
            <span className="muted">Fin réelle</span><b>{p.endActual ? formatDate(p.endActual, settings.dateFormat) : '—'}</b>
            <span className="muted">Difficulté</span><b>{p.difficulty}/5</b>
            <span className="muted">Budget initial</span><b>{formatMoney(p.budgetInitial, settings.currency)}</b>
            <span className="muted">Budget prévisionnel</span><b>{formatMoney(p.budgetPlanned, settings.currency)}</b>
            <span className="muted">Dépenses / revenus</span><b>{formatMoney(s.budget.expenses, settings.currency)} / {formatMoney(s.budget.incomes, settings.currency)}</b>
            <span className="muted">Disponible</span><b className={s.budget.available < 0 ? 'danger' : 'success'}>{formatMoney(s.budget.available, settings.currency)}</b>
            <span className="muted">Créé le</span><b>{formatDate(p.createdAt.slice(0, 10), settings.dateFormat)}</b>
            <span className="muted">Dernière activité</span><b>{formatDate(p.lastActivityAt.slice(0, 10), settings.dateFormat)}</b>
          </div>
          {customEntries.length > 0 && (
            <>
              <div className="divider" />
              <div className="mini-section-title">Champs personnalisés</div>
              <div className="kv-grid">
                {customEntries.map(([k, v]) => <React.Fragment key={k}><span className="muted">{k}</span><b>{v}</b></React.Fragment>)}
              </div>
            </>
          )}
        </div>

        <div className="card span-4">
          <div className="row-between mb-12">
            <div className="card-title">Prochaines tâches</div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => openTaskModal(null, { projectId: p.id })}><Plus size={13} /> Ajouter</button>
          </div>
          <div className="mini-list">
            {upcomingTasks.length === 0 && <span className="muted" style={{ fontSize: 12.5 }}>Aucune tâche avec échéance.</span>}
            {upcomingTasks.map((t) => (
              <button key={t.id} type="button" className="mini-list-row" onClick={() => openTaskModal(t.id)}>
                <span className="project-dot" style={{ backgroundColor: t.priority === 'urgent' ? '#ef4444' : t.priority === 'high' ? '#f59e0b' : p.color }} />
                <span className="grow truncate">{t.name}</span>
                <span className={cx('mini-date', t.isOverdue && 'danger')}>{relativeDayLabel(t.dueDate)}</span>
              </button>
            ))}
          </div>
          <div className="mini-section-title mt-12">Jalons à venir</div>
          <div className="mini-list">
            {upcomingMilestones.length === 0 && <span className="muted" style={{ fontSize: 12.5 }}>Aucun jalon à venir.</span>}
            {upcomingMilestones.map((m) => (
              <div key={m.id} className="mini-list-row static">
                <Flag size={12} className={m.isLate ? 'danger' : 'warning'} />
                <span className="grow truncate">{m.name}</span>
                <span className={cx('mini-date', m.isLate && 'danger')}>{m.targetDate ? relativeDayLabel(m.targetDate) : '—'}</span>
              </div>
            ))}
          </div>
          {blockingRisks.length > 0 && (
            <>
              <div className="mini-section-title mt-12">Risques à surveiller</div>
              <div className="mini-list">
                {blockingRisks.map((r) => (
                  <div key={r.id} className="mini-list-row static">
                    <TriangleAlert size={12} style={{ color: riskScoreColor(r.probability * r.impact) }} />
                    <span className="grow truncate">{r.title}</span>
                    <Pill label={`${r.probability * r.impact}/25`} color={riskScoreColor(r.probability * r.impact)} />
                  </div>
                ))}
              </div>
            </>
          )}
          {p.archived === 1 && (
            <div className="info-box mt-12" style={{ fontSize: 12 }}>
              <Archive size={14} />
              <div>Ce projet est archivé. Restaurez-le depuis le menu « … » pour le réintégrer aux vues actives et au Cockpit.</div>
            </div>
          )}
          <button type="button" className="btn btn-ghost btn-sm mt-8" onClick={() => openProject(p.id, 'gantt')}>Voir le diagramme de Gantt</button>
        </div>
      </div>
    </div>
  );
}

// ===========================================================================
// Tâches du projet
// ===========================================================================
function TasksTab({ detail, onReload }: { detail: ProjectDetail; onReload: () => Promise<void> }) {
  const { refresh, toast, confirm, openTaskModal, navigate, settings } = useApp();
  const p = detail.project;
  const [name, setName] = useState('');
  const [phaseId, setPhaseId] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [phaseFilter, setPhaseFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  const phasesById = useMemo(() => new Map(detail.phases.map((ph) => [ph.id, ph])), [detail.phases]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return detail.tasks.filter((t) => {
      if (t.archived) return false;
      if (statusFilter === 'open' && t.status === 'done') return false;
      else if (statusFilter !== 'all' && statusFilter !== 'open' && t.status !== statusFilter) return false;
      if (phaseFilter === 'none' && t.phaseId != null) return false;
      if (phaseFilter !== 'all' && phaseFilter !== 'none' && t.phaseId !== Number(phaseFilter)) return false;
      if (q && !`${t.name} ${t.description} ${t.assignee} ${(t.tags ?? []).join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [detail.tasks, statusFilter, phaseFilter, search]);

  // Tri hiérarchique : parents puis sous-tâches
  const ordered = useMemo(() => {
    const list = filtered;
    const ids = new Set(list.map((t) => t.id));
    const children = new Map<number | null, Task[]>();
    for (const t of list) {
      const key = t.parentId != null && ids.has(t.parentId) ? t.parentId : null;
      const arr = children.get(key) ?? [];
      arr.push(t);
      children.set(key, arr);
    }
    const out: { task: Task; depth: number }[] = [];
    const walk = (t: Task, depth: number) => {
      out.push({ task: t, depth });
      for (const c of children.get(t.id) ?? []) walk(c, depth + 1);
    };
    for (const r of children.get(null) ?? []) walk(r, 0);
    return out;
  }, [filtered]);

  const quickAdd = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const created = await api['tasks.quickAdd']({ name: name.trim(), projectId: p.id });
      if (phaseId) {
        await api['tasks.save']({ id: created.id, name: created.name, phaseId: Number(phaseId) });
      }
      setName('');
      await refresh();
      await onReload();
      toast('Tâche ajoutée au projet.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const updateStatus = async (t: Task, status: TaskStatus) => {
    try {
      await api['tasks.updateStatus'](t.id, status);
      await refresh();
      await onReload();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };
  const updatePriority = async (t: Task, priority: Task['priority']) => {
    try {
      await api['tasks.updatePriority'](t.id, priority);
      await refresh();
      await onReload();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };
  const removeTask = async (t: Task) => {
    const ok = await confirm({ title: 'Supprimer la tâche ?', message: `« ${t.name} »${t.childCount ? ` et ses ${t.childCount} sous-tâche(s)` : ''} seront placées dans la corbeille.`, confirmLabel: 'Mettre à la corbeille', danger: true });
    if (!ok) return;
    try {
      await api['tasks.delete'](t.id);
      await refresh();
      await onReload();
      toast('Tâche placée dans la corbeille.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  return (
    <div className="stack gap-14">
      <div className="card">
        <div className="quick-add">
          <div className="search-box grow"><Plus size={15} /><input className="input" placeholder="Ajouter rapidement une tâche à ce projet puis Entrée…" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && quickAdd()} /></div>
          <select className="select" style={{ width: 190 }} value={phaseId} onChange={(e) => setPhaseId(e.target.value)}>
            <option value="">Sans phase</option>
            {detail.phases.map((ph) => <option key={ph.id} value={ph.id}>{ph.name}</option>)}
          </select>
          <button type="button" className="btn btn-primary" onClick={quickAdd} disabled={busy || !name.trim()}><Plus size={15} /> Ajouter</button>
          <button type="button" className="btn btn-secondary" onClick={() => openTaskModal(null, { projectId: p.id })}>Fiche complète…</button>
        </div>
      </div>
      <div className="card">
        <div className="toolbar wrap mb-12">
          <div className="search-box" style={{ flex: '1 1 200px', maxWidth: 300 }}><Search size={14} /><input className="input input-sm" placeholder="Rechercher une tâche…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
          <select className="select input-sm" style={{ width: 160 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">Tous les statuts</option><option value="open">Non terminées</option>
            {TASK_STATUSES.map((st) => <option key={st.value} value={st.value}>{st.label}</option>)}
          </select>
          <select className="select input-sm" style={{ width: 180 }} value={phaseFilter} onChange={(e) => setPhaseFilter(e.target.value)}>
            <option value="all">Toutes les phases</option><option value="none">Sans phase</option>
            {detail.phases.map((ph) => <option key={ph.id} value={ph.id}>{ph.name}</option>)}
          </select>
          <span className="muted" style={{ fontSize: 12, marginLeft: 'auto' }}>{ordered.length} tâche(s)</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('tasks', { projectId: p.id })}>Ouvrir dans Tâches</button>
        </div>
        {ordered.length === 0 ? (
          <EmptyState icon={SquareCheckBig} title={detail.tasks.length === 0 ? 'Aucune tâche dans ce projet' : 'Aucune tâche ne correspond aux filtres'} text={detail.tasks.length === 0 ? 'Ajoutez une tâche avec l’ajout rapide ci-dessus ou créez-la avec tous ses détails (checklist, dépendances, récurrence…).' : 'Modifiez ou réinitialisez les filtres.'} />
        ) : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead><tr><th>Tâche</th><th>Phase</th><th>Statut</th><th>Priorité</th><th>Échéance</th><th>Avancement</th><th /></tr></thead>
              <tbody>
                {ordered.map(({ task: t, depth }) => (
                  <tr key={t.id} className={cx(t.status === 'done' && 'row-muted')}>
                    <td>
                      <div className="row gap-6" style={{ paddingLeft: depth * 18 }}>
                        {depth > 0 && <span className="muted">↳</span>}
                        <button type="button" className="row-link" onClick={() => openTaskModal(t.id)} style={{ textAlign: 'left' }}>
                          <span className="cell-main">{t.name}</span>
                        </button>
                        {t.isBlockedByDeps && t.status !== 'done' && <span title="Dépendances non terminées"><TriangleAlert size={12} className="warning" /></span>}
                      </div>
                      <div className="muted" style={{ fontSize: 11.5, paddingLeft: depth * 18 + (depth > 0 ? 16 : 0) }}>
                        {t.category}{t.assignee ? ` · ${t.assignee}` : ''}{t.estimatedMin > 0 ? ` · ${formatMinutes(t.estimatedMin)} estimé` : ''}{t.actualMin > 0 ? ` · ${formatMinutes(t.actualMin)} passé` : ''}
                      </div>
                    </td>
                    <td>{t.phaseId != null ? phasesById.get(t.phaseId)?.name ?? '—' : <span className="muted">Sans phase</span>}</td>
                    <td>
                      <select className="select input-sm cell-select" value={t.status} onChange={(e) => updateStatus(t, e.target.value as TaskStatus)}>
                        {TASK_STATUSES.map((st) => <option key={st.value} value={st.value}>{st.label}</option>)}
                      </select>
                    </td>
                    <td>
                      <select className="select input-sm cell-select" value={t.priority} onChange={(e) => updatePriority(t, e.target.value as Task['priority'])}>
                        {PRIORITIES.map((pr) => <option key={pr.value} value={pr.value}>{pr.label}</option>)}
                      </select>
                    </td>
                    <td className={cx('nowrap', t.isOverdue && t.status !== 'done' && 'danger')}>{t.dueDate ? relativeDayLabel(t.dueDate) : '—'}</td>
                    <td style={{ minWidth: 100 }}><ProgressBar value={t.progress} height={5} showLabel /></td>
                    <td>
                      <ActionMenu
                        items={[
                          { label: 'Ouvrir la fiche', icon: SquareCheckBig, onClick: () => openTaskModal(t.id) },
                          { label: 'Ajouter une sous-tâche', icon: Plus, onClick: () => openTaskModal(null, { projectId: p.id, parentId: t.id, phaseId: t.phaseId }) },
                          { label: 'Supprimer (corbeille)', icon: Trash2, danger: true, onClick: () => removeTask(t), divider: true },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ===========================================================================
// Phases & jalons
// ===========================================================================
interface PhaseForm { id?: number; name: string; description: string; weight: number; startDate: string; endDate: string; color: string; position: number; }
interface MsForm { id?: number; name: string; description: string; targetDate: string; importance: number; reached: boolean; }

function PhasesTab({ detail, onReload }: { detail: ProjectDetail; onReload: () => Promise<void> }) {
  const { refresh, toast, confirm, settings } = useApp();
  const p = detail.project;
  const [phaseModal, setPhaseModal] = useState<PhaseForm | null>(null);
  const [msModal, setMsModal] = useState<MsForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [progressMap, setProgressMap] = useState<Record<number, { progress: number; taskCount: number; doneCount: number }>>({});
  const phases = [...detail.phases].sort((a, b) => a.position - b.position);
  const milestones = [...detail.milestones].sort((a, b) => (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999'));

  useEffect(() => {
    api['phases.listAll']()
      .then((all) => {
        const map: Record<number, { progress: number; taskCount: number; doneCount: number }> = {};
        for (const ph of all) if (ph.projectId === p.id) map[ph.id] = { progress: ph.progress ?? 0, taskCount: ph.taskCount ?? 0, doneCount: ph.doneCount ?? 0 };
        setProgressMap(map);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail.phases, p.id]);

  const savePhase = async () => {
    if (!phaseModal || !phaseModal.name.trim()) return;
    if (phaseModal.startDate && phaseModal.endDate && phaseModal.endDate < phaseModal.startDate) {
      toast('La date de fin ne peut pas précéder la date de début.', 'warning');
      return;
    }
    setSaving(true);
    try {
      await api['phases.save']({
        id: phaseModal.id,
        projectId: p.id,
        name: phaseModal.name.trim(),
        description: phaseModal.description,
        weight: Number(phaseModal.weight) || 1,
        startDate: phaseModal.startDate || null,
        endDate: phaseModal.endDate || null,
        color: phaseModal.color,
        position: phaseModal.position,
      });
      await refresh();
      await onReload();
      setPhaseModal(null);
      toast(phaseModal.id ? 'Phase mise à jour.' : 'Phase créée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const movePhase = async (index: number, dir: -1 | 1) => {
    const a = phases[index];
    const b = phases[index + dir];
    if (!a || !b) return;
    try {
      const pa = a.position;
      const pb = b.position;
      await api['phases.save']({ id: a.id, projectId: p.id, name: a.name, description: a.description, weight: a.weight, startDate: a.startDate, endDate: a.endDate, color: a.color, position: pb });
      await api['phases.save']({ id: b.id, projectId: p.id, name: b.name, description: b.description, weight: b.weight, startDate: b.startDate, endDate: b.endDate, color: b.color, position: pa });
      await refresh();
      await onReload();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const deletePhase = async (ph: Phase) => {
    const ok = await confirm({ title: 'Supprimer cette phase ?', message: `« ${ph.name} » sera supprimée. Les tâches rattachées ne sont pas supprimées : elles passent « Sans phase ».`, confirmLabel: 'Supprimer la phase', danger: true });
    if (!ok) return;
    try {
      await api['phases.delete'](ph.id);
      await refresh();
      await onReload();
      toast('Phase supprimée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const saveMs = async () => {
    if (!msModal || !msModal.name.trim()) return;
    setSaving(true);
    try {
      await api['milestones.save']({
        id: msModal.id,
        projectId: p.id,
        name: msModal.name.trim(),
        description: msModal.description,
        targetDate: msModal.targetDate || null,
        importance: msModal.importance,
        status: msModal.reached ? 'reached' : 'pending',
      });
      await refresh();
      await onReload();
      setMsModal(null);
      toast(msModal.id ? 'Jalon mis à jour.' : 'Jalon créé.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleMs = async (m: Milestone) => {
    try {
      await api['milestones.setReached'](m.id, m.status !== 'reached');
      await refresh();
      await onReload();
      toast(m.status === 'reached' ? 'Jalon rouvert.' : 'Jalon atteint !', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const deleteMs = async (m: Milestone) => {
    const ok = await confirm({ title: 'Supprimer ce jalon ?', message: `Le jalon « ${m.name} » sera supprimé définitivement.`, confirmLabel: 'Supprimer', danger: true });
    if (!ok) return;
    try {
      await api['milestones.delete'](m.id);
      await refresh();
      await onReload();
      toast('Jalon supprimé.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  return (
    <div className="grid-12">
      <div className="card span-7">
        <div className="row-between mb-12">
          <div>
            <div className="card-title"><Layers size={16} /> Phases du projet</div>
            <div className="card-subtitle">Ordonnez les grandes étapes. En mode « Par phases », la progression du projet est la moyenne pondérée des phases.</div>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setPhaseModal({ name: '', description: '', weight: 1, startDate: '', endDate: '', color: PHASE_COLORS[phases.length % PHASE_COLORS.length], position: phases.length })}><Plus size={14} /> Nouvelle phase</button>
        </div>
        {phases.length === 0 ? (
          <EmptyState compact icon={Layers} title="Aucune phase" text="Exemple : Préparation, Recherche, Conception, Développement, Tests, Finalisation, Livraison." action={<button type="button" className="btn btn-primary btn-sm" onClick={() => setPhaseModal({ name: '', description: '', weight: 1, startDate: '', endDate: '', color: PHASE_COLORS[0], position: 0 })}><Plus size={14} /> Créer une phase</button>} />
        ) : (
          <div className="stack gap-8">
            {phases.map((ph, idx) => {
              const info = progressMap[ph.id] ?? { progress: ph.progress ?? 0, taskCount: ph.taskCount ?? 0, doneCount: ph.doneCount ?? 0 };
              return (
                <div key={ph.id} className="phase-row-card">
                  <div className="row-between wrap gap-8">
                    <div className="row gap-8" style={{ minWidth: 0 }}>
                      <span className="phase-color" style={{ backgroundColor: ph.color }} />
                      <div>
                        <b>{ph.name}</b>
                        <div className="muted" style={{ fontSize: 11.5 }}>
                          Poids {ph.weight} · {info.doneCount}/{info.taskCount} tâche(s) · {ph.startDate ? formatDate(ph.startDate, settings.dateFormat) : '—'} → {ph.endDate ? formatDate(ph.endDate, settings.dateFormat) : '—'}
                        </div>
                      </div>
                    </div>
                    <div className="row gap-4">
                      <button type="button" className="icon-btn subtle" disabled={idx === 0} onClick={() => movePhase(idx, -1)} title="Monter la phase"><ChevronUp size={15} /></button>
                      <button type="button" className="icon-btn subtle" disabled={idx === phases.length - 1} onClick={() => movePhase(idx, 1)} title="Descendre la phase"><ChevronDown size={15} /></button>
                      <ActionMenu
                        items={[
                          { label: 'Modifier', icon: Pencil, onClick: () => setPhaseModal({ id: ph.id, name: ph.name, description: ph.description, weight: ph.weight, startDate: ph.startDate ?? '', endDate: ph.endDate ?? '', color: ph.color, position: ph.position }) },
                          { label: 'Supprimer', icon: Trash2, danger: true, onClick: () => deletePhase(ph) },
                        ]}
                      />
                    </div>
                  </div>
                  {ph.description && <p className="muted" style={{ fontSize: 12.5 }}>{ph.description}</p>}
                  <div className="row gap-8">
                    <ProgressBar value={info.progress} color={ph.color} height={5} className="grow" />
                    <span style={{ fontSize: 12, fontWeight: 600, minWidth: 42, textAlign: 'right' }}>{Math.round(info.progress)} %</span>
                  </div>
                  <div className="muted" style={{ fontSize: 11.5 }}>
                    {detail.tasks.filter((t) => t.phaseId === ph.id && !t.archived).length} tâche(s) rattachée(s) dans ce projet.
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="card span-5">
        <div className="row-between mb-12">
          <div>
            <div className="card-title"><Flag size={16} /> Jalons</div>
            <div className="card-subtitle">Étapes clés : validations, livraisons, lancements.</div>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setMsModal({ name: '', description: '', targetDate: addDays(todayStr(), 14), importance: 3, reached: false })}><Plus size={14} /> Nouveau jalon</button>
        </div>
        {milestones.length === 0 ? (
          <EmptyState compact icon={Flag} title="Aucun jalon" text="Créez des jalons pour suivre les étapes décisives de ce projet." />
        ) : (
          <div className="stack gap-8">
            {milestones.map((m) => {
              const late = m.isLate && m.status !== 'reached';
              return (
                <div key={m.id} className={cx('milestone-row-card', m.status === 'reached' && 'is-reached', late && 'is-late')}>
                  <button type="button" className={cx('check-box', m.status === 'reached' && 'checked')} onClick={() => toggleMs(m)} title={m.status === 'reached' ? 'Rouvrir' : 'Marquer atteint'}>{m.status === 'reached' && <Check size={12} />}</button>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row wrap gap-6">
                      <b>{m.name}</b>
                      <Pill label={m.status === 'reached' ? 'Atteint' : late ? 'En retard' : 'À venir'} color={m.status === 'reached' ? '#34d399' : late ? '#ef4444' : '#60a5fa'} />
                    </div>
                    {m.description && <p className="muted clamp-2" style={{ fontSize: 12 }}>{m.description}</p>}
                    <div className="muted" style={{ fontSize: 11.5 }}>{m.targetDate ? `${formatDate(m.targetDate, settings.dateFormat)} · ${relativeDayLabel(m.targetDate)}` : 'Sans date cible'} · importance {m.importance}/5</div>
                  </div>
                  <ActionMenu
                    items={[
                      { label: 'Modifier', icon: Pencil, onClick: () => setMsModal({ id: m.id, name: m.name, description: m.description, targetDate: m.targetDate ?? '', importance: m.importance, reached: m.status === 'reached' }) },
                      { label: m.status === 'reached' ? 'Rouvrir' : 'Marquer atteint', icon: Check, onClick: () => toggleMs(m) },
                      { label: 'Supprimer', icon: Trash2, danger: true, onClick: () => deleteMs(m) },
                    ]}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {phaseModal && (
        <Modal
          title={phaseModal.id ? 'Modifier la phase' : 'Nouvelle phase'}
          icon={Layers}
          size="md"
          onClose={() => setPhaseModal(null)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setPhaseModal(null)}>Annuler</button><button type="button" className="btn btn-primary" onClick={savePhase} disabled={saving || !phaseModal.name.trim()}>{saving ? 'Enregistrement…' : phaseModal.id ? 'Enregistrer' : 'Créer la phase'}</button></>}
        >
          <div className="form-grid">
            <Field label="Nom de la phase" required className="full"><input className="input" value={phaseModal.name} onChange={(e) => setPhaseModal({ ...phaseModal, name: e.target.value })} placeholder="Ex. Conception, Développement, Tests…" autoFocus /></Field>
            <Field label="Description" className="full"><textarea className="textarea" rows={2} value={phaseModal.description} onChange={(e) => setPhaseModal({ ...phaseModal, description: e.target.value })} /></Field>
            <Field label="Poids" hint="Utilisé pour la progression « Par phases »."><input className="input" type="number" min={0.1} step={0.1} value={phaseModal.weight} onChange={(e) => setPhaseModal({ ...phaseModal, weight: Number(e.target.value) || 1 })} /></Field>
            <Field label="Couleur"><ColorSwatches value={phaseModal.color} onChange={(color) => setPhaseModal({ ...phaseModal, color })} colors={PHASE_COLORS} /></Field>
            <Field label="Date de début"><input className="input" type="date" value={phaseModal.startDate} onChange={(e) => setPhaseModal({ ...phaseModal, startDate: e.target.value })} /></Field>
            <Field label="Date de fin"><input className="input" type="date" value={phaseModal.endDate} onChange={(e) => setPhaseModal({ ...phaseModal, endDate: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
      {msModal && (
        <Modal
          title={msModal.id ? 'Modifier le jalon' : 'Nouveau jalon'}
          icon={Flag}
          size="md"
          onClose={() => setMsModal(null)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setMsModal(null)}>Annuler</button><button type="button" className="btn btn-primary" onClick={saveMs} disabled={saving || !msModal.name.trim()}>{saving ? 'Enregistrement…' : msModal.id ? 'Enregistrer' : 'Créer le jalon'}</button></>}
        >
          <div className="form-grid">
            <Field label="Nom du jalon" required className="full"><input className="input" value={msModal.name} onChange={(e) => setMsModal({ ...msModal, name: e.target.value })} placeholder="Ex. Validation client, Mise en production…" autoFocus /></Field>
            <Field label="Description" className="full"><textarea className="textarea" rows={2} value={msModal.description} onChange={(e) => setMsModal({ ...msModal, description: e.target.value })} /></Field>
            <Field label="Date cible"><input className="input" type="date" value={msModal.targetDate} onChange={(e) => setMsModal({ ...msModal, targetDate: e.target.value })} /></Field>
            <Field label={`Importance : ${msModal.importance}/5`}><div className="range-row"><input type="range" min={1} max={5} step={1} value={msModal.importance} onChange={(e) => setMsModal({ ...msModal, importance: Number(e.target.value) })} /><span className="range-value">{msModal.importance}/5</span></div></Field>
            <Field label="Statut" className="full"><label className="checkbox-row"><input type="checkbox" checked={msModal.reached} onChange={(e) => setMsModal({ ...msModal, reached: e.target.checked })} /> Jalon atteint</label></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ===========================================================================
// Budget / Temps / Documents / Notes / Historique (lecture + raccourcis)
// ===========================================================================
function BudgetTab({ detail }: { detail: ProjectDetail }) {
  const { settings, navigate } = useApp();
  const b = detail.stats.budget;
  return (
    <div className="stack gap-16">
      <div className="card">
        <div className="row-between wrap gap-12 mb-12">
          <div><div className="card-title"><Wallet size={16} /> Budget du projet</div><div className="card-subtitle">Synthèse financière calculée à partir des transactions réelles du projet.</div></div>
          <div className="row gap-8">
            <button type="button" className="btn btn-secondary" onClick={() => navigate('budget', { projectId: detail.project.id })}>Ouvrir dans Budget & finances</button>
          </div>
        </div>
        <div className="grid-kpi">
          <KpiCard compact label="Budget initial" value={formatMoney(b.initial, settings.currency)} tone="slate" />
          <KpiCard compact label="Budget prévisionnel" value={formatMoney(b.planned, settings.currency)} tone="blue" />
          <KpiCard compact label="Dépenses" value={formatMoney(b.expenses, settings.currency)} tone={b.overBudget ? 'red' : 'amber'} sub={b.planned > 0 ? `${Math.round(b.percent)} % du budget` : 'Sans plafond'} />
          <KpiCard compact label="Revenus" value={formatMoney(b.incomes, settings.currency)} tone="green" />
          <KpiCard compact label="Disponible" value={formatMoney(b.available, settings.currency)} tone={b.available < 0 ? 'red' : 'accent'} />
        </div>
        <div className="mt-16">
          <ProgressBar value={Math.min(100, b.percent)} height={10} color={b.overBudget ? '#ef4444' : b.warning ? '#fbbf24' : 'var(--accent)'} showLabel label={b.planned > 0 ? `${Math.round(b.percent)} % consommé` : 'Budget prévisionnel non défini'} />
        </div>
        {b.overBudget && <div className="danger-box mt-12"><TriangleAlert size={15} /><div>Budget dépassé de {formatMoney(b.expenses - b.planned, settings.currency)}. Pensez à ajuster le budget prévisionnel ou à réduire les dépenses.</div></div>}
        {!b.overBudget && b.warning && <div className="warning-box info-box mt-12"><TriangleAlert size={15} /><div>Le budget est consommé à {Math.round(b.percent)} %. Il reste {formatMoney(b.available, settings.currency)}.</div></div>}
      </div>
      <div className="card">
        <div className="row-between mb-12">
          <div className="card-title">Dernières transactions</div>
          <span className="muted" style={{ fontSize: 12 }}>{detail.transactions.length} transaction(s) — gérez-les dans le module Budget</span>
        </div>
        {detail.transactions.length === 0 ? (
          <EmptyState compact icon={Wallet} title="Aucune transaction" text="Ajoutez dépenses, revenus et justificatifs depuis le module Budget et finances, filtré sur ce projet." action={<button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('budget', { projectId: detail.project.id })}><Plus size={14} /> Ajouter une transaction</button>} />
        ) : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead><tr><th>Date</th><th>Type</th><th>Catégorie</th><th>Libellé</th><th>Justificatif</th><th>Montant</th></tr></thead>
              <tbody>
                {detail.transactions.slice(0, 15).map((t: Transaction) => (
                  <tr key={t.id}>
                    <td className="nowrap">{formatDate(t.date, settings.dateFormat)}</td>
                    <td><Pill label={t.type === 'expense' ? 'Dépense' : 'Revenu'} color={t.type === 'expense' ? '#fb923c' : '#34d399'} /></td>
                    <td>{t.category}</td>
                    <td>{t.label}</td>
                    <td>{t.attachmentName ? <span className="row gap-4"><FileText size={12} className="muted" /> {t.attachmentName}</span> : <span className="muted">—</span>}</td>
                    <td className={cx('num nowrap', t.type === 'expense' ? 'danger' : 'success')}><b>{t.type === 'expense' ? '−' : '+'} {formatMoney(t.amount, settings.currency)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function TimeTab({ detail }: { detail: ProjectDetail }) {
  const { settings, navigate } = useApp();
  const p = detail.project;
  const entries = [...detail.timeEntries].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.id - a.id);
  const totalMin = entries.reduce((s, e) => s + (Number(e.elapsedSec ?? e.durationSec) || 0) / 60, 0);
  const byTask = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries) {
      const key = e.taskName ?? e.description ?? 'Sans tâche';
      map.set(key, (map.get(key) ?? 0) + (Number(e.elapsedSec ?? e.durationSec) || 0) / 60);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [entries]);
  return (
    <div className="stack gap-16">
      <div className="card">
        <div className="row-between wrap gap-12 mb-12">
          <div><div className="card-title"><Timer size={16} /> Temps consacré au projet</div><div className="card-subtitle">Chronomètre et saisies manuelles associés à ce projet et à ses tâches.</div></div>
          <button type="button" className="btn btn-secondary" onClick={() => navigate('time')}>Ouvrir le suivi du temps</button>
        </div>
        <div className="grid-kpi">
          <KpiCard compact label="Temps réel total" value={formatMinutes(p.timeActualMin)} tone="violet" />
          <KpiCard compact label="Temps estimé" value={p.timeEstimatedMin > 0 ? formatMinutes(p.timeEstimatedMin) : 'Non estimé'} tone="blue" sub={p.timeEstimatedMin > 0 ? `${p.timeActualMin > p.timeEstimatedMin ? '+' : ''}${formatMinutes(p.timeActualMin - p.timeEstimatedMin)} d’écart` : undefined} />
          <KpiCard compact label="Sessions" value={entries.length} tone="slate" />
          <KpiCard compact label="Temps moyen / session" value={entries.length ? formatMinutes(totalMin / entries.length) : '—'} tone="accent" />
        </div>
        {p.timeEstimatedMin > 0 && (
          <div className="mt-16">
            <div className="row-between mb-6" style={{ fontSize: 12 }}><span className="muted">Consommation du temps estimé</span><b>{Math.round((p.timeActualMin / p.timeEstimatedMin) * 100)} %</b></div>
            <ProgressBar value={Math.min(100, (p.timeActualMin / p.timeEstimatedMin) * 100)} height={8} color={p.timeActualMin > p.timeEstimatedMin ? '#ef4444' : p.timeActualMin / p.timeEstimatedMin > 0.85 ? '#fbbf24' : 'var(--accent)'} />
          </div>
        )}
        {byTask.length > 0 && (
          <>
            <div className="mini-section-title mt-16">Répartition par tâche / description</div>
            <div className="mini-list">
              {byTask.map(([name, min]) => (
                <div key={name} className="mini-list-row static">
                  <span className="grow truncate">{name}</span>
                  <ProgressBar value={totalMin > 0 ? (min / byTask[0][1]) * 100 : 0} height={5} className="mini-progress" />
                  <b className="mini-value">{formatMinutes(min)}</b>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="card">
        <div className="card-title mb-12">Historique des sessions</div>
        {entries.length === 0 ? (
          <EmptyState compact icon={Timer} title="Aucune session de temps" text="Saisissez un temps manuellement ou démarrez un chronomètre dans le module Suivi du temps." action={<button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('time')}>Saisir du temps</button>} />
        ) : (
          <div className="table-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
            <table className="table table-compact">
              <thead><tr><th>Date</th><th>Tâche</th><th>Description</th><th>Durée</th></tr></thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td className="nowrap">{formatDate(e.date, settings.dateFormat)}</td>
                    <td>{e.taskName ?? <span className="muted">—</span>}</td>
                    <td>{e.description || <span className="muted">—</span>}</td>
                    <td className="num nowrap"><b>{formatMinutes((Number(e.elapsedSec ?? e.durationSec) || 0) / 60)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function DocumentsTab({ detail }: { detail: ProjectDetail }) {
  const { navigate, toast, settings } = useApp();
  const openDoc = async (id: number) => { try { await api['documents.open'](id); } catch (e) { toast(errText(e), 'error'); } };
  return (
    <div className="card">
      <div className="row-between wrap gap-12 mb-12">
        <div><div className="card-title"><FolderOpen size={16} /> Documents du projet</div><div className="card-subtitle">{detail.documents.length} document(s) associé(s). Importez, classez et reliez vos fichiers depuis la bibliothèque documentaire.</div></div>
        <button type="button" className="btn btn-secondary" onClick={() => navigate('documents', { projectId: detail.project.id })}>Ouvrir la bibliothèque</button>
      </div>
      {detail.documents.length === 0 ? (
        <EmptyState compact icon={FolderOpen} title="Aucun document associé" text="Importez des PDF, images ou documents, ou ajoutez des liens externes depuis la bibliothèque documentaire." action={<button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('documents', { projectId: detail.project.id })}><Plus size={14} /> Importer des documents</button>} />
      ) : (
        <div className="grid-auto-sm">
          {detail.documents.map((d) => (
            <div key={d.id} className="doc-mini-card">
              <div className="row gap-8">
                <FileText size={16} className="accent" />
                <b className="truncate grow">{d.name}</b>
              </div>
              <div className="muted" style={{ fontSize: 11.5 }}>{d.folder || 'Sans dossier'} · {formatDate(d.createdAt.slice(0, 10), settings.dateFormat)}{d.taskName ? ` · tâche : ${d.taskName}` : ''}</div>
              {d.notes && <p className="muted clamp-2" style={{ fontSize: 12 }}>{d.notes}</p>}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openDoc(d.id)}>{d.type === 'link' ? 'Ouvrir le lien' : 'Ouvrir le document'}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function NotesTab({ detail, onReload }: { detail: ProjectDetail; onReload: () => Promise<void> }) {
  const { navigate, toast, refresh, settings } = useApp();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('note');
  const [busy, setBusy] = useState(false);
  const addNote = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await api['notes.save']({ projectId: detail.project.id, title: title.trim(), content: '', kind });
      setTitle('');
      await refresh();
      await onReload();
      toast('Note ajoutée au projet.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack gap-14">
      <div className="card">
        <div className="row-between wrap gap-12 mb-12">
          <div><div className="card-title"><StickyNote size={16} /> Notes du projet</div><div className="card-subtitle">{detail.notes.length} note(s) — écrivez le contenu complet depuis « Notes et idées ».</div></div>
          <button type="button" className="btn btn-secondary" onClick={() => navigate('notes', { projectId: detail.project.id })}>Ouvrir dans Notes et idées</button>
        </div>
        <div className="quick-add">
          <div className="search-box grow"><Plus size={15} /><input className="input" placeholder="Titre d’une note rapide pour ce projet…" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addNote()} /></div>
          <select className="select" style={{ width: 175 }} value={kind} onChange={(e) => setKind(e.target.value)}>{NOTE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select>
          <button type="button" className="btn btn-primary" onClick={addNote} disabled={busy || !title.trim()}><Plus size={15} /> Ajouter la note</button>
        </div>
      </div>
      {detail.notes.length === 0 ? (
        <div className="card"><EmptyState compact icon={StickyNote} title="Aucune note" text="Ajoutez une note rapide ci-dessus ou rédigez un compte rendu complet dans « Notes et idées »." /></div>
      ) : (
        <div className="notes-grid">
          {detail.notes.map((n: Note) => {
            const k = noteKindLabel(n.kind);
            return (
              <div key={n.id} className="card note-card" style={{ ['--note-color' as any]: k.color }}>
                <div className="row-between"><Pill label={k.label} color={k.color} /><span className="muted" style={{ fontSize: 11 }}>{formatDate(n.updatedAt.slice(0, 10), settings.dateFormat)}</span></div>
                <b>{n.title}</b>
                {n.content && <p className="muted clamp-3" style={{ fontSize: 12.5 }}>{n.content}</p>}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('notes', { projectId: detail.project.id, filter: `note:${n.id}` })}>Ouvrir la note</button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ===========================================================================
// Risques, Historique, Versions, Paramètres
// ===========================================================================
interface RiskForm { id?: number; title: string; description: string; type: string; probability: number; impact: number; status: string; cause: string; solution: string; dueDate: string; }

function RisksTab({ detail, onReload }: { detail: ProjectDetail; onReload: () => Promise<void> }) {
  const { refresh, toast, confirm, settings, navigate, openTaskModal } = useApp();
  const p = detail.project;
  const [modal, setModal] = useState<RiskForm | null>(null);
  const [saving, setSaving] = useState(false);
  const risks = [...detail.risks].sort((a, b) => (a.status === 'resolved' ? 1 : 0) - (b.status === 'resolved' ? 1 : 0) || b.probability * b.impact - a.probability * a.impact);
  const openRisks = risks.filter((r) => r.status !== 'resolved');

  const save = async () => {
    if (!modal || !modal.title.trim()) return;
    setSaving(true);
    try {
      await api['risks.save']({
        id: modal.id, projectId: p.id, title: modal.title.trim(), description: modal.description, type: modal.type,
        probability: modal.probability, impact: modal.impact, status: modal.status, cause: modal.cause, solution: modal.solution, dueDate: modal.dueDate || null,
      });
      await refresh();
      await onReload();
      setModal(null);
      toast(modal.id ? 'Risque mis à jour.' : 'Risque enregistré.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };
  const setStatus = async (r: Risk, status: string) => {
    try {
      await api['risks.save']({ id: r.id, projectId: r.projectId, taskId: r.taskId, title: r.title, description: r.description, type: r.type, probability: r.probability, impact: r.impact, status, cause: r.cause, solution: r.solution, dueDate: r.dueDate });
      await refresh();
      await onReload();
      toast(status === 'resolved' ? 'Problème résolu.' : 'Statut mis à jour.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };
  const remove = async (r: Risk) => {
    const ok = await confirm({ title: 'Supprimer ce risque ?', message: `« ${r.title} » sera supprimé définitivement.`, confirmLabel: 'Supprimer', danger: true });
    if (!ok) return;
    try {
      await api['risks.delete'](r.id);
      await refresh();
      await onReload();
      toast('Risque supprimé.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  return (
    <div className="stack gap-16">
      <div className="grid-12">
        <div className="card span-8">
          <div className="row-between wrap gap-12 mb-12">
            <div><div className="card-title"><ShieldAlert size={16} /> Registre des risques et points bloquants</div><div className="card-subtitle">{openRisks.length} risque(s) ouvert(s) ou sous surveillance sur {risks.length} enregistré(s). Matrice complète disponible dans « Objectifs et jalons ».</div></div>
            <div className="row gap-8">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('goals')}>Ouvrir la matrice</button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setModal({ title: '', description: '', type: 'risk', probability: 3, impact: 3, status: 'open', cause: '', solution: '', dueDate: '' })}><Plus size={14} /> Nouveau risque</button>
            </div>
          </div>
          {risks.length === 0 ? (
            <EmptyState compact icon={ShieldAlert} title="Aucun risque enregistré" text="Identifiez les risques, problèmes et points bloquants de ce projet pour les traiter à temps." action={<button type="button" className="btn btn-primary btn-sm" onClick={() => setModal({ title: '', description: '', type: 'risk', probability: 3, impact: 3, status: 'open', cause: '', solution: '', dueDate: '' })}><Plus size={14} /> Enregistrer un risque</button>} />
          ) : (
            <div className="table-wrap">
              <table className="table table-compact">
                <thead><tr><th>Risque / problème</th><th>Type</th><th>P × I</th><th>Gravité</th><th>Statut</th><th>Échéance</th><th /></tr></thead>
                <tbody>
                  {risks.map((r) => {
                    const score = r.probability * r.impact;
                    return (
                      <tr key={r.id} className={cx(r.status === 'resolved' && 'row-muted')}>
                        <td>
                          <div className="cell-main">{r.title}</div>
                          {r.description && <div className="muted clamp-2" style={{ fontSize: 12 }}>{r.description}</div>}
                          {r.solution && <div className="muted" style={{ fontSize: 11.5 }}>Solution : {r.solution}</div>}
                        </td>
                        <td>{RISK_TYPES.find((t) => t.value === r.type)?.label ?? r.type}</td>
                        <td className="num">{r.probability} × {r.impact} = <b>{score}</b></td>
                        <td><Pill label={riskLevel(score)} color={riskScoreColor(score)} /></td>
                        <td><Pill label={RISK_STATUSES.find((st) => st.value === r.status)?.label ?? r.status} color={r.status === 'resolved' ? '#34d399' : r.status === 'monitoring' ? '#fbbf24' : '#fb7185'} /></td>
                        <td className={cx('nowrap', r.status !== 'resolved' && r.dueDate && r.dueDate < todayStr() && 'danger')}>{r.dueDate ? formatDate(r.dueDate, settings.dateFormat) : '—'}</td>
                        <td>
                          <ActionMenu
                            items={[
                              { label: 'Modifier', icon: Pencil, onClick: () => setModal({ id: r.id, title: r.title, description: r.description, type: r.type, probability: r.probability, impact: r.impact, status: r.status, cause: r.cause, solution: r.solution, dueDate: r.dueDate ?? '' }) },
                              ...(r.status !== 'resolved' ? [{ label: 'Marquer résolu', icon: Check, onClick: () => setStatus(r, 'resolved') }] : [{ label: 'Rouvrir', icon: RotateCcw, onClick: () => setStatus(r, 'open') }]),
                              ...(r.status === 'open' ? [{ label: 'Mettre sous surveillance', icon: ShieldAlert, onClick: () => setStatus(r, 'monitoring') }] : []),
                              { label: 'Supprimer', icon: Trash2, danger: true, onClick: () => remove(r), divider: true },
                            ]}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="card span-4">
          <div className="card-title mb-8">Tâches bloquées & dépendances</div>
          <div className="mini-list">
            {detail.tasks.filter((t) => t.status !== 'done' && (t.status === 'blocked' || t.isBlockedByDeps)).length === 0 && <span className="muted" style={{ fontSize: 12.5 }}>Aucune tâche bloquée ni en attente de prérequis.</span>}
            {detail.tasks.filter((t) => t.status !== 'done' && (t.status === 'blocked' || t.isBlockedByDeps)).map((t) => (
              <button key={t.id} type="button" className="mini-list-row" onClick={() => openTaskModal(t.id)}>
                <TriangleAlert size={13} className={t.status === 'blocked' ? 'danger' : 'warning'} />
                <span className="grow truncate">{t.name}</span>
                <span className="muted" style={{ fontSize: 11 }}>{t.status === 'blocked' ? 'Bloquée' : 'Prérequis'}</span>
              </button>
            ))}
          </div>
          <p className="widget-note">Une tâche « Bloquée » déclenche les automatisations de signalement si elles sont actives. Les dépendances non terminées sont recalculées à chaque modification.</p>
        </div>
      </div>

      {modal && (
        <Modal
          title={modal.id ? 'Modifier le risque' : 'Nouveau risque ou problème'}
          icon={ShieldAlert}
          size="lg"
          onClose={() => setModal(null)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>Annuler</button><button type="button" className="btn btn-primary" onClick={save} disabled={saving || !modal.title.trim()}>{saving ? 'Enregistrement…' : modal.id ? 'Enregistrer' : 'Enregistrer le risque'}</button></>}
        >
          <div className="form-grid">
            <Field label="Type">
              <select className="select" value={modal.type} onChange={(e) => setModal({ ...modal, type: e.target.value })}>{RISK_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
            </Field>
            <Field label="Statut">
              <select className="select" value={modal.status} onChange={(e) => setModal({ ...modal, status: e.target.value })}>{RISK_STATUSES.map((st) => <option key={st.value} value={st.value}>{st.label}</option>)}</select>
            </Field>
            <Field label="Intitulé" required className="full"><input className="input" value={modal.title} onChange={(e) => setModal({ ...modal, title: e.target.value })} placeholder="Ex. Retard du prestataire, Serveur indisponible…" autoFocus /></Field>
            <Field label="Description" className="full"><textarea className="textarea" rows={2} value={modal.description} onChange={(e) => setModal({ ...modal, description: e.target.value })} /></Field>
            <Field label={`Probabilité : ${modal.probability}/5`}><div className="range-row"><input type="range" min={1} max={5} step={1} value={modal.probability} onChange={(e) => setModal({ ...modal, probability: Number(e.target.value) })} /><span className="range-value">{modal.probability}/5</span></div></Field>
            <Field label={`Impact : ${modal.impact}/5`}><div className="range-row"><input type="range" min={1} max={5} step={1} value={modal.impact} onChange={(e) => setModal({ ...modal, impact: Number(e.target.value) })} /><span className="range-value">{modal.impact}/5</span></div></Field>
            <div className="full risk-score-preview" style={riskScoreTone(modal.probability * modal.impact)}>
              Criticité : <b>{modal.probability * modal.impact} / 25 — {riskLevel(modal.probability * modal.impact)}</b>
            </div>
            <Field label="Cause"><input className="input" value={modal.cause} onChange={(e) => setModal({ ...modal, cause: e.target.value })} /></Field>
            <Field label="Solution envisagée"><input className="input" value={modal.solution} onChange={(e) => setModal({ ...modal, solution: e.target.value })} /></Field>
            <Field label="Échéance de traitement"><input className="input" type="date" value={modal.dueDate} onChange={(e) => setModal({ ...modal, dueDate: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}
function HistoryTab({ detail }: { detail: ProjectDetail }) {
  const { settings } = useApp();
  return (
    <div className="card">
      <div className="card-title mb-4"><History size={16} /> Historique complet des modifications</div>
      <p className="muted mb-12" style={{ fontSize: 12.5 }}>{detail.activity.length} événement(s) enregistré(s) pour ce projet : créations, modifications, changements de statut, suppressions, restaurations, etc.</p>
      {detail.activity.length === 0 ? (
        <EmptyState compact icon={History} title="Aucun événement" text="Les modifications apportées au projet et à ses éléments apparaîtront ici." />
      ) : (
        <div className="activity-timeline">
          {detail.activity.map((a) => (
            <div key={a.id} className="activity-row">
              <span className="activity-dot" />
              <div className="grow">
                <div style={{ fontSize: 13 }}>{a.detail}</div>
                <div className="muted" style={{ fontSize: 11.5 }}>{formatDateTime(a.createdAt, settings.dateFormat)} · {a.entityType} · {a.action}</div>
              </div>
            </div>
          ))}
        </div>
      )}
      {detail.progressHistory.length > 0 && (
        <>
          <div className="divider" />
          <div className="card-title mb-8">Historique de progression</div>
          <div className="table-wrap" style={{ maxHeight: 240, overflowY: 'auto' }}>
            <table className="table table-compact">
              <thead><tr><th>Date</th><th>Avancement réel</th><th>Avancement prévu</th><th>Écart</th></tr></thead>
              <tbody>
                {detail.progressHistory.slice().reverse().map((h) => (
                  <tr key={h.id}>
                    <td>{formatDate(h.date, settings.dateFormat)}</td>
                    <td><b>{Math.round(h.progress)} %</b></td>
                    <td>{Math.round(h.plannedProgress)} %</td>
                    <td className={h.progress >= h.plannedProgress ? 'success' : 'warning'}>{h.progress >= h.plannedProgress ? '+' : ''}{Math.round(h.progress - h.plannedProgress)} pts</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function VersionsTab({ detail, onReload }: { detail: ProjectDetail; onReload: () => Promise<void> }) {
  const { refresh, toast, confirm, settings } = useApp();
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const versions = [...detail.versions].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));

  const create = async () => {
    if (!label.trim()) return;
    setBusy(true);
    try {
      await api['projects.createVersion'](detail.project.id, label.trim(), note.trim());
      setLabel('');
      setNote('');
      await refresh();
      await onReload();
      toast('Version enregistrée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const restore = async (versionId: number, lbl: string) => {
    const ok = await confirm({
      title: 'Restaurer cette version ?',
      message: `Le contenu actuel du projet (phases, tâches, jalons, transactions, notes, risques, documents liés) sera remplacé par l’instantané « ${lbl} ». Les autres projets ne sont pas affectés. Créez une version de sauvegarde avant de restaurer si nécessaire.`,
      confirmLabel: 'Restaurer cette version',
      danger: true,
    });
    if (!ok) return;
    try {
      await api['projects.restoreVersion'](versionId);
      await refresh();
      await onReload();
      toast('Version restaurée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const snapshotSummary = (v: { snapshot: string }) => {
    try {
      const snap = JSON.parse(v.snapshot);
      const count = (k: string) => (Array.isArray(snap?.[k]) ? snap[k].length : 0);
      const parts: string[] = [`${count('phases')} phase(s)`, `${count('tasks')} tâche(s)`, `${count('milestones')} jalon(s)`];
      return parts.join(' · ');
    } catch {
      return 'Instantané JSON';
    }
  };

  return (
    <div className="stack gap-16">
      <div className="card">
        <div className="card-title mb-4"><Save size={16} /> Enregistrer une version du projet</div>
        <p className="muted mb-12" style={{ fontSize: 13 }}>Un instantané complet du projet est conservé (phases, tâches, sous-tâches, dépendances, jalons, transactions, notes, risques, documents liés). Idéal avant une réorganisation importante.</p>
        <div className="row wrap gap-8">
          <input className="input" style={{ flex: '1 1 220px', maxWidth: 300 }} placeholder="Libellé (ex. Avant refonte du planning)" value={label} onChange={(e) => setLabel(e.target.value)} />
          <input className="input" style={{ flex: '2 1 280px' }} placeholder="Note explicative (optionnelle)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className="btn btn-primary" onClick={create} disabled={busy || !label.trim()}><Save size={15} /> {busy ? 'Enregistrement…' : 'Créer la version'}</button>
        </div>
      </div>
      <div className="card">
        <div className="row-between mb-12">
          <div className="card-title">Versions enregistrées</div>
          <span className="muted" style={{ fontSize: 12 }}>{versions.length} version(s)</span>
        </div>
        {versions.length === 0 ? (
          <EmptyState compact icon={Save} title="Aucune version enregistrée" text="Créez une première version pour figer l’état actuel du projet et pouvoir y revenir à tout moment." />
        ) : (
          <div className="stack gap-8">
            {versions.map((v) => (
              <div key={v.id} className="version-row">
                <div className="version-icon"><Save size={16} /></div>
                <div className="grow" style={{ minWidth: 0 }}>
                  <b>{v.label}</b>
                  {v.note && <p className="muted" style={{ fontSize: 12.5 }}>{v.note}</p>}
                  <div className="muted" style={{ fontSize: 11.5 }}>{formatDateTime(v.createdAt, settings.dateFormat)} · {snapshotSummary(v)}</div>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => restore(v.id, v.label)}><RotateCcw size={14} /> Restaurer</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ===========================================================================
// Paramètres du projet
// ===========================================================================
function ProjectSettingsTab({ detail }: { detail: ProjectDetail }) {
  const { refresh, toast, confirm, closeProject, settings } = useApp();
  const p = detail.project;
  const [form, setForm] = useState({
    name: p.name, description: p.description, icon: p.icon, color: p.color, category: p.category, type: p.type, status: p.status,
    priority: p.priority, startPlanned: p.startPlanned ?? '', startActual: p.startActual ?? '', endPlanned: p.endPlanned ?? '', endActual: p.endActual ?? '',
    budgetInitial: p.budgetInitial, budgetPlanned: p.budgetPlanned, objective: p.objective, expectedResult: p.expectedResult, difficulty: p.difficulty,
    timeEstimatedH: Math.round((p.timeEstimatedMin / 60) * 10) / 10, notes: p.notes, tags: p.tags ?? [], customFields: p.customFields ?? {},
    progressionMode: p.progressionMode, manualProgress: Math.round(p.manualProgress), progressWeight: p.progressWeight,
  });
  const [customRows, setCustomRows] = useState<{ key: string; value: string }[]>(Object.entries(p.customFields ?? {}).map(([key, value]) => ({ key, value })));
  const [saving, setSaving] = useState(false);
  const [newFieldKey, setNewFieldKey] = useState('');
  const [newFieldValue, setNewFieldValue] = useState('');

  useEffect(() => {
    setForm({
      name: p.name, description: p.description, icon: p.icon, color: p.color, category: p.category, type: p.type, status: p.status,
      priority: p.priority, startPlanned: p.startPlanned ?? '', startActual: p.startActual ?? '', endPlanned: p.endPlanned ?? '', endActual: p.endActual ?? '',
      budgetInitial: p.budgetInitial, budgetPlanned: p.budgetPlanned, objective: p.objective, expectedResult: p.expectedResult, difficulty: p.difficulty,
      timeEstimatedH: Math.round((p.timeEstimatedMin / 60) * 10) / 10, notes: p.notes, tags: p.tags ?? [], customFields: p.customFields ?? {},
      progressionMode: p.progressionMode, manualProgress: Math.round(p.manualProgress), progressWeight: p.progressWeight,
    });
    setCustomRows(Object.entries(p.customFields ?? {}).map(([key, value]) => ({ key, value })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id, p.updatedAt]);

  const save = async () => {
    if (!form.name.trim()) { toast('Le nom du projet est obligatoire.', 'warning'); return; }
    if (form.startPlanned && form.endPlanned && form.endPlanned < form.startPlanned) { toast('La date de fin prévue ne peut pas précéder le démarrage prévu.', 'warning'); return; }
    const fields: Record<string, string> = {};
    for (const r of customRows) if (r.key.trim()) fields[r.key.trim()] = r.value.trim();
    setSaving(true);
    try {
      const input: Partial<ProjectInput> & { archived?: number } = {
        name: form.name.trim(), description: form.description, icon: form.icon, color: form.color, category: form.category, type: form.type,
        status: form.status as ProjectStatus, priority: form.priority, startPlanned: form.startPlanned || null, startActual: form.startActual || null,
        endPlanned: form.endPlanned || null, endActual: form.endActual || null, budgetInitial: Number(form.budgetInitial) || 0, budgetPlanned: Number(form.budgetPlanned) || 0,
        objective: form.objective, expectedResult: form.expectedResult, difficulty: form.difficulty, timeEstimatedMin: Math.round((Number(form.timeEstimatedH) || 0) * 60),
        notes: form.notes, tags: form.tags, customFields: fields, progressionMode: form.progressionMode as ProgressMode, manualProgress: Number(form.manualProgress) || 0,
        progressWeight: Math.max(0.1, Number(form.progressWeight) || 1),
      };
      await api['projects.update'](p.id, input);
      await refresh();
      toast('Projet mis à jour.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const archiveToggle = async () => {
    const archived = Boolean(p.archived);
    if (!archived) {
      const ok = await confirm({ title: 'Archiver ce projet ?', message: 'Le projet sera retiré des vues actives mais restera consultable dans les Archives.', confirmLabel: 'Archiver' });
      if (!ok) return;
    }
    try {
      await api['projects.archive'](p.id, !archived);
      await refresh();
      if (!archived) { toast('Projet archivé.', 'success'); closeProject(); } else toast('Projet restauré dans les projets actifs.', 'success');
    } catch (e) { toast(errText(e), 'error'); }
  };

  const remove = async () => {
    const ok = await confirm({ title: 'Mettre le projet à la corbeille ?', message: `« ${p.name} » et tous ses contenus seront placés dans la corbeille. Vous pourrez les restaurer depuis les Archives.`, confirmLabel: 'Mettre à la corbeille', danger: true });
    if (!ok) return;
    try { await api['projects.delete'](p.id); await refresh(); toast('Projet placé dans la corbeille.', 'success'); closeProject(); } catch (e) { toast(errText(e), 'error'); }
  };

  return (
    <div className="stack gap-16">
      <div className="card">
        <div className="form-section-title"><Pencil size={16} /> Fiche du projet</div>
        <div className="form-grid">
          <Field label="Nom du projet" required className="full"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Description" className="full"><textarea className="textarea" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <Field label="Catégorie"><input className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></Field>
          <Field label="Type de projet"><input className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} /></Field>
          <Field label="Statut">
            <select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ProjectStatus })}>
              {PROJECT_STATUSES.map((st) => <option key={st.value} value={st.value}>{st.label}</option>)}
            </select>
          </Field>
          <Field label="Priorité">
            <select className="select" value={form.priority ?? 'normal'} onChange={(e) => setForm({ ...form, priority: e.target.value as NonNullable<ProjectInput['priority']> })}>
              {PRIORITIES.map((pr) => <option key={pr.value} value={pr.value}>{pr.label}</option>)}
            </select>
          </Field>
          <Field label="Icône">
            <details className="picker-details">
              <summary><ProjectGlyph icon={form.icon} size={18} bare /> Changer l’icône</summary>
              <div className="picker-details-body"><EmojiPicker value={form.icon} onChange={(icon) => setForm({ ...form, icon })} /></div>
            </details>
          </Field>
          <Field label="Couleur"><ColorSwatches value={form.color} onChange={(color) => setForm({ ...form, color })} /></Field>
          <Field label="Objectif principal" className="full"><input className="input" value={form.objective} onChange={(e) => setForm({ ...form, objective: e.target.value })} /></Field>
          <Field label="Résultat attendu" className="full"><textarea className="textarea" rows={2} value={form.expectedResult} onChange={(e) => setForm({ ...form, expectedResult: e.target.value })} /></Field>
        </div>
      </div>

      <div className="grid-12">
        <div className="card span-7">
          <div className="form-section-title"><CalendarClock size={16} /> Planification, budget et effort</div>
          <div className="form-grid">
            <Field label="Démarrage prévu"><input className="input" type="date" value={form.startPlanned} onChange={(e) => setForm({ ...form, startPlanned: e.target.value })} /></Field>
            <Field label="Démarrage réel"><input className="input" type="date" value={form.startActual} onChange={(e) => setForm({ ...form, startActual: e.target.value })} /></Field>
            <Field label="Fin prévue"><input className="input" type="date" value={form.endPlanned} onChange={(e) => setForm({ ...form, endPlanned: e.target.value })} /></Field>
            <Field label="Fin réelle"><input className="input" type="date" value={form.endActual} onChange={(e) => setForm({ ...form, endActual: e.target.value })} /></Field>
            <Field label={`Budget initial (${settings.currency})`}><input className="input" type="number" min={0} step={10} value={form.budgetInitial} onChange={(e) => setForm({ ...form, budgetInitial: Number(e.target.value) || 0 })} /></Field>
            <Field label={`Budget prévisionnel (${settings.currency})`}><input className="input" type="number" min={0} step={10} value={form.budgetPlanned} onChange={(e) => setForm({ ...form, budgetPlanned: Number(e.target.value) || 0 })} /></Field>
            <Field label="Temps estimé (heures)"><input className="input" type="number" min={0} step={0.5} value={form.timeEstimatedH} onChange={(e) => setForm({ ...form, timeEstimatedH: Number(e.target.value) || 0 })} /></Field>
            <Field label={`Difficulté : ${form.difficulty}/5`}><div className="range-row"><input type="range" min={1} max={5} step={1} value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: Number(e.target.value) })} /><span className="range-value">{form.difficulty}/5</span></div></Field>
          </div>
        </div>
        <div className="card span-5">
          <div className="form-section-title"><Target size={16} /> Progression, tags & champs</div>
          <div className="form-grid">
            <Field label="Mode de calcul de la progression" className="full" hint={PROGRESS_MODES.find((m) => m.value === form.progressionMode)?.help}>
              <select className="select" value={form.progressionMode} onChange={(e) => setForm({ ...form, progressionMode: e.target.value as ProgressMode })}>
                {PROGRESS_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </Field>
            {form.progressionMode === 'manual' && (
              <Field label={`Avancement manuel : ${form.manualProgress} %`} className="full"><div className="range-row"><input type="range" min={0} max={100} step={5} value={form.manualProgress} onChange={(e) => setForm({ ...form, manualProgress: Number(e.target.value) })} /><span className="range-value">{form.manualProgress} %</span></div></Field>
            )}
            <Field label="Poids dans la progression globale" className="full"><input className="input" type="number" min={0.1} step={0.1} value={form.progressWeight} onChange={(e) => setForm({ ...form, progressWeight: Number(e.target.value) || 1 })} /></Field>
            <Field label="Tags" className="full"><TagInput value={form.tags} onChange={(tags) => setForm({ ...form, tags })} /></Field>
            <Field label="Notes" className="full"><textarea className="textarea" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          </div>
          <div className="divider" />
          <span className="field-label">Champs personnalisés</span>
          <div className="stack gap-6 mt-8">
            {customRows.map((r, idx) => (
              <div key={idx} className="row gap-6">
                <input className="input input-sm" placeholder="Champ" value={r.key} onChange={(e) => setCustomRows((arr) => arr.map((x, i) => (i === idx ? { ...x, key: e.target.value } : x)))} />
                <input className="input input-sm" placeholder="Valeur" value={r.value} onChange={(e) => setCustomRows((arr) => arr.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)))} />
                <button type="button" className="icon-btn subtle" onClick={() => setCustomRows((arr) => arr.filter((_, i) => i !== idx))}><Trash2 size={13} /></button>
              </div>
            ))}
            <div className="row gap-6">
              <input className="input input-sm" placeholder="Nouveau champ" value={newFieldKey} onChange={(e) => setNewFieldKey(e.target.value)} />
              <input className="input input-sm" placeholder="Valeur" value={newFieldValue} onChange={(e) => setNewFieldValue(e.target.value)} />
              <button type="button" className="icon-btn" onClick={() => { if (newFieldKey.trim()) { setCustomRows((arr) => [...arr, { key: newFieldKey.trim(), value: newFieldValue.trim() }]); setNewFieldKey(''); setNewFieldValue(''); } }} title="Ajouter le champ"><Plus size={15} /></button>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="row-between wrap gap-12">
          <div className="row wrap gap-8">
            <button type="button" className="btn btn-primary" onClick={save} disabled={saving}><Save size={15} /> {saving ? 'Enregistrement…' : 'Enregistrer les modifications'}</button>
            <button type="button" className="btn btn-secondary" onClick={archiveToggle}><Archive size={15} /> {p.archived ? 'Restaurer le projet' : 'Archiver le projet'}</button>
            <button type="button" className="btn btn-ghost danger" onClick={remove}><Trash2 size={15} /> Mettre à la corbeille</button>
          </div>
          <span className="muted" style={{ fontSize: 12 }}>Dernière modification : {formatDateTime(p.updatedAt, settings.dateFormat)}</span>
        </div>
      </div>
    </div>
  );
}

void Copy;
void EmptyState;
void formatMoney;
void progressModeLabel;
void statusLabel;
void taskStatusLabel;
void priorityLabel;
