import type { Engine } from '../engine';
import { entryElapsedSec } from '../engine';
import type { ObjectiveInput, TransactionInput } from '../../shared/api';
import {
  formatMoney,
  isValidDateStr,
  nowIso,
  startOfWeek,
  todayStr,
} from '../../shared/date';
import type { Objective, Project, Task, TimeEntry, Transaction } from '../../shared/types';

export interface ManualTimeInput {
  id?: number;
  projectId?: number | null;
  taskId?: number | null;
  description?: string;
  date: string;
  durationMin: number;
  startTime?: string;
}

export class TrackingService {
  constructor(private engine: Engine) {}

  private db() {
    return this.engine.db;
  }

  // ------------------------------------------------------------------
  // Temps & chronomètre
  // ------------------------------------------------------------------
  listTime(filters: { from?: string; to?: string; projectId?: number; taskId?: number } = {}): TimeEntry[] {
    const where: string[] = ['(e.project_id IS NULL OR p.deleted_at IS NULL)'];
    const params: any[] = [];
    if (filters.from) {
      where.push('e.date >= ?');
      params.push(filters.from);
    }
    if (filters.to) {
      where.push('e.date <= ?');
      params.push(filters.to);
    }
    if (filters.projectId !== undefined) {
      where.push('e.project_id = ?');
      params.push(filters.projectId);
    }
    if (filters.taskId !== undefined) {
      where.push('e.task_id = ?');
      params.push(filters.taskId);
    }
    const rows = this.db().all<TimeEntry>(
      `SELECT e.*, p.name AS project_name, p.color AS project_color, t.name AS task_name
       FROM time_entries e
       LEFT JOIN projects p ON p.id = e.project_id
       LEFT JOIN tasks t ON t.id = e.task_id
       WHERE ${where.join(' AND ')}
       ORDER BY e.date DESC, e.start_time DESC, e.id DESC`,
      ...params,
    );
    const nowMs = Date.now();
    return rows.map((e) => ({
      ...e,
      elapsedSec: Math.round(entryElapsedSec(e, nowMs)),
    }));
  }

  private getTimeEntry(id: number): TimeEntry | null {
    const row = this.db().get<TimeEntry>(
      `SELECT e.*, p.name AS project_name, p.color AS project_color, t.name AS task_name
       FROM time_entries e
       LEFT JOIN projects p ON p.id = e.project_id
       LEFT JOIN tasks t ON t.id = e.task_id
       WHERE e.id = ?`,
      id,
    );
    return row ? { ...row, elapsedSec: Math.round(entryElapsedSec(row)) } : null;
  }

  activeTimer(): TimeEntry | null {
    const row = this.db().get<TimeEntry>(
      `SELECT e.*, p.name AS project_name, p.color AS project_color, t.name AS task_name
       FROM time_entries e
       LEFT JOIN projects p ON p.id = e.project_id
       LEFT JOIN tasks t ON t.id = e.task_id
       WHERE e.is_running = 1
       ORDER BY e.id DESC LIMIT 1`,
    );
    return row ? { ...row, elapsedSec: Math.round(entryElapsedSec(row)) } : null;
  }

  startTimer(input: { taskId?: number | null; projectId?: number | null; description?: string }): TimeEntry {
    const db = this.db();
    let projectId: number | null = input.projectId ?? null;
    let taskId: number | null = input.taskId ?? null;
    if (taskId != null) {
      const task = db.get<Task>('SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL', taskId);
      if (!task) throw new Error('Tâche introuvable pour le chronomètre.');
      if (input.projectId != null && input.projectId !== task.projectId) {
        throw new Error('La tâche choisie n’appartient pas au projet sélectionné.');
      }
      projectId = task.projectId;
    } else if (projectId != null) {
      const project = db.get<Project>('SELECT id FROM projects WHERE id = ? AND deleted_at IS NULL', projectId);
      if (!project) throw new Error('Projet introuvable pour le chronomètre.');
    }
    // Un seul chronomètre actif à la fois : on arrête le précédent proprement.
    const active = db.get<TimeEntry>('SELECT * FROM time_entries WHERE is_running = 1');
    if (active) this.stopTimer();
    const now = nowIso();
    const id = db.insert('time_entries', {
      projectId,
      taskId,
      description: (input.description ?? '').trim(),
      date: todayStr(),
      startTime: now,
      endTime: null,
      durationSec: 0,
      isRunning: 1,
      isPaused: 0,
      createdAt: now,
    });
    this.engine.touchProject(projectId);
    this.engine.log('time', id, 'started', `Chronomètre démarré${taskId ? ' sur une tâche' : projectId ? ' sur un projet' : ''}.`, projectId);
    return this.activeTimer()!;
  }

  pauseTimer(): TimeEntry | null {
    const db = this.db();
    const active = db.get<TimeEntry>('SELECT * FROM time_entries WHERE is_running = 1 ORDER BY id DESC LIMIT 1');
    if (!active) return null;
    if (active.isPaused) return this.activeTimer();
    const sec = Math.max(0, Math.round(entryElapsedSec(active)));
    db.run('UPDATE time_entries SET duration_sec = ?, is_paused = 1, start_time = ? WHERE id = ?', sec, nowIso(), active.id);
    this.engine.log('time', active.id, 'paused', 'Chronomètre mis en pause.', active.projectId);
    return this.activeTimer();
  }

  resumeTimer(): TimeEntry | null {
    const db = this.db();
    const active = db.get<TimeEntry>('SELECT * FROM time_entries WHERE is_running = 1 ORDER BY id DESC LIMIT 1');
    if (!active) return null;
    if (!active.isPaused) return this.activeTimer();
    db.run('UPDATE time_entries SET is_paused = 0, start_time = ? WHERE id = ?', nowIso(), active.id);
    this.engine.log('time', active.id, 'resumed', 'Chronomètre repris.', active.projectId);
    return this.activeTimer();
  }

  stopTimer(): TimeEntry | null {
    const db = this.db();
    const active = db.get<TimeEntry>('SELECT * FROM time_entries WHERE is_running = 1 ORDER BY id DESC LIMIT 1');
    if (!active) return null;
    const now = nowIso();
    const sec = Math.max(1, Math.round(entryElapsedSec(active)));
    db.run('UPDATE time_entries SET duration_sec = ?, end_time = ?, is_running = 0, is_paused = 0 WHERE id = ?', sec, now, active.id);
    this.engine.touchProject(active.projectId);
    this.engine.log('time', active.id, 'stopped', `Chronomètre arrêté (${Math.round(sec / 60)} min).`, active.projectId);
    if (active.projectId != null) this.engine.recomputeProject(active.projectId, { fireEvents: false });
    return this.getTimeEntry(active.id);
  }

  saveManualTime(input: ManualTimeInput): TimeEntry {
    const db = this.db();
    const minutes = Number(input.durationMin);
    if (!Number.isFinite(minutes) || minutes <= 0) throw new Error('La durée doit être supérieure à zéro.');
    if (minutes > 24 * 60) throw new Error('La durée ne peut pas dépasser 24 heures.');
    if (!isValidDateStr(input.date)) throw new Error('Date invalide.');
    const existing = input.id ? db.get<TimeEntry>('SELECT * FROM time_entries WHERE id = ?', input.id) : null;
    if (input.id && !existing) throw new Error('Entrée de temps introuvable.');

    let projectId: number | null = input.projectId !== undefined ? input.projectId : existing?.projectId ?? null;
    let taskId: number | null = input.taskId !== undefined ? input.taskId : existing?.taskId ?? null;
    if (taskId != null) {
      const task = db.get<Task>('SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL', taskId);
      if (!task) throw new Error('Tâche introuvable.');
      if (input.projectId != null && task.projectId !== input.projectId) throw new Error('La tâche n’appartient pas au projet choisi.');
      projectId = task.projectId;
    } else if (projectId != null) {
      const project = db.get<Project>('SELECT id FROM projects WHERE id = ? AND deleted_at IS NULL', projectId);
      if (!project) throw new Error('Projet introuvable.');
    }
    const sec = Math.round(minutes * 60);
    let startIso: string;
    if (input.startTime && !Number.isNaN(new Date(input.startTime).getTime())) {
      startIso = new Date(input.startTime).toISOString();
    } else {
      const d = new Date(`${input.date}T09:00:00`);
      startIso = d.toISOString();
    }
    // Si l'heure n'est pas fournie, on garde l'heure de début existante pour une modification.
    // Si la date change, on conserve l'heure mais on la replace sur la nouvelle date.
    if (existing && input.startTime === undefined) {
      if (input.date === existing.date) {
        startIso = existing.startTime;
      } else {
        const previous = new Date(existing.startTime);
        const next = new Date(`${input.date}T09:00:00`);
        if (!Number.isNaN(previous.getTime())) next.setHours(previous.getHours(), previous.getMinutes(), previous.getSeconds(), 0);
        startIso = next.toISOString();
      }
    }
    const endIso = new Date(new Date(startIso).getTime() + sec * 1000).toISOString();
    const data: Record<string, any> = {
      projectId,
      taskId,
      description: input.description !== undefined ? input.description.trim() : existing?.description ?? '',
      date: input.date,
      startTime: startIso,
      endTime: endIso,
      durationSec: sec,
      isRunning: 0,
      isPaused: 0,
    };
    let id = input.id;
    if (id) {
      db.update('time_entries', id, data);
      if (existing?.projectId != null && existing.projectId !== projectId) this.engine.touchProject(existing.projectId);
    } else {
      data.createdAt = nowIso();
      id = db.insert('time_entries', data);
    }
    this.engine.touchProject(projectId);
    this.engine.log('time', id!, input.id ? 'updated' : 'manual', `Temps saisi manuellement : ${minutes} min.`, projectId);
    if (existing?.projectId != null && existing.projectId !== projectId) this.engine.recomputeProject(existing.projectId, { fireEvents: false });
    return this.getTimeEntry(id!)!;
  }

  deleteTime(id: number): void {
    const db = this.db();
    const row = db.get<TimeEntry>('SELECT * FROM time_entries WHERE id = ?', id);
    if (!row) return;
    db.run('DELETE FROM time_entries WHERE id = ?', id);
    this.engine.touchProject(row.projectId);
    this.engine.log('time', id, 'deleted', `Entrée de temps supprimée (${Math.round((row.durationSec || 0) / 60)} min).`, row.projectId);
  }

  // ------------------------------------------------------------------
  // Budget, dépenses et revenus
  // ------------------------------------------------------------------
  listTransactions(filters: { projectId?: number; type?: string; from?: string; to?: string } = {}): Transaction[] {
    const where: string[] = ['t.deleted_at IS NULL', 'p.deleted_at IS NULL'];
    const params: any[] = [];
    if (filters.projectId !== undefined) {
      where.push('t.project_id = ?');
      params.push(filters.projectId);
    }
    if (filters.type) {
      where.push('t.type = ?');
      params.push(filters.type);
    }
    if (filters.from) {
      where.push('t.date >= ?');
      params.push(filters.from);
    }
    if (filters.to) {
      where.push('t.date <= ?');
      params.push(filters.to);
    }
    return this.db().all<Transaction>(
      `SELECT t.*, p.name AS project_name, p.color AS project_color
       FROM transactions t JOIN projects p ON p.id = t.project_id
       WHERE ${where.join(' AND ')}
       ORDER BY t.date DESC, t.id DESC`,
      ...params,
    );
  }

  private getTransaction(id: number): Transaction {
    const row = this.db().get<Transaction>(
      `SELECT t.*, p.name AS project_name, p.color AS project_color
       FROM transactions t JOIN projects p ON p.id = t.project_id WHERE t.id = ?`,
      id,
    );
    if (!row) throw new Error('Transaction introuvable.');
    return row;
  }

  saveTransaction(input: TransactionInput): Transaction {
    const db = this.db();
    const existing = input.id ? db.get<Transaction>('SELECT * FROM transactions WHERE id = ? AND deleted_at IS NULL', input.id) : null;
    if (input.id && !existing) throw new Error('Transaction introuvable.');
    const projectId = input.projectId ?? existing?.projectId;
    if (projectId == null) throw new Error('Projet obligatoire.');
    const project = db.get<Project>('SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL', projectId);
    if (!project) throw new Error('Projet introuvable.');
    const label = String(input.label ?? existing?.label ?? '').trim();
    if (!label) throw new Error('Le libellé est obligatoire.');
    const amount = Number(input.amount ?? existing?.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Le montant doit être supérieur à zéro.');
    const type = input.type === 'income' || input.type === 'expense' ? input.type : existing?.type ?? 'expense';
    const date = input.date !== undefined ? input.date : existing?.date ?? todayStr();
    if (!isValidDateStr(date)) throw new Error('Date invalide.');
    const data: Record<string, any> = {
      projectId,
      type,
      category: (input.category ?? existing?.category ?? (type === 'expense' ? 'Divers' : 'Autre revenu')).trim() || 'Divers',
      label,
      amount: Math.round(amount * 100) / 100,
      date,
      notes: input.notes ?? existing?.notes ?? '',
      updatedAt: nowIso(),
    };
    if (input.attachmentPath !== undefined) data.attachmentPath = input.attachmentPath;
    if (input.attachmentName !== undefined) data.attachmentName = input.attachmentName;
    let id = input.id;
    if (id) {
      db.update('transactions', id, data);
      if (existing?.projectId != null && existing.projectId !== projectId) this.engine.touchProject(existing.projectId);
    } else {
      data.attachmentPath = null;
      data.attachmentName = null;
      data.createdAt = nowIso();
      id = db.insert('transactions', data);
    }
    this.engine.touchProject(projectId);
    this.engine.log(
      'transaction',
      id!,
      input.id ? 'updated' : 'created',
      `${type === 'expense' ? 'Dépense' : 'Revenu'} « ${label} » de ${formatMoney(data.amount, this.engine.getSettings().currency)} ${input.id ? 'modifié' : 'enregistré'}.`,
      projectId,
    );
    this.engine.recomputeProject(projectId, { fireEvents: false });
    if (existing?.projectId != null && existing.projectId !== projectId) this.engine.recomputeProject(existing.projectId, { fireEvents: false });
    // Les seuils budgétaires sont évalués immédiatement après une écriture financière.
    try {
      const affected = [projectId];
      if (existing?.projectId != null && existing.projectId !== projectId) affected.push(existing.projectId);
      this.engine.automations.runBudgetChecks(affected);
    } catch {
      /* ne jamais bloquer l'enregistrement d'une transaction */
    }
    return this.getTransaction(id!);
  }

  deleteTransaction(id: number): void {
    const row = this.db().get<Transaction>('SELECT * FROM transactions WHERE id = ? AND deleted_at IS NULL', id);
    if (!row) return;
    const now = nowIso();
    this.db().run('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ?', now, now, id);
    this.engine.log('transaction', id, 'deleted', `${row.type === 'expense' ? 'Dépense' : 'Revenu'} « ${row.label} » placé dans la corbeille.`, row.projectId);
    this.engine.touchProject(row.projectId);
    this.engine.recomputeProject(row.projectId, { fireEvents: false });
  }

  private deleteAttachmentIfUnused(filePath: string | null | undefined, exceptId: number): void {
    if (!filePath) return;
    const other = this.db().get<{ c: number }>('SELECT COUNT(*) AS c FROM transactions WHERE attachment_path = ? AND id <> ?', filePath, exceptId);
    if (!other || Number(other.c) === 0) this.engine.deleteManagedFile(filePath);
  }

  setTransactionAttachment(id: number, sourcePath: string): Transaction {
    const db = this.db();
    const existing = db.get<Transaction>('SELECT * FROM transactions WHERE id = ? AND deleted_at IS NULL', id);
    if (!existing) throw new Error('Transaction introuvable.');
    const stored = this.engine.copyIntoManaged(sourcePath, 'justificatifs');
    const old = existing.attachmentPath;
    db.run('UPDATE transactions SET attachment_path = ?, attachment_name = ?, updated_at = ? WHERE id = ?', stored.relPath, stored.name, nowIso(), id);
    this.deleteAttachmentIfUnused(old, id);
    this.engine.log('transaction', id, 'attachment', `Justificatif « ${stored.name} » joint.`, existing.projectId);
    this.engine.touchProject(existing.projectId);
    return this.getTransaction(id);
  }

  removeTransactionAttachment(id: number): Transaction {
    const db = this.db();
    const existing = db.get<Transaction>('SELECT * FROM transactions WHERE id = ? AND deleted_at IS NULL', id);
    if (!existing) throw new Error('Transaction introuvable.');
    db.run('UPDATE transactions SET attachment_path = NULL, attachment_name = NULL, updated_at = ? WHERE id = ?', nowIso(), id);
    this.deleteAttachmentIfUnused(existing.attachmentPath, id);
    this.engine.log('transaction', id, 'attachment_removed', 'Justificatif retiré.', existing.projectId);
    return this.getTransaction(id);
  }

  // ------------------------------------------------------------------
  // Objectifs quotidiens / hebdomadaires
  // ------------------------------------------------------------------
  listObjectives(filters: { period?: 'day' | 'week'; from?: string; to?: string; projectId?: number } = {}): Objective[] {
    const where: string[] = ['(o.project_id IS NULL OR p.deleted_at IS NULL)'];
    const params: any[] = [];
    if (filters.period) {
      where.push('o.period = ?');
      params.push(filters.period);
    }
    if (filters.from) {
      where.push('o.date_ref >= ?');
      params.push(filters.from);
    }
    if (filters.to) {
      where.push('o.date_ref <= ?');
      params.push(filters.to);
    }
    if (filters.projectId !== undefined) {
      where.push('o.project_id = ?');
      params.push(filters.projectId);
    }
    return this.db().all<Objective>(
      `SELECT o.*, p.name AS project_name, p.color AS project_color
       FROM objectives o LEFT JOIN projects p ON p.id = o.project_id
       WHERE ${where.join(' AND ')}
       ORDER BY o.date_ref DESC, o.completed ASC, o.id ASC`,
      ...params,
    );
  }

  private getObjective(id: number): Objective | null {
    return this.db().get<Objective>(
      `SELECT o.*, p.name AS project_name, p.color AS project_color
       FROM objectives o LEFT JOIN projects p ON p.id = o.project_id
       WHERE o.id = ?`,
      id,
    );
  }

  saveObjective(input: ObjectiveInput): Objective {
    const db = this.db();
    const existing = input.id ? db.get<Objective>('SELECT * FROM objectives WHERE id = ?', input.id) : null;
    if (input.id && !existing) throw new Error('Objectif introuvable.');
    const title = String(input.title ?? existing?.title ?? '').trim();
    if (!title) throw new Error('L’intitulé de l’objectif est obligatoire.');
    const period: 'day' | 'week' = (input.period ?? existing?.period) === 'week' ? 'week' : 'day';
    const settings = this.engine.getSettings();
    const fallbackDate = period === 'week' ? startOfWeek(todayStr(), settings.weekStart) : todayStr();
    const requestedDate = input.dateRef || existing?.dateRef;
    const dateRef = isValidDateStr(requestedDate) ? (requestedDate as string) : fallbackDate;
    let projectId = input.projectId !== undefined ? input.projectId : existing?.projectId ?? null;
    if (projectId != null) {
      const p = db.get<{ id: number }>('SELECT id FROM projects WHERE id = ? AND deleted_at IS NULL', projectId);
      if (!p) projectId = null;
    }
    const completed = input.completed !== undefined ? (input.completed ? 1 : 0) : existing?.completed ?? 0;
    const completedAt = completed ? existing?.completedAt || nowIso() : null;
    const data: Record<string, any> = {
      title,
      description: input.description ?? existing?.description ?? '',
      period,
      dateRef,
      projectId,
      completed,
      completedAt,
    };
    let id = input.id;
    if (id) {
      db.update('objectives', id, data);
      if (existing?.projectId != null && existing.projectId !== projectId) this.engine.touchProject(existing.projectId);
    } else {
      data.createdAt = nowIso();
      id = db.insert('objectives', data);
    }
    this.engine.touchProject(projectId);
    this.engine.log('objective', id!, input.id ? 'updated' : completed ? 'completed' : 'created', `Objectif « ${title} » ${input.id ? 'modifié' : completed ? 'atteint' : 'créé'}.`, projectId);
    return this.getObjective(id!)!;
  }

  toggleObjective(id: number, completed: boolean): Objective {
    const row = this.db().get<Objective>('SELECT * FROM objectives WHERE id = ?', id);
    if (!row) throw new Error('Objectif introuvable.');
    return this.saveObjective({
      id: row.id,
      title: row.title,
      description: row.description,
      period: row.period,
      dateRef: row.dateRef,
      projectId: row.projectId,
      completed: completed ? 1 : 0,
    });
  }

  deleteObjective(id: number): void {
    const row = this.db().get<Objective>('SELECT * FROM objectives WHERE id = ?', id);
    if (!row) return;
    this.db().run('DELETE FROM objectives WHERE id = ?', id);
    this.engine.touchProject(row.projectId);
    this.engine.log('objective', id, 'deleted', `Objectif « ${row.title} » supprimé.`, row.projectId);
  }
}
