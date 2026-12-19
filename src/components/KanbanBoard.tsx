import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CircleCheck,
  Clock,
  GripVertical,
  ListChecks,
  Plus,
  Search,
  Settings2,
  SquareCheckBig,
  Trash2,
  TriangleAlert,
  User,
} from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import type { KanbanColumn, Priority, Task } from '@shared/types';
import { PRIORITIES, TASK_STATUSES, priorityColor, priorityLabel, taskStatusLabel } from '@shared/constants';
import { formatDate, relativeDayLabel, todayStr } from '@shared/date';
import {
  ActionMenu,
  ColorSwatches,
  EmptyState,
  Field,
  Modal,
  PriorityBadge,
  ProgressBar,
  Spinner,
  cx,
} from './ui';
import { COLUMN_COLORS } from '../lib/palette';

export function columnForTask(task: Task, columns: KanbanColumn[]): KanbanColumn | undefined {
  if (task.kanbanColumnId) {
    const custom = columns.find((c) => c.id === task.kanbanColumnId);
    if (custom) return custom;
  }
  const byKey = columns.find((c) => c.key === task.status);
  if (byKey) return byKey;
  if (task.status === 'blocked') return columns.find((c) => c.key === 'in_progress') ?? columns.find((c) => c.key === 'todo') ?? columns[0];
  return columns.find((c) => c.key === 'todo') ?? columns[0];
}

export function KanbanBoard({ projectId = null }: { projectId?: number | null }) {
  const { dataVersion, refresh, columns, setColumns, toast, confirm, openTaskModal, openProject, settings } = useApp();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<{ id: number; name: string; color: string; archived: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [hideDone, setHideDone] = useState(false);
  const [dragTaskId, setDragTaskId] = useState<number | null>(null);
  const [dragOverCol, setDragOverCol] = useState<number | null>(null);
  const [colModal, setColModal] = useState<null | { mode: 'add' | 'edit'; columnId?: number; title: string; color: string }>(null);
  const [busyTask, setBusyTask] = useState<number | null>(null);

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const [list, projectList, cols] = await Promise.all([
        api['tasks.list'](),
        api['projects.list']({ archived: 'all' }),
        api['kanban.columns'](),
      ]);
      setTasks(list);
      setProjects(projectList.map((p) => ({ id: p.id, name: p.name, color: p.color, archived: p.archived })));
      setColumns(cols);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(tasks.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  const effectiveProject = projectId != null ? String(projectId) : projectFilter;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (t.archived) return false;
      if (effectiveProject !== 'all' && t.projectId !== Number(effectiveProject)) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (hideDone && t.status === 'done') return false;
      if (q && !`${t.name} ${t.description} ${t.projectName ?? ''} ${t.assignee} ${(t.tags ?? []).join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tasks, effectiveProject, priorityFilter, search, hideDone]);

  const grouped = useMemo(() => {
    const map = new Map<number, Task[]>();
    for (const c of columns) map.set(c.id, []);
    for (const t of filtered) {
      const col = columnForTask(t, columns);
      if (!col) continue;
      const arr = map.get(col.id) ?? [];
      arr.push(t);
      map.set(col.id, arr);
    }
    return map;
  }, [filtered, columns]);

  const moveTask = async (taskId: number, columnId: number) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    const current = columnForTask(task, columns);
    if (current?.id === columnId) return;
    setBusyTask(taskId);
    try {
      await api['kanban.move']({ taskId, columnId });
      await refresh();
      await load();
      const col = columns.find((c) => c.id === columnId);
      toast(`« ${task.name} » déplacée vers « ${col?.title ?? 'colonne'} ».`, 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyTask(null);
    }
  };

  const completeTask = async (task: Task) => {
    setBusyTask(task.id);
    try {
      await api['tasks.updateStatus'](task.id, task.status === 'done' ? 'in_progress' : 'done');
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyTask(null);
    }
  };

  const submitColumn = async () => {
    if (!colModal || !colModal.title.trim()) return;
    try {
      if (colModal.mode === 'add') {
        await api['kanban.addColumn']({ title: colModal.title.trim(), color: colModal.color });
        toast('Colonne ajoutée.', 'success');
      } else if (colModal.columnId) {
        await api['kanban.updateColumn'](colModal.columnId, { title: colModal.title.trim(), color: colModal.color });
        toast('Colonne mise à jour.', 'success');
      }
      const cols = await api['kanban.columns']();
      setColumns(cols);
      setColModal(null);
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const deleteColumn = async (col: KanbanColumn) => {
    const ok = await confirm({
      title: 'Supprimer cette colonne ?',
      message: `Les tâches de « ${col.title} » ne sont pas supprimées : elles retournent dans leur colonne de statut. La colonne personnalisée sera retirée.`,
      confirmLabel: 'Supprimer la colonne',
      danger: true,
    });
    if (!ok) return;
    try {
      const cols = await api['kanban.deleteColumn'](col.id);
      setColumns(cols);
      await load();
      toast('Colonne supprimée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const addTaskToColumn = (col: KanbanColumn) => {
    const status = col.key ? (col.key as Task['status']) : 'in_progress';
    openTaskModal(null, {
      projectId: effectiveProject === 'all' ? null : Number(effectiveProject),
      status,
    });
  };

  if (loading && tasks.length === 0) return <Spinner label="Chargement du tableau Kanban…" />;

  return (
    <div className="kanban-wrap">
      <div className="kanban-toolbar">
        <div className="search-box" style={{ flex: '1 1 220px', maxWidth: 320 }}>
          <Search size={14} />
          <input className="input input-sm" placeholder="Rechercher une carte…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {projectId == null && (
          <select className="select input-sm" style={{ width: 210 }} value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
            <option value="all">Tous les projets</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.archived ? ' (archivé)' : ''}</option>)}
          </select>
        )}
        <select className="select input-sm" style={{ width: 150 }} value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
          <option value="all">Toutes priorités</option>
          {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
        <label className="checkbox-row"><input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} /> Masquer terminées</label>
        <div className="row gap-6" style={{ marginLeft: 'auto' }}>
          <span className="muted" style={{ fontSize: 12 }}>{filtered.length} carte(s) · {columns.length} colonne(s)</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setColModal({ mode: 'add', title: '', color: COLUMN_COLORS[3] })}><Plus size={14} /> Nouvelle colonne</button>
        </div>
      </div>

      <div className="kanban-board">
        {columns.map((col) => {
          const list = grouped.get(col.id) ?? [];
          return (
            <div
              key={col.id}
              className={cx('kanban-col', dragOverCol === col.id && 'drag-over')}
              onDragOver={(e) => {
                if (dragTaskId == null) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverCol !== col.id) setDragOverCol(col.id);
              }}
              onDragLeave={(e) => {
                if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                setDragOverCol((c) => (c === col.id ? null : c));
              }}
              onDrop={(e) => {
                e.preventDefault();
                const id = Number(e.dataTransfer.getData('text/plain')) || dragTaskId;
                setDragOverCol(null);
                setDragTaskId(null);
                if (id) void moveTask(id, col.id);
              }}
            >
              <div className="kanban-col-head">
                <span className="kanban-col-dot" style={{ backgroundColor: col.color }} />
                <b className="grow truncate">{col.title}</b>
                <span className="kanban-col-count">{list.length}</span>
                <ActionMenu
                  ariaLabel={`Options de la colonne ${col.title}`}
                  items={[
                    { label: 'Renommer / couleur', icon: Settings2, onClick: () => setColModal({ mode: 'edit', columnId: col.id, title: col.title, color: col.color }) },
                    ...(col.isSystem ? [] : [{ label: 'Supprimer la colonne', icon: Trash2, danger: true, onClick: () => deleteColumn(col) }]),
                  ]}
                />
              </div>
              <div className="kanban-col-body">
                {list.length === 0 && (
                  <div className="kanban-empty">
                    {dragTaskId != null ? 'Déposez la carte ici' : 'Aucune tâche'}
                  </div>
                )}
                {list.map((t) => {
                  const checklistTotal = t.checklist?.length ?? 0;
                  const checklistDone = t.checklist?.filter((c) => c.done).length ?? 0;
                  return (
                    <div
                      key={t.id}
                      className={cx('kanban-card', t.status === 'done' && 'is-done', busyTask === t.id && 'busy', dragTaskId === t.id && 'dragging')}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(t.id));
                        setDragTaskId(t.id);
                      }}
                      onDragEnd={() => { setDragTaskId(null); setDragOverCol(null); }}
                      onClick={() => openTaskModal(t.id)}
                    >
                      <div className="kanban-card-top">
                        <button
                          type="button"
                          className={cx('check-box', t.status === 'done' && 'checked')}
                          title={t.status === 'done' ? 'Rouvrir la tâche' : 'Marquer comme terminée'}
                          onClick={(e) => { e.stopPropagation(); void completeTask(t); }}
                        >
                          {t.status === 'done' && <Check size={12} />}
                        </button>
                        <span className="kanban-card-title grow clamp-2">{t.name}</span>
                        <GripVertical size={13} className="kanban-grip" />
                      </div>
                      {t.parentName && <div className="kanban-parent truncate">↳ {t.parentName}</div>}
                      {projectId == null && (
                        <button type="button" className="kanban-project" onClick={(e) => { e.stopPropagation(); if (t.projectId) openProject(t.projectId); }}>
                          <span className="project-dot" style={{ backgroundColor: t.projectColor ?? 'var(--text-muted)' }} />
                          <span className="truncate">{t.projectName ?? 'Boîte de réception'}</span>
                        </button>
                      )}
                      {t.progress > 0 && t.status !== 'done' && (
                        <div className="row gap-6">
                          <ProgressBar value={t.progress} height={4} />
                          <span className="muted" style={{ fontSize: 10.5 }}>{Math.round(t.progress)} %</span>
                        </div>
                      )}
                      {checklistTotal > 0 && (
                        <div className="kanban-meta"><ListChecks size={12} /> {checklistDone}/{checklistTotal}</div>
                      )}
                      {(t.tags ?? []).length > 0 && (
                        <div className="row wrap gap-4">
                          {t.tags.slice(0, 3).map((tag) => <span key={tag} className="kanban-tag">#{tag}</span>)}
                          {t.tags.length > 3 && <span className="muted" style={{ fontSize: 10.5 }}>+{t.tags.length - 3}</span>}
                        </div>
                      )}
                      <div className="kanban-card-foot">
                        <PriorityBadge priority={t.priority} />
                        {t.assignee && <span className="kanban-meta truncate"><User size={11} /> {t.assignee}</span>}
                        {t.dueDate && (
                          <span className={cx('kanban-due', t.isOverdue && t.status !== 'done' && 'danger', t.dueDate === todayStr() && t.status !== 'done' && 'warning')} title={formatDate(t.dueDate, settings.dateFormat)}>
                            {t.isOverdue && t.status !== 'done' ? <TriangleAlert size={11} /> : <Clock size={11} />}
                            {relativeDayLabel(t.dueDate)}
                          </span>
                        )}
                      </div>
                      {t.isBlockedByDeps && t.status !== 'done' && <div className="kanban-blocked"><TriangleAlert size={11} /> En attente de prérequis</div>}
                    </div>
                  );
                })}
              </div>
              <button type="button" className="kanban-add" onClick={() => addTaskToColumn(col)}>
                <Plus size={14} /> Ajouter une tâche
              </button>
            </div>
          );
        })}
        <button type="button" className="kanban-add-col" onClick={() => setColModal({ mode: 'add', title: '', color: COLUMN_COLORS[3] })}>
          <Plus size={16} /> Nouvelle colonne
        </button>
      </div>

      {colModal && (
        <Modal
          title={colModal.mode === 'add' ? 'Nouvelle colonne Kanban' : 'Modifier la colonne'}
          icon={SquareCheckBig}
          size="sm"
          onClose={() => setColModal(null)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setColModal(null)}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={submitColumn} disabled={!colModal.title.trim()}>
                {colModal.mode === 'add' ? 'Ajouter la colonne' : 'Enregistrer'}
              </button>
            </>
          }
        >
          <div className="stack gap-14">
            <Field label="Nom de la colonne" required>
              <input className="input" value={colModal.title} onChange={(e) => setColModal({ ...colModal, title: e.target.value })} placeholder="Ex. En revue client, En attente de validation…" autoFocus onKeyDown={(e) => e.key === 'Enter' && submitColumn()} />
            </Field>
            <Field label="Couleur">
              <ColorSwatches value={colModal.color} onChange={(color) => setColModal({ ...colModal, color })} colors={COLUMN_COLORS} />
            </Field>
            {colModal.mode === 'edit' && (
              <p className="muted" style={{ fontSize: 12 }}>Le renommage et la couleur s’appliquent immédiatement à toutes les cartes de cette colonne. Les colonnes par défaut ne peuvent pas être supprimées.</p>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

void CircleCheck;
void taskStatusLabel;
void priorityColor;
void priorityLabel;
void TASK_STATUSES;
