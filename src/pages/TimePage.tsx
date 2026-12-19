import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  ChartColumnBig,
  Clock,
  Pause,
  Play,
  Plus,
  Square,
  Timer,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { useApp } from '../context';
import { ProjectGlyph } from '../components/ProjectGlyph';
import { api, errText } from '../api';
import type { ProjectSummary, Task, TimeEntry } from '@shared/types';
import {
  addDays,
  endOfMonth,
  endOfWeek,
  formatDate,
  formatMinutes,
  formatTimer,
  relativeDayLabel,
  startOfMonth,
  startOfWeek,
  todayStr,
} from '@shared/date';
import { BarSeriesChart, ChartLegend, DonutChart } from '../components/charts';
import {
  EmptyState,
  Field,
  PageHeader,
  ProgressBar,
  Spinner,
  cx,
} from '../components/ui';
import { liveElapsed, useNow } from '../lib/hooks';

export function TimePage() {
  const { dataVersion, refresh, activeTimer, setActiveTimer, toast, confirm, projectsLite, settings, openProject, openTaskModal } = useApp();
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [tasksList, setTasksList] = useState<Task[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);

  // Chronomètre
  const [timerProject, setTimerProject] = useState('');
  const [timerTask, setTimerTask] = useState('');
  const [timerDesc, setTimerDesc] = useState('');
  const [timerBusy, setTimerBusy] = useState(false);

  // Saisie manuelle
  const [mProject, setMProject] = useState('');
  const [mTask, setMTask] = useState('');
  const [mDesc, setMDesc] = useState('');
  const [mDate, setMDate] = useState(todayStr());
  const [mHours, setMHours] = useState(0);
  const [mMinutes, setMMinutes] = useState(30);
  const [mBusy, setMBusy] = useState(false);

  const [period, setPeriod] = useState<'week' | 'month' | '30d' | 'all'>('month');
  const [busyId, setBusyId] = useState<number | null>(null);

  const nowMs = useNow(Boolean(activeTimer && activeTimer.isRunning && !activeTimer.isPaused), 1000);
  const elapsed = activeTimer ? liveElapsed(activeTimer, nowMs) : 0;
  const isPaused = Boolean(activeTimer && (activeTimer.isPaused || !activeTimer.isRunning));

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const [list, t, p, active] = await Promise.all([
        api['time.list'](),
        api['tasks.list']({ includeArchived: false }),
        api['projects.list']({ archived: 'all' }),
        api['time.active'](),
      ]);
      setEntries(list);
      setTasksList(t);
      setProjects(p);
      setActiveTimer(active);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(entries.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  const secondsOf = (e: TimeEntry) => Number(e.elapsedSec ?? e.durationSec ?? 0);

  const stats = useMemo(() => {
    const today = todayStr();
    const weekStart = startOfWeek(today, settings.weekStart);
    const weekEnd = endOfWeek(today, settings.weekStart);
    const monthStart = startOfMonth(today);
    const monthEnd = endOfMonth(today);
    let todaySec = 0, weekSec = 0, monthSec = 0, totalSec = 0;
    for (const e of entries) {
      const d = e.date?.slice(0, 10) ?? '';
      const sec = e.isRunning && !e.isPaused ? liveElapsed(e, nowMs) : secondsOf(e);
      totalSec += sec;
      if (d === today) todaySec += sec;
      if (d >= weekStart && d <= weekEnd) weekSec += sec;
      if (d >= monthStart && d <= monthEnd) monthSec += sec;
    }
    return { todaySec, weekSec, monthSec, totalSec };
  }, [entries, settings.weekStart, nowMs]);

  const periodStart = useMemo(() => {
    const today = todayStr();
    if (period === 'week') return startOfWeek(today, settings.weekStart);
    if (period === 'month') return startOfMonth(today);
    if (period === '30d') return addDays(today, -29);
    return '0000-01-01';
  }, [period, settings.weekStart]);

  const filteredEntries = useMemo(() => {
    return entries
      .filter((e) => (e.date?.slice(0, 10) ?? '') >= periodStart)
      .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.id - a.id);
  }, [entries, periodStart]);

  const byProject = useMemo(() => {
    const map = new Map<string, { name: string; value: number; color: string }>();
    for (const e of filteredEntries) {
      const key = e.projectId != null ? String(e.projectId) : 'none';
      const sec = e.isRunning && !e.isPaused ? liveElapsed(e, nowMs) : secondsOf(e);
      const cur = map.get(key);
      if (cur) cur.value += sec / 60;
      else map.set(key, { name: e.projectName ?? 'Sans projet', value: sec / 60, color: e.projectColor ?? '#64748b' });
    }
    const arr = Array.from(map.values()).sort((a, b) => b.value - a.value);
    if (arr.length <= 7) return arr.map((x) => ({ name: x.name, value: Math.round(x.value), color: x.color }));
    const top = arr.slice(0, 6);
    const rest = arr.slice(6).reduce((s, x) => s + x.value, 0);
    return [...top.map((x) => ({ name: x.name, value: Math.round(x.value), color: x.color })), { name: 'Autres', value: Math.round(rest), color: '#64748b' }];
  }, [filteredEntries, nowMs]);

  const dailyBars = useMemo(() => {
    const today = todayStr();
    const days = Array.from({ length: 14 }, (_, i) => addDays(today, -13 + i));
    const sums = new Map<string, number>();
    for (const e of entries) {
      const d = e.date?.slice(0, 10) ?? '';
      const sec = e.isRunning && !e.isPaused ? liveElapsed(e, nowMs) : secondsOf(e);
      sums.set(d, (sums.get(d) ?? 0) + sec / 60);
    }
    return days.map((d) => ({ date: d, Minutes: Math.round(sums.get(d) ?? 0) }));
  }, [entries, nowMs]);

  const comparison = useMemo(() => {
    return projects
      .filter((p) => !p.archived && (p.timeEstimatedMin > 0 || p.timeActualMin > 0))
      .sort((a, b) => b.timeActualMin - a.timeActualMin);
  }, [projects]);

  const tasksForProject = (pid: string) => tasksList.filter((t) => (pid ? t.projectId === Number(pid) : true));

  const startTimer = async () => {
    setTimerBusy(true);
    try {
      const task = tasksList.find((t) => String(t.id) === timerTask);
      const entry = await api['time.start']({
        taskId: task?.id ?? null,
        projectId: task?.projectId ?? (timerProject ? Number(timerProject) : null),
        description: timerDesc.trim() || task?.name || '',
      });
      setActiveTimer(entry);
      setTimerDesc('');
      await refresh();
      await load();
      toast('Chronomètre démarré.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setTimerBusy(false);
    }
  };

  const pauseTimer = async () => {
    setTimerBusy(true);
    try {
      const entry = await api['time.pause']();
      setActiveTimer(entry);
      toast('Chronomètre en pause.', 'info');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setTimerBusy(false);
    }
  };

  const resumeTimer = async () => {
    setTimerBusy(true);
    try {
      const entry = await api['time.resume']();
      setActiveTimer(entry);
      toast('Chronomètre repris.', 'info');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setTimerBusy(false);
    }
  };

  const stopTimer = async () => {
    setTimerBusy(true);
    try {
      await api['time.stop']();
      setActiveTimer(null);
      await refresh();
      await load();
      toast('Session enregistrée dans l’historique.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setTimerBusy(false);
    }
  };

  const saveManual = async () => {
    const durationMin = Math.round((Number(mHours) || 0) * 60 + (Number(mMinutes) || 0));
    if (durationMin <= 0) {
      toast('Indiquez une durée supérieure à zéro.', 'warning');
      return;
    }
    setMBusy(true);
    try {
      const task = tasksList.find((t) => String(t.id) === mTask);
      await api['time.saveManual']({
        projectId: task?.projectId ?? (mProject ? Number(mProject) : null),
        taskId: task?.id ?? null,
        description: mDesc.trim() || task?.name || 'Temps saisi manuellement',
        date: mDate,
        durationMin,
      });
      setMDesc('');
      setMHours(0);
      setMMinutes(30);
      await refresh();
      await load();
      toast('Temps enregistré.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setMBusy(false);
    }
  };

  const deleteEntry = async (e: TimeEntry) => {
    const ok = await confirm({ title: 'Supprimer cette session ?', message: `${formatDate(e.date, settings.dateFormat)} — ${e.description || 'Session'} (${formatMinutes(secondsOf(e) / 60)}). Cette suppression est définitive.`, confirmLabel: 'Supprimer', danger: true });
    if (!ok) return;
    setBusyId(e.id);
    try {
      await api['time.delete'](e.id);
      await refresh();
      await load();
      toast('Session supprimée.', 'success');
    } catch (err) {
      toast(errText(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const editManual = async (e: TimeEntry) => {
    // Réutilise la saisie manuelle en préremplissant le formulaire pour modification.
    setMProject(e.projectId != null ? String(e.projectId) : '');
    setMTask(e.taskId != null ? String(e.taskId) : '');
    setMDesc(e.description ?? '');
    setMDate((e.date ?? todayStr()).slice(0, 10));
    const mins = Math.round(secondsOf(e) / 60);
    setMHours(Math.floor(mins / 60));
    setMMinutes(mins % 60);
    toast('Session chargée dans le formulaire de saisie manuelle. Enregistrez pour créer une nouvelle entrée, puis supprimez l’ancienne si besoin.', 'info');
  };

  if (loading && entries.length === 0 && projects.length === 0) return <div className="page-container"><Spinner label="Chargement du suivi du temps…" /></div>;

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Temps & charge"
        title="Suivi du temps"
        subtitle="Chronométrez vos sessions de travail, saisissez vos temps manuellement et comparez le temps réel au temps estimé de chaque projet."
        icon={Timer}
      />

      <div className="grid-kpi-lg mb-16">
        <div className="kpi-card tone-accent"><div className="kpi-top"><span className="kpi-label">Aujourd’hui</span><span className="kpi-icon"><Clock size={17} /></span></div><div className="kpi-value">{formatMinutes(stats.todaySec / 60)}</div><div className="kpi-sub">{formatTimer(stats.todaySec)}</div></div>
        <div className="kpi-card tone-blue"><div className="kpi-top"><span className="kpi-label">Cette semaine</span><span className="kpi-icon"><CalendarClock size={17} /></span></div><div className="kpi-value">{formatMinutes(stats.weekSec / 60)}</div><div className="kpi-sub">Depuis le {formatDate(startOfWeek(todayStr(), settings.weekStart), settings.dateFormat)}</div></div>
        <div className="kpi-card tone-violet"><div className="kpi-top"><span className="kpi-label">Ce mois</span><span className="kpi-icon"><ChartColumnBig size={17} /></span></div><div className="kpi-value">{formatMinutes(stats.monthSec / 60)}</div><div className="kpi-sub">{formatDate(startOfMonth(todayStr()), settings.dateFormat)} → {formatDate(endOfMonth(todayStr()), settings.dateFormat)}</div></div>
        <div className="kpi-card tone-green"><div className="kpi-top"><span className="kpi-label">Temps total suivi</span><span className="kpi-icon"><TrendingUp size={17} /></span></div><div className="kpi-value">{formatMinutes(stats.totalSec / 60)}</div><div className="kpi-sub">{entries.length} session(s) enregistrée(s)</div></div>
      </div>

      <div className="grid-12 mb-16">
        <div className={cx('card span-6 timer-card', activeTimer && !isPaused && 'is-running', activeTimer && isPaused && 'is-paused')}>
          <div className="row-between mb-12">
            <div className="card-title"><Timer size={17} /> Chronomètre</div>
            {activeTimer && (
              <span className={cx('pill pill-soft', !isPaused ? 'timer-live' : '')} style={{ color: !isPaused ? '#34d399' : '#fbbf24', backgroundColor: !isPaused ? 'rgba(52,211,153,.12)' : 'rgba(251,191,36,.12)', borderColor: 'transparent' }}>
                <span className="pulse-dot" style={{ backgroundColor: !isPaused ? '#34d399' : '#fbbf24' }} /> {!isPaused ? 'En cours' : 'En pause'}
              </span>
            )}
          </div>

          {activeTimer ? (
            <>
              <div className="timer-display">{formatTimer(elapsed)}</div>
              <div className="timer-context">
                <div className="row gap-8 wrap">
                  <span className="project-dot" style={{ backgroundColor: activeTimer.projectColor ?? 'var(--accent)' }} />
                  <b>{activeTimer.projectName ?? 'Sans projet'}</b>
                  {activeTimer.taskName && <span className="muted">· {activeTimer.taskName}</span>}
                </div>
                <div className="muted" style={{ fontSize: 12.5 }}>{activeTimer.description || 'Session sans description'} · démarrée à {activeTimer.startTime?.slice(11, 16) || '—'}</div>
              </div>
              <div className="row gap-8 mt-16">
                {isPaused ? (
                  <button type="button" className="btn btn-primary grow" onClick={resumeTimer} disabled={timerBusy}><Play size={16} /> Reprendre</button>
                ) : (
                  <button type="button" className="btn btn-secondary grow" onClick={pauseTimer} disabled={timerBusy}><Pause size={16} /> Mettre en pause</button>
                )}
                <button type="button" className="btn btn-danger grow" onClick={stopTimer} disabled={timerBusy}><Square size={14} /> Arrêter et enregistrer</button>
              </div>
              <p className="widget-note">Le temps continue d’être suivi en arrière-plan, même si vous changez de page.</p>
            </>
          ) : (
            <>
              <div className="timer-display idle">00:00</div>
              <div className="stack gap-12">
                <div className="form-grid">
                  <Field label="Projet">
                    <select className="select" value={timerProject} onChange={(e) => { setTimerProject(e.target.value); setTimerTask(''); }}>
                      <option value="">Sans projet (session libre)</option>
                      {projects.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Tâche associée (optionnelle)">
                    <select
                      className="select"
                      value={timerTask}
                      onChange={(e) => {
                        setTimerTask(e.target.value);
                        const t = tasksList.find((x) => String(x.id) === e.target.value);
                        if (t?.projectId != null) setTimerProject(String(t.projectId));
                      }}
                    >
                      <option value="">Aucune tâche</option>
                      {tasksForProject(timerTask ? (tasksList.find((t) => String(t.id) === timerTask)?.projectId != null ? String(tasksList.find((t) => String(t.id) === timerTask)!.projectId) : timerProject) : timerProject)
                        .filter((t) => t.status !== 'done')
                        .map((t) => <option key={t.id} value={t.id}>{t.name}{t.projectName ? ` — ${t.projectName}` : ''}</option>)}
                    </select>
                  </Field>
                  <Field label="Description de la session" className="full">
                    <input className="input" value={timerDesc} onChange={(e) => setTimerDesc(e.target.value)} placeholder="Sur quoi travaillez-vous ? (optionnel)" onKeyDown={(e) => e.key === 'Enter' && startTimer()} />
                  </Field>
                </div>
                <button type="button" className="btn btn-primary btn-lg" onClick={startTimer} disabled={timerBusy}><Play size={17} /> {timerBusy ? 'Démarrage…' : 'Démarrer le chronomètre'}</button>
              </div>
            </>
          )}
        </div>

        <div className="card span-6">
          <div className="card-title mb-4"><Plus size={17} /> Saisie manuelle</div>
          <p className="muted mb-12" style={{ fontSize: 12.5 }}>Ajoutez une session passée : elle sera intégrée aux statistiques, aux graphiques et au temps réel du projet ou de la tâche.</p>
          <div className="form-grid">
            <Field label="Projet">
              <select className="select" value={mProject} onChange={(e) => { setMProject(e.target.value); setMTask(''); }}>
                <option value="">Sans projet</option>
                {projects.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Tâche">
              <select className="select" value={mTask} onChange={(e) => { setMTask(e.target.value); const t = tasksList.find((x) => String(x.id) === e.target.value); if (t?.projectId != null) setMProject(String(t.projectId)); }}>
                <option value="">Aucune tâche</option>
                {tasksForProject(mTask ? (tasksList.find((t) => String(t.id) === mTask)?.projectId != null ? String(tasksList.find((t) => String(t.id) === mTask)!.projectId) : mProject) : mProject)
                  .map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Date" required>
              <input className="input" type="date" value={mDate} onChange={(e) => setMDate(e.target.value)} />
            </Field>
            <div className="row gap-8" style={{ alignItems: 'flex-end' }}>
              <Field label="Heures">
                <input className="input" type="number" min={0} max={24} step={1} value={mHours} onChange={(e) => setMHours(Math.max(0, Number(e.target.value) || 0))} />
              </Field>
              <Field label="Minutes">
                <input className="input" type="number" min={0} max={59} step={5} value={mMinutes} onChange={(e) => setMMinutes(Math.max(0, Math.min(59, Number(e.target.value) || 0)))} />
              </Field>
            </div>
            <Field label="Description" className="full">
              <input className="input" value={mDesc} onChange={(e) => setMDesc(e.target.value)} placeholder="Ex. Réunion de cadrage, rédaction du cahier des charges…" onKeyDown={(e) => e.key === 'Enter' && saveManual()} />
            </Field>
          </div>
          <button type="button" className="btn btn-primary mt-12" onClick={saveManual} disabled={mBusy} style={{ width: '100%' }}><Plus size={15} /> {mBusy ? 'Enregistrement…' : `Ajouter ${formatMinutes((Number(mHours) || 0) * 60 + (Number(mMinutes) || 0))}`}</button>
        </div>
      </div>

      <div className="grid-12 mb-16">
        <div className="card span-7">
          <div className="row-between mb-8">
            <div>
              <div className="card-title"><ChartColumnBig size={16} /> Temps quotidien — 14 derniers jours</div>
              <div className="card-subtitle">Minutes travaillées chaque jour, tous projets confondus.</div>
            </div>
          </div>
          <ChartLegend items={[{ label: 'Temps travaillé', color: 'var(--accent)' }]} />
          <BarSeriesChart
            data={dailyBars}
            xKey="date"
            series={[{ key: 'Minutes', label: 'Temps travaillé', color: 'var(--accent)' }]}
            height={230}
            valueFormatter={(v) => formatMinutes(v)}
            xTickFormatter={(v) => formatDate(String(v)).slice(0, 5)}
          />
        </div>
        <div className="card span-5">
          <div className="row-between mb-8">
            <div>
              <div className="card-title"><Clock size={16} /> Répartition par projet</div>
              <div className="card-subtitle">Minutes par projet sur la période sélectionnée.</div>
            </div>
          </div>
          <div className="row wrap gap-6 mb-8">
            {([['week', 'Semaine'], ['month', 'Mois'], ['30d', '30 jours'], ['all', 'Tout']] as const).map(([k, l]) => (
              <button key={k} type="button" className={cx('chip-filter', period === k && 'active')} onClick={() => setPeriod(k)}>{l}</button>
            ))}
          </div>
          {byProject.length === 0 ? <EmptyState compact icon={Clock} title="Aucun temps sur la période" text="Démarrez le chronomètre ou saisissez une session manuelle." /> : (
            <DonutChart data={byProject} height={185} valueFormatter={(v) => formatMinutes(v)} centerLabel={formatMinutes(byProject.reduce((s, x) => s + x.value, 0))} centerSub="travaillées" />
          )}
        </div>
      </div>

      <div className="card mb-16">
        <div className="row-between mb-12">
          <div>
            <div className="card-title"><TrendingUp size={16} /> Comparaison temps estimé / temps réel</div>
            <div className="card-subtitle">Le temps réel provient du chronomètre et des saisies manuelles.</div>
          </div>
        </div>
        {comparison.length === 0 ? <EmptyState compact icon={Clock} title="Aucune estimation ni temps suivi" text="Renseignez un temps estimé sur vos projets et enregistrez du temps pour comparer." /> : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead><tr><th>Projet</th><th>Temps estimé</th><th>Temps réel</th><th>Écart</th><th>Consommation</th></tr></thead>
              <tbody>
                {comparison.map((p) => {
                  const diff = p.timeActualMin - p.timeEstimatedMin;
                  const pct = p.timeEstimatedMin > 0 ? (p.timeActualMin / p.timeEstimatedMin) * 100 : 0;
                  return (
                    <tr key={p.id} className="clickable-row" onClick={() => openProject(p.id, 'time')}>
                      <td><span className="row gap-8"><ProjectGlyph icon={p.icon} bare /><span className="cell-main">{p.name}</span></span></td>
                      <td>{p.timeEstimatedMin > 0 ? formatMinutes(p.timeEstimatedMin) : <span className="muted">Non estimé</span>}</td>
                      <td>{formatMinutes(p.timeActualMin)}</td>
                      <td>{p.timeEstimatedMin > 0 ? <span className={diff > 0 ? 'danger' : 'success'}>{diff > 0 ? '+' : ''}{formatMinutes(diff)}</span> : '—'}</td>
                      <td style={{ minWidth: 160 }}>
                        {p.timeEstimatedMin > 0 ? (
                          <ProgressBar value={Math.min(100, pct)} height={6} color={pct > 100 ? '#ef4444' : pct > 85 ? '#fbbf24' : 'var(--accent)'} label={`${Math.round(pct)} %`} showLabel />
                        ) : <span className="muted">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="row-between mb-12">
          <div>
            <div className="card-title"><CalendarClock size={16} /> Historique des sessions</div>
            <div className="card-subtitle">{filteredEntries.length} session(s) sur la période · {formatMinutes(filteredEntries.reduce((s, e) => s + (e.isRunning && !e.isPaused ? liveElapsed(e, nowMs) : secondsOf(e)) / 60, 0))}</div>
          </div>
          <div className="row wrap gap-6">
            {([['week', 'Cette semaine'], ['month', 'Ce mois'], ['30d', '30 jours'], ['all', 'Tout l’historique']] as const).map(([k, l]) => (
              <button key={k} type="button" className={cx('chip-filter', period === k && 'active')} onClick={() => setPeriod(k)}>{l}</button>
            ))}
          </div>
        </div>
        {filteredEntries.length === 0 ? (
          <EmptyState icon={Timer} title="Aucune session enregistrée" text="Lancez le chronomètre ou utilisez la saisie manuelle pour constituer votre historique." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Date</th><th>Projet / tâche</th><th>Description</th><th>Durée</th><th /></tr></thead>
              <tbody>
                {filteredEntries.map((e) => {
                  const running = Boolean(e.isRunning);
                  const sec = running && !e.isPaused ? liveElapsed(e, nowMs) : secondsOf(e);
                  return (
                    <tr key={e.id} className={cx(running && 'row-running', busyId === e.id && 'row-muted')}>
                      <td className="nowrap">{formatDate(e.date, settings.dateFormat)}<span className="muted" style={{ display: 'block', fontSize: 11 }}>{relativeDayLabel(e.date)}</span></td>
                      <td>
                        <div className="row gap-6">
                          <span className="project-dot" style={{ backgroundColor: e.projectColor ?? '#64748b' }} />
                          <div>
                            {e.projectId != null ? <button type="button" className="row-link" onClick={() => openProject(e.projectId!)}>{e.projectName ?? 'Projet'}</button> : <span className="muted">Sans projet</span>}
                            {e.taskName && <button type="button" className="row-link" style={{ display: 'block', fontSize: 12 }} onClick={() => e.taskId && openTaskModal(e.taskId)}>{e.taskName}</button>}
                          </div>
                        </div>
                      </td>
                      <td>{e.description || <span className="muted">—</span>}{running && <span className="pill pill-soft" style={{ marginLeft: 8, color: e.isPaused ? '#fbbf24' : '#34d399', backgroundColor: 'transparent', borderColor: 'transparent' }}>{e.isPaused ? 'En pause' : 'En cours'}</span>}</td>
                      <td className="num nowrap"><b>{formatMinutes(sec / 60)}</b><span className="muted" style={{ display: 'block', fontSize: 11 }}>{formatTimer(sec)}</span></td>
                      <td>
                        <div className="row gap-4">
                          {!running && sec >= 60 && <button type="button" className="icon-btn subtle" onClick={() => editManual(e)} title="Copier dans la saisie manuelle"><Plus size={14} /></button>}
                          {!running && <button type="button" className="icon-btn subtle danger" onClick={() => deleteEntry(e)} title="Supprimer la session"><Trash2 size={14} /></button>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
