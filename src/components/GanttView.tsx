import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Flag,
  FolderKanban,
  Layers,
  SquareCheckBig,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import type { Phase, ProjectSummary, Task } from '@shared/types';
import {
  addDays,
  dayShort,
  diffDays,
  formatDate,
  monthLabel,
  relativeDayLabel,
  todayStr,
} from '@shared/date';
import { EmptyState, Spinner, cx } from './ui';

const ROW_H = 40;
const LEFT_W = 280;
const HEAD_H = 58;
const ZOOMS = [20, 30, 44, 60];

interface GanttRow {
  id: string;
  kind: 'project' | 'phase' | 'task';
  depth: number;
  label: string;
  sublabel?: string;
  start: string;
  end: string;
  progress: number;
  color: string;
  task?: Task;
  projectId?: number;
  overdue?: boolean;
  critical?: boolean;
}

export function GanttView({ projectId = null }: { projectId?: number | null }) {
  const { dataVersion, refresh, toast, confirm, openTaskModal, openProject, settings } = useApp();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [phases, setPhases] = useState<(Phase & { projectName?: string })[]>([]);
  const [loading, setLoading] = useState(true);
  const [zoomIdx, setZoomIdx] = useState(1);
  const [showDone, setShowDone] = useState(true);
  const [showCritical, setShowCritical] = useState(true);
  const [showDeps, setShowDeps] = useState(true);
  const [preview, setPreview] = useState<{ taskId: number; start: string; end: string } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const suppressClickRef = useRef(false);
  const dayW = ZOOMS[zoomIdx];

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const [t, p, ph] = await Promise.all([
        api['tasks.list'](projectId != null ? { projectId } : undefined),
        api['projects.list']({ archived: 'all' }),
        api['phases.listAll'](),
      ]);
      setTasks(t);
      setProjects(p.filter((x) => !x.deletedAt));
      setPhases(ph);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(tasks.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion, projectId]);

  const unscheduledCount = useMemo(() => {
    return tasks.filter((t) => !t.archived && !t.startDate && !t.dueDate && (showDone || t.status !== 'done')).length;
  }, [tasks, showDone]);

  const rows = useMemo<GanttRow[]>(() => {
    const out: GanttRow[] = [];
    const eligible = tasks.filter((t) => !t.archived && (showDone || t.status !== 'done') && (t.startDate || t.dueDate));
    const startOf = (t: Task) => (t.startDate ?? t.dueDate ?? '').slice(0, 10);
    const endOf = (t: Task) => (t.dueDate ?? t.startDate ?? '').slice(0, 10);
    const projectById = new Map(projects.map((p) => [p.id, p]));

    const addTaskTree = (list: Task[], depthBase: number, color: string) => {
      const inGroup = new Map(list.map((t) => [t.id, t]));
      const children = new Map<number, Task[]>();
      const roots: Task[] = [];
      for (const t of list) {
        if (t.parentId && inGroup.has(t.parentId) && t.parentId !== t.id) {
          const arr = children.get(t.parentId) ?? [];
          arr.push(t);
          children.set(t.parentId, arr);
        } else {
          roots.push(t);
        }
      }
      const byStart = (a: Task, b: Task) => startOf(a).localeCompare(startOf(b)) || a.id - b.id;
      roots.sort(byStart);
      const walk = (t: Task, depth: number) => {
        const s = startOf(t);
        const e = endOf(t) < s ? s : endOf(t);
        out.push({
          id: `task-${t.id}`,
          kind: 'task',
          depth,
          label: t.name,
          sublabel: `${t.projectName ?? ''}${t.phaseName ? ` · ${t.phaseName}` : ''}${t.isOverdue && t.status !== 'done' ? ' · En retard' : ''}${t.status === 'done' ? ' · Terminée' : ''}`,
          start: s,
          end: e,
          progress: t.progress,
          color: t.status === 'done' ? '#34d399' : color,
          task: t,
          projectId: t.projectId ?? undefined,
          overdue: Boolean(t.isOverdue && t.status !== 'done'),
        });
        for (const c of (children.get(t.id) ?? []).sort(byStart)) walk(c, depth + 1);
      };
      for (const r of roots) walk(r, depthBase);
    };

    if (projectId != null) {
      const p = projectById.get(projectId);
      if (p) {
        const s = (p.startPlanned ?? (eligible.length ? eligible.map(startOf).sort()[0] : p.createdAt.slice(0, 10))).slice(0, 10);
        const e = (p.endPlanned ?? (eligible.length ? eligible.map(endOf).sort().reverse()[0] : s)).slice(0, 10);
        out.push({ id: `project-${p.id}`, kind: 'project', depth: 0, label: p.name, sublabel: `Projet · ${p.status === 'done' ? 'Terminé' : `${Math.round(p.progress)} %`}`, start: s, end: e < s ? s : e, progress: p.progress, color: p.color, projectId: p.id, overdue: p.isLate });
      }
      const pPhases = phases.filter((ph) => ph.projectId === projectId).sort((a, b) => a.position - b.position);
      const knownPhaseIds = new Set(pPhases.map((ph) => ph.id));
      const groups: { id: number | null; name: string; color: string; list: Task[] }[] = pPhases.map((ph) => ({ id: ph.id, name: ph.name, color: ph.color || '#8a8a92', list: [] }));
      const noPhase: Task[] = [];
      for (const t of eligible) {
        if (t.phaseId != null && knownPhaseIds.has(t.phaseId)) groups.find((g) => g.id === t.phaseId)!.list.push(t);
        else noPhase.push(t);
      }
      if (noPhase.length > 0) groups.push({ id: null, name: 'Sans phase', color: p?.color ?? '#3f3f46', list: noPhase });
      for (const g of groups) {
        if (g.list.length === 0) continue;
        const gs = g.list.map(startOf).sort()[0];
        const ge = g.list.map(endOf).sort().reverse()[0];
        const avg = Math.round(g.list.reduce((s, t) => s + t.progress, 0) / g.list.length);
        out.push({ id: `phase-${g.id ?? 'none'}`, kind: 'phase', depth: 0, label: g.name, sublabel: `${g.list.length} tâche(s) · ${avg} %`, start: gs, end: ge < gs ? gs : ge, progress: avg, color: g.color, projectId });
        addTaskTree(g.list, 1, g.color === '#8a8a92' ? p?.color ?? '#3f3f46' : g.color);
      }
    } else {
      const groupsByProject = new Map<string, Task[]>();
      for (const t of eligible) {
        const key = t.projectId != null ? String(t.projectId) : 'inbox';
        const arr = groupsByProject.get(key) ?? [];
        arr.push(t);
        groupsByProject.set(key, arr);
      }
      const orderedProjects = projects
        .filter((p) => !p.archived && (groupsByProject.has(String(p.id)) || p.startPlanned || p.endPlanned))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      for (const p of orderedProjects) {
        const list = groupsByProject.get(String(p.id)) ?? [];
        const s = (p.startPlanned ?? (list.length ? list.map(startOf).sort()[0] : p.createdAt.slice(0, 10))).slice(0, 10);
        const e = (p.endPlanned ?? (list.length ? list.map(endOf).sort().reverse()[0] : s)).slice(0, 10);
        if (list.length === 0 && !p.startPlanned && !p.endPlanned) continue;
        out.push({ id: `project-${p.id}`, kind: 'project', depth: 0, label: p.name, sublabel: `Projet · ${Math.round(p.progress)} %`, start: s, end: e < s ? s : e, progress: p.progress, color: p.color, projectId: p.id, overdue: p.isLate });
        addTaskTree(list, 1, p.color);
      }
      const inbox = groupsByProject.get('inbox') ?? [];
      if (inbox.length > 0) {
        const s = inbox.map(startOf).sort()[0];
        const e = inbox.map(endOf).sort().reverse()[0];
        out.push({ id: 'inbox', kind: 'phase', depth: 0, label: 'Boîte de réception', sublabel: `${inbox.length} tâche(s)`, start: s, end: e < s ? s : e, progress: 0, color: '#8a8a92' });
        addTaskTree(inbox, 1, '#8a8a92');
      }
    }
    return out;
  }, [tasks, projects, phases, projectId, showDone]);

  const range = useMemo(() => {
    if (rows.length === 0) return null;
    let min = rows[0].start;
    let max = rows[0].end;
    for (const r of rows) {
      if (r.start < min) min = r.start;
      if (r.end > max) max = r.end;
    }
    const start = addDays(min, -3);
    let end = addDays(max, 4);
    const minDays = 21;
    if (diffDays(start, end) + 1 < minDays) end = addDays(start, minDays - 1);
    return { start, end, totalDays: diffDays(start, end) + 1 };
  }, [rows]);

  const criticalSet = useMemo(() => {
    const scheduled = rows.filter((r) => r.kind === 'task' && r.task).map((r) => r.task!);
    const byId = new Map(scheduled.map((t) => [t.id, t]));
    if (byId.size === 0) return new Set<number>();
    const duration = (t: Task) => Math.max(1, diffDays((t.startDate ?? t.dueDate ?? '').slice(0, 10), (t.dueDate ?? t.startDate ?? '').slice(0, 10)) + 1);
    const memo = new Map<number, { len: number; path: number[] }>();
    const visiting = new Set<number>();
    const best = (id: number): { len: number; path: number[] } => {
      const cached = memo.get(id);
      if (cached) return cached;
      const t = byId.get(id)!;
      if (visiting.has(id)) return { len: duration(t), path: [id] };
      visiting.add(id);
      let bestPred: { len: number; path: number[] } | null = null;
      for (const dep of t.dependsOn ?? []) {
        if (!byId.has(dep)) continue;
        const cand = best(dep);
        if (!bestPred || cand.len > bestPred.len) bestPred = cand;
      }
      visiting.delete(id);
      const res = { len: (bestPred?.len ?? 0) + duration(t), path: [...(bestPred?.path ?? []), id] };
      memo.set(id, res);
      return res;
    };
    let longest: { len: number; path: number[] } = { len: 0, path: [] };
    for (const t of scheduled) {
      const cand = best(t.id);
      if (cand.len > longest.len) longest = cand;
    }
    return new Set(longest.path);
  }, [rows]);

  const rowIndexByTask = useMemo(() => {
    const map = new Map<number, number>();
    rows.forEach((r, i) => {
      if (r.kind === 'task' && r.task) map.set(r.task.id, i);
    });
    return map;
  }, [rows]);

  const timelineKey = range ? `${range.start}-${range.totalDays}-${dayW}-${projectId ?? 'all'}` : '';
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !range) return;
    const today = todayStr();
    const offset = diffDays(range.start, today) * dayW;
    if (offset < 0 || offset > range.totalDays * dayW) el.scrollLeft = 0;
    else el.scrollLeft = Math.max(0, offset - 220);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timelineKey]);

  const days = useMemo(() => {
    if (!range) return [];
    return Array.from({ length: range.totalDays }, (_, i) => addDays(range.start, i));
  }, [range]);

  const months = useMemo(() => {
    const out: { key: string; label: string; count: number }[] = [];
    for (const d of days) {
      const key = d.slice(0, 7);
      const last = out[out.length - 1];
      if (last && last.key === key) last.count += 1;
      else {
        const dt = new Date(`${d}T00:00:00`);
        out.push({ key, label: `${monthLabel(dt.getMonth())} ${dt.getFullYear()}`, count: 1 });
      }
    }
    return out;
  }, [days]);

  const startDrag = (e: React.PointerEvent, row: GanttRow, mode: 'move' | 'resize-l' | 'resize-r') => {
    if (row.kind !== 'task' || !row.task) return;
    e.preventDefault();
    e.stopPropagation();
    const task = row.task;
    const startX = e.clientX;
    const origStart = row.start;
    const origEnd = row.end;
    let latest = { start: origStart, end: origEnd };
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      const delta = Math.round((ev.clientX - startX) / dayW);
      if (delta === 0) {
        setPreview(null);
        return;
      }
      moved = true;
      if (mode === 'move') {
        latest = { start: addDays(origStart, delta), end: addDays(origEnd, delta) };
      } else if (mode === 'resize-l') {
        const ns = addDays(origStart, delta);
        latest = { start: ns <= origEnd ? ns : origEnd, end: origEnd };
      } else {
        const ne = addDays(origEnd, delta);
        latest = { start: origStart, end: ne >= origStart ? ne : origStart };
      }
      setPreview({ taskId: task.id, ...latest });
    };
    const onUp = async () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setPreview(null);
      if (!moved || (latest.start === origStart && latest.end === origEnd)) return;
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 80);
      try {
        await api['tasks.save']({ id: task.id, name: task.name, startDate: latest.start, dueDate: latest.end });
        toast(`« ${task.name} » replanifiée : ${formatDate(latest.start, settings.dateFormat)} → ${formatDate(latest.end, settings.dateFormat)}.`, 'success');
        await refresh();
        await load();
      } catch (err) {
        toast(errText(err), 'error');
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const rowDates = (row: GanttRow) => {
    if (row.task && preview && preview.taskId === row.task.id) return { start: preview.start, end: preview.end };
    return { start: row.start, end: row.end };
  };

  const onRowClick = async (row: GanttRow) => {
    if (row.kind === 'task' && row.task) openTaskModal(row.task.id);
    else if (row.kind === 'project' && row.projectId != null) openProject(row.projectId);
    else if (row.kind === 'phase' && row.projectId != null) {
      openProject(row.projectId);
    }
  };

  if (loading && rows.length === 0 && tasks.length === 0) return <Spinner label="Chargement du diagramme de Gantt…" />;

  const today = todayStr();
  const totalWidth = range ? range.totalDays * dayW : 0;
  const bodyHeight = rows.length * ROW_H;
  const todayIdx = range ? diffDays(range.start, today) : -1;

  return (
    <div className="gantt-wrap">
      <div className="gantt-toolbar">
        <div className="row wrap gap-14">
          <label className="checkbox-row"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Afficher les tâches terminées</label>
          <label className="checkbox-row"><input type="checkbox" checked={showDeps} onChange={(e) => setShowDeps(e.target.checked)} /> Dépendances</label>
          <label className="checkbox-row" title="Chemin critique : chaîne de tâches la plus longue, calculée à partir des durées et des dépendances."><input type="checkbox" checked={showCritical} onChange={(e) => setShowCritical(e.target.checked)} /> Chemin critique ({criticalSet.size})</label>
        </div>
        <div className="gantt-legend">
          <span><i className="gantt-swatch planned" /> Prévu</span>
          <span><i className="gantt-swatch actual" /> Avancement réel</span>
          <span><i className="gantt-swatch critical" /> Chemin critique</span>
          <span><i className="gantt-swatch overdue" /> Retard</span>
        </div>
        <div className="row gap-6" style={{ marginLeft: 'auto' }}>
          <button type="button" className="icon-btn" onClick={() => setZoomIdx((z) => Math.max(0, z - 1))} disabled={zoomIdx === 0} title="Dézoomer"><ZoomOut size={16} /></button>
          <span className="muted" style={{ fontSize: 12, minWidth: 48, textAlign: 'center' }}>{dayW} px/j</span>
          <button type="button" className="icon-btn" onClick={() => setZoomIdx((z) => Math.min(ZOOMS.length - 1, z + 1))} disabled={zoomIdx === ZOOMS.length - 1} title="Zoomer"><ZoomIn size={16} /></button>
        </div>
      </div>

      {unscheduledCount > 0 && (
        <div className="info-box mb-12">
          <CircleAlert size={15} />
          <div>{unscheduledCount} tâche(s) sans date de début ni échéance ne figurent pas dans le Gantt. Ouvrez-les pour les planifier.</div>
        </div>
      )}

      {!range || rows.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={CalendarRange}
            title="Aucune tâche planifiée à afficher"
            text="Le diagramme de Gantt se construit automatiquement dès que vos tâches ont une date de début ou une échéance. Ajoutez des dates à vos tâches ou créez-en une nouvelle."
            action={<button type="button" className="btn btn-primary" onClick={() => openTaskModal(null, projectId != null ? { projectId } : undefined)}><SquareCheckBig size={15} /> Planifier une tâche</button>}
          />
        </div>
      ) : (
        <div className="card gantt-card">
          <div className="gantt-scroll">
            <div className="gantt-left" style={{ width: LEFT_W }}>
              <div className="gantt-left-head" style={{ height: HEAD_H }}>
                <div className="row gap-6"><Layers size={14} /> Tâches, phases & projets</div>
                <span className="muted" style={{ fontSize: 11 }}>{rows.filter((r) => r.kind === 'task').length} tâche(s) planifiée(s)</span>
              </div>
              <div className="gantt-left-rows">
                {rows.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    className={cx('gantt-left-row', `kind-${row.kind}`, row.critical && showCritical && 'critical')}
                    style={{ height: ROW_H, paddingLeft: 12 + row.depth * 16 }}
                    onClick={() => onRowClick(row)}
                    title={row.label}
                  >
                    {row.kind === 'project' ? <FolderKanban size={13} /> : row.kind === 'phase' ? <Flag size={13} /> : <span className="project-dot" style={{ backgroundColor: row.critical && showCritical ? 'var(--danger)' : 'var(--text-muted)' }} />}
                    <span className="grow">
                      <span className="truncate gantt-row-label">{row.label}</span>
                      {row.sublabel && row.kind === 'task' && <span className="gantt-row-sub truncate">{row.sublabel}</span>}
                    </span>
                    <span className="gantt-row-pct">{Math.round(row.progress)} %</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="gantt-right" ref={scrollRef}>
              <div className="gantt-timeline" style={{ width: totalWidth }}>
                <div className="gantt-head" style={{ height: HEAD_H }}>
                  <div className="gantt-months">
                    {months.map((m) => (
                      <div key={m.key} className="gantt-month" style={{ width: m.count * dayW }}>{m.label}</div>
                    ))}
                  </div>
                  <div className="gantt-days">
                    {days.map((d) => {
                      const dt = new Date(`${d}T00:00:00`);
                      const weekend = dt.getDay() === 0 || dt.getDay() === 6;
                      return (
                        <div key={d} className={cx('gantt-day', weekend && 'weekend', d === today && 'today')} style={{ width: dayW }}>
                          {dayW >= 28 && <span className="gantt-wd">{dayShort(dt.getDay()).slice(0, 2)}</span>}
                          <span>{dt.getDate()}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="gantt-body" style={{ height: bodyHeight, width: totalWidth }}>
                  {days.map((d, i) => {
                    const dt = new Date(`${d}T00:00:00`);
                    const weekend = dt.getDay() === 0 || dt.getDay() === 6;
                    return <div key={d} className={cx('gantt-day-col', weekend && 'weekend', d === today && 'today')} style={{ left: i * dayW, width: dayW }} />;
                  })}
                  {todayIdx >= 0 && todayIdx < (range?.totalDays ?? 0) && (
                    <div className="gantt-today-line" style={{ left: todayIdx * dayW + dayW / 2 }}>
                      <span>Aujourd’hui</span>
                    </div>
                  )}

                  {rows.map((row, idx) => {
                    const { start, end } = rowDates(row);
                    const left = diffDays(range!.start, start) * dayW;
                    const span = Math.max(1, diffDays(start, end) + 1);
                    const width = Math.max(dayW, span * dayW);
                    const isTask = row.kind === 'task';
                    const isCritical = Boolean(row.critical && showCritical);
                    return (
                      <div key={row.id} className="gantt-row-layer" style={{ top: idx * ROW_H, height: ROW_H }}>
                        <div
                          className={cx(
                            'gantt-bar',
                            `kind-${row.kind}`,
                            row.overdue && 'overdue',
                            isCritical && 'critical',
                            preview?.taskId === row.task?.id && 'dragging',
                          )}
                          style={{ left, width, ['--bar-color' as any]: row.overdue ? 'var(--danger)' : 'var(--ink)' }}
                          title={`${row.label}\n${formatDate(start, settings.dateFormat)} → ${formatDate(end, settings.dateFormat)}\nAvancement : ${Math.round(row.progress)} %${row.overdue ? '\nEn retard' : ''}${row.critical ? '\nSur le chemin critique' : ''}`}
                          onPointerDown={(e) => {
                            if (!isTask) return;
                            if ((e.target as HTMLElement).classList.contains('gantt-handle')) return;
                            startDrag(e, row, 'move');
                          }}
                          onClick={() => {
                            if (suppressClickRef.current) return;
                            if (isTask && row.task) openTaskModal(row.task.id);
                          }}
                        >
                          <div className="gantt-bar-fill" style={{ width: `${Math.max(0, Math.min(100, row.progress))}%` }} />
                          {width >= 64 && <span className="gantt-bar-label">{Math.round(row.progress)} %</span>}
                          {isTask && (
                            <>
                              <span
                                className="gantt-handle left"
                                title="Glisser pour changer la date de début"
                                onPointerDown={(e) => startDrag(e, row, 'resize-l')}
                              />
                              <span
                                className="gantt-handle right"
                                title="Glisser pour changer la date de fin"
                                onPointerDown={(e) => startDrag(e, row, 'resize-r')}
                              />
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {showDeps && (
                    <svg className="gantt-deps" width={totalWidth} height={bodyHeight} aria-hidden="true">
                      <defs>
                        <marker id="gantt-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                          <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--text-muted)" />
                        </marker>
                        <marker id="gantt-arrow-critical" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                          <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--ink)" />
                        </marker>
                      </defs>
                      {rows.flatMap((row, idx) => {
                        if (row.kind !== 'task' || !row.task) return [];
                        const succDeps = row.task.dependsOn ?? [];
                        return succDeps.map((depId) => {
                          const predIdx = rowIndexByTask.get(depId);
                          if (predIdx == null) return null;
                          const predRow = rows[predIdx];
                          const predDates = rowDates(predRow);
                          const succDates = rowDates(row);
                          const x1 = (diffDays(range!.start, predDates.end) + 1) * dayW;
                          const y1 = predIdx * ROW_H + ROW_H / 2;
                          const x2 = diffDays(range!.start, succDates.start) * dayW;
                          const y2 = idx * ROW_H + ROW_H / 2;
                          const critical = showCritical && criticalSet.has(depId) && criticalSet.has(row.task!.id);
                          const gap = 10;
                          let d: string;
                          if (x2 >= x1 + gap * 2) {
                            d = `M ${x1} ${y1} H ${x1 + gap} V ${y2} H ${x2 - 2}`;
                          } else {
                            const bend = ROW_H * 0.45;
                            d = `M ${x1} ${y1} h ${gap} v ${y2 > y1 ? bend : -bend} H ${x2 - gap - 4} V ${y2} H ${x2 - 2}`;
                          }
                          return (
                            <path
                              key={`${depId}-${row.task!.id}`}
                              d={d}
                              fill="none"
                              stroke={critical ? 'var(--ink)' : 'var(--border-strong)'}
                              strokeWidth={critical ? 1.8 : 1.2}
                              markerEnd={`url(#${critical ? 'gantt-arrow-critical' : 'gantt-arrow'})`}
                            />
                          );
                        });
                      })}
                    </svg>
                  )}
                </div>
              </div>
            </div>
          </div>
          <div className="gantt-foot">
            <span><b>{rows.length}</b> ligne(s) · <b>{range.totalDays}</b> jours affichés · du {formatDate(range.start, settings.dateFormat)} au {formatDate(range.end, settings.dateFormat)}</span>
            <span className="muted">Glissez une barre pour déplacer la période, tirez ses poignées pour ajuster les durées. Les jalons sont visibles dans « Objectifs et jalons ».</span>
          </div>
        </div>
      )}
    </div>
  );
}

void ChevronLeft;
void ChevronRight;
void relativeDayLabel;
