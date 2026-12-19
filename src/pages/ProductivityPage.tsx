import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  CircleCheck,
  Clock,
  Coffee,
  Flame,
  Inbox,
  Keyboard,
  Lightbulb,
  Pause,
  Pin,
  Play,
  Plus,
  RotateCcw,
  Square,
  Star,
  Target,
  Timer,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { useApp } from '../context';
import { ProjectGlyph } from '../components/ProjectGlyph';
import { api, errText } from '../api';
import type { CockpitData, Note, Objective, ProjectSummary, Task, TimeEntry } from '@shared/types';
import { addDays, formatDate, formatMinutes, formatTimer, relativeDayLabel, startOfWeek, todayStr } from '@shared/date';
import { ChartLegend, BarSeriesChart } from '../components/charts';
import {
  EmptyState,
  Field,
  PageHeader,
  Pill,
  PriorityBadge,
  ProgressBar,
  ProgressRing,
  Spinner,
  cx,
} from '../components/ui';

export function ProductivityPage() {
  const { dataVersion, refresh, settings, activeTimer, setActiveTimer, projectsLite, toast, confirm, openTaskModal, openProject, navigate, openShortcuts } = useApp();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [objectives, setObjectives] = useState<Objective[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [cockpit, setCockpit] = useState<CockpitData | null>(null);
  const [loading, setLoading] = useState(true);

  // Objectifs
  const [objPeriod, setObjPeriod] = useState<'day' | 'week'>('day');
  const [objTitle, setObjTitle] = useState('');
  const [objProject, setObjProject] = useState('');

  // Boîte de réception / idées / journal
  const [inboxText, setInboxText] = useState('');
  const [ideaText, setIdeaText] = useState('');
  const [journalText, setJournalText] = useState('');
  const [captureBusy, setCaptureBusy] = useState(false);

  // Concentration
  const [workMin, setWorkMin] = useState(25);
  const [breakMin, setBreakMin] = useState(5);
  const [phase, setPhase] = useState<'work' | 'break'>('work');
  const [remaining, setRemaining] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [focusTask, setFocusTask] = useState('');
  const [focusProject, setFocusProject] = useState('');
  const [syncTracker, setSyncTracker] = useState(true);
  const [trackingStarted, setTrackingStarted] = useState(false);
  const trackingRef = useRef(false);
  const finishingRef = useRef(false);

  const today = todayStr();
  const weekStart = startOfWeek(today, settings.weekStart);

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const [t, p, o, n, e, c] = await Promise.all([
        api['tasks.list'](),
        api['projects.list']({ archived: 'active' }),
        api['objectives.list'](),
        api['notes.list'](),
        api['time.list']({ from: addDays(today, -13), to: today }),
        api['cockpit.get'](),
      ]);
      setTasks(t);
      setProjects(p);
      setObjectives(o);
      setNotes(n);
      setEntries(e);
      setCockpit(c);
    } catch (err) {
      toast(errText(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(loading);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  // Décompte du minuteur
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setRemaining((r) => (r > 0 ? r - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const stopTrackerIfMine = async () => {
    if (!trackingRef.current) return;
    trackingRef.current = false;
    setTrackingStarted(false);
    try {
      const active = await api['time.active']();
      if (active) await api['time.stop']();
      setActiveTimer(null);
      await refresh();
    } catch {
      /* le chronomètre a pu être arrêté manuellement entre-temps */
    }
  };

  useEffect(() => {
    if (!running || remaining > 0) return;
    if (finishingRef.current) return;
    finishingRef.current = true;
    (async () => {
      setRunning(false);
      if (phase === 'work') {
        await stopTrackerIfMine();
        setPhase('break');
        setRemaining(breakMin * 60);
        toast(`Session de concentration terminée ! Prenez une pause de ${breakMin} min.`, 'success');
        await load();
      } else {
        setPhase('work');
        setRemaining(workMin * 60);
        toast('Pause terminée. Prêt pour une nouvelle session de concentration ?', 'info');
      }
      window.setTimeout(() => { finishingRef.current = false; }, 100);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining, running]);

  const startFocus = async () => {
    if (phase === 'break') {
      setRunning(true);
      return;
    }
    if (syncTracker && !trackingRef.current) {
      const active = await api['time.active']().catch(() => null);
      if (active) {
        toast('Un chronomètre est déjà actif : il continue en parallèle de la session de concentration.', 'warning');
      } else {
        try {
          const task = tasks.find((t) => String(t.id) === focusTask);
          const entry = await api['time.start']({
            taskId: task?.id ?? null,
            projectId: task?.projectId ?? (focusProject ? Number(focusProject) : null),
            description: 'Session de concentration',
          });
          setActiveTimer(entry);
          trackingRef.current = true;
          setTrackingStarted(true);
        } catch (e) {
          toast(errText(e), 'warning');
        }
      }
    }
    setRunning(true);
  };

  const pauseFocus = async () => {
    setRunning(false);
    if (trackingRef.current) {
      try {
        const entry = await api['time.pause']();
        setActiveTimer(entry);
      } catch {
        /* ignore */
      }
    }
  };

  const resumeFocus = async () => {
    if (trackingRef.current) {
      try {
        const entry = await api['time.resume']();
        setActiveTimer(entry);
      } catch {
        /* ignore */
      }
    }
    setRunning(true);
  };

  const resetFocus = async () => {
    if (running || trackingRef.current || remaining !== workMin * 60) {
      const ok = await confirm({ title: 'Arrêter la session de concentration ?', message: trackingRef.current ? 'Le chronomètre associé sera arrêté et la session sera enregistrée dans l’historique du temps.' : 'Le minuteur sera remis à zéro.', confirmLabel: 'Arrêter la session', danger: true });
      if (!ok) return;
    }
    setRunning(false);
    await stopTrackerIfMine();
    setPhase('work');
    setRemaining(workMin * 60);
    await load();
  };

  const changeWorkMin = (v: number) => {
    setWorkMin(v);
    if (!running && phase === 'work') setRemaining(v * 60);
  };
  const changeBreakMin = (v: number) => {
    setBreakMin(v);
    if (!running && phase === 'break') setRemaining(v * 60);
  };

  // Objectifs filtrés
  const periodObjectives = useMemo(() => {
    const ref = objPeriod === 'day' ? today : weekStart;
    return objectives.filter((o) => o.period === objPeriod && o.dateRef === ref);
  }, [objectives, objPeriod, today, weekStart]);

  const addObjective = async () => {
    if (!objTitle.trim()) return;
    try {
      await api['objectives.save']({
        title: objTitle.trim(),
        period: objPeriod,
        dateRef: objPeriod === 'day' ? today : weekStart,
        projectId: objProject ? Number(objProject) : null,
        completed: 0,
      });
      setObjTitle('');
      await refresh();
      await load();
      toast('Objectif ajouté.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const toggleObjective = async (o: Objective) => {
    try {
      await api['objectives.toggle'](o.id, !o.completed);
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const deleteObjective = async (o: Objective) => {
    try {
      await api['objectives.delete'](o.id);
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  // Boîte de réception
  const inboxTasks = useMemo(() => tasks.filter((t) => !t.archived && t.projectId == null && t.status !== 'done'), [tasks]);
  const ideas = useMemo(() => notes.filter((n) => n.kind === 'idea').sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')), [notes]);
  const journals = useMemo(() => notes.filter((n) => n.kind === 'journal').sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')), [notes]);

  const captureInbox = async () => {
    if (!inboxText.trim()) return;
    setCaptureBusy(true);
    try {
      await api['tasks.quickAdd']({ name: inboxText.trim(), projectId: null });
      setInboxText('');
      await refresh();
      await load();
      toast('Tâche déposée dans la boîte de réception.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setCaptureBusy(false);
    }
  };

  const captureIdea = async () => {
    if (!ideaText.trim()) return;
    setCaptureBusy(true);
    try {
      await api['notes.save']({ title: ideaText.trim(), content: '', kind: 'idea' });
      setIdeaText('');
      await refresh();
      await load();
      toast('Idée enregistrée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setCaptureBusy(false);
    }
  };

  const saveJournal = async () => {
    if (!journalText.trim()) return;
    setCaptureBusy(true);
    try {
      const dateLabel = formatDate(today, settings.dateFormat);
      const existing = journals.find((j) => j.title.includes(dateLabel) && j.updatedAt.slice(0, 10) === today);
      await api['notes.save']({
        id: existing?.id,
        title: existing?.title ?? `Journal du ${dateLabel}`,
        content: existing ? `${existing.content ? `${existing.content}\n\n` : ''}${journalText.trim()}` : journalText.trim(),
        kind: 'journal',
      });
      setJournalText('');
      await refresh();
      await load();
      toast('Journal quotidien enregistré.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setCaptureBusy(false);
    }
  };

  // Matrice d'Eisenhower
  const matrix = useMemo(() => {
    const open = tasks.filter((t) => !t.archived && t.status !== 'done');
    const limit = addDays(today, 2);
    const classify = (t: Task) => {
      const urgent = t.priority === 'urgent' || t.priority === 'high' || Boolean(t.isOverdue) || Boolean(t.dueDate && t.dueDate.slice(0, 10) <= limit);
      const important = t.importance >= 4 || t.priority === 'urgent' || t.priority === 'high';
      return { urgent, important };
    };
    const sortQ = (a: Task, b: Task) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || b.importance - a.importance;
    return {
      do: open.filter((t) => { const c = classify(t); return c.urgent && c.important; }).sort(sortQ),
      plan: open.filter((t) => { const c = classify(t); return !c.urgent && c.important; }).sort(sortQ),
      delegate: open.filter((t) => { const c = classify(t); return c.urgent && !c.important; }).sort(sortQ),
      drop: open.filter((t) => { const c = classify(t); return !c.urgent && !c.important; }).sort(sortQ),
    };
  }, [tasks, today]);

  const importantTasks = useMemo(() => tasks.filter((t) => !t.archived && t.status !== 'done' && (t.importance >= 4 || t.priority === 'urgent')).sort((a, b) => b.importance - a.importance || b.priority.localeCompare(a.priority)).slice(0, 7), [tasks]);
  const favoriteProjects = useMemo(() => projects.filter((p) => p.isFavorite || p.isPinned), [projects]);

  const dailyTime = useMemo(() => {
    const sums = new Map<string, number>();
    for (const e of entries) {
      const d = (e.date ?? '').slice(0, 10);
      sums.set(d, (sums.get(d) ?? 0) + (Number(e.elapsedSec ?? e.durationSec) || 0) / 60);
    }
    return Array.from({ length: 14 }, (_, i) => {
      const d = addDays(today, -13 + i);
      return { date: d, Minutes: Math.round(sums.get(d) ?? 0) };
    });
  }, [entries, today]);

  const focusTaskObj = tasks.find((t) => String(t.id) === focusTask);
  const activeTasks = tasks.filter((t) => !t.archived && t.status !== 'done');
  const focusTasksOptions = focusTaskObj ? activeTasks : activeTasks;
  const focusSessionsToday = entries.filter((e) => (e.date ?? '').slice(0, 10) === today && (e.description ?? '').toLowerCase().includes('concentration')).length;

  if (loading && !cockpit) return <div className="page-container"><Spinner label="Chargement de l’espace productivité…" /></div>;

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Organisation personnelle"
        title="Productivité"
        subtitle="Concentrez-vous, priorisez, capturez vos idées et suivez votre régularité. Tout est relié à vos projets, tâches et objectifs réels."
        icon={Zap}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={openShortcuts}><Keyboard size={15} /> Raccourcis clavier</button>
            <button type="button" className="btn btn-secondary" onClick={() => openTaskModal(null)}><Plus size={15} /> Nouvelle tâche</button>
          </>
        }
      />

      <div className="grid-12 mb-16">
        {/* Mode concentration */}
        <div className={cx('card span-6 focus-card', running && 'is-running', phase === 'break' && 'is-break')}>
          <div className="row-between mb-12">
            <div className="card-title">{phase === 'work' ? <><Timer size={17} /> Mode concentration</> : <><Coffee size={17} /> Pause</>}</div>
            <div className="row gap-8">
              <label className="checkbox-row" title="Démarre le chronomètre réel de Pilotis sur la tâche ou le projet choisi.">
                <input type="checkbox" checked={syncTracker} onChange={(e) => setSyncTracker(e.target.checked)} disabled={running || trackingStarted} /> Synchro chronomètre
              </label>
            </div>
          </div>
          <div className="focus-body">
            <ProgressRing value={(1 - remaining / Math.max(1, (phase === 'work' ? workMin : breakMin) * 60)) * 100} size={172} stroke={12} color={phase === 'work' ? 'var(--accent)' : '#34d399'} label={<span className="focus-time">{formatTimer(remaining)}</span>} sublabel={phase === 'work' ? 'Temps de travail' : 'Temps de pause'} />
            <div className="grow stack gap-10">
              <div className="row wrap gap-8">
                <label className="row gap-6" style={{ fontSize: 12 }}>Travail
                  <select className="select input-sm" style={{ width: 84 }} value={workMin} onChange={(e) => changeWorkMin(Number(e.target.value))} disabled={running || trackingStarted}>
                    <option value={25}>25 min</option><option value={30}>30 min</option><option value={45}>45 min</option><option value={60}>60 min</option>
                  </select>
                </label>
                <label className="row gap-6" style={{ fontSize: 12 }}>Pause
                  <select className="select input-sm" style={{ width: 76 }} value={breakMin} onChange={(e) => changeBreakMin(Number(e.target.value))} disabled={running}>
                    <option value={5}>5 min</option><option value={10}>10 min</option><option value={15}>15 min</option>
                  </select>
                </label>
              </div>
              <Field label="Tâche sur laquelle se concentrer">
                <select className="select" value={focusTask} onChange={(e) => setFocusTask(e.target.value)} disabled={running || trackingStarted}>
                  <option value="">Aucune tâche (session libre)</option>
                  {focusTasksOptions.map((t) => <option key={t.id} value={t.id}>{t.name}{t.projectName ? ` — ${t.projectName}` : ''}</option>)}
                </select>
              </Field>
              {!focusTaskObj && (
                <Field label="Ou projet associé (session libre)">
                  <select className="select" value={focusProject} onChange={(e) => setFocusProject(e.target.value)} disabled={running || trackingStarted}>
                    <option value="">Sans projet</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </Field>
              )}
              {trackingStarted && (
                <div className="row wrap gap-6">
                  <Pill label={activeTimer && !activeTimer.isPaused ? 'Chronomètre réel en cours' : 'Chronomètre réel en pause'} color={activeTimer && !activeTimer.isPaused ? '#34d399' : '#fbbf24'} icon={Clock} />
                  {focusTaskObj && <span className="muted truncate" style={{ fontSize: 12 }}>{focusTaskObj.projectName ?? 'Sans projet'}</span>}
                </div>
              )}
              <div className="row wrap gap-8">
                {!running ? (
                  <button type="button" className="btn btn-primary grow" onClick={phase === 'break' ? () => setRunning(true) : (trackingStarted ? resumeFocus : startFocus)}><Play size={16} /> {phase === 'break' ? 'Démarrer la pause' : trackingStarted ? 'Reprendre' : 'Démarrer la concentration'}</button>
                ) : (
                  <button type="button" className="btn btn-secondary grow" onClick={pauseFocus}><Pause size={16} /> Mettre en pause</button>
                )}
                <button type="button" className="btn btn-ghost" onClick={resetFocus} title="Réinitialiser le minuteur"><RotateCcw size={15} /> Réinitialiser</button>
                {trackingStarted && (
                  <button type="button" className="btn btn-ghost danger" onClick={resetFocus} title="Arrêter la session et enregistrer le temps"><Square size={14} /> Arrêter</button>
                )}
              </div>
              <span className="muted" style={{ fontSize: 11.5 }}>{focusSessionsToday} session(s) de concentration enregistrée(s) aujourd’hui. Une pause est proposée automatiquement à la fin de chaque session.</span>
            </div>
          </div>
        </div>

        {/* Objectifs */}
        <div className="card span-6">
          <div className="row-between mb-12">
            <div className="card-title"><Target size={17} /> Objectifs</div>
            <div className="segmented">
              <button type="button" className={cx(objPeriod === 'day' && 'active')} onClick={() => setObjPeriod('day')}>Aujourd’hui</button>
              <button type="button" className={cx(objPeriod === 'week' && 'active')} onClick={() => setObjPeriod('week')}>Cette semaine</button>
            </div>
          </div>
          <p className="muted mb-12" style={{ fontSize: 12.5 }}>
            {objPeriod === 'day' ? `Objectifs du ${formatDate(today, settings.dateFormat)} (${periodObjectives.filter((o) => o.completed).length}/${periodObjectives.length} atteints).` : `Objectifs de la semaine du ${formatDate(weekStart, settings.dateFormat)} (${periodObjectives.filter((o) => o.completed).length}/${periodObjectives.length} atteints).`}
          </p>
          <div className="objective-list mb-12" style={{ maxHeight: 220, overflowY: 'auto' }}>
            {periodObjectives.length === 0 && <span className="muted" style={{ fontSize: 12.5 }}>Aucun objectif défini pour cette période.</span>}
            {periodObjectives.map((o) => (
              <div key={o.id} className={cx('objective-row', o.completed && 'is-done')}>
                <button type="button" className={cx('check-box', o.completed && 'checked')} onClick={() => toggleObjective(o)}>{o.completed && <Check size={12} />}</button>
                <span className="grow">{o.title}</span>
                {o.projectColor && <span className="project-dot" style={{ backgroundColor: o.projectColor }} title={o.projectName ?? ''} />}
                <button type="button" className="icon-btn subtle" onClick={() => deleteObjective(o)} aria-label="Supprimer l’objectif"><span style={{ fontSize: 14 }}>×</span></button>
              </div>
            ))}
          </div>
          <div className="row wrap gap-8">
            <div className="search-box grow" style={{ minWidth: 180 }}>
              <Target size={14} />
              <input className="input input-sm" placeholder={objPeriod === 'day' ? 'Ajouter un objectif du jour…' : 'Ajouter un objectif de la semaine…'} value={objTitle} onChange={(e) => setObjTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addObjective()} />
            </div>
            <select className="select input-sm" style={{ width: 160 }} value={objProject} onChange={(e) => setObjProject(e.target.value)}>
              <option value="">Sans projet</option>
              {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button type="button" className="btn btn-primary btn-sm" onClick={addObjective} disabled={!objTitle.trim()}><Plus size={14} /> Ajouter</button>
          </div>
        </div>
      </div>

      <div className="grid-12 mb-16">
        {/* Boîte de réception */}
        <div className="card span-4">
          <div className="row-between mb-8">
            <div className="card-title"><Inbox size={16} /> Boîte de réception</div>
            <span className="muted" style={{ fontSize: 12 }}>{inboxTasks.length} tâche(s)</span>
          </div>
          <p className="muted mb-12" style={{ fontSize: 12.5 }}>Capturez une tâche sans projet en un instant. Classez-la ensuite dans un projet en ouvrant sa fiche.</p>
          <div className="inline-add mb-12">
            <input className="input input-sm" placeholder="Capturer une tâche rapide…" value={inboxText} onChange={(e) => setInboxText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && captureInbox()} />
            <button type="button" className="btn btn-primary btn-sm" onClick={captureInbox} disabled={captureBusy || !inboxText.trim()}><Plus size={14} /></button>
          </div>
          <div className="stack gap-6" style={{ maxHeight: 230, overflowY: 'auto' }}>
            {inboxTasks.length === 0 && <span className="muted" style={{ fontSize: 12.5 }}>Boîte de réception vide. Tout est classé !</span>}
            {inboxTasks.map((t) => (
              <div key={t.id} className="objective-row">
                <button type="button" className="check-box" onClick={async () => { await api['tasks.updateStatus'](t.id, 'done'); await refresh(); await load(); }} title="Terminer"><Check size={12} /></button>
                <button type="button" className="row-link grow truncate" onClick={() => openTaskModal(t.id)}>{t.name}</button>
                <PriorityBadge priority={t.priority} dotOnly />
                <span className="muted" style={{ fontSize: 11 }}>{relativeDayLabel(t.dueDate)}</span>
              </div>
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-sm mt-8" onClick={() => navigate('tasks', { filter: 'open' })}>Ouvrir toutes les tâches</button>
        </div>

        {/* Idées */}
        <div className="card span-4">
          <div className="row-between mb-8">
            <div className="card-title"><Lightbulb size={16} /> Idées à développer</div>
            <span className="muted" style={{ fontSize: 12 }}>{ideas.length} idée(s)</span>
          </div>
          <p className="muted mb-12" style={{ fontSize: 12.5 }}>Notez une idée avant qu’elle ne s’échappe. Retrouvez-la dans « Notes et idées ».</p>
          <div className="inline-add mb-12">
            <input className="input input-sm" placeholder="Nouvelle idée…" value={ideaText} onChange={(e) => setIdeaText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && captureIdea()} />
            <button type="button" className="btn btn-primary btn-sm" onClick={captureIdea} disabled={captureBusy || !ideaText.trim()}><Plus size={14} /></button>
          </div>
          <div className="stack gap-6" style={{ maxHeight: 230, overflowY: 'auto' }}>
            {ideas.length === 0 && <span className="muted" style={{ fontSize: 12.5 }}>Aucune idée enregistrée pour l’instant.</span>}
            {ideas.slice(0, 8).map((idea) => (
              <button key={idea.id} type="button" className="idea-row" onClick={() => navigate('notes', { filter: `note:${idea.id}` })}>
                <Lightbulb size={13} className="warning" />
                <span className="grow truncate">{idea.title}</span>
                <span className="muted" style={{ fontSize: 11 }}>{formatDate(idea.updatedAt.slice(0, 10), settings.dateFormat)}</span>
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-sm mt-8" onClick={() => navigate('notes')}>Ouvrir les notes</button>
        </div>

        {/* Journal */}
        <div className="card span-4">
          <div className="row-between mb-8">
            <div className="card-title"><BookOpen size={16} /> Journal quotidien</div>
            <span className="muted" style={{ fontSize: 12 }}>{journals.length} entrée(s)</span>
          </div>
          <p className="muted mb-12" style={{ fontSize: 12.5 }}>Notez ce qui a avancé, ce qui a bloqué et ce que vous ferez demain. Les entrées du jour sont ajoutées à « Journal du {formatDate(today, settings.dateFormat)} ».</p>
          <textarea className="textarea" rows={4} placeholder="Votre bilan de la journée…" value={journalText} onChange={(e) => setJournalText(e.target.value)} />
          <button type="button" className="btn btn-primary btn-sm mt-8" onClick={saveJournal} disabled={captureBusy || !journalText.trim()} style={{ width: '100%' }}><BookOpen size={14} /> Enregistrer dans le journal du jour</button>
          <div className="stack gap-6 mt-12" style={{ maxHeight: 150, overflowY: 'auto' }}>
            {journals.slice(0, 4).map((j) => (
              <button key={j.id} type="button" className="idea-row" onClick={() => navigate('notes', { filter: `note:${j.id}` })}>
                <BookOpen size={13} className="accent" />
                <span className="grow truncate">{j.title}</span>
                <span className="muted" style={{ fontSize: 11 }}>{formatDate(j.updatedAt.slice(0, 10), settings.dateFormat)}</span>
              </button>
            ))}
            {journals.length === 0 && <span className="muted" style={{ fontSize: 12.5 }}>Aucune entrée de journal.</span>}
          </div>
        </div>
      </div>

      <div className="grid-12 mb-16">
        {/* Matrice d'Eisenhower */}
        <div className="card span-8">
          <div className="row-between mb-4">
            <div className="card-title"><Flame size={16} /> Matrice de priorisation d’Eisenhower</div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('tasks', { filter: 'open' })}>Toutes les tâches</button>
          </div>
          <p className="muted mb-12" style={{ fontSize: 12.5 }}>Classification automatique : « urgent » = priorité haute/urgente, en retard ou échéance sous 2 jours ; « important » = importance ≥ 4 ou priorité haute/urgente. Cliquez sur une tâche pour l’ouvrir.</p>
          <div className="eisenhower-grid">
            {([
              { key: 'do', title: 'Faire maintenant', sub: 'Urgent & important', color: '#ef4444', list: matrix.do },
              { key: 'plan', title: 'Planifier', sub: 'Important, pas urgent', color: '#60a5fa', list: matrix.plan },
              { key: 'delegate', title: 'Déléguer / regrouper', sub: 'Urgent, moins important', color: '#fbbf24', list: matrix.delegate },
              { key: 'drop', title: 'Éliminer ou plus tard', sub: 'Ni urgent ni important', color: '#94a3b8', list: matrix.drop },
            ] as const).map((q) => (
              <div key={q.key} className="eisenhower-cell" style={{ ['--q-color' as any]: q.color }}>
                <div className="row-between">
                  <div><b>{q.title}</b><span className="muted" style={{ fontSize: 11.5, display: 'block' }}>{q.sub}</span></div>
                  <span className="eisenhower-count" style={{ background: `${q.color}22`, color: q.color }}>{q.list.length}</span>
                </div>
                <div className="stack gap-4 mt-8">
                  {q.list.length === 0 && <span className="muted" style={{ fontSize: 12 }}>Aucune tâche.</span>}
                  {q.list.slice(0, 4).map((t) => (
                    <button key={t.id} type="button" className="eisenhower-task" onClick={() => openTaskModal(t.id)}>
                      <span className="grow truncate">{t.name}</span>
                      <span className="muted nowrap" style={{ fontSize: 11 }}>{relativeDayLabel(t.dueDate)}</span>
                    </button>
                  ))}
                  {q.list.length > 4 && <span className="muted" style={{ fontSize: 11.5 }}>+ {q.list.length - 4} autre(s) tâche(s)</span>}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="span-4 stack gap-14">
          {/* Tâches importantes */}
          <div className="card">
            <div className="card-title mb-8"><Star size={16} /> Tâches importantes</div>
            <div className="stack gap-6">
              {importantTasks.length === 0 && <span className="muted" style={{ fontSize: 12.5 }}>Aucune tâche à forte importance en cours.</span>}
              {importantTasks.map((t) => (
                <button key={t.id} type="button" className="idea-row" onClick={() => openTaskModal(t.id)}>
                  <PriorityBadge priority={t.priority} dotOnly />
                  <span className="grow truncate">{t.name}</span>
                  <span className={cx('nowrap', t.isOverdue && 'danger')} style={{ fontSize: 11 }}>{relativeDayLabel(t.dueDate)}</span>
                </button>
              ))}
            </div>
          </div>
          {/* Favoris et épinglés */}
          <div className="card">
            <div className="card-title mb-8"><Pin size={16} /> Favoris & projets épinglés</div>
            <div className="stack gap-6">
              {favoriteProjects.length === 0 && <span className="muted" style={{ fontSize: 12.5 }}>Marquez des projets comme favoris ou épinglez-les depuis « Mes projets » pour les retrouver ici.</span>}
              {favoriteProjects.map((p) => (
                <button key={p.id} type="button" className="idea-row" onClick={() => openProject(p.id)}>
                  <ProjectGlyph icon={p.icon} bare />
                  <span className="grow truncate">{p.name}</span>
                  {p.isPinned === 1 && <Pin size={12} className="accent" />}
                  {p.isFavorite === 1 && <Star size={12} className="warning" />}
                  <span className="muted" style={{ fontSize: 11.5 }}>{Math.round(p.progress)} %</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Historique de productivité */}
      {cockpit && (
        <div className="grid-12">
          <div className="card span-5">
            <div className="row-between mb-12">
              <div>
                <div className="card-title"><Zap size={16} /> Indicateur de productivité</div>
                <div className="card-subtitle">Score calculé sur les 7 derniers jours à partir de données réelles.</div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('cockpit')}>Détails dans le Cockpit</button>
            </div>
            <div className="row gap-18">
              <ProgressRing value={cockpit.productivity.score} size={118} stroke={10} label={`${cockpit.productivity.score}`} sublabel="Score / 100" />
              <div className="grow stack gap-8">
                {cockpit.productivity.breakdown.map((b) => (
                  <div key={b.key}>
                    <div className="row-between" style={{ fontSize: 12 }}><span className="soft">{b.label}</span><span className="muted">{b.measurable ? `${Math.round(b.raw)} % × ${b.weight}` : 'Non mesurable'}</span></div>
                    <ProgressBar value={b.raw} height={5} color={b.measurable ? 'var(--accent)' : '#64748b'} />
                  </div>
                ))}
              </div>
            </div>
            <div className="grid-auto-sm mt-12">
              <div className="review-kpi"><CircleCheck size={14} /><b>{cockpit.productivity.metrics.tasksDone7}</b><span>tâches terminées (7 j)</span></div>
              <div className="review-kpi"><Target size={14} /><b>{cockpit.productivity.metrics.objectivesDone}/{cockpit.productivity.metrics.objectivesTotal}</b><span>objectifs atteints</span></div>
              <div className="review-kpi"><Clock size={14} /><b>{formatMinutes(cockpit.productivity.metrics.minutesActual7)}</b><span>temps pointé (7 j)</span></div>
            </div>
          </div>
          <div className="card span-7">
            <div className="card-title mb-4"><TrendingUp size={16} /> Historique de productivité — 14 derniers jours</div>
            <div className="card-subtitle mb-8">Temps réellement travaillé par jour. La régularité est l’un des critères du score de productivité.</div>
            <ChartLegend items={[{ label: 'Temps travaillé', color: 'var(--accent)' }]} />
            <BarSeriesChart
              data={dailyTime}
              xKey="date"
              series={[{ key: 'Minutes', label: 'Temps travaillé', color: 'var(--accent)' }]}
              height={210}
              valueFormatter={(v) => formatMinutes(v)}
              xTickFormatter={(v) => formatDate(String(v)).slice(0, 5)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

void EmptyState;
void Spinner;
