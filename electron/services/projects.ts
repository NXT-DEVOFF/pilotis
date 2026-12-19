import path from 'node:path';
import pkg from '../../package.json';
import type { Engine } from '../engine';
import type { PhaseInput, MilestoneInput, ProjectListOptions, TemplateInput } from '../../shared/api';
import {
  PHASE_COLORS,
  PROJECT_COLORS,
  priorityLabel,
  progressModeLabel,
  statusLabel,
} from '../../shared/constants';
import {
  addDays,
  clamp,
  diffDays,
  nowIso,
  todayStr,
  uid,
} from '../../shared/date';
import type {
  Milestone,
  Phase,
  Project,
  ProjectDetail,
  ProjectInput,
  ProjectSummary,
  ProjectTemplateData,
  ProjectVersion,
  Task,
  Template,
} from '../../shared/types';

const PROJECT_FIELDS = [
  'name',
  'description',
  'icon',
  'color',
  'category',
  'type',
  'status',
  'priority',
  'startPlanned',
  'startActual',
  'endPlanned',
  'endActual',
  'budgetInitial',
  'budgetPlanned',
  'objective',
  'expectedResult',
  'difficulty',
  'timeEstimatedMin',
  'notes',
  'tags',
  'customFields',
  'progressionMode',
  'manualProgress',
  'progressWeight',
] as const;

export class ProjectsService {
  constructor(private engine: Engine) {}

  private db() {
    return this.engine.db;
  }

  private requireProject(id: number): Project {
    const row = this.db().get<Project>('SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL', id);
    if (!row) throw new Error('Projet introuvable.');
    return row;
  }

  // ------------------------------------------------------------------
  // Projets
  // ------------------------------------------------------------------
  list(opts: ProjectListOptions = {}): ProjectSummary[] {
    const mode = opts.archived === 'archived' ? 'archived' : opts.archived === 'all' ? 'all' : 'active';
    return this.engine.listSummaries(mode);
  }

  get(id: number): ProjectDetail {
    const project = this.engine.getSummaryById(id);
    if (!project) throw new Error('Projet introuvable.');
    const phases = this.listPhases(id);
    const tasks = this.engine.tasks.list({ projectId: id });
    const milestones = this.listMilestones(id);
    const risks = this.engine.content.listRisks({ projectId: id });
    const transactions = this.engine.tracking.listTransactions({ projectId: id });
    const timeEntries = this.engine.tracking.listTime({ projectId: id });
    const documents = this.engine.content.listDocuments({ projectId: id });
    const notes = this.engine.content.listNotes({ projectId: id });
    const versions = this.listVersions(id);
    const activity = this.db().all<any>(
      'SELECT * FROM activity_log WHERE project_id = ? ORDER BY created_at DESC, id DESC LIMIT 100',
      id,
    );
    const progressHistory = this.db().all<any>(
      'SELECT * FROM progress_history WHERE project_id = ? ORDER BY date ASC, id ASC',
      id,
    );
    return {
      project,
      phases,
      tasks,
      milestones,
      risks,
      transactions,
      timeEntries,
      documents,
      notes,
      versions,
      activity,
      progressHistory,
      stats: {
        taskCounts: project.taskCounts,
        budget: project.budget,
        health: project.health,
      },
    };
  }

  private applyTemplate(projectId: number, template: ProjectTemplateData, startRef: string): { totalEstimate: number; maxEndOffset: number | null } {
    const db = this.db();
    const now = nowIso();
    let totalEstimate = 0;
    let maxEndOffset: number | null = null;

    for (let pIdx = 0; pIdx < (template.phases ?? []).length; pIdx += 1) {
      const p = (template.phases ?? [])[pIdx];
      const phaseStartOffset = p.startOffset ?? 0;
      const phaseEndOffset = p.endOffset ?? phaseStartOffset;
      maxEndOffset = Math.max(maxEndOffset ?? 0, phaseEndOffset);
      const phaseId = db.insert('phases', {
        projectId,
        name: p.name,
        description: p.description ?? '',
        position: pIdx,
        weight: p.weight ?? 1,
        startDate: addDays(startRef, phaseStartOffset),
        endDate: addDays(startRef, phaseEndOffset),
        color: p.color ?? PHASE_COLORS[pIdx % PHASE_COLORS.length],
        createdAt: now,
        updatedAt: now,
      });
      for (const t of p.tasks ?? []) {
        const sOff = t.startOffset ?? phaseStartOffset;
        const dOff = Math.max(sOff, t.dueOffset ?? phaseEndOffset);
        const est = Math.max(0, Math.round(Number(t.estimatedMin) || 0));
        totalEstimate += est;
        const taskId = db.insert('tasks', {
          projectId,
          phaseId,
          parentId: null,
          name: t.name,
          description: t.description ?? '',
          category: template.category ?? 'Autre',
          priority: t.priority ?? 'normal',
          status: 'todo',
          startDate: addDays(startRef, sOff),
          dueDate: addDays(startRef, dOff),
          endDate: null,
          estimatedMin: est,
          progress: 0,
          notes: '',
          tags: [],
          importance: t.importance ?? 3,
          weight: t.weight ?? 1,
          assignee: '',
          recurrenceRule: '',
          recurrenceEnd: null,
          checklist: (t.checklist ?? []).map((c) => ({ id: uid('chk'), text: c.text, done: false })),
          isToday: 0,
          isWeek: 0,
          archived: 0,
          completedAt: null,
          createdAt: now,
          updatedAt: now,
        });
        for (const sub of t.subtasks ?? []) {
          const subEst = Math.max(0, Math.round(Number(sub.estimatedMin) || 0));
          totalEstimate += subEst;
          db.insert('tasks', {
            projectId,
            phaseId,
            parentId: taskId,
            name: sub.name,
            description: '',
            category: template.category ?? 'Autre',
            priority: 'normal',
            status: 'todo',
            startDate: addDays(startRef, sOff),
            dueDate: addDays(startRef, dOff),
            estimatedMin: subEst,
            progress: 0,
            checklist: [],
            tags: [],
            importance: 3,
            weight: 1,
            archived: 0,
            createdAt: now,
            updatedAt: now,
          });
        }
      }
      for (const m of p.milestones ?? []) {
        db.insert('milestones', {
          projectId,
          name: m.name,
          description: '',
          targetDate: addDays(startRef, m.targetOffset ?? phaseEndOffset),
          status: 'pending',
          importance: m.importance ?? 3,
          reachedAt: null,
          createdAt: now,
          updatedAt: now,
        });
      }
    }
    return { totalEstimate, maxEndOffset };
  }

  create(input: ProjectInput): ProjectSummary {
    if (!input.name || !input.name.trim()) throw new Error('Le nom du projet est obligatoire.');
    const db = this.db();
    const settings = this.engine.getSettings();
    const now = nowIso();
    const today = todayStr();

    let template: Template | null = null;
    if (input.templateId) {
      template = db.get<Template>('SELECT * FROM templates WHERE id = ? AND kind = ?', input.templateId, 'project');
      if (!template) throw new Error('Modèle de projet introuvable.');
    }
    const td = (template?.data ?? {}) as ProjectTemplateData;
    const status = input.status ?? 'in_progress';
    const startPlanned = input.startPlanned ?? today;
    const count = Number(db.get<{ c: number }>('SELECT COUNT(*) AS c FROM projects')?.c ?? 0);
    const color = input.color ?? PROJECT_COLORS[count % PROJECT_COLORS.length];

    const data: Record<string, any> = {
      name: input.name.trim(),
      description: input.description ?? '',
      icon: input.icon ?? '🚀',
      color,
      category: input.category ?? td.category ?? 'Général',
      type: input.type ?? td.type ?? 'Standard',
      status,
      priority: input.priority ?? td.priority ?? 'normal',
      startPlanned,
      startActual: input.startActual ?? null,
      endPlanned: input.endPlanned ?? null,
      endActual: input.endActual ?? null,
      budgetInitial: Number(input.budgetInitial) || 0,
      budgetPlanned: Number(input.budgetPlanned) || 0,
      objective: input.objective ?? td.objective ?? '',
      expectedResult: input.expectedResult ?? td.expectedResult ?? '',
      difficulty: clamp(Number(input.difficulty) || 3, 1, 5),
      timeEstimatedMin: Math.max(0, Math.round(Number(input.timeEstimatedMin) || 0)),
      notes: input.notes ?? td.notes ?? '',
      tags: input.tags ?? td.tags ?? [],
      customFields: input.customFields ?? {},
      progressionMode: input.progressionMode ?? settings.defaultProgressMode,
      manualProgress: clamp(Number(input.manualProgress) || 0, 0, 100),
      progressWeight: Math.max(0, Number(input.progressWeight) || 1),
      progress: 0,
      archived: status === 'archived' ? 1 : 0,
      deletedAt: null,
      isFavorite: 0,
      isPinned: 0,
      createdAt: now,
      updatedAt: now,
      lastActivityAt: now,
      completedAt: status === 'done' ? now : null,
    };

    const projectId = db.insert('projects', data);

    if (td.phases && td.phases.length > 0) {
      const startRef = input.templateStartDate || startPlanned || today;
      const res = this.applyTemplate(projectId, td, startRef);
      if (res.totalEstimate > 0 && !input.timeEstimatedMin) {
        db.update('projects', projectId, { timeEstimatedMin: res.totalEstimate });
      }
      if (!input.endPlanned && res.maxEndOffset != null) {
        db.run('UPDATE projects SET end_planned = ? WHERE id = ?', addDays(startRef, res.maxEndOffset), projectId);
      }
    }

    this.engine.log('project', projectId, 'created', `Projet « ${data.name} » créé${template ? ` depuis le modèle « ${template.name} »` : ''}.`, projectId);
    this.engine.recomputeProject(projectId, { fireEvents: false });
    if (status === 'done') {
      this.engine.automations.fireEvent('project_completed', { projectId, entityKey: `${projectId}:${today}` });
    }
    return this.engine.getSummaryById(projectId)!;
  }

  update(id: number, patch: Partial<ProjectInput> & { archived?: number }): ProjectSummary {
    const db = this.db();
    const existing = this.requireProject(id);
    const now = nowIso();
    const today = todayStr();
    const data: Record<string, any> = {};
    for (const field of PROJECT_FIELDS) {
      const value = (patch as any)[field];
      if (value !== undefined) data[field] = value;
    }
    if (data.name !== undefined && !String(data.name).trim()) throw new Error('Le nom du projet est obligatoire.');
    if (data.name !== undefined) data.name = String(data.name).trim();
    if (data.manualProgress !== undefined) data.manualProgress = clamp(Number(data.manualProgress) || 0, 0, 100);
    if (data.progressWeight !== undefined) data.progressWeight = Math.max(0, Number(data.progressWeight) || 1);
    if (data.difficulty !== undefined) data.difficulty = clamp(Number(data.difficulty) || 3, 1, 5);
    if (data.budgetInitial !== undefined) data.budgetInitial = Math.max(0, Number(data.budgetInitial) || 0);
    if (data.budgetPlanned !== undefined) data.budgetPlanned = Math.max(0, Number(data.budgetPlanned) || 0);
    if (data.timeEstimatedMin !== undefined) data.timeEstimatedMin = Math.max(0, Math.round(Number(data.timeEstimatedMin) || 0));

    let newStatus = (data.status ?? existing.status) as Project['status'];
    let archived = existing.archived;
    if ((patch as any).archived !== undefined) {
      archived = (patch as any).archived ? 1 : 0;
      if (archived) newStatus = 'archived';
      else if (existing.status === 'archived') newStatus = 'in_progress';
      data.status = newStatus;
      data.archived = archived;
    }
    if (data.status !== undefined) {
      if (data.status === 'archived') {
        data.archived = 1;
        archived = 1;
      } else if (existing.status === 'archived' && existing.archived === 1) {
        data.archived = 0;
        archived = 0;
      }
    }
    const statusChanged = newStatus !== existing.status;
    if (newStatus === 'done' && existing.status !== 'done') {
      data.completedAt = now;
      if (!data.endActual && !existing.endActual) data.endActual = today;
    } else if (existing.status === 'done' && newStatus !== 'done') {
      data.completedAt = null;
    }
    data.updatedAt = now;
    data.lastActivityAt = now;

    db.update('projects', id, data);

    const changes: string[] = [];
    if (data.name !== undefined && data.name !== existing.name) changes.push(`nom modifié`);
    if (statusChanged) changes.push(`statut : ${statusLabel(existing.status)} → ${statusLabel(newStatus)}`);
    if (data.progressionMode !== undefined && data.progressionMode !== existing.progressionMode) {
      changes.push(`mode de progression : ${progressModeLabel(data.progressionMode)}`);
    }
    if (data.priority !== undefined && data.priority !== existing.priority) changes.push(`priorité : ${priorityLabel(data.priority)}`);
    if (changes.length === 0) changes.push('informations mises à jour');
    this.engine.log('project', id, 'updated', `Projet modifié — ${changes.join(', ')}.`, id);

    this.engine.recomputeProject(id, { fireEvents: false });
    if (newStatus === 'done' && existing.status !== 'done') {
      this.engine.automations.fireEvent('project_completed', { projectId: id, entityKey: `${id}:${today}` });
    }
    return this.engine.getSummaryById(id)!;
  }

  archive(id: number, archived: boolean): ProjectSummary {
    const existing = this.requireProject(id);
    const summary = this.update(id, { archived: archived ? 1 : 0 } as any);
    this.engine.log(
      'project',
      id,
      archived ? 'archived' : 'unarchived',
      archived ? `Projet « ${existing.name} » archivé.` : `Projet « ${existing.name} » restauré depuis les archives.`,
      id,
    );
    return summary;
  }

  delete(id: number): void {
    const project = this.requireProject(id);
    const active = this.engine.tracking.activeTimer();
    if (active && active.projectId === id) this.engine.tracking.stopTimer();
    const now = nowIso();
    this.db().run('UPDATE projects SET deleted_at = ?, updated_at = ? WHERE id = ?', now, now, id);
    this.engine.log('project', id, 'deleted', `Projet « ${project.name} » placé dans la corbeille.`, null);
  }

  restore(id: number): void {
    const row = this.db().get<Project>('SELECT * FROM projects WHERE id = ?', id);
    if (!row) throw new Error('Projet introuvable dans la corbeille.');
    const now = nowIso();
    this.db().run('UPDATE projects SET deleted_at = NULL, updated_at = ?, last_activity_at = ? WHERE id = ?', now, now, id);
    this.engine.log('project', id, 'restored', `Projet « ${row.name} » restauré depuis la corbeille.`, id);
    this.engine.recomputeProject(id, { fireEvents: false });
  }

  setFlags(id: number, flags: { isFavorite?: boolean; isPinned?: boolean }): ProjectSummary {
    this.requireProject(id);
    const data: Record<string, any> = { updatedAt: nowIso() };
    if (flags.isFavorite !== undefined) data.isFavorite = flags.isFavorite ? 1 : 0;
    if (flags.isPinned !== undefined) data.isPinned = flags.isPinned ? 1 : 0;
    this.db().update('projects', id, data);
    return this.engine.getSummaryById(id)!;
  }

  setManualProgress(id: number, value: number): ProjectSummary {
    const existing = this.requireProject(id);
    const v = clamp(Math.round(Number(value) || 0), 0, 100);
    this.db().run(
      'UPDATE projects SET progression_mode = ?, manual_progress = ?, updated_at = ?, last_activity_at = ? WHERE id = ?',
      'manual',
      v,
      nowIso(),
      nowIso(),
      id,
    );
    this.engine.log('project', id, 'progress', `Progression manuelle fixée à ${v} % (${existing.name}).`, id);
    this.engine.recomputeProject(id);
    return this.engine.getSummaryById(id)!;
  }

  duplicate(id: number): ProjectSummary {
    const source = this.requireProject(id);
    const db = this.db();
    const now = nowIso();
    let newId = 0;

    db.transaction(() => {
      const copyData: Record<string, any> = {};
      for (const field of PROJECT_FIELDS) copyData[field] = (source as any)[field];
      copyData.name = `${source.name} (copie)`;
      copyData.status = source.status === 'archived' ? 'in_progress' : source.status;
      copyData.archived = 0;
      copyData.deletedAt = null;
      copyData.progress = 0;
      copyData.isPinned = 0;
      copyData.isFavorite = 0;
      copyData.createdAt = now;
      copyData.updatedAt = now;
      copyData.lastActivityAt = now;
      copyData.completedAt = source.status === 'done' ? source.completedAt || now : null;
      newId = db.insert('projects', copyData);

      // Phases
      const phases = db.all<Phase>('SELECT * FROM phases WHERE project_id = ? ORDER BY position, id', id);
      const phaseMap = new Map<number, number>();
      for (const ph of phases) {
        const newPhaseId = db.insert('phases', {
          projectId: newId,
          name: ph.name,
          description: ph.description,
          position: ph.position,
          weight: ph.weight,
          startDate: ph.startDate,
          endDate: ph.endDate,
          color: ph.color,
          createdAt: now,
          updatedAt: now,
        });
        phaseMap.set(ph.id, newPhaseId);
      }

      // Tâches
      const tasks = db.all<Task>('SELECT * FROM tasks WHERE project_id = ? AND deleted_at IS NULL ORDER BY id', id);
      const taskMap = new Map<number, number>();
      for (const t of tasks) {
        const newTaskId = db.insert('tasks', {
          projectId: newId,
          phaseId: t.phaseId != null ? phaseMap.get(t.phaseId) ?? null : null,
          parentId: null,
          kanbanColumnId: t.kanbanColumnId ?? null,
          name: t.name,
          description: t.description,
          category: t.category,
          priority: t.priority,
          status: t.status,
          startDate: t.startDate,
          dueDate: t.dueDate,
          endDate: t.endDate,
          estimatedMin: t.estimatedMin,
          progress: t.progress,
          notes: t.notes,
          tags: t.tags ?? [],
          importance: t.importance,
          weight: t.weight,
          assignee: t.assignee,
          recurrenceRule: t.recurrenceRule,
          recurrenceEnd: t.recurrenceEnd,
          checklist: (t.checklist ?? []).map((c) => ({ ...c, id: uid('chk') })),
          isToday: 0,
          isWeek: 0,
          archived: t.archived,
          deletedAt: null,
          deletedBatch: null,
          completedAt: t.completedAt,
          createdAt: now,
          updatedAt: now,
        });
        taskMap.set(t.id, newTaskId);
      }
      for (const t of tasks) {
        const mappedParent = t.parentId != null ? taskMap.get(t.parentId) ?? null : null;
        if (mappedParent != null) db.run('UPDATE tasks SET parent_id = ? WHERE id = ?', mappedParent, taskMap.get(t.id)!);
      }
      const deps = db.all<{ taskId: number; dependsOnTaskId: number }>('SELECT * FROM task_dependencies');
      for (const d of deps) {
        if (taskMap.has(d.taskId) && taskMap.has(d.dependsOnTaskId)) {
          db.run('INSERT OR IGNORE INTO task_dependencies (task_id, depends_on_task_id) VALUES (?, ?)', taskMap.get(d.taskId)!, taskMap.get(d.dependsOnTaskId)!);
        }
      }

      // Jalons
      const milestones = db.all<Milestone>('SELECT * FROM milestones WHERE project_id = ? ORDER BY id', id);
      for (const m of milestones) {
        db.insert('milestones', {
          projectId: newId,
          name: m.name,
          description: m.description,
          targetDate: m.targetDate,
          status: m.status,
          importance: m.importance,
          reachedAt: m.reachedAt,
          createdAt: now,
          updatedAt: now,
        });
      }

      // Risques
      for (const r of db.all<any>('SELECT * FROM risks WHERE project_id = ? AND deleted_at IS NULL', id)) {
        db.insert('risks', {
          projectId: newId,
          taskId: r.taskId != null ? taskMap.get(r.taskId) ?? null : null,
          title: r.title,
          description: r.description,
          type: r.type,
          probability: r.probability,
          impact: r.impact,
          status: r.status,
          cause: r.cause,
          solution: r.solution,
          dueDate: r.dueDate,
          resolvedAt: r.resolvedAt,
          createdAt: now,
          updatedAt: now,
        });
      }

      // Transactions
      for (const t of db.all<any>('SELECT * FROM transactions WHERE project_id = ? AND deleted_at IS NULL', id)) {
        db.insert('transactions', {
          projectId: newId,
          type: t.type,
          category: t.category,
          label: t.label,
          amount: t.amount,
          date: t.date,
          notes: t.notes,
          attachmentPath: t.attachmentPath,
          attachmentName: t.attachmentName,
          createdAt: now,
          updatedAt: now,
        });
      }

      // Notes & documents (métadonnées, mêmes fichiers gérés)
      for (const n of db.all<any>('SELECT * FROM notes WHERE project_id = ? AND deleted_at IS NULL', id)) {
        db.insert('notes', {
          projectId: newId,
          taskId: n.taskId != null ? taskMap.get(n.taskId) ?? null : null,
          title: n.title,
          content: n.content,
          kind: n.kind,
          tags: n.tags,
          isPinned: n.isPinned,
          createdAt: now,
          updatedAt: now,
        });
      }
      for (const d of db.all<any>('SELECT * FROM documents WHERE project_id = ? AND deleted_at IS NULL', id)) {
        db.insert('documents', {
          projectId: newId,
          taskId: d.taskId != null ? taskMap.get(d.taskId) ?? null : null,
          name: d.name,
          folder: d.folder,
          type: d.type,
          filePath: d.filePath,
          externalUrl: d.externalUrl,
          sizeBytes: d.sizeBytes,
          notes: d.notes,
          createdAt: now,
        });
      }
    });

    this.engine.log('project', newId, 'duplicated', `Projet dupliqué depuis « ${source.name} ».`, newId);
    this.engine.recomputeProject(newId, { fireEvents: false });
    return this.engine.getSummaryById(newId)!;
  }

  // ------------------------------------------------------------------
  // Versions
  // ------------------------------------------------------------------
  listVersions(projectId: number): ProjectVersion[] {
    return this.db().all<ProjectVersion>('SELECT * FROM project_versions WHERE project_id = ? ORDER BY created_at DESC, id DESC', projectId);
  }

  private buildSnapshot(projectId: number): any {
    const db = this.db();
    const project = this.requireProject(projectId);
    const phases = db.all<Phase>('SELECT * FROM phases WHERE project_id = ? ORDER BY position, id', projectId);
    const tasks = db.all<Task>('SELECT * FROM tasks WHERE project_id = ? AND deleted_at IS NULL ORDER BY id', projectId).map((t) => ({
      ...t,
      dependsOn: db
        .all<{ dependsOnTaskId: number }>(
          'SELECT d.depends_on_task_id FROM task_dependencies d JOIN tasks t ON t.id = d.depends_on_task_id WHERE d.task_id = ? AND t.deleted_at IS NULL',
          t.id,
        )
        .map((d) => d.dependsOnTaskId),
    }));
    const milestones = db.all<Milestone>('SELECT * FROM milestones WHERE project_id = ? ORDER BY id', projectId);
    const risks = db.all<any>('SELECT * FROM risks WHERE project_id = ? AND deleted_at IS NULL ORDER BY id', projectId);
    const transactions = db.all<any>('SELECT * FROM transactions WHERE project_id = ? AND deleted_at IS NULL ORDER BY id', projectId);
    const documents = db.all<any>('SELECT id, task_id AS taskId FROM documents WHERE project_id = ?', projectId);
    const notes = db.all<any>('SELECT id, task_id AS taskId FROM notes WHERE project_id = ?', projectId);
    const timeEntries = db.all<any>('SELECT id, task_id AS taskId FROM time_entries WHERE project_id = ?', projectId);
    return { project, phases, tasks, milestones, risks, transactions, links: { documents, notes, timeEntries } };
  }

  createVersion(projectId: number, label: string, note = ''): ProjectVersion {
    this.requireProject(projectId);
    const snapshot = JSON.stringify(this.buildSnapshot(projectId));
    const id = this.db().insert('project_versions', {
      projectId,
      label: label.trim() || `Version du ${todayStr()}`,
      note: note.trim(),
      snapshot,
      createdAt: nowIso(),
    });
    this.engine.log('project', projectId, 'version', `Version « ${label || todayStr()} » enregistrée.`, projectId);
    return this.db().get<ProjectVersion>('SELECT * FROM project_versions WHERE id = ?', id)!;
  }

  restoreVersion(versionId: number): ProjectSummary {
    const db = this.db();
    const version = db.get<ProjectVersion>('SELECT * FROM project_versions WHERE id = ?', versionId);
    if (!version) throw new Error('Version introuvable.');
    const snap = JSON.parse(version.snapshot);
    const projectId = version.projectId;
    const current = this.requireProject(projectId);
    const now = nowIso();
    const validColumns = new Set(db.all<{ id: number }>('SELECT id FROM kanban_columns').map((c) => c.id));

    db.transaction(() => {
      const data: Record<string, any> = {};
      for (const f of PROJECT_FIELDS) if (snap.project?.[f] !== undefined) data[f] = snap.project[f];
      data.archived = snap.project?.archived ?? 0;
      data.completedAt = snap.project?.completedAt ?? null;
      data.updatedAt = now;
      data.lastActivityAt = now;
      db.update('projects', projectId, data);

      db.run('DELETE FROM tasks WHERE project_id = ?', projectId);
      db.run('DELETE FROM phases WHERE project_id = ?', projectId);
      db.run('DELETE FROM milestones WHERE project_id = ?', projectId);
      db.run('DELETE FROM risks WHERE project_id = ?', projectId);
      db.run('DELETE FROM transactions WHERE project_id = ?', projectId);

      const phaseMap = new Map<number, number>();
      for (const ph of Array.isArray(snap.phases) ? snap.phases : []) {
        const { id: oldPhaseId, ...rest } = ph;
        const newPhaseId = db.insert('phases', { ...rest, projectId, createdAt: ph.createdAt || now, updatedAt: now });
        if (oldPhaseId != null) phaseMap.set(oldPhaseId, newPhaseId);
      }
      const taskList: any[] = Array.isArray(snap.tasks) ? snap.tasks : [];
      const oldToNew = new Map<number, number>();
      // Insérer sans parent pour respecter les clés étrangères, puis restaurer les liens.
      for (const t of taskList) {
        const { id: oldTaskId, dependsOn: _deps, ...rest } = t;
        const tData: any = {
          ...rest,
          projectId,
          phaseId: t.phaseId != null ? phaseMap.get(t.phaseId) ?? null : null,
          parentId: null,
          kanbanColumnId: t.kanbanColumnId != null && validColumns.has(t.kanbanColumnId) ? t.kanbanColumnId : null,
          deletedAt: null,
          deletedBatch: null,
          updatedAt: now,
        };
        const newId = db.insert('tasks', tData);
        if (oldTaskId != null) oldToNew.set(oldTaskId, newId);
      }
      for (const t of taskList) {
        const newId = oldToNew.get(t.id);
        if (newId == null) continue;
        const parent = t.parentId != null ? oldToNew.get(t.parentId) ?? null : null;
        db.run('UPDATE tasks SET parent_id = ? WHERE id = ?', parent, newId);
        for (const dep of Array.isArray(t.dependsOn) ? t.dependsOn : []) {
          const depNew = oldToNew.get(dep);
          if (depNew != null && depNew !== newId) db.run('INSERT OR IGNORE INTO task_dependencies (task_id, depends_on_task_id) VALUES (?, ?)', newId, depNew);
        }
      }
      for (const m of Array.isArray(snap.milestones) ? snap.milestones : []) {
        const { id: _id, ...rest } = m;
        db.insert('milestones', { ...rest, projectId, createdAt: m.createdAt || now, updatedAt: now });
      }
      for (const r of Array.isArray(snap.risks) ? snap.risks : []) {
        const { id: _id, ...rest } = r;
        db.insert('risks', {
          ...rest,
          projectId,
          taskId: r.taskId != null ? oldToNew.get(r.taskId) ?? null : null,
          createdAt: r.createdAt || now,
          updatedAt: now,
        });
      }
      for (const t of Array.isArray(snap.transactions) ? snap.transactions : []) {
        const { id: _id, ...rest } = t;
        db.insert('transactions', { ...rest, projectId, createdAt: t.createdAt || now, updatedAt: now });
      }
      // Restaure les associations documents / notes / temps vers les tâches recréées.
      for (const d of Array.isArray(snap.links?.documents) ? snap.links.documents : []) {
        const mapped = d.taskId != null ? oldToNew.get(d.taskId) : null;
        if (mapped != null) db.run('UPDATE documents SET task_id = ? WHERE id = ? AND project_id = ?', mapped, d.id, projectId);
      }
      for (const n of Array.isArray(snap.links?.notes) ? snap.links.notes : []) {
        const mapped = n.taskId != null ? oldToNew.get(n.taskId) : null;
        if (mapped != null) db.run('UPDATE notes SET task_id = ? WHERE id = ? AND project_id = ?', mapped, n.id, projectId);
      }
      for (const e of Array.isArray(snap.links?.timeEntries) ? snap.links.timeEntries : []) {
        const mapped = e.taskId != null ? oldToNew.get(e.taskId) : null;
        if (mapped != null) db.run('UPDATE time_entries SET task_id = ? WHERE id = ? AND project_id = ?', mapped, e.id, projectId);
      }
    });

    this.engine.log('project', projectId, 'version_restored', `Version « ${version.label} » restaurée (ancien nom : ${current.name}).`, projectId);
    this.engine.recomputeProject(projectId, { fireEvents: false });
    return this.engine.getSummaryById(projectId)!;
  }

  // ------------------------------------------------------------------
  // Export / import de projet
  // ------------------------------------------------------------------
  buildProjectExport(projectId: number): any {
    const db = this.db();
    const project = this.requireProject(projectId);
    const phases = db.all<Phase>('SELECT * FROM phases WHERE project_id = ? ORDER BY position, id', projectId);
    const tasks = db.all<Task>('SELECT * FROM tasks WHERE project_id = ? AND deleted_at IS NULL ORDER BY id', projectId).map((t) => ({
      ...t,
      dependsOn: db.all<{ dependsOnTaskId: number }>('SELECT depends_on_task_id FROM task_dependencies WHERE task_id = ?', t.id).map((d) => d.dependsOnTaskId),
    }));
    const milestones = db.all<Milestone>('SELECT * FROM milestones WHERE project_id = ? ORDER BY id', projectId);
    const risks = db.all<any>('SELECT * FROM risks WHERE project_id = ? AND deleted_at IS NULL ORDER BY id', projectId);
    const transactions = db.all<any>('SELECT * FROM transactions WHERE project_id = ? AND deleted_at IS NULL ORDER BY id', projectId);
    const notes = db.all<any>('SELECT * FROM notes WHERE project_id = ? AND deleted_at IS NULL ORDER BY id', projectId);
    const documents = db.all<any>(
      'SELECT id, task_id AS taskId, name, folder, type, external_url AS externalUrl, notes FROM documents WHERE project_id = ? AND deleted_at IS NULL ORDER BY id',
      projectId,
    );
    return {
      format: 'pilotis-project',
      version: 1,
      exportedAt: nowIso(),
      app: `Pilotis ${pkg.version}`,
      project,
      phases,
      tasks,
      milestones,
      risks,
      transactions,
      notes,
      documents,
    };
  }

  importData(payload: any): ProjectSummary {
    if (!payload || payload.format !== 'pilotis-project' || !payload.project || typeof payload.project.name !== 'string' || !payload.project.name.trim()) {
      throw new Error('Fichier de projet Pilotis invalide.');
    }
    const db = this.db();
    const now = nowIso();
    const today = todayStr();
    const exists = db.get<{ id: number }>('SELECT id FROM projects WHERE name = ? AND deleted_at IS NULL', payload.project.name.trim());
    const projectName = exists ? `${payload.project.name.trim()} (importé)` : payload.project.name.trim();
    const validColumns = new Set(db.all<{ id: number }>('SELECT id FROM kanban_columns').map((c) => c.id));
    const list = (value: any): any[] => (Array.isArray(value) ? value : []);
    const validStatuses = ['idea', 'to_plan', 'ready', 'in_progress', 'paused', 'waiting', 'watch', 'difficulty', 'done', 'archived', 'abandoned'];
    const validPriorities = ['very_low', 'low', 'normal', 'high', 'urgent'];
    const validModes = ['weighted', 'tasks', 'phases', 'milestones', 'manual'];
    const validTaskStatuses = ['todo', 'in_progress', 'waiting', 'blocked', 'review', 'done'];
    const safeUrl = (raw: any): string | null => {
      if (typeof raw !== 'string' || !raw.trim()) return null;
      try {
        const value = raw.trim();
        const u = new URL(value);
        return u.protocol === 'http:' || u.protocol === 'https:' ? value : null;
      } catch {
        return null;
      }
    };
    let newId = 0;

    db.transaction(() => {
      const p = payload.project;
      const pData: Record<string, any> = {};
      for (const f of PROJECT_FIELDS) pData[f] = p[f];
      pData.name = projectName;
      pData.icon = typeof p.icon === 'string' && p.icon ? p.icon : '🚀';
      pData.color = typeof p.color === 'string' && p.color ? p.color : PROJECT_COLORS[0];
      pData.status = validStatuses.includes(p.status) ? p.status : 'in_progress';
      if (p.archived && pData.status !== 'archived') pData.status = 'archived';
      pData.priority = validPriorities.includes(p.priority) ? p.priority : 'normal';
      pData.progressionMode = validModes.includes(p.progressionMode) ? p.progressionMode : 'weighted';
      pData.tags = Array.isArray(p.tags) ? p.tags : [];
      pData.customFields = p.customFields && typeof p.customFields === 'object' && !Array.isArray(p.customFields) ? p.customFields : {};
      pData.difficulty = clamp(Number(p.difficulty) || 3, 1, 5);
      pData.manualProgress = clamp(Number(p.manualProgress) || 0, 0, 100);
      pData.progressWeight = Math.max(0, Number(p.progressWeight) || 1);
      pData.budgetInitial = Math.max(0, Number(p.budgetInitial) || 0);
      pData.budgetPlanned = Math.max(0, Number(p.budgetPlanned) || 0);
      pData.timeEstimatedMin = Math.max(0, Math.round(Number(p.timeEstimatedMin) || 0));
      pData.progress = 0;
      pData.archived = pData.status === 'archived' ? 1 : 0;
      pData.completedAt = p.completedAt ?? (pData.status === 'done' ? now : null);
      pData.deletedAt = null;
      pData.isPinned = 0;
      pData.isFavorite = 0;
      pData.createdAt = now;
      pData.updatedAt = now;
      pData.lastActivityAt = now;
      newId = db.insert('projects', pData);

      const phaseMap = new Map<number, number>();
      for (const ph of list(payload.phases)) {
        const newPhaseId = db.insert('phases', {
          projectId: newId,
          name: String(ph?.name ?? '').trim() || 'Phase',
          description: ph?.description ?? '',
          position: Number(ph?.position) || 0,
          weight: Math.max(0.01, Number(ph?.weight) || 1),
          startDate: ph?.startDate ?? null,
          endDate: ph?.endDate ?? null,
          color: typeof ph?.color === 'string' && ph.color ? ph.color : PHASE_COLORS[0],
          createdAt: now,
          updatedAt: now,
        });
        if (ph?.id != null) phaseMap.set(ph.id, newPhaseId);
      }
      const taskMap = new Map<number, number>();
      const tasks: any[] = list(payload.tasks);
      for (const t of tasks) {
        const newTaskId = db.insert('tasks', {
          projectId: newId,
          phaseId: t.phaseId != null ? phaseMap.get(t.phaseId) ?? null : null,
          parentId: null,
          kanbanColumnId: t.kanbanColumnId != null && validColumns.has(t.kanbanColumnId) ? t.kanbanColumnId : null,
          name: String(t.name ?? '').trim() || 'Tâche importée',
          description: t.description ?? '',
          category: t.category ?? 'Autre',
          priority: validPriorities.includes(t.priority) ? t.priority : 'normal',
          status: validTaskStatuses.includes(t.status) ? t.status : 'todo',
          startDate: t.startDate ?? null,
          dueDate: t.dueDate ?? null,
          endDate: t.endDate ?? null,
          estimatedMin: Math.max(0, Math.round(Number(t.estimatedMin) || 0)),
          progress: clamp(Number(t.progress) || 0, 0, 100),
          notes: t.notes ?? '',
          tags: Array.isArray(t.tags) ? t.tags : [],
          importance: clamp(Number(t.importance) || 3, 1, 5),
          weight: Math.max(0.01, Number(t.weight) || 1),
          assignee: t.assignee ?? '',
          recurrenceRule: ['daily', 'weekly', 'monthly'].includes(t.recurrenceRule) ? t.recurrenceRule : '',
          recurrenceEnd: t.recurrenceEnd ?? null,
          checklist: list(t.checklist).map((c: any) => ({ id: c?.id || uid('chk'), text: String(c?.text ?? ''), done: Boolean(c?.done) })),
          isToday: t.isToday ? 1 : 0,
          isWeek: t.isWeek ? 1 : 0,
          archived: t.archived ? 1 : 0,
          deletedAt: null,
          deletedBatch: null,
          completedAt: t.completedAt ?? null,
          createdAt: t.createdAt || now,
          updatedAt: now,
        });
        if (t.id != null) taskMap.set(t.id, newTaskId);
      }
      for (const t of tasks) {
        const mapped = taskMap.get(t.id);
        if (mapped == null) continue;
        const parent = t.parentId != null ? taskMap.get(t.parentId) ?? null : null;
        if (parent != null && parent !== mapped) db.run('UPDATE tasks SET parent_id = ? WHERE id = ?', parent, mapped);
        for (const dep of list(t.dependsOn)) {
          const depMapped = taskMap.get(dep);
          if (depMapped != null && depMapped !== mapped) db.run('INSERT OR IGNORE INTO task_dependencies (task_id, depends_on_task_id) VALUES (?, ?)', mapped, depMapped);
        }
      }
      for (const m of list(payload.milestones)) {
        db.insert('milestones', {
          projectId: newId,
          name: String(m?.name ?? '').trim() || 'Jalon',
          description: m?.description ?? '',
          targetDate: m?.targetDate ?? null,
          status: m?.status === 'reached' ? 'reached' : 'pending',
          importance: clamp(Number(m?.importance) || 3, 1, 5),
          reachedAt: m?.reachedAt ?? null,
          createdAt: now,
          updatedAt: now,
        });
      }
      for (const r of list(payload.risks)) {
        db.insert('risks', {
          projectId: newId,
          taskId: r?.taskId != null ? taskMap.get(r.taskId) ?? null : null,
          title: String(r?.title ?? '').trim() || 'Risque',
          description: r?.description ?? '',
          type: ['risk', 'issue', 'blocker', 'opportunity'].includes(r?.type) ? r.type : 'risk',
          probability: clamp(Number(r?.probability) || 3, 1, 5),
          impact: clamp(Number(r?.impact) || 3, 1, 5),
          status: ['open', 'monitoring', 'resolved', 'ignored'].includes(r?.status) ? r.status : 'open',
          cause: r?.cause ?? '',
          solution: r?.solution ?? '',
          dueDate: r?.dueDate ?? null,
          resolvedAt: r?.resolvedAt ?? null,
          createdAt: now,
          updatedAt: now,
        });
      }
      for (const t of list(payload.transactions)) {
        db.insert('transactions', {
          projectId: newId,
          type: t?.type === 'income' ? 'income' : 'expense',
          category: t?.category ?? 'Divers',
          label: String(t?.label ?? '').trim() || 'Transaction',
          amount: Number(t?.amount) || 0,
          date: typeof t?.date === 'string' && t.date ? t.date : today,
          notes: t?.notes ?? '',
          createdAt: now,
          updatedAt: now,
        });
      }
      for (const n of list(payload.notes)) {
        db.insert('notes', {
          projectId: newId,
          taskId: n?.taskId != null ? taskMap.get(n.taskId) ?? null : null,
          title: String(n?.title ?? '').trim() || 'Note',
          content: n?.content ?? '',
          kind: n?.kind ?? 'note',
          tags: Array.isArray(n?.tags) ? n.tags : [],
          isPinned: n?.isPinned ? 1 : 0,
          createdAt: now,
          updatedAt: now,
        });
      }
      for (const d of list(payload.documents)) {
        const externalUrl = safeUrl(d?.externalUrl);
        db.insert('documents', {
          projectId: newId,
          taskId: d?.taskId != null ? taskMap.get(d.taskId) ?? null : null,
          name: String(d?.name ?? '').trim() || 'Document',
          folder: d?.folder ?? 'Général',
          type: externalUrl ? 'link' : ['pdf', 'image', 'doc', 'other'].includes(d?.type) ? d.type : 'other',
          filePath: null,
          externalUrl,
          sizeBytes: 0,
          notes: d?.notes ?? '',
          createdAt: now,
        });
      }
    });
    this.engine.log('project', newId, 'imported', `Projet importé sous le nom « ${projectName} ».`, newId);
    this.engine.recomputeProject(newId, { fireEvents: false });
    return this.engine.getSummaryById(newId)!;
  }

  saveAsTemplate(projectId: number, name: string): Template {
    const db = this.db();
    const project = this.requireProject(projectId);
    const phases = db.all<Phase>('SELECT * FROM phases WHERE project_id = ? ORDER BY position, id', projectId);
    const tasks = db.all<Task>('SELECT * FROM tasks WHERE project_id = ? AND deleted_at IS NULL AND archived = 0 ORDER BY id', projectId);
    const milestones = db.all<Milestone>('SELECT * FROM milestones WHERE project_id = ? ORDER BY id', projectId);
    const today = todayStr();
    const startRef = project.startActual || project.startPlanned || today;
    const off = (d: string | null) => (d ? Math.max(0, diffDays(startRef, d)) : 0);

    const topTasks = tasks.filter((t) => t.parentId == null);
    const childrenOf = (id: number) => tasks.filter((t) => t.parentId === id);
    const data: ProjectTemplateData = {
      category: project.category,
      type: project.type,
      priority: project.priority,
      difficulty: project.difficulty,
      objective: project.objective,
      expectedResult: project.expectedResult,
      tags: project.tags,
      notes: '',
      phases: [],
    };
    const assignedTaskIds = new Set<number>();
    for (const ph of phases) {
      const phTasks = topTasks.filter((t) => t.phaseId === ph.id);
      phTasks.forEach((t) => assignedTaskIds.add(t.id));
      data.phases!.push({
        name: ph.name,
        description: ph.description,
        weight: ph.weight,
        color: ph.color,
        startOffset: off(ph.startDate),
        endOffset: Math.max(off(ph.startDate), off(ph.endDate)),
        tasks: phTasks.map((t) => ({
          name: t.name,
          description: t.description,
          estimatedMin: t.estimatedMin,
          priority: t.priority,
          importance: t.importance,
          weight: t.weight,
          startOffset: off(t.startDate),
          dueOffset: Math.max(off(t.startDate), off(t.dueDate)),
          subtasks: childrenOf(t.id).map((c) => ({ name: c.name, estimatedMin: c.estimatedMin })),
          checklist: (t.checklist ?? []).map((c) => ({ text: c.text })),
        })),
      });
    }
    const orphans = topTasks.filter((t) => !assignedTaskIds.has(t.id));
    if (orphans.length > 0) {
      data.phases!.push({
        name: 'Tâches diverses',
        weight: 1,
        startOffset: 0,
        endOffset: Math.max(1, ...orphans.map((t) => off(t.dueDate))),
        tasks: orphans.map((t) => ({
          name: t.name,
          description: t.description,
          estimatedMin: t.estimatedMin,
          priority: t.priority,
          importance: t.importance,
          weight: t.weight,
          startOffset: off(t.startDate),
          dueOffset: Math.max(off(t.startDate), off(t.dueDate)),
          subtasks: childrenOf(t.id).map((c) => ({ name: c.name, estimatedMin: c.estimatedMin })),
          checklist: (t.checklist ?? []).map((c) => ({ text: c.text })),
        })),
      });
    }
    if (data.phases!.length === 0) {
      data.phases = [{ name: 'Phase principale', weight: 1, startOffset: 0, endOffset: 7, tasks: [] }];
    }
    const firstPhase = data.phases![0];
    firstPhase.milestones = milestones.map((m) => ({
      name: m.name,
      targetOffset: off(m.targetDate),
      importance: m.importance,
    }));
    return this.engine.projects.templates.save({
      name: name.trim() || `${project.name} — modèle`,
      description: `Modèle créé depuis le projet « ${project.name} ».`,
      kind: 'project',
      data,
    });
  }

  // ------------------------------------------------------------------
  // Phases
  // ------------------------------------------------------------------
  listPhases(projectId: number): Phase[] {
    const db = this.db();
    const phases = db.all<Phase>('SELECT * FROM phases WHERE project_id = ? ORDER BY position, id', projectId);
    const tasks = db.all<Task>('SELECT * FROM tasks WHERE project_id = ? AND deleted_at IS NULL AND archived = 0', projectId);
    const ids = new Set(tasks.map((t) => t.id));
    const parentIds = new Set(tasks.map((t) => t.parentId).filter((id): id is number => id != null && ids.has(id)));
    const leaves = tasks.filter((t) => !parentIds.has(t.id));
    return phases.map((ph) => {
      const phLeaves = leaves.filter((t) => t.phaseId === ph.id);
      let sum = 0;
      let weight = 0;
      for (const t of phLeaves) {
        const w = Math.max(0.01, t.weight || 1);
        sum += (t.status === 'done' ? 100 : clamp(t.progress || 0, 0, 100)) * w;
        weight += w;
      }
      const phTasks = tasks.filter((t) => t.phaseId === ph.id);
      return {
        ...ph,
        progress: weight > 0 ? Math.round((sum / weight) * 10) / 10 : 0,
        taskCount: phTasks.length,
        doneCount: phTasks.filter((t) => t.status === 'done').length,
      };
    });
  }

  listAllPhases(): (Phase & { projectName: string; projectColor: string })[] {
    const projects = this.db().all<{ id: number; name: string; color: string }>(
      'SELECT id, name, color FROM projects WHERE deleted_at IS NULL AND archived = 0 ORDER BY is_pinned DESC, updated_at DESC, id DESC',
    );
    const all: (Phase & { projectName: string; projectColor: string })[] = [];
    for (const p of projects) {
      for (const ph of this.listPhases(p.id)) all.push({ ...ph, projectName: p.name, projectColor: p.color });
    }
    return all;
  }

  savePhase(input: PhaseInput): Phase {
    if (!input.projectId) throw new Error('Projet obligatoire.');
    this.requireProject(input.projectId);
    if (!input.name || !input.name.trim()) throw new Error('Le nom de la phase est obligatoire.');
    const db = this.db();
    const now = nowIso();
    let id = input.id;
    const data: Record<string, any> = {
      projectId: input.projectId,
      name: input.name.trim(),
      description: input.description ?? '',
      weight: Math.max(0.01, Number(input.weight) || 1),
      startDate: input.startDate ?? null,
      endDate: input.endDate ?? null,
      color: input.color ?? PHASE_COLORS[0],
      updatedAt: now,
    };
    if (id) {
      const existing = db.get<Phase>('SELECT * FROM phases WHERE id = ?', id);
      if (!existing) throw new Error('Phase introuvable.');
      if (existing.projectId !== input.projectId) throw new Error('Cette phase n’appartient pas au projet choisi.');
      if (input.position === undefined) delete data.position;
      else data.position = input.position;
      db.update('phases', id, data);
    } else {
      const maxPos = Number(db.get<{ m: number | null }>('SELECT MAX(position) AS m FROM phases WHERE project_id = ?', input.projectId)?.m ?? -1);
      data.position = input.position ?? maxPos + 1;
      data.createdAt = now;
      id = db.insert('phases', data);
    }
    this.engine.touchProject(input.projectId);
    this.engine.log('phase', id, input.id ? 'updated' : 'created', `Phase « ${data.name} » ${input.id ? 'modifiée' : 'créée'}.`, input.projectId);
    this.engine.recomputeProject(input.projectId);
    return this.listPhases(input.projectId).find((p) => p.id === id)!;
  }

  deletePhase(id: number): void {
    const db = this.db();
    const phase = db.get<Phase>('SELECT * FROM phases WHERE id = ?', id);
    if (!phase) return;
    db.run('UPDATE tasks SET phase_id = NULL WHERE phase_id = ?', id);
    db.run('DELETE FROM phases WHERE id = ?', id);
    this.engine.touchProject(phase.projectId);
    this.engine.log('phase', id, 'deleted', `Phase « ${phase.name} » supprimée (les tâches sont conservées sans phase).`, phase.projectId);
    this.engine.recomputeProject(phase.projectId);
  }

  // ------------------------------------------------------------------
  // Jalons
  // ------------------------------------------------------------------
  listMilestones(projectId?: number): Milestone[] {
    const db = this.db();
    const today = todayStr();
    const rows = projectId != null
      ? db.all<any>(
          `SELECT m.*, p.name AS project_name, p.color AS project_color FROM milestones m
           JOIN projects p ON p.id = m.project_id WHERE m.project_id = ? AND p.deleted_at IS NULL
           ORDER BY m.target_date IS NULL, m.target_date, m.id`,
          projectId,
        )
      : db.all<any>(
          `SELECT m.*, p.name AS project_name, p.color AS project_color FROM milestones m
           JOIN projects p ON p.id = m.project_id WHERE p.deleted_at IS NULL
           ORDER BY m.target_date IS NULL, m.target_date, m.id`,
        );
    return rows.map((m: Milestone) => ({
      ...m,
      isLate: m.status !== 'reached' && Boolean(m.targetDate && m.targetDate < today),
    }));
  }

  saveMilestone(input: MilestoneInput): Milestone {
    if (!input.projectId) throw new Error('Projet obligatoire.');
    this.requireProject(input.projectId);
    if (!input.name || !input.name.trim()) throw new Error('Le nom du jalon est obligatoire.');
    const db = this.db();
    const now = nowIso();
    let id = input.id;
    const existing = id ? db.get<Milestone>('SELECT * FROM milestones WHERE id = ?', id) : null;
    const status = input.status ?? existing?.status ?? 'pending';
    const data: Record<string, any> = {
      projectId: input.projectId,
      name: input.name.trim(),
      description: input.description ?? existing?.description ?? '',
      targetDate: input.targetDate !== undefined ? input.targetDate : existing?.targetDate ?? null,
      status,
      importance: clamp(Number(input.importance ?? existing?.importance ?? 3) || 3, 1, 5),
      reachedAt: status === 'reached' ? existing?.reachedAt || now : null,
      updatedAt: now,
    };
    if (id) {
      if (!existing) throw new Error('Jalon introuvable.');
      if (existing.projectId !== input.projectId) throw new Error('Ce jalon n’appartient pas au projet choisi.');
      db.update('milestones', id, data);
    } else {
      data.createdAt = now;
      id = db.insert('milestones', data);
    }
    this.engine.touchProject(input.projectId);
    const becameReached = status === 'reached' && existing?.status !== 'reached';
    this.engine.log(
      'milestone',
      id!,
      becameReached ? 'reached' : input.id ? 'updated' : 'created',
      becameReached ? `Jalon « ${data.name} » atteint.` : `Jalon « ${data.name} » ${input.id ? 'modifié' : 'créé'}.`,
      input.projectId,
    );
    this.engine.recomputeProject(input.projectId, { fireEvents: false });
    if (becameReached) {
      this.engine.automations.fireEvent('milestone_reached', { projectId: input.projectId, milestoneId: id, entityKey: `${id}:${now}` });
    }
    return this.listMilestones(input.projectId).find((m) => m.id === id)!;
  }

  deleteMilestone(id: number): void {
    const db = this.db();
    const row = db.get<Milestone>('SELECT * FROM milestones WHERE id = ?', id);
    if (!row) return;
    db.run('DELETE FROM milestones WHERE id = ?', id);
    this.engine.touchProject(row.projectId);
    this.engine.log('milestone', id, 'deleted', `Jalon « ${row.name} » supprimé.`, row.projectId);
    this.engine.recomputeProject(row.projectId);
  }

  setMilestoneReached(id: number, reached: boolean): Milestone {
    const row = this.db().get<Milestone>('SELECT * FROM milestones WHERE id = ?', id);
    if (!row) throw new Error('Jalon introuvable.');
    return this.saveMilestone({
      id: row.id,
      projectId: row.projectId,
      name: row.name,
      description: row.description,
      targetDate: row.targetDate,
      status: reached ? 'reached' : 'pending',
      importance: row.importance,
    });
  }

  // ------------------------------------------------------------------
  // Modèles
  // ------------------------------------------------------------------
  templates = {
    list: (kind?: 'project' | 'task'): Template[] => {
      if (kind) return this.db().all<Template>('SELECT * FROM templates WHERE kind = ? ORDER BY name COLLATE NOCASE', kind);
      return this.db().all<Template>('SELECT * FROM templates ORDER BY kind, name COLLATE NOCASE');
    },
    save: (input: TemplateInput): Template => {
      if (!input.name || !input.name.trim()) throw new Error('Le nom du modèle est obligatoire.');
      if (!['project', 'task'].includes(input.kind)) throw new Error('Type de modèle invalide.');
      const now = nowIso();
      const data: Record<string, any> = {
        name: input.name.trim(),
        description: input.description ?? '',
        kind: input.kind,
        data: input.data ?? {},
        updatedAt: now,
      };
      let id = input.id;
      if (id) {
        const existing = this.db().get<Template>('SELECT * FROM templates WHERE id = ?', id);
        if (!existing) throw new Error('Modèle introuvable.');
        this.db().update('templates', id, data);
      } else {
        data.createdAt = now;
        id = this.db().insert('templates', data);
      }
      return this.db().get<Template>('SELECT * FROM templates WHERE id = ?', id)!;
    },
    delete: (id: number): void => {
      this.db().run('DELETE FROM templates WHERE id = ?', id);
    },
  };

  // Utilisé par le service tâches pour les modèles de tâches.
  saveTaskTemplate(input: TemplateInput): Template {
    return this.templates.save(input);
  }

  // ------------------------------------------------------------------
  // Dossier de stockage (déplacement) : utile pour les tests / exports
  // ------------------------------------------------------------------
  openDocumentPath(docId: number): string | null {
    const row = this.db().get<any>('SELECT * FROM documents WHERE id = ? AND deleted_at IS NULL', docId);
    if (!row) return null;
    if (row.externalUrl) return null;
    if (!row.filePath) return null;
    const abs = this.engine.resolveManaged(row.filePath);
    return path.normalize(abs);
  }
}
