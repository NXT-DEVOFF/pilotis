import crypto from 'node:crypto';
import type { Engine } from '../engine';
import { buildParentMap, effectiveTaskProgress, entryElapsedSec } from '../engine';
import type { TaskDetailData } from '../../shared/api';
import type {
  ChecklistItem,
  KanbanColumn,
  Phase,
  Priority,
  Task,
  TaskInput,
  TaskStatus,
  TaskTemplateData,
  Template,
  TimeEntry,
} from '../../shared/types';
import { addDays, addMonths, clamp, diffDays, nowIso, todayStr, uid } from '../../shared/date';
import { KANBAN_COLORS } from '../../shared/constants';

function normalizeChecklist(items: any[] | undefined): ChecklistItem[] {
  if (!Array.isArray(items)) return [];
  return items
    .map((it) => ({
      id: it?.id ? String(it.id) : uid('chk'),
      text: String(it?.text ?? '').trim(),
      done: Boolean(it?.done),
    }))
    .filter((it) => it.text.length > 0);
}

export class TasksService {
  constructor(private engine: Engine) {}

  private db() {
    return this.engine.db;
  }

  private requireTask(id: number): Task {
    const row = this.db().get<Task>('SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL', id);
    if (!row) throw new Error('Tâche introuvable.');
    return row;
  }

  // ------------------------------------------------------------------
  // Lecture & enrichissement
  // ------------------------------------------------------------------
  list(filters: { projectId?: number | null; includeArchived?: boolean } = {}): Task[] {
    const db = this.db();
    const where: string[] = ['t.deleted_at IS NULL', '(t.project_id IS NULL OR p.deleted_at IS NULL)'];
    const params: any[] = [];
    if (filters.projectId !== undefined) {
      if (filters.projectId === null) where.push('t.project_id IS NULL');
      else {
        where.push('t.project_id = ?');
        params.push(filters.projectId);
      }
    } else if (!filters.includeArchived) {
      where.push('(t.project_id IS NULL OR p.archived = 0)');
    }
    if (!filters.includeArchived) where.push('t.archived = 0');

    const rows = db.all<Task>(
      `SELECT t.*, p.name AS project_name, p.color AS project_color, ph.name AS phase_name, par.name AS parent_name
       FROM tasks t
       LEFT JOIN projects p ON p.id = t.project_id
       LEFT JOIN phases ph ON ph.id = t.phase_id
       LEFT JOIN tasks par ON par.id = t.parent_id
       WHERE ${where.join(' AND ')}
       ORDER BY t.archived ASC, (t.due_date IS NULL) ASC, t.due_date ASC, t.id DESC`,
      ...params,
    );
    return this.decorate(rows);
  }

  private decorate(rows: Task[]): Task[] {
    if (rows.length === 0) return [];
    const db = this.db();
    const nowMs = Date.now();
    const today = todayStr();
    const rowIds = rows.map((r) => r.id);
    const rowPh = rowIds.map(() => '?').join(',');
    const timeRows = db.all<TimeEntry>(`SELECT * FROM time_entries WHERE task_id IN (${rowPh})`, ...rowIds);
    const actualSec = new Map<number, number>();
    for (const e of timeRows) {
      if (e.taskId == null) continue;
      actualSec.set(e.taskId, (actualSec.get(e.taskId) ?? 0) + entryElapsedSec(e, nowMs));
    }
    const depRows = db.all<{ taskId: number; dependsOnTaskId: number }>(
      `SELECT * FROM task_dependencies WHERE task_id IN (${rowPh}) OR depends_on_task_id IN (${rowPh})`,
      ...rowIds,
      ...rowIds,
    );
    const deps = new Map<number, number[]>();
    const blocks = new Map<number, number[]>();
    const statusIds = new Set<number>(rowIds);
    for (const d of depRows) {
      statusIds.add(d.taskId);
      statusIds.add(d.dependsOnTaskId);
      const list = deps.get(d.taskId) ?? [];
      list.push(d.dependsOnTaskId);
      deps.set(d.taskId, list);
      const rev = blocks.get(d.dependsOnTaskId) ?? [];
      rev.push(d.taskId);
      blocks.set(d.dependsOnTaskId, rev);
    }
    const statusIdList = Array.from(statusIds);
    const statusRows = db.all<{ id: number; status: string; deletedAt: string | null }>(
      `SELECT id, status, deleted_at FROM tasks WHERE id IN (${statusIdList.map(() => '?').join(',')})`,
      ...statusIdList,
    );
    const statusById = new Map(statusRows.map((r) => [r.id, r]));

    const byParent = buildParentMap(rows);
    const childCount = new Map<number, number>();
    for (const [parentId, children] of byParent.entries()) {
      if (parentId != null) childCount.set(parentId, children.filter((c) => c.id !== parentId).length);
    }

    return rows.map((task) => {
      const depsOn = (deps.get(task.id) ?? []).filter((id) => id !== task.id && statusById.get(id)?.deletedAt == null);
      const blocksList = (blocks.get(task.id) ?? []).filter((id) => id !== task.id && statusById.get(id)?.deletedAt == null);
      const children = childCount.get(task.id) ?? 0;
      let progress = task.status === 'done' ? 100 : clamp(Number(task.progress) || 0, 0, 100);
      if (children > 0 && task.status !== 'done') {
        progress = Math.round(effectiveTaskProgress(task, byParent) * 10) / 10;
      } else {
        progress = Math.round(progress * 10) / 10;
      }
      return {
        ...task,
        tags: Array.isArray(task.tags) ? task.tags : [],
        checklist: Array.isArray(task.checklist) ? task.checklist : [],
        progress,
        actualMin: Math.round(((actualSec.get(task.id) ?? 0) / 60) * 10) / 10,
        dependsOn: depsOn,
        blocks: blocksList,
        childCount: children,
        isOverdue: task.status !== 'done' && Boolean(task.dueDate && task.dueDate < today),
        isBlockedByDeps: depsOn.some((id) => {
          const st = statusById.get(id);
          return Boolean(st && st.deletedAt == null && st.status !== 'done');
        }),
      };
    });
  }

  private decorateById(id: number, includeArchived = false): Task {
    const raw = this.db().get<Task>('SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL', id);
    if (!raw) throw new Error('Tâche introuvable.');
    const rows = this.list({ projectId: raw.projectId ?? null, includeArchived: raw.archived === 1 || includeArchived });
    const found = rows.find((t) => t.id === id);
    if (found) return found;
    // Tâche archivée dans un contexte non archivé : on l'enrichit seule.
    return this.decorate([raw])[0];
  }

  get(id: number): TaskDetailData {
    const raw = this.db().get<Task>('SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL', id);
    if (!raw) throw new Error('Tâche introuvable.');
    const task = this.decorateById(id, true);
    return {
      task,
      activity: this.engine.getActivity(80, 'task', id),
      timeEntries: this.engine.tracking.listTime({ taskId: id }),
      documents: this.engine.content.listDocuments({ taskId: id }),
      risks: this.engine.content.listRisks({ taskId: id }),
    };
  }

  // ------------------------------------------------------------------
  // Écriture
  // ------------------------------------------------------------------
  private assertParentValid(taskId: number | undefined, parentId: number | null): Task | null {
    if (parentId == null) return null;
    if (taskId != null && parentId === taskId) throw new Error('Une tâche ne peut pas être sa propre sous-tâche.');
    const parent = this.db().get<Task>('SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL', parentId);
    if (!parent) throw new Error('Tâche parente introuvable.');
    // Vérifie l'absence de cycle dans la chaîne des parents.
    let cursor: Task | null = parent;
    const seen = new Set<number>();
    while (cursor) {
      if (taskId != null && cursor.id === taskId) {
        throw new Error('Impossible de déplacer la tâche sous l’une de ses propres sous-tâches.');
      }
      if (seen.has(cursor.id)) throw new Error('Hiérarchie de tâches invalide (cycle détecté).');
      seen.add(cursor.id);
      cursor = cursor.parentId != null ? this.db().get<Task>('SELECT * FROM tasks WHERE id = ?', cursor.parentId) : null;
    }
    return parent;
  }

  private wouldCreateDependencyCycle(taskId: number | undefined, depId: number): boolean {
    if (taskId == null) return false;
    if (depId === taskId) return true;
    const seen = new Set<number>();
    const stack = [depId];
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (current === taskId) return true;
      if (seen.has(current)) continue;
      seen.add(current);
      const rows = this.db().all<{ dependsOnTaskId: number }>('SELECT depends_on_task_id FROM task_dependencies WHERE task_id = ?', current);
      for (const r of rows) stack.push(r.dependsOnTaskId);
    }
    return false;
  }

  private setDependencies(taskId: number, dependsOn: number[]): void {
    const db = this.db();
    const unique = Array.from(new Set(dependsOn.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n !== taskId)));
    const valid: number[] = [];
    for (const depId of unique) {
      const dep = db.get<Task>('SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL', depId);
      if (!dep) continue;
      if (this.wouldCreateDependencyCycle(taskId, depId)) {
        throw new Error('Dépendance circulaire détectée : cette tâche dépend déjà indirectement de vous.');
      }
      valid.push(depId);
    }
    db.run('DELETE FROM task_dependencies WHERE task_id = ?', taskId);
    for (const depId of valid) {
      db.run('INSERT OR IGNORE INTO task_dependencies (task_id, depends_on_task_id) VALUES (?, ?)', taskId, depId);
    }
  }

  private getDescendantIds(taskId: number): number[] {
    const rows = this.db().all<{ id: number; parentId: number | null }>('SELECT id, parent_id FROM tasks WHERE deleted_at IS NULL');
    const byParent = new Map<number, number[]>();
    for (const r of rows) {
      if (r.parentId == null) continue;
      const list = byParent.get(r.parentId) ?? [];
      list.push(r.id);
      byParent.set(r.parentId, list);
    }
    const result: number[] = [];
    const stack = [...(byParent.get(taskId) ?? [])];
    const seen = new Set<number>();
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      result.push(id);
      stack.push(...(byParent.get(id) ?? []));
    }
    return result;
  }

  private createNextRecurrence(source: Task): Task | null {
    const rule = source.recurrenceRule;
    if (!rule) return null;
    const baseDue = source.dueDate || todayStr();
    let nextDue: string;
    if (rule === 'daily') nextDue = addDays(baseDue, 1);
    else if (rule === 'weekly') nextDue = addDays(baseDue, 7);
    else if (rule === 'monthly') nextDue = addMonths(baseDue, 1);
    else return null;
    if (source.recurrenceEnd && nextDue > source.recurrenceEnd) return null;
    const shift = diffDays(baseDue, nextDue);
    const now = nowIso();
    const db = this.db();
    // Évite de recréer une occurrence déjà générée (tâche rouverte puis terminée à nouveau).
    const duplicate = db.get<{ id: number }>(
      `SELECT id FROM tasks WHERE deleted_at IS NULL AND id != ? AND name = ? AND due_date = ? AND recurrence_rule = ?
       AND ((project_id IS NULL AND ? IS NULL) OR project_id = ?) LIMIT 1`,
      source.id,
      source.name,
      nextDue,
      rule,
      source.projectId,
      source.projectId,
    );
    if (duplicate) return null;
    const id = db.insert('tasks', {
      projectId: source.projectId,
      phaseId: source.phaseId,
      parentId: null,
      kanbanColumnId: null,
      name: source.name,
      description: source.description,
      category: source.category,
      priority: source.priority,
      status: 'todo',
      startDate: source.startDate ? addDays(source.startDate, shift) : null,
      dueDate: nextDue,
      endDate: null,
      estimatedMin: source.estimatedMin,
      progress: 0,
      notes: source.notes,
      tags: source.tags ?? [],
      importance: source.importance,
      weight: source.weight,
      assignee: source.assignee,
      recurrenceRule: source.recurrenceRule,
      recurrenceEnd: source.recurrenceEnd,
      checklist: normalizeChecklist(source.checklist).map((c) => ({ ...c, id: uid('chk'), done: false })),
      isToday: 0,
      isWeek: 0,
      archived: 0,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    this.engine.log('task', id, 'recurrence', `Prochaine occurrence de « ${source.name} » créée pour le ${nextDue}.`, source.projectId);
    return this.decorateById(id);
  }

  save(input: TaskInput): Task {
    const db = this.db();
    const now = nowIso();
    const existing = input.id ? this.requireTask(input.id) : null;
    const name = String(input.name ?? existing?.name ?? '').trim();
    if (!name) throw new Error('Le nom de la tâche est obligatoire.');

    let projectId: number | null = input.projectId !== undefined ? input.projectId : existing ? existing.projectId : null;
    const parentId: number | null = input.parentId !== undefined ? input.parentId : existing ? existing.parentId : null;
    const parent = this.assertParentValid(input.id, parentId);
    if (parent) {
      if (input.projectId !== undefined && input.projectId !== parent.projectId) {
        throw new Error('Une sous-tâche doit appartenir au même projet que sa tâche parente.');
      }
      projectId = parent.projectId;
    }
    if (projectId != null) {
      const proj = db.get<any>('SELECT id FROM projects WHERE id = ? AND deleted_at IS NULL', projectId);
      if (!proj) throw new Error('Projet introuvable pour cette tâche.');
    }

    let phaseId: number | null = input.phaseId !== undefined ? input.phaseId : existing ? existing.phaseId : null;
    if (phaseId != null) {
      const phase = db.get<Phase>('SELECT * FROM phases WHERE id = ?', phaseId);
      if (!phase || phase.projectId !== projectId) phaseId = null;
    }

    let status: TaskStatus = input.status ?? existing?.status ?? 'todo';
    let progress = input.progress !== undefined ? clamp(Number(input.progress) || 0, 0, 100) : existing?.progress ?? 0;
    if (input.status !== undefined) {
      if (status === 'done') progress = 100;
      else if (existing?.status === 'done' && input.progress === undefined) progress = 0;
    } else if (input.progress !== undefined) {
      if (progress >= 100) status = 'done';
      else if (existing?.status === 'done') status = 'in_progress';
    }
    let completedAt: string | null = existing?.completedAt ?? null;
    if (status === 'done') {
      if (!completedAt || existing?.status !== 'done') completedAt = now;
    } else {
      completedAt = null;
    }

    const data: Record<string, any> = {
      projectId,
      phaseId,
      parentId,
      name,
      description: input.description ?? existing?.description ?? '',
      category: input.category ?? existing?.category ?? 'Autre',
      priority: input.priority ?? existing?.priority ?? 'normal',
      status,
      startDate: input.startDate !== undefined ? input.startDate : existing?.startDate ?? null,
      dueDate: input.dueDate !== undefined ? input.dueDate : existing?.dueDate ?? null,
      endDate: input.endDate !== undefined ? input.endDate : existing?.endDate ?? null,
      estimatedMin: Math.max(0, Math.round(Number(input.estimatedMin ?? existing?.estimatedMin ?? 0) || 0)),
      progress: Math.round(progress * 10) / 10,
      notes: input.notes ?? existing?.notes ?? '',
      tags: input.tags ?? existing?.tags ?? [],
      importance: clamp(Number(input.importance ?? existing?.importance ?? 3) || 3, 1, 5),
      weight: Math.max(0.01, Number(input.weight ?? existing?.weight ?? 1) || 1),
      assignee: input.assignee ?? existing?.assignee ?? '',
      recurrenceRule: input.recurrenceRule ?? existing?.recurrenceRule ?? '',
      recurrenceEnd: input.recurrenceEnd !== undefined ? input.recurrenceEnd : existing?.recurrenceEnd ?? null,
      checklist: normalizeChecklist(input.checklist ?? existing?.checklist ?? []),
      isToday: input.isToday !== undefined ? (input.isToday ? 1 : 0) : existing?.isToday ?? 0,
      isWeek: input.isWeek !== undefined ? (input.isWeek ? 1 : 0) : existing?.isWeek ?? 0,
      completedAt,
      updatedAt: now,
    };

    let taskId: number;
    if (existing) {
      taskId = existing.id;
      db.update('tasks', taskId, data);
    } else {
      data.kanbanColumnId = null;
      data.archived = 0;
      data.createdAt = now;
      taskId = db.insert('tasks', data);
    }

    if (input.dependsOn !== undefined) this.setDependencies(taskId, input.dependsOn);

    // Déplacement d'un parent : les descendants suivent dans le nouveau projet.
    const projectChanged = Boolean(existing && projectId !== existing.projectId);
    if (projectChanged && existing) {
      const descendantIds = this.getDescendantIds(taskId);
      for (const id of descendantIds) {
        db.run('UPDATE tasks SET project_id = ?, phase_id = NULL, updated_at = ? WHERE id = ?', projectId, now, id);
      }
    }

    const transitionToDone = status === 'done' && existing?.status !== 'done';
    const transitionToBlocked = status === 'blocked' && existing?.status !== 'blocked';
    const reopened = existing?.status === 'done' && status !== 'done';

    if (transitionToDone) {
      const savedRow = db.get<Task>('SELECT * FROM tasks WHERE id = ?', taskId);
      if (savedRow) this.createNextRecurrence(savedRow);
    }

    // Journal
    const action = !existing ? 'created' : transitionToDone ? 'completed' : transitionToBlocked ? 'blocked' : reopened ? 'reopened' : 'updated';
    let detail: string;
    if (!existing) {
      detail = `Tâche « ${name} » créée${parent ? ` comme sous-tâche de « ${parent.name} »` : ''}.`;
    } else if (transitionToDone) {
      detail = `Tâche « ${name} » terminée.`;
    } else if (transitionToBlocked) {
      detail = `Tâche « ${name} » passée en statut Bloquée.`;
    } else if (reopened) {
      detail = `Tâche « ${name} » rouverte.`;
    } else {
      const changes: string[] = [];
      if (existing.name !== name) changes.push('nom');
      if (existing.status !== status) changes.push(`statut : ${existing.status} → ${status}`);
      if (existing.priority !== data.priority) changes.push('priorité');
      if (existing.dueDate !== data.dueDate) changes.push(`échéance : ${data.dueDate || 'aucune'}`);
      if (existing.projectId !== projectId) changes.push('projet');
      if (existing.parentId !== parentId) changes.push('tâche parente');
      detail = `Tâche « ${name} » modifiée${changes.length ? ` (${changes.join(', ')})` : ''}.`;
    }
    this.engine.log('task', taskId, action, detail, projectId);

    const touched = new Set<number>();
    if (projectId != null) touched.add(projectId);
    if (existing?.projectId != null) touched.add(existing.projectId);
    for (const pid of touched) this.engine.touchProject(pid);
    for (const pid of touched) this.engine.recomputeProject(pid, { fireEvents: false });
    if (projectChanged && existing?.projectId != null) {
      // Le projet d'origine a aussi été recalculé ci-dessus.
    }

    if (transitionToDone) {
      this.engine.automations.fireEvent('task_completed', {
        taskId,
        projectId,
        entityKey: `${taskId}:${completedAt ?? now}`,
      });
    }
    if (transitionToBlocked) {
      this.engine.automations.fireEvent('task_blocked', { taskId, projectId, entityKey: `${taskId}:${now}` });
    }

    return this.decorateById(taskId);
  }

  quickAdd(input: { name: string; projectId?: number | null; priority?: Priority; dueDate?: string | null }): Task {
    return this.save({
      name: input.name,
      projectId: input.projectId ?? null,
      priority: input.priority ?? 'normal',
      dueDate: input.dueDate ?? null,
      status: 'todo',
    });
  }

  updateStatus(id: number, status: TaskStatus): Task {
    const existing = this.requireTask(id);
    return this.save({ id, name: existing.name, status });
  }

  updatePriority(id: number, priority: Priority): Task {
    const existing = this.requireTask(id);
    return this.save({ id, name: existing.name, priority });
  }

  duplicate(id: number): Task {
    const db = this.db();
    const source = this.requireTask(id);
    const now = nowIso();
    const all = db.all<Task>('SELECT * FROM tasks WHERE deleted_at IS NULL');
    const byParent = new Map<number, Task[]>();
    for (const t of all) {
      if (t.parentId == null) continue;
      const list = byParent.get(t.parentId) ?? [];
      list.push(t);
      byParent.set(t.parentId, list);
    }
    // Ordre parent avant enfants
    const ordered: Task[] = [];
    const walk = (t: Task) => {
      ordered.push(t);
      for (const c of byParent.get(t.id) ?? []) walk(c);
    };
    walk(source);

    const map = new Map<number, number>();
    let rootId = 0;
    db.transaction(() => {
      for (const t of ordered) {
        const newId = db.insert('tasks', {
          projectId: t.projectId,
          phaseId: t.phaseId,
          parentId: t.id === source.id ? null : map.get(t.parentId ?? -1) ?? null,
          kanbanColumnId: t.id === source.id ? null : t.kanbanColumnId,
          name: t.id === source.id ? `${t.name} (copie)` : t.name,
          description: t.description,
          category: t.category,
          priority: t.priority,
          status: 'todo',
          startDate: t.startDate,
          dueDate: t.dueDate,
          endDate: null,
          estimatedMin: t.estimatedMin,
          progress: 0,
          notes: t.notes,
          tags: t.tags ?? [],
          importance: t.importance,
          weight: t.weight,
          assignee: t.assignee,
          recurrenceRule: t.recurrenceRule,
          recurrenceEnd: t.recurrenceEnd,
          checklist: normalizeChecklist(t.checklist).map((c) => ({ ...c, id: uid('chk'), done: false })),
          isToday: 0,
          isWeek: 0,
          archived: 0,
          completedAt: null,
          createdAt: now,
          updatedAt: now,
        });
        map.set(t.id, newId);
        if (t.id === source.id) rootId = newId;
      }
      const deps = db.all<{ taskId: number; dependsOnTaskId: number }>('SELECT * FROM task_dependencies');
      for (const d of deps) {
        if (map.has(d.taskId)) {
          const target = map.get(d.dependsOnTaskId) ?? d.dependsOnTaskId;
          if (target !== map.get(d.taskId)) {
            db.run('INSERT OR IGNORE INTO task_dependencies (task_id, depends_on_task_id) VALUES (?, ?)', map.get(d.taskId)!, target);
          }
        }
      }
    });
    this.engine.log('task', rootId, 'duplicated', `Tâche « ${source.name} » dupliquée.`, source.projectId);
    this.engine.touchProject(source.projectId);
    if (source.projectId != null) this.engine.recomputeProject(source.projectId);
    return this.decorateById(rootId);
  }

  delete(id: number): void {
    const db = this.db();
    const existing = this.requireTask(id);
    const ids = [id, ...this.getDescendantIds(id)];
    const active = this.engine.tracking.activeTimer();
    if (active?.taskId != null && ids.includes(active.taskId)) this.engine.tracking.stopTimer();
    const batch = crypto.randomUUID();
    const now = nowIso();
    const placeholders = ids.map(() => '?').join(',');
    db.run(`UPDATE tasks SET deleted_at = ?, deleted_batch = ?, updated_at = ? WHERE id IN (${placeholders})`, now, batch, now, ...ids);
    this.engine.log('task', id, 'deleted', `Tâche « ${existing.name} » et ${ids.length - 1} sous-tâche(s) placée(s) dans la corbeille.`, existing.projectId);
    const projects = new Set<number>();
    for (const row of db.all<{ projectId: number | null }>(`SELECT DISTINCT project_id AS projectId FROM tasks WHERE id IN (${placeholders})`, ...ids)) {
      if (row.projectId != null) projects.add(row.projectId);
    }
    for (const pid of projects) {
      this.engine.touchProject(pid);
      this.engine.recomputeProject(pid);
    }
  }

  archive(id: number, archived: boolean): Task {
    const db = this.db();
    const existing = this.requireTask(id);
    const ids = [id, ...this.getDescendantIds(id)];
    const now = nowIso();
    const placeholders = ids.map(() => '?').join(',');
    db.run(`UPDATE tasks SET archived = ?, updated_at = ? WHERE id IN (${placeholders})`, archived ? 1 : 0, now, ...ids);
    this.engine.log(
      'task',
      id,
      archived ? 'archived' : 'unarchived',
      archived ? `Tâche « ${existing.name} » archivée avec ses sous-tâches.` : `Tâche « ${existing.name} » restaurée depuis les archives.`,
      existing.projectId,
    );
    this.engine.touchProject(existing.projectId);
    if (existing.projectId != null) this.engine.recomputeProject(existing.projectId);
    return this.decorateById(id, archived);
  }

  setFlag(ids: number[], flag: 'isToday' | 'isWeek', value: boolean): void {
    const db = this.db();
    if (!['isToday', 'isWeek'].includes(flag)) throw new Error('Indicateur inconnu.');
    const column = flag === 'isToday' ? 'is_today' : 'is_week';
    const projects = new Set<number>();
    for (const id of ids) {
      const row = db.get<Task>('SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL', id);
      if (!row) continue;
      db.run(`UPDATE tasks SET ${column} = ?, updated_at = ? WHERE id = ?`, value ? 1 : 0, nowIso(), id);
      if (row.projectId != null) projects.add(row.projectId);
    }
    for (const pid of projects) this.engine.touchProject(pid);
  }

  saveAsTemplate(id: number, name: string): Template {
    const task = this.requireTask(id);
    if (!name || !name.trim()) throw new Error('Le nom du modèle est obligatoire.');
    const children = this.db().all<Task>('SELECT * FROM tasks WHERE parent_id = ? AND deleted_at IS NULL ORDER BY id', id);
    const data: TaskTemplateData = {
      name: task.name,
      description: task.description,
      category: task.category,
      priority: task.priority,
      estimatedMin: task.estimatedMin,
      importance: task.importance,
      weight: task.weight,
      tags: task.tags ?? [],
      checklist: normalizeChecklist(task.checklist).map((c) => ({ text: c.text, done: c.done })),
      subtasks: children.map((c) => ({ name: c.name, estimatedMin: c.estimatedMin, priority: c.priority })),
    };
    return this.engine.projects.templates.save({
      name: name.trim(),
      description: `Modèle de tâche créé depuis « ${task.name} ».`,
      kind: 'task',
      data,
    });
  }

  // ------------------------------------------------------------------
  // Kanban
  // ------------------------------------------------------------------
  columns(): KanbanColumn[] {
    return this.db().all<KanbanColumn>('SELECT * FROM kanban_columns ORDER BY position ASC, id ASC');
  }

  addColumn(input: { title: string; color?: string }): KanbanColumn {
    const title = String(input.title ?? '').trim();
    if (!title) throw new Error('Le nom de la colonne est obligatoire.');
    const db = this.db();
    const maxPos = Number(db.get<{ m: number | null }>('SELECT MAX(position) AS m FROM kanban_columns')?.m ?? -1);
    const id = db.insert('kanban_columns', {
      key: null,
      title,
      color: input.color ?? KANBAN_COLORS[0],
      position: maxPos + 1,
      isSystem: 0,
    });
    return db.get<KanbanColumn>('SELECT * FROM kanban_columns WHERE id = ?', id)!;
  }

  updateColumn(id: number, patch: { title?: string; color?: string; position?: number }): KanbanColumn {
    const db = this.db();
    const existing = db.get<KanbanColumn>('SELECT * FROM kanban_columns WHERE id = ?', id);
    if (!existing) throw new Error('Colonne introuvable.');
    const data: Record<string, any> = {};
    if (patch.title !== undefined) {
      if (!patch.title.trim()) throw new Error('Le nom de la colonne est obligatoire.');
      data.title = patch.title.trim();
    }
    if (patch.color !== undefined) data.color = patch.color;
    if (patch.position !== undefined) data.position = patch.position;
    db.update('kanban_columns', id, data);
    return db.get<KanbanColumn>('SELECT * FROM kanban_columns WHERE id = ?', id)!;
  }

  deleteColumn(id: number): KanbanColumn[] {
    const db = this.db();
    const existing = db.get<KanbanColumn>('SELECT * FROM kanban_columns WHERE id = ?', id);
    if (!existing) throw new Error('Colonne introuvable.');
    if (existing.isSystem) throw new Error('Les colonnes par défaut ne peuvent pas être supprimées. Vous pouvez les renommer ou changer leur couleur.');
    db.run('UPDATE tasks SET kanban_column_id = NULL WHERE kanban_column_id = ?', id);
    db.run('DELETE FROM kanban_columns WHERE id = ?', id);
    return this.columns();
  }

  moveKanban(input: { taskId: number; columnId: number }): Task {
    const db = this.db();
    const task = this.requireTask(input.taskId);
    const column = db.get<KanbanColumn>('SELECT * FROM kanban_columns WHERE id = ?', input.columnId);
    if (!column) throw new Error('Colonne Kanban introuvable.');
    const now = nowIso();

    if (column.key) {
      // Colonne système : le statut sémantique suit la colonne.
      const updated = this.save({ id: task.id, name: task.name, status: column.key as TaskStatus });
      db.run('UPDATE tasks SET kanban_column_id = NULL WHERE id = ?', task.id);
      return { ...updated, kanbanColumnId: null };
    }

    // Colonne personnalisée : le statut sémantique est conservé, sauf s'il fermait la tâche.
    let newStatus = task.status;
    let progress = task.progress;
    let completedAt = task.completedAt;
    if (task.status === 'done') {
      newStatus = 'in_progress';
      progress = 0;
      completedAt = null;
    } else if (task.status === 'todo') {
      newStatus = 'in_progress';
    }
    db.run(
      'UPDATE tasks SET kanban_column_id = ?, status = ?, progress = ?, completed_at = ?, updated_at = ? WHERE id = ?',
      column.id,
      newStatus,
      progress,
      completedAt,
      now,
      task.id,
    );
    this.engine.log('task', task.id, 'moved', `Tâche « ${task.name} » déplacée vers la colonne « ${column.title} ».`, task.projectId);
    this.engine.touchProject(task.projectId);
    if (task.projectId != null) this.engine.recomputeProject(task.projectId, { fireEvents: false });
    return this.decorateById(task.id);
  }
}
