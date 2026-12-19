import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock,
  Flag,
  FolderKanban,
  Search,
  SquareCheckBig,
} from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import type { Milestone, ProjectSummary, Task } from '@shared/types';
import {
  addDays,
  addMonths,
  dayLabel,
  dayShort,
  diffDays,
  formatDate,
  getMonthGrid,
  getWeekDates,
  monthLabel,
  monthShort,
  parseDate,
  relativeDayLabel,
  startOfMonth,
  startOfWeek,
  toDateStr,
  todayStr,
} from '@shared/date';
import { TASK_STATUSES, priorityColor } from '@shared/constants';
import { EmptyState, Pill, PriorityBadge, Spinner, cx } from './ui';

export type CalendarMode = 'day' | 'week' | 'month' | 'year' | 'chrono';

interface CalEvent {
  key: string;
  kind: 'task' | 'milestone' | 'project-start' | 'project-end';
  date: string;
  title: string;
  color: string;
  task?: Task;
  milestone?: Milestone;
  project?: ProjectSummary;
  meta?: string;
}

const MODES: { id: CalendarMode; label: string }[] = [
  { id: 'day', label: 'Jour' },
  { id: 'week', label: 'Semaine' },
  { id: 'month', label: 'Mois' },
  { id: 'year', label: 'Année' },
  { id: 'chrono', label: 'Chronologie' },
];

export function CalendarView({ projectId = null, initialMode = 'month' }: { projectId?: number | null; initialMode?: CalendarMode }) {
  const { dataVersion, refresh, toast, openTaskModal, openProject, settings, navigate } = useApp();
  const [mode, setMode] = useState<CalendarMode>(initialMode);
  const [cursor, setCursor] = useState(todayStr());
  const [tasks, setTasks] = useState<Task[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedProject, setSelectedProject] = useState<string>(projectId != null ? String(projectId) : 'all');
  const [search, setSearch] = useState('');
  const [hideDone, setHideDone] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);
  const [dragTaskId, setDragTaskId] = useState<number | null>(null);
  const draggedRef = useRef<number | null>(null);

  useEffect(() => {
    setSelectedProject(projectId != null ? String(projectId) : 'all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [t, m, p] = await Promise.all([api['tasks.list'](), api['milestones.list'](), api['projects.list']({ archived: 'active' })]);
        if (cancelled) return;
        setTasks(t);
        setMilestones(m);
        setProjects(p);
      } catch (e) {
        toast(errText(e), 'error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dataVersion, toast]);

  const pid = selectedProject === 'all' ? null : Number(selectedProject);

  const events = useMemo<CalEvent[]>(() => {
    const list: CalEvent[] = [];
    const q = search.trim().toLowerCase();
    for (const t of tasks) {
      if (pid != null && t.projectId !== pid) continue;
      if (hideDone && t.status === 'done') continue;
      if (q && !`${t.name} ${t.projectName ?? ''}`.toLowerCase().includes(q)) continue;
      if (t.dueDate) {
        list.push({
          key: `task-${t.id}`,
          kind: 'task',
          date: t.dueDate.slice(0, 10),
          title: t.name,
          color: t.status === 'done' ? '#34d399' : t.isOverdue ? '#ef4444' : t.projectColor ?? priorityColor(t.priority),
          task: t,
          meta: `${t.projectName ?? 'Réception'} · ${t.status === 'done' ? 'Terminée' : t.isOverdue ? 'En retard' : 'Échéance'}`,
        });
      } else if (t.startDate) {
        list.push({
          key: `task-start-${t.id}`,
          kind: 'task',
          date: t.startDate.slice(0, 10),
          title: `Début : ${t.name}`,
          color: t.projectColor ?? '#60a5fa',
          task: t,
          meta: `${t.projectName ?? 'Réception'} · Début`,
        });
      }
    }
    for (const m of milestones) {
      if (pid != null && m.projectId !== pid) continue;
      if (q && !`${m.name} ${m.projectName ?? ''}`.toLowerCase().includes(q)) continue;
      if (m.targetDate) {
        list.push({
          key: `milestone-${m.id}`,
          kind: 'milestone',
          date: m.targetDate.slice(0, 10),
          title: m.name,
          color: m.status === 'reached' ? '#34d399' : m.isLate ? '#ef4444' : '#f59e0b',
          milestone: m,
          meta: `${m.projectName ?? 'Projet'} · ${m.status === 'reached' ? 'Jalon atteint' : m.isLate ? 'Jalon en retard' : 'Jalon'}`,
        });
      }
    }
    for (const p of projects) {
      if (pid != null && p.id !== pid) continue;
      if (p.archived) continue;
      if (q && !p.name.toLowerCase().includes(q)) continue;
      if (p.startPlanned) list.push({ key: `pstart-${p.id}`, kind: 'project-start', date: p.startPlanned.slice(0, 10), title: `Début du projet : ${p.name}`, color: p.color, project: p, meta: 'Démarrage prévu' });
      if (p.endPlanned) list.push({ key: `pend-${p.id}`, kind: 'project-end', date: p.endPlanned.slice(0, 10), title: `Échéance du projet : ${p.name}`, color: p.color, project: p, meta: 'Fin prévue' });
    }
    return list.sort((a, b) => a.date.localeCompare(b.date));
  }, [tasks, milestones, projects, pid, search, hideDone]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    for (const e of events) {
      const arr = map.get(e.date) ?? [];
      arr.push(e);
      map.set(e.date, arr);
    }
    return map;
  }, [events]);

  const reschedule = async (taskId: number, newDate: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    const oldDue = task.dueDate ? task.dueDate.slice(0, 10) : null;
    if (oldDue === newDate) return;
    try {
      const patch: { id: number; name: string; dueDate: string; startDate?: string | null } = { id: task.id, name: task.name, dueDate: newDate };
      if (task.startDate && task.startDate.slice(0, 10) > newDate) patch.startDate = newDate;
      if (!task.dueDate && task.startDate) {
        // La tâche n'avait qu'une date de début : la déplacer décale le début.
        patch.startDate = newDate;
        delete (patch as any).dueDate;
        await api['tasks.save']({ id: task.id, name: task.name, startDate: newDate });
      } else {
        await api['tasks.save'](patch);
      }
      await refresh();
      const list = await api['tasks.list']();
      setTasks(list);
      toast(`« ${task.name} » déplacée au ${formatDate(newDate, settings.dateFormat)}.`, 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const onDropDate = async (e: React.DragEvent, date: string) => {
    e.preventDefault();
    setDragOverDate(null);
    const id = draggedRef.current ?? Number(e.dataTransfer.getData('text/plain'));
    draggedRef.current = null;
    setDragTaskId(null);
    if (id) await reschedule(id, date);
  };

  const openEvent = (ev: CalEvent) => {
    if (ev.kind === 'task' && ev.task) openTaskModal(ev.task.id);
    else if (ev.kind === 'milestone' && ev.milestone) navigate('goals', { projectId: ev.milestone.projectId, filter: `goal:${ev.milestone.id}` });
    else if (ev.project) openProject(ev.project.id);
  };

  const dragProps = (ev: CalEvent) => {
    if (ev.kind !== 'task' || !ev.task) return {};
    return {
      draggable: true,
      onDragStart: (e: React.DragEvent) => {
        e.stopPropagation();
        draggedRef.current = ev.task!.id;
        setDragTaskId(ev.task!.id);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(ev.task!.id));
      },
      onDragEnd: () => {
        draggedRef.current = null;
        setDragTaskId(null);
        setDragOverDate(null);
      },
    };
  };

  const dropProps = (date: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!draggedRef.current) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (dragOverDate !== date) setDragOverDate(date);
    },
    onDragLeave: () => {
      setDragOverDate((d) => (d === date ? null : d));
    },
    onDrop: (e: React.DragEvent) => void onDropDate(e, date),
  });

  const navigateDir = (dir: number) => {
    if (mode === 'day' || mode === 'chrono') setCursor(addDays(cursor, dir));
    else if (mode === 'week') setCursor(addDays(cursor, 7 * dir));
    else if (mode === 'month') setCursor(addMonths(startOfMonth(cursor), dir));
    else setCursor(`${Number(cursor.slice(0, 4)) + dir}-01-01`);
  };

  const today = todayStr();
  const cur = parseDate(cursor) ?? new Date();

  const title = (() => {
    if (mode === 'day') return `${dayLabel(cur.getDay())} ${cur.getDate()} ${monthLabel(cur.getMonth())} ${cur.getFullYear()}`.replace(/^./, (c) => c.toUpperCase());
    if (mode === 'week') {
      const start = startOfWeek(cursor, settings.weekStart);
      const end = addDays(start, 6);
      return `${formatDate(start, settings.dateFormat)} → ${formatDate(end, settings.dateFormat)}`;
    }
    if (mode === 'month') return `${monthLabel(cur.getMonth()).replace(/^./, (c) => c.toUpperCase())} ${cur.getFullYear()}`;
    if (mode === 'year') return String(cur.getFullYear());
    return 'Chronologie des événements';
  })();

  const renderEventChip = (ev: CalEvent, compact = false) => (
    <button
      key={ev.key}
      type="button"
      className={cx('cal-event', `cal-event-${ev.kind}`, ev.task?.status === 'done' && 'is-done', dragTaskId === ev.task?.id && 'dragging', compact && 'compact')}
      style={{ ['--ev-color' as any]: ev.color }}
      title={`${ev.title} — ${ev.meta ?? ''}`}
      onClick={(e) => { e.stopPropagation(); openEvent(ev); }}
      {...dragProps(ev)}
    >
      {ev.kind === 'milestone' ? <Flag size={10} /> : ev.kind === 'task' ? <SquareCheckBig size={10} /> : <FolderKanban size={10} />}
      <span className="truncate">{ev.title}</span>
    </button>
  );

  const dayCell = (date: string, inMonth = true, tall = false) => {
    const list = eventsByDate.get(date) ?? [];
    const isToday = date === today;
    return (
      <div
        key={date}
        className={cx('cal-day', !inMonth && 'other-month', isToday && 'today', dragOverDate === date && 'drag-over', tall && 'tall')}
        onClick={() => { setCursor(date); if (!tall && mode !== 'day') { setMode('day'); } }}
        {...dropProps(date)}
      >
        <div className="cal-day-head">
          <span className="cal-day-num">{parseDate(date)?.getDate()}</span>
          {isToday && <span className="cal-today-tag">Aujourd’hui</span>}
          {list.length > 0 && <span className="cal-day-count">{list.length}</span>}
        </div>
        <div className="cal-day-events">
          {list.slice(0, tall ? 50 : mode === 'week' ? 8 : 3).map((ev) => renderEventChip(ev, mode !== 'week' && !tall))}
          {!tall && list.length > 3 && mode === 'month' && <span className="cal-more">+{list.length - 3} autre(s)</span>}
        </div>
      </div>
    );
  };

  if (loading) return <Spinner label="Chargement du calendrier…" />;

  const weekStart = startOfWeek(cursor, settings.weekStart);
  const weekDates = getWeekDates(weekStart);
  const monthGrid = getMonthGrid(cur.getFullYear(), cur.getMonth(), settings.weekStart);
  const weekDayNames = Array.from({ length: 7 }, (_, i) => dayShort((settings.weekStart + i) % 7));

  const chronoEvents = events.filter((e) => {
    if (mode === 'chrono' && cursor === today) return true;
    return true;
  });

  return (
    <div className="calendar-view">
      <div className="cal-toolbar">
        <div className="row gap-6">
          <button type="button" className="icon-btn" onClick={() => navigateDir(-1)} aria-label="Précédent"><ChevronLeft size={17} /></button>
          <button type="button" className="icon-btn" onClick={() => navigateDir(1)} aria-label="Suivant"><ChevronRight size={17} /></button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCursor(today)}>Aujourd’hui</button>
        </div>
        <h2 className="cal-title">{title}</h2>
        <div className="row wrap gap-8">
          <div className="search-box" style={{ width: 190 }}>
            <Search size={13} />
            <input className="input input-sm" placeholder="Filtrer les événements…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {projectId == null && (
            <select className="select input-sm" style={{ width: 190 }} value={selectedProject} onChange={(e) => setSelectedProject(e.target.value)}>
              <option value="all">Tous les projets</option>
              {projects.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <label className="checkbox-row" title="Masquer les tâches terminées">
            <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} /> Masquer terminées
          </label>
          <div className="segmented">
            {MODES.map((m) => (
              <button key={m.id} type="button" className={cx(mode === m.id && 'active')} onClick={() => setMode(m.id)}>{m.label}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="cal-legend">
        <span><i style={{ background: '#60a5fa' }} /> Tâche</span>
        <span><i style={{ background: '#f59e0b' }} /> Jalon</span>
        <span><i style={{ background: '#2dd4bf' }} /> Projet</span>
        <span><i style={{ background: '#ef4444' }} /> Retard</span>
        <span className="muted">Astuce : glissez-déposez une tâche sur un jour pour la replanifier.</span>
      </div>

      {mode === 'day' && (
        <div className="cal-day-view">
          <div className="cal-day-main">
            {dayCell(cursor, true, true)}
            {(eventsByDate.get(cursor) ?? []).length === 0 && (
              <EmptyState compact icon={CalendarDays} title="Aucun événement ce jour" text="Glissez une tâche ici pour la planifier à cette date, ou créez une nouvelle tâche." />
            )}
          </div>
          <aside className="cal-day-side card">
            <div className="card-title mb-8"><Clock size={15} /> Événements du jour</div>
            {(eventsByDate.get(cursor) ?? []).length === 0 ? <p className="muted" style={{ fontSize: 12.5 }}>Rien de prévu.</p> : (
              <div className="stack gap-8">
                {(eventsByDate.get(cursor) ?? []).map((ev) => (
                  <button key={ev.key} type="button" className="cal-agenda-item" onClick={() => openEvent(ev)} style={{ ['--ev-color' as any]: ev.color }}>
                    <span className="cal-agenda-dot" />
                    <span className="grow">
                      <b className="truncate" style={{ display: 'block' }}>{ev.title}</b>
                      <span className="muted" style={{ fontSize: 11.5 }}>{ev.meta}</span>
                    </span>
                    {ev.task && <PriorityBadge priority={ev.task.priority} dotOnly />}
                  </button>
                ))}
              </div>
            )}
            <button type="button" className="btn btn-secondary btn-sm mt-12" style={{ width: '100%' }} onClick={() => openTaskModal(null, { dueDate: cursor, projectId: pid })}><SquareCheckBig size={14} /> Nouvelle tâche à cette date</button>
          </aside>
        </div>
      )}

      {mode === 'week' && (
        <div className="cal-week">
          {weekDates.map((d, i) => {
            const dayEvents = eventsByDate.get(d) ?? [];
            return (
              <div key={d} className={cx('cal-week-col', d === today && 'today', dragOverDate === d && 'drag-over')} {...dropProps(d)}>
                <div className="cal-week-head" onClick={() => { setCursor(d); setMode('day'); }}>
                  <span className="muted">{weekDayNames[i]}</span>
                  <b className={cx(d === today && 'today-num')}>{parseDate(d)?.getDate()}</b>
                  <span className="muted" style={{ fontSize: 10.5 }}>{monthShort((parseDate(d) ?? new Date()).getMonth())}</span>
                </div>
                <div className="cal-week-body">
                  {dayEvents.map((ev) => renderEventChip(ev))}
                  {dayEvents.length === 0 && <span className="cal-empty-hint">—</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mode === 'month' && (
        <div className="cal-month">
          <div className="cal-month-head">
            {weekDayNames.map((d) => <div key={d} className="cal-weekday">{d}</div>)}
          </div>
          <div className="cal-month-grid">
            {monthGrid.map((d) => dayCell(d, d.slice(0, 7) === cursor.slice(0, 7)))}
          </div>
        </div>
      )}

      {mode === 'year' && (
        <div className="cal-year">
          {Array.from({ length: 12 }, (_, m) => {
            const first = `${cur.getFullYear()}-${String(m + 1).padStart(2, '0')}-01`;
            const grid = getMonthGrid(cur.getFullYear(), m, settings.weekStart);
            return (
              <div key={m} className="card cal-mini-month">
                <button type="button" className="cal-mini-title" onClick={() => { setCursor(first); setMode('month'); }}>
                  {monthLabel(m).replace(/^./, (c) => c.toUpperCase())}
                </button>
                <div className="cal-mini-grid">
                  {Array.from({ length: 7 }, (_, i) => <span key={i} className="cal-mini-wd">{dayShort((settings.weekStart + i) % 7).slice(0, 2)}</span>)}
                  {grid.map((d) => {
                    const inMonth = d.slice(0, 7) === first.slice(0, 7);
                    const count = (eventsByDate.get(d) ?? []).length;
                    const hasTask = (eventsByDate.get(d) ?? []).some((e) => e.kind === 'task');
                    const hasMilestone = (eventsByDate.get(d) ?? []).some((e) => e.kind === 'milestone');
                    return (
                      <button
                        key={d}
                        type="button"
                        className={cx('cal-mini-day', !inMonth && 'out', d === today && 'today')}
                        onClick={() => { setCursor(d); setMode('day'); }}
                        title={`${formatDate(d)} — ${count} événement(s)`}
                      >
                        {inMonth ? parseDate(d)?.getDate() : ''}
                        {count > 0 && <span className="cal-dots">{hasMilestone ? <i style={{ background: '#f59e0b' }} /> : null}{hasTask ? <i style={{ background: '#2dd4bf' }} /> : null}{!hasMilestone && !hasTask ? <i style={{ background: '#60a5fa' }} /> : null}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mode === 'chrono' && (
        <div className="card cal-chrono">
          {chronoEvents.length === 0 ? (
            <EmptyState icon={CalendarDays} title="Aucun événement" text="Ajoutez des échéances à vos tâches, des jalons et des dates de projet pour alimenter la chronologie." />
          ) : (
            <div className="cal-chrono-list">
              {chronoEvents.map((ev, idx) => {
                const prev = idx > 0 ? chronoEvents[idx - 1].date : null;
                const delta = prev ? diffDays(prev, ev.date) : 0;
                const evDate = parseDate(ev.date);
                return (
                  <React.Fragment key={ev.key}>
                    {(idx === 0 || delta !== 0) && (
                      <div className={cx('cal-chrono-date', ev.date < today && 'past', ev.date === today && 'today')}>
                        <span className="cal-chrono-daynum">{evDate?.getDate()}</span>
                        <span>{dayLabel(evDate?.getDay() ?? 0)} {monthLabel(evDate?.getMonth() ?? 0)} {evDate?.getFullYear()}</span>
                        {ev.date === today && <span className="cal-today-tag">Aujourd’hui</span>}
                        {ev.date < today && <span className="muted" style={{ fontSize: 11 }}>· {relativeDayLabel(ev.date)}</span>}
                      </div>
                    )}
                    <button type="button" className={cx('cal-chrono-item', ev.task?.status === 'done' && 'is-done')} onClick={() => openEvent(ev)} style={{ ['--ev-color' as any]: ev.color }} {...dragProps(ev)}>
                      <span className="cal-chrono-dot" />
                      <span className="grow">
                        <b>{ev.title}</b>
                        <span className="muted" style={{ display: 'block', fontSize: 12 }}>{ev.meta}</span>
                      </span>
                      {ev.task?.status === 'done' && <Pill label="Terminée" color="#34d399" icon={CircleCheck} />}
                      {ev.kind === 'task' && ev.task && <span className="muted" style={{ fontSize: 11.5 }}>{ev.task.projectName ?? ''}</span>}
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

void TASK_STATUSES;
void toDateStr;
