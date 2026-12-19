import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CalendarClock,
  CircleCheck,
  Clock,
  Flame,
  FolderKanban,
  LayoutGrid,
  ListTodo,
  Plus,
  RefreshCw,
  Target,
  TrendingUp,
  TriangleAlert,
} from 'lucide-react';
import { useApp } from '../context';
import { ProjectGlyph } from '../components/ProjectGlyph';
import { api, errText } from '../api';
import type { CockpitData, Milestone, Task, TimeEntry } from '@shared/types';
import { HEALTH_STATUSES, TASK_STATUSES, healthInfo, statusColor, statusLabel, taskStatusColor } from '@shared/constants';
import { endOfMonth, formatDate, formatMinutes, formatMoney, relativeDayLabel, startOfMonth, todayStr } from '@shared/date';
import { AreaProgressChart, BarSeriesChart, ChartLegend, DonutChart, PALETTE } from '../components/charts';
import { EmptyState, HealthBadge, KpiCard, PageHeader, PriorityBadge, ProgressBar, Spinner, cx } from '../components/ui';

export function DashboardPage() {
  const { dataVersion, settings, navigate, openProject, openTaskModal, toast } = useApp();
  const [cockpit, setCockpit] = useState<CockpitData | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const now = new Date();
      const [c, t, m, e] = await Promise.all([
        api['cockpit.get'](),
        api['tasks.list'](),
        api['milestones.list'](),
        api['time.list']({ from: startOfMonth(todayStr()), to: endOfMonth(todayStr()) }),
      ]);
      setCockpit(c);
      setTasks(t);
      setMilestones(m);
      setEntries(e);
      void now;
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

  const monthMinutes = useMemo(() => entries.reduce((s, e) => s + Math.round((Number(e.elapsedSec) || 0) / 60), 0), [entries]);

  const upcoming = useMemo(() => {
    return tasks
      .filter((t) => t.status !== 'done' && t.dueDate)
      .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))
      .slice(0, 8);
  }, [tasks]);

  const upcomingMilestones = useMemo(() => {
    return milestones
      .filter((m) => m.status !== 'reached')
      .sort((a, b) => (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999'))
      .slice(0, 5);
  }, [milestones]);

  const statusData = useMemo(() => {
    return TASK_STATUSES.map((s) => ({ name: s.label, value: tasks.filter((t) => t.status === s.value).length, color: s.color }));
  }, [tasks]);

  const projectBars = useMemo(() => {
    const active = (cockpit?.projects ?? []).slice().sort((a, b) => b.budget.planned - a.budget.planned).slice(0, 6);
    return active.map((p) => ({ name: p.name.replace(/^Démo — /, ''), Prévu: Math.round(p.budget.planned), Dépensé: Math.round(p.budget.expenses) }));
  }, [cockpit]);

  const healthData = useMemo(() => {
    return Object.keys(HEALTH_STATUSES).map((key) => ({
      name: HEALTH_STATUSES[key].label,
      value: (cockpit?.healthProjects ?? []).filter((p) => p.health.status === key).length,
      color: HEALTH_STATUSES[key].color,
    }));
  }, [cockpit]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await load();
    toast('Tableau de bord actualisé.', 'success');
  };

  if (loading && !cockpit) {
    return <div className="page-container"><Spinner label="Chargement du tableau de bord…" /></div>;
  }
  const c = cockpit;
  const totalBudget = c?.projects.reduce((s, p) => s + p.budget.planned, 0) ?? 0;
  const totalExpenses = c?.projects.reduce((s, p) => s + p.budget.expenses, 0) ?? 0;
  const avgHealth = c && c.healthProjects.length ? Math.round(c.healthProjects.reduce((s, p) => s + p.health.score, 0) / c.healthProjects.length) : 0;

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Vue d’ensemble"
        title="Tableau de bord"
        subtitle="Analyse visuelle et synthétique de votre portefeuille de projets, de vos finances et de votre charge de travail."
        icon={LayoutGrid}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={handleRefresh} disabled={refreshing}><RefreshCw size={15} className={refreshing ? 'spinning' : ''} /> Actualiser</button>
            <button type="button" className="btn btn-secondary" onClick={() => openTaskModal(null)}><Plus size={15} /> Nouvelle tâche</button>
            <button type="button" className="btn btn-primary" onClick={() => navigate('project-create')}><Plus size={15} /> Nouveau projet</button>
          </>
        }
      />

      {!c ? (
        <div className="card"><EmptyState icon={LayoutGrid} title="Aucune donnée" text="Créez un projet pour alimenter le tableau de bord." /></div>
      ) : (
        <div className="stack gap-18">
          <div className="grid-kpi-lg">
            <KpiCard label="Projets actifs" value={c.stats.inProgress} sub={`${c.stats.totalProjects} projet(s) au total · ${c.stats.completed} terminé(s)`} icon={FolderKanban} tone="blue" onClick={() => navigate('projects')} />
            <KpiCard label="Avancement moyen" value={`${Math.round(c.stats.avgProgress)} %`} sub={`Progression globale pondérée : ${Math.round(c.progress.value)} %`} icon={TrendingUp} tone="accent" onClick={() => navigate('cockpit')} />
            <KpiCard label="Tâches terminées" value={c.stats.doneTasks} sub={`${c.stats.remainingTasks} restante(s) · ${c.stats.overdueTasks} en retard`} icon={CircleCheck} tone="green" onClick={() => navigate('tasks')} />
            <KpiCard label="Temps ce mois" value={formatMinutes(monthMinutes)} sub={`${formatMinutes(c.dailyReview.minutesToday)} aujourd’hui`} icon={Clock} tone="violet" onClick={() => navigate('time')} />
            <KpiCard label="Budget consommé" value={formatMoney(totalExpenses, settings.currency)} sub={totalBudget > 0 ? `${Math.round((totalExpenses / totalBudget) * 100)} % de ${formatMoney(totalBudget, settings.currency)}` : 'Aucun budget défini'} icon={Target} tone="amber" onClick={() => navigate('budget')} />
            <KpiCard label="Santé moyenne" value={avgHealth} sub={`Score de productivité : ${c.productivity.score}/100`} icon={Activity} tone={avgHealth >= 65 ? 'green' : avgHealth >= 45 ? 'amber' : 'red'} onClick={() => navigate('cockpit')} />
          </div>

          <div className="grid-12">
            <div className="card span-8">
              <div className="row-between mb-12">
                <div>
                  <div className="card-title"><TrendingUp size={16} /> Évolution de la progression globale</div>
                  <div className="card-subtitle">Comparaison entre l’avancement réel et l’avancement prévu sur les 30 derniers jours.</div>
                </div>
                <span className="pill pill-soft" style={{ color: c.progress.diff >= 0 ? '#34d399' : '#fbbf24', backgroundColor: c.progress.diff >= 0 ? 'rgba(52,211,153,.12)' : 'rgba(251,191,36,.12)', borderColor: 'transparent' }}>
                  {c.progress.diff >= 0 ? '+' : ''}{c.progress.diff.toFixed(1)} pts vs prévu
                </span>
              </div>
              <ChartLegend items={[{ label: 'Réel', color: 'var(--accent)' }, { label: 'Prévu', color: '#94a3b8', dashed: true }]} />
              <AreaProgressChart data={c.progress.history} height={250} />
            </div>

            <div className="card span-4">
              <div className="card-title mb-12"><ListTodo size={16} /> Répartition des tâches</div>
              <DonutChart
                data={statusData}
                height={190}
                centerLabel={c.stats.totalTasks}
                centerSub="tâches"
                valueFormatter={(v) => `${v} tâche(s)`}
              />
            </div>

            <div className="card span-6">
              <div className="row-between mb-8">
                <div>
                  <div className="card-title"><Target size={16} /> Budget par projet</div>
                  <div className="card-subtitle">Budget prévisionnel comparé aux dépenses réelles.</div>
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('budget')}>Détail</button>
              </div>
              {projectBars.length === 0 ? <EmptyState compact icon={Target} title="Aucun budget" text="Renseignez un budget sur vos projets pour voir cette analyse." /> : (
                <>
                  <ChartLegend items={[{ label: 'Budget prévu', color: '#60a5fa' }, { label: 'Dépensé', color: '#fbbf24' }]} />
                  <BarSeriesChart
                    data={projectBars}
                    xKey="name"
                    series={[{ key: 'Prévu', label: 'Budget prévu', color: '#60a5fa' }, { key: 'Dépensé', label: 'Dépensé', color: '#fbbf24' }]}
                    height={240}
                    valueFormatter={(v) => formatMoney(v, settings.currency)}
                    xTickFormatter={(v) => String(v).length > 14 ? `${String(v).slice(0, 13)}…` : String(v)}
                  />
                </>
              )}
            </div>

            <div className="card span-6">
              <div className="row-between mb-8">
                <div>
                  <div className="card-title"><Clock size={16} /> Temps consacré par projet</div>
                  <div className="card-subtitle">Temps total suivi (chronomètre et saisies manuelles).</div>
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('time')}>Détail</button>
              </div>
              {c.projects.length === 0 ? <EmptyState compact icon={Clock} title="Aucun temps suivi" text="Démarrez le chronomètre pour visualiser votre temps par projet." /> : (
                <>
                  <ChartLegend items={[{ label: 'Temps passé (heures)', color: '#a78bfa' }]} />
                  <BarSeriesChart
                    data={c.projects.slice().sort((a, b) => b.timeActualMin - a.timeActualMin).slice(0, 6).map((p) => ({ name: p.name.replace(/^Démo — /, ''), 'Temps passé': Math.round((p.timeActualMin / 60) * 10) / 10 }))}
                    xKey="name"
                    series={[{ key: 'Temps passé', label: 'Temps passé', color: '#a78bfa' }]}
                    height={240}
                    valueFormatter={(v) => formatMinutes(v * 60)}
                    xTickFormatter={(v) => String(v).length > 14 ? `${String(v).slice(0, 13)}…` : String(v)}
                  />
                </>
              )}
            </div>

            <div className="card span-4">
              <div className="card-title mb-12"><Flame size={16} /> Santé des projets actifs</div>
              {healthData.every((h) => h.value === 0) ? <EmptyState compact icon={Activity} title="Aucun projet actif" text="Créez un projet pour suivre sa santé." /> : (
                <DonutChart data={healthData} height={190} centerLabel={c.healthProjects.length} centerSub="projets actifs" />
              )}
            </div>

            <div className="card span-8">
              <div className="row-between mb-12">
                <div className="card-title"><CalendarClock size={16} /> Prochaines échéances</div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('calendar')}>Ouvrir le calendrier</button>
              </div>
              {upcoming.length === 0 ? <EmptyState compact icon={CalendarClock} title="Aucune échéance à venir" text="Ajoutez des dates limites à vos tâches pour les voir apparaître ici." /> : (
                <div className="table-wrap">
                  <table className="table table-compact">
                    <thead><tr><th>Tâche</th><th>Projet</th><th>Priorité</th><th>Échéance</th><th>Avancement</th></tr></thead>
                    <tbody>
                      {upcoming.map((t) => (
                        <tr key={t.id} className="clickable-row" onClick={() => openTaskModal(t.id)}>
                          <td><span className="cell-main">{t.name}</span></td>
                          <td><span className="row gap-6"><span className="project-dot" style={{ backgroundColor: t.projectColor ?? '#64748b' }} />{t.projectName ?? 'Réception'}</span></td>
                          <td><PriorityBadge priority={t.priority} /></td>
                          <td><span className={cx(t.isOverdue ? 'danger' : t.dueDate === todayStr() ? 'warning' : '')}>{relativeDayLabel(t.dueDate)}</span></td>
                          <td style={{ minWidth: 90 }}><ProgressBar value={t.progress} height={5} showLabel /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card span-4">
              <div className="row-between mb-12">
                <div className="card-title"><Target size={16} /> Jalons à venir</div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('goals')}>Tous</button>
              </div>
              {upcomingMilestones.length === 0 ? <EmptyState compact icon={Target} title="Aucun jalon à venir" text="Ajoutez des jalons à vos projets pour suivre les étapes clés." /> : (
                <div className="mini-list">
                  {upcomingMilestones.map((m) => (
                    <button key={m.id} type="button" className="mini-list-row" onClick={() => m.projectId && openProject(m.projectId)}>
                      <span className={cx('milestone-dot', m.isLate && 'late')} />
                      <span className="grow truncate">{m.name}</span>
                      <span className={cx('mini-date', m.isLate && 'danger')}>{m.targetDate ? relativeDayLabel(m.targetDate) : 'Sans date'}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="row gap-8 mt-16">
                <button type="button" className="btn btn-secondary btn-sm grow" onClick={() => navigate('planning')}>Planning</button>
                <button type="button" className="btn btn-secondary btn-sm grow" onClick={() => navigate('gantt')}>Gantt</button>
              </div>
            </div>

            <div className="card span-12">
              <div className="row-between mb-12">
                <div className="card-title"><TriangleAlert size={16} /> Projets nécessitant votre attention</div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('cockpit')}>Ouvrir le Cockpit</button>
              </div>
              {c.healthProjects.filter((p) => ['watch', 'difficult', 'critical'].includes(p.health.status)).length === 0 ? (
                <EmptyState compact icon={CircleCheck} title="Tous les projets sont en bonne santé" text="Aucun projet ne dépasse vos seuils d’alerte actuels." />
              ) : (
                <div className="grid-auto-sm">
                  {c.healthProjects.filter((p) => ['watch', 'difficult', 'critical'].includes(p.health.status)).slice(0, 6).map((p) => (
                    <button key={p.id} type="button" className="attention-card" onClick={() => openProject(p.id)}>
                      <div className="row-between">
                        <span className="row gap-8"><ProjectGlyph icon={p.icon} bare /><b className="truncate">{p.name}</b></span>
                        <HealthBadge health={p.health} />
                      </div>
                      <ProgressBar value={p.progress} height={6} />
                      <div className="muted" style={{ fontSize: 12 }}>
                        {p.health.reasons.slice(0, 2).map((r) => r.label).join(' · ') || `Avancement ${Math.round(p.progress)} %`}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

void statusColor;
void statusLabel;
void taskStatusColor;
void PALETTE;
void healthInfo;
void formatDate;
