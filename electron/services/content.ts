import fs from 'node:fs';
import path from 'node:path';
import type { Engine } from '../engine';
import type { NoteInput, RiskInput, SavedSearchInput } from '../../shared/api';
import {
  NOTE_KINDS,
  RISK_STATUSES,
  RISK_TYPES,
  priorityLabel,
  statusLabel,
  taskStatusLabel,
} from '../../shared/constants';
import {
  formatDate,
  formatMoney,
  nowIso,
  todayStr,
} from '../../shared/date';
import type {
  DocumentItem,
  DocumentType,
  Note,
  Risk,
  SavedSearch,
  SearchResults,
  TrashItem,
} from '../../shared/types';

function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function detectDocumentType(fileName: string): DocumentType {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.pdf') return 'pdf';
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.ico', '.tif', '.tiff'].includes(ext)) return 'image';
  if (['.doc', '.docx', '.odt', '.rtf', '.txt', '.md', '.xls', '.xlsx', '.ods', '.csv', '.ppt', '.pptx', '.odp'].includes(ext)) return 'doc';
  return 'other';
}

function normalizeLink(raw: string): string {
  const value = raw.trim();
  if (!value) throw new Error('L’adresse du lien est obligatoire.');
  // Un hôte suivi d'un port (ex. localhost:3000, example.com:8080) n'est pas un schéma.
  const hostPort = /^[^/\s:]+:\d+(?:[/?#]|$)/.test(value);
  const hasScheme = !hostPort && /^[a-z][a-z0-9+.-]*:/i.test(value);
  const candidate = hasScheme ? value : `https://${value}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Adresse de lien invalide.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Seuls les liens http et https sont autorisés.');
  }
  if (!parsed.hostname) throw new Error('Adresse de lien invalide.');
  return candidate;
}

export class ContentService {
  constructor(private engine: Engine) {}

  private db() {
    return this.engine.db;
  }

  // ------------------------------------------------------------------
  // Documents
  // ------------------------------------------------------------------
  listDocuments(filters: { projectId?: number; taskId?: number; folder?: string } = {}): DocumentItem[] {
    const where: string[] = ['d.deleted_at IS NULL', '(d.project_id IS NULL OR p.deleted_at IS NULL)'];
    const params: any[] = [];
    if (filters.projectId !== undefined) {
      where.push('d.project_id = ?');
      params.push(filters.projectId);
    }
    if (filters.taskId !== undefined) {
      where.push('d.task_id = ?');
      params.push(filters.taskId);
    }
    if (filters.folder) {
      where.push('d.folder = ?');
      params.push(filters.folder);
    }
    return this.db().all<DocumentItem>(
      `SELECT d.*, p.name AS project_name, t.name AS task_name
       FROM documents d
       LEFT JOIN projects p ON p.id = d.project_id
       LEFT JOIN tasks t ON t.id = d.task_id
       WHERE ${where.join(' AND ')}
       ORDER BY d.created_at DESC, d.id DESC`,
      ...params,
    );
  }

  getDocument(id: number): DocumentItem {
    const row = this.db().get<DocumentItem>(
      `SELECT d.*, p.name AS project_name, t.name AS task_name
       FROM documents d LEFT JOIN projects p ON p.id = d.project_id LEFT JOIN tasks t ON t.id = d.task_id
       WHERE d.id = ? AND d.deleted_at IS NULL`,
      id,
    );
    if (!row) throw new Error('Document introuvable.');
    return row;
  }

  private validateLinks(projectId: number | null | undefined, taskId: number | null | undefined): { projectId: number | null; taskId: number | null } {
    const db = this.db();
    let pid = projectId ?? null;
    let tid = taskId ?? null;
    if (tid != null) {
      const task = db.get<{ id: number; projectId: number | null }>('SELECT id, project_id AS projectId FROM tasks WHERE id = ? AND deleted_at IS NULL', tid);
      if (!task) tid = null;
      else if (pid == null) pid = task.projectId;
      else if (task.projectId !== pid) tid = null;
    }
    if (pid != null) {
      const p = db.get<{ id: number }>('SELECT id FROM projects WHERE id = ? AND deleted_at IS NULL', pid);
      if (!p) pid = null;
    }
    if (tid != null && pid == null) tid = null;
    return { projectId: pid, taskId: tid };
  }

  addDocumentFromPath(sourcePath: string, meta: { projectId?: number | null; taskId?: number | null; folder?: string; name?: string; notes?: string } = {}): DocumentItem {
    if (!sourcePath || !fs.existsSync(sourcePath)) throw new Error('Fichier source introuvable.');
    const stat = fs.statSync(sourcePath);
    if (!stat.isFile()) throw new Error('Le chemin choisi n’est pas un fichier.');
    const links = this.validateLinks(meta.projectId, meta.taskId);
    const stored = this.engine.copyIntoManaged(sourcePath, 'documents');
    const now = nowIso();
    const name = (meta.name ?? stored.name).trim() || stored.name;
    const id = this.db().insert('documents', {
      projectId: links.projectId,
      taskId: links.taskId,
      name,
      folder: (meta.folder ?? 'Général').trim() || 'Général',
      type: detectDocumentType(stored.name),
      filePath: stored.relPath,
      externalUrl: null,
      sizeBytes: stored.size,
      notes: meta.notes ?? '',
      createdAt: now,
    });
    this.engine.touchProject(links.projectId);
    this.engine.log('document', id, 'imported', `Document « ${name} » importé dans « ${meta.folder ?? 'Général'} ».`, links.projectId);
    return this.getDocument(id);
  }

  addDocumentLink(input: {
    name?: string;
    url: string;
    projectId?: number | null;
    taskId?: number | null;
    folder?: string;
    notes?: string;
  }): DocumentItem {
    const url = normalizeLink(input.url ?? '');
    const links = this.validateLinks(input.projectId, input.taskId);
    let defaultName = url;
    try {
      defaultName = new URL(url).hostname.replace(/^www\./, '') || url;
    } catch {
      /* garde l'URL comme nom */
    }
    const name = (input.name ?? defaultName).trim() || defaultName;
    const id = this.db().insert('documents', {
      projectId: links.projectId,
      taskId: links.taskId,
      name,
      folder: (input.folder ?? 'Liens').trim() || 'Liens',
      type: 'link',
      filePath: null,
      externalUrl: url,
      sizeBytes: 0,
      notes: input.notes ?? '',
      createdAt: nowIso(),
    });
    this.engine.touchProject(links.projectId);
    this.engine.log('document', id, 'link', `Lien « ${name} » ajouté à la bibliothèque.`, links.projectId);
    return this.getDocument(id);
  }

  updateDocument(id: number, patch: { name?: string; folder?: string; projectId?: number | null; taskId?: number | null; notes?: string }): DocumentItem {
    const existing = this.getDocument(id);
    const data: Record<string, any> = {};
    if (patch.name !== undefined) {
      if (!patch.name.trim()) throw new Error('Le nom du document est obligatoire.');
      data.name = patch.name.trim();
    }
    if (patch.folder !== undefined) data.folder = patch.folder.trim() || 'Général';
    if (patch.notes !== undefined) data.notes = patch.notes;
    if (patch.projectId !== undefined || patch.taskId !== undefined) {
      const links = this.validateLinks(
        patch.projectId !== undefined ? patch.projectId : existing.projectId,
        patch.taskId !== undefined ? patch.taskId : existing.taskId,
      );
      data.projectId = links.projectId;
      data.taskId = links.taskId;
    }
    this.db().update('documents', id, data);
    this.engine.touchProject(existing.projectId);
    if (data.projectId != null && data.projectId !== existing.projectId) this.engine.touchProject(data.projectId);
    this.engine.log('document', id, 'updated', `Document « ${data.name ?? existing.name} » modifié.`, (data.projectId ?? existing.projectId) ?? null);
    return this.getDocument(id);
  }

  deleteDocument(id: number): void {
    const existing = this.getDocument(id);
    this.db().run('UPDATE documents SET deleted_at = ? WHERE id = ?', nowIso(), id);
    this.engine.touchProject(existing.projectId);
    this.engine.log('document', id, 'deleted', `Document « ${existing.name} » placé dans la corbeille.`, existing.projectId);
  }

  // ------------------------------------------------------------------
  // Notes
  // ------------------------------------------------------------------
  listNotes(filters: { projectId?: number; taskId?: number; kind?: string } = {}): Note[] {
    const where: string[] = ['n.deleted_at IS NULL', '(n.project_id IS NULL OR p.deleted_at IS NULL)'];
    const params: any[] = [];
    if (filters.projectId !== undefined) {
      where.push('n.project_id = ?');
      params.push(filters.projectId);
    }
    if (filters.taskId !== undefined) {
      where.push('n.task_id = ?');
      params.push(filters.taskId);
    }
    if (filters.kind) {
      where.push('n.kind = ?');
      params.push(filters.kind);
    }
    return this.db().all<Note>(
      `SELECT n.*, p.name AS project_name, p.color AS project_color
       FROM notes n LEFT JOIN projects p ON p.id = n.project_id
       WHERE ${where.join(' AND ')}
       ORDER BY n.is_pinned DESC, n.updated_at DESC, n.id DESC`,
      ...params,
    );
  }

  private getNote(id: number): Note {
    const row = this.db().get<Note>(
      `SELECT n.*, p.name AS project_name, p.color AS project_color
       FROM notes n LEFT JOIN projects p ON p.id = n.project_id WHERE n.id = ? AND n.deleted_at IS NULL`,
      id,
    );
    if (!row) throw new Error('Note introuvable.');
    return row;
  }

  saveNote(input: NoteInput): Note {
    const db = this.db();
    const existing = input.id ? db.get<Note>('SELECT * FROM notes WHERE id = ? AND deleted_at IS NULL', input.id) : null;
    if (input.id && !existing) throw new Error('Note introuvable.');
    const title = String(input.title ?? existing?.title ?? '').trim();
    if (!title) throw new Error('Le titre de la note est obligatoire.');
    const kind = input.kind && NOTE_KINDS.some((k) => k.value === input.kind) ? input.kind : existing?.kind ?? 'note';
    const links = this.validateLinks(
      input.projectId !== undefined ? input.projectId : existing?.projectId ?? null,
      input.taskId !== undefined ? input.taskId : existing?.taskId ?? null,
    );
    if ((input.projectId === null || input.taskId === null) && links.taskId != null) {
      // si l'utilisateur détache explicitement la tâche ou le projet, on respecte le détachement.
      if (input.taskId === null) links.taskId = null;
      if (input.projectId === null) {
        links.projectId = null;
        links.taskId = null;
      }
    }
    const data: Record<string, any> = {
      projectId: links.projectId,
      taskId: links.taskId,
      title,
      content: input.content ?? existing?.content ?? '',
      kind,
      tags: input.tags ?? existing?.tags ?? [],
      isPinned: input.isPinned !== undefined ? (input.isPinned ? 1 : 0) : existing?.isPinned ?? 0,
      updatedAt: nowIso(),
    };
    let id = input.id;
    if (id) {
      db.update('notes', id, data);
      if (existing?.projectId != null && existing.projectId !== links.projectId) this.engine.touchProject(existing.projectId);
    } else {
      data.createdAt = nowIso();
      id = db.insert('notes', data);
    }
    this.engine.touchProject(links.projectId);
    this.engine.log('note', id!, input.id ? 'updated' : 'created', `Note « ${title} » ${input.id ? 'modifiée' : 'créée'}.`, links.projectId);
    return this.getNote(id!);
  }

  deleteNote(id: number): void {
    const existing = this.getNote(id);
    this.db().run('UPDATE notes SET deleted_at = ?, updated_at = ? WHERE id = ?', nowIso(), nowIso(), id);
    this.engine.touchProject(existing.projectId);
    this.engine.log('note', id, 'deleted', `Note « ${existing.title} » placée dans la corbeille.`, existing.projectId);
  }

  // ------------------------------------------------------------------
  // Risques, problèmes & points bloquants
  // ------------------------------------------------------------------
  listRisks(filters: { projectId?: number; taskId?: number } = {}): Risk[] {
    const where: string[] = ['r.deleted_at IS NULL', 'p.deleted_at IS NULL'];
    const params: any[] = [];
    if (filters.projectId !== undefined) {
      where.push('r.project_id = ?');
      params.push(filters.projectId);
    }
    if (filters.taskId !== undefined) {
      where.push('r.task_id = ?');
      params.push(filters.taskId);
    }
    return this.db().all<Risk>(
      `SELECT r.*, p.name AS project_name, p.color AS project_color
       FROM risks r JOIN projects p ON p.id = r.project_id
       WHERE ${where.join(' AND ')}
       ORDER BY (r.status = 'resolved') ASC, (r.probability * r.impact) DESC, r.id DESC`,
      ...params,
    );
  }

  private getRisk(id: number): Risk {
    const row = this.db().get<Risk>(
      `SELECT r.*, p.name AS project_name, p.color AS project_color
       FROM risks r JOIN projects p ON p.id = r.project_id WHERE r.id = ? AND r.deleted_at IS NULL`,
      id,
    );
    if (!row) throw new Error('Élément introuvable.');
    return row;
  }

  saveRisk(input: RiskInput): Risk {
    const db = this.db();
    const existing = input.id ? db.get<Risk>('SELECT * FROM risks WHERE id = ? AND deleted_at IS NULL', input.id) : null;
    if (input.id && !existing) throw new Error('Élément introuvable.');
    const projectId = input.projectId ?? existing?.projectId;
    if (projectId == null) throw new Error('Projet obligatoire.');
    const project = db.get<{ id: number }>('SELECT id FROM projects WHERE id = ? AND deleted_at IS NULL', projectId);
    if (!project) throw new Error('Projet introuvable.');
    const title = String(input.title ?? existing?.title ?? '').trim();
    if (!title) throw new Error('Le titre est obligatoire.');
    const type = input.type && RISK_TYPES.some((t) => t.value === input.type) ? input.type : existing?.type ?? 'risk';
    const status = input.status && RISK_STATUSES.some((s) => s.value === input.status) ? input.status : existing?.status ?? 'open';
    let taskId = input.taskId !== undefined ? input.taskId : existing?.taskId ?? null;
    if (taskId != null) {
      const t = db.get<{ id: number; projectId: number | null }>('SELECT id, project_id AS projectId FROM tasks WHERE id = ? AND deleted_at IS NULL', taskId);
      if (!t || t.projectId !== projectId) taskId = null;
    }
    const data: Record<string, any> = {
      projectId,
      taskId,
      title,
      description: input.description ?? existing?.description ?? '',
      type,
      probability: Math.min(5, Math.max(1, Math.round(Number(input.probability ?? existing?.probability ?? 3) || 3))),
      impact: Math.min(5, Math.max(1, Math.round(Number(input.impact ?? existing?.impact ?? 3) || 3))),
      status,
      cause: input.cause ?? existing?.cause ?? '',
      solution: input.solution ?? existing?.solution ?? '',
      dueDate: input.dueDate !== undefined ? input.dueDate : existing?.dueDate ?? null,
      resolvedAt: status === 'resolved' ? existing?.resolvedAt || nowIso() : null,
      updatedAt: nowIso(),
    };
    let id = input.id;
    if (id) {
      db.update('risks', id, data);
      if (existing?.projectId != null && existing.projectId !== projectId) this.engine.touchProject(existing.projectId);
    } else {
      data.createdAt = nowIso();
      id = db.insert('risks', data);
    }
    this.engine.touchProject(projectId);
    this.engine.log(
      'risk',
      id!,
      status === 'resolved' && existing?.status !== 'resolved' ? 'resolved' : input.id ? 'updated' : 'created',
      `${RISK_TYPES.find((t) => t.value === type)?.label ?? 'Risque'} « ${title} » ${status === 'resolved' ? 'résolu' : input.id ? 'modifié' : 'ajouté'}.`,
      projectId,
    );
    this.engine.recomputeProject(projectId, { fireEvents: false });
    if (existing?.projectId != null && existing.projectId !== projectId) this.engine.recomputeProject(existing.projectId, { fireEvents: false });
    return this.getRisk(id!);
  }

  deleteRisk(id: number): void {
    const existing = this.getRisk(id);
    this.db().run('UPDATE risks SET deleted_at = ?, updated_at = ? WHERE id = ?', nowIso(), nowIso(), id);
    this.engine.touchProject(existing.projectId);
    this.engine.log('risk', id, 'deleted', `Élément « ${existing.title} » placé dans la corbeille.`, existing.projectId);
    this.engine.recomputeProject(existing.projectId, { fireEvents: false });
  }

  // ------------------------------------------------------------------
  // Recherche globale
  // ------------------------------------------------------------------
  searchAll(rawQuery: string): SearchResults {
    const empty: SearchResults = { projects: [], tasks: [], documents: [], notes: [], objectives: [], milestones: [], transactions: [], events: [] };
    const q = String(rawQuery ?? '').trim();
    if (!q) return empty;
    const db = this.db();
    const like = `%${escapeLike(q)}%`;
    const esc = "ESCAPE '\\'";
    const currency = this.engine.getSettings().currency;

    const projects = db
      .all<any>(
        `SELECT * FROM projects WHERE deleted_at IS NULL AND (
           name LIKE ? ${esc} OR description LIKE ? ${esc} OR objective LIKE ? ${esc} OR expected_result LIKE ? ${esc}
           OR category LIKE ? ${esc} OR type LIKE ? ${esc} OR tags LIKE ? ${esc} OR notes LIKE ? ${esc}
         ) ORDER BY updated_at DESC LIMIT 12`,
        like, like, like, like, like, like, like, like,
      )
      .map((p) => ({
        id: p.id,
        title: p.name,
        subtitle: `${p.category} · ${p.type}`,
        meta: `${statusLabel(p.status)} · ${Math.round(p.progress)} %`,
        status: p.status,
      }));

    const tasks = db
      .all<any>(
        `SELECT t.*, p.name AS project_name FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
         WHERE t.deleted_at IS NULL AND (t.project_id IS NULL OR p.deleted_at IS NULL) AND (
           t.name LIKE ? ${esc} OR t.description LIKE ? ${esc} OR t.notes LIKE ? ${esc} OR t.tags LIKE ? ${esc}
           OR t.category LIKE ? ${esc} OR t.assignee LIKE ? ${esc}
         ) ORDER BY (t.status = 'done') ASC, t.updated_at DESC LIMIT 25`,
        like, like, like, like, like, like,
      )
      .map((t) => ({
        id: t.id,
        title: t.name,
        subtitle: `${t.projectName ?? 'Boîte de réception'}${t.dueDate ? ` · ${formatDate(t.dueDate)}` : ''}`,
        meta: `${taskStatusLabel(t.status)} · ${priorityLabel(t.priority)}`,
        projectId: t.projectId ?? null,
      }));

    const documents = db
      .all<any>(
        `SELECT d.*, p.name AS project_name FROM documents d LEFT JOIN projects p ON p.id = d.project_id
         WHERE d.deleted_at IS NULL AND (d.project_id IS NULL OR p.deleted_at IS NULL) AND (
           d.name LIKE ? ${esc} OR d.folder LIKE ? ${esc} OR d.notes LIKE ? ${esc} OR d.external_url LIKE ? ${esc}
         ) ORDER BY d.created_at DESC LIMIT 15`,
        like, like, like, like,
      )
      .map((d) => ({
        id: d.id,
        title: d.name,
        subtitle: `${d.folder}${d.projectName ? ` · ${d.projectName}` : ''}`,
        meta: d.type === 'link' ? 'Lien externe' : d.type.toUpperCase(),
        projectId: d.projectId ?? null,
      }));

    const notes = db
      .all<any>(
        `SELECT n.*, p.name AS project_name FROM notes n LEFT JOIN projects p ON p.id = n.project_id
         WHERE n.deleted_at IS NULL AND (n.project_id IS NULL OR p.deleted_at IS NULL) AND (
           n.title LIKE ? ${esc} OR n.content LIKE ? ${esc} OR n.tags LIKE ? ${esc}
         ) ORDER BY n.updated_at DESC LIMIT 15`,
        like, like, like,
      )
      .map((n) => ({
        id: n.id,
        title: n.title,
        subtitle: `${NOTE_KINDS.find((k) => k.value === n.kind)?.label ?? 'Note'}${n.projectName ? ` · ${n.projectName}` : ''}`,
        meta: formatDate(n.updatedAt),
        projectId: n.projectId ?? null,
      }));

    const objectives = db
      .all<any>(
        `SELECT o.*, p.name AS project_name FROM objectives o LEFT JOIN projects p ON p.id = o.project_id
         WHERE (o.project_id IS NULL OR p.deleted_at IS NULL) AND (o.title LIKE ? ${esc} OR o.description LIKE ? ${esc})
         ORDER BY o.date_ref DESC LIMIT 12`,
        like, like,
      )
      .map((o) => ({
        id: o.id,
        title: o.title,
        subtitle: `${o.period === 'week' ? 'Objectif hebdomadaire' : 'Objectif quotidien'}${o.projectName ? ` · ${o.projectName}` : ''}`,
        meta: `${formatDate(o.dateRef)} · ${o.completed ? 'Atteint' : 'En cours'}`,
      }));

    const milestones = db
      .all<any>(
        `SELECT m.*, p.name AS project_name FROM milestones m JOIN projects p ON p.id = m.project_id
         WHERE p.deleted_at IS NULL AND (m.name LIKE ? ${esc} OR m.description LIKE ? ${esc})
         ORDER BY m.target_date LIMIT 12`,
        like, like,
      )
      .map((m) => ({
        id: m.id,
        title: m.name,
        subtitle: m.projectName,
        meta: m.targetDate ? `${formatDate(m.targetDate)} · ${m.status === 'reached' ? 'Atteint' : 'À venir'}` : 'Sans date cible',
        projectId: m.projectId,
      }));

    const transactions = db
      .all<any>(
        `SELECT t.*, p.name AS project_name FROM transactions t JOIN projects p ON p.id = t.project_id
         WHERE t.deleted_at IS NULL AND p.deleted_at IS NULL AND (t.label LIKE ? ${esc} OR t.category LIKE ? ${esc} OR t.notes LIKE ? ${esc})
         ORDER BY t.date DESC LIMIT 12`,
        like, like, like,
      )
      .map((t) => ({
        id: t.id,
        title: t.label,
        subtitle: `${t.type === 'expense' ? 'Dépense' : 'Revenu'} · ${t.projectName}`,
        meta: `${formatMoney(t.amount, currency)} · ${formatDate(t.date)}`,
        projectId: t.projectId,
      }));

    // Événements : échéances de tâches, jalons et fins de projets correspondant à la recherche.
    const events: SearchResults['events'] = [];
    for (const t of db.all<any>(
      `SELECT t.id, t.name, t.due_date, t.status, p.name AS project_name, p.id AS project_id
       FROM tasks t JOIN projects p ON p.id = t.project_id
       WHERE t.deleted_at IS NULL AND p.deleted_at IS NULL AND t.due_date IS NOT NULL AND (t.name LIKE ? ${esc} OR p.name LIKE ? ${esc})
       ORDER BY t.due_date LIMIT 10`,
      like, like,
    )) {
      events.push({ id: `task-${t.id}`, title: t.name, subtitle: `Échéance de tâche · ${t.projectName}`, meta: `${formatDate(t.dueDate)} · ${taskStatusLabel(t.status)}`, date: t.dueDate });
    }
    for (const m of milestones.slice(0, 8)) {
      if (!m.meta.includes('Sans date')) events.push({ id: `milestone-${m.id}`, title: m.title, subtitle: `Jalon · ${m.subtitle}`, meta: m.meta, date: '' });
    }
    for (const p of db.all<any>(
      `SELECT id, name, end_planned FROM projects WHERE deleted_at IS NULL AND end_planned IS NOT NULL AND (name LIKE ? ${esc} OR description LIKE ? ${esc}) ORDER BY end_planned LIMIT 8`,
      like, like,
    )) {
      events.push({ id: `project-${p.id}`, title: p.name, subtitle: 'Fin de projet prévue', meta: formatDate(p.endPlanned), date: p.endPlanned });
    }
    events.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));

    return { projects, tasks, documents, notes, objectives, milestones, transactions, events: events.slice(0, 20) };
  }

  savedSearches = {
    list: (): SavedSearch[] => this.db().all<SavedSearch>('SELECT * FROM saved_searches ORDER BY created_at DESC, id DESC'),
    save: (input: SavedSearchInput): SavedSearch => {
      const name = String(input.name ?? '').trim();
      if (!name) throw new Error('Donnez un nom à la recherche.');
      const id = this.db().insert('saved_searches', {
        name,
        query: String(input.query ?? ''),
        filters: input.filters ?? {},
        createdAt: nowIso(),
      });
      return this.db().get<SavedSearch>('SELECT * FROM saved_searches WHERE id = ?', id)!;
    },
    delete: (id: number): void => {
      this.db().run('DELETE FROM saved_searches WHERE id = ?', id);
    },
  };

  // ------------------------------------------------------------------
  // Archives
  // ------------------------------------------------------------------
  listArchives(): { projects: any[]; tasks: any[] } {
    const projects = this.engine.listSummaries('archived');
    const tasks = this.engine.tasks.list({ includeArchived: true }).filter((t) => t.archived === 1);
    return { projects, tasks };
  }

  // ------------------------------------------------------------------
  // Corbeille
  // ------------------------------------------------------------------
  listTrash(): TrashItem[] {
    const db = this.db();
    const items: TrashItem[] = [];

    for (const p of db.all<any>('SELECT * FROM projects WHERE deleted_at IS NOT NULL')) {
      items.push({
        type: 'project',
        id: p.id,
        batch: null,
        title: p.name,
        subtitle: `Projet · ${statusLabel(p.status)}`,
        deletedAt: p.deletedAt,
        projectId: p.id,
      });
    }

    const deletedTasks = db.all<any>(
      `SELECT t.*, p.name AS project_name, par.deleted_batch AS parent_batch
       FROM tasks t LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN tasks par ON par.id = t.parent_id
       WHERE t.deleted_at IS NOT NULL ORDER BY t.id ASC`,
    );
    const groups = new Map<string, any[]>();
    for (const t of deletedTasks) {
      const key = t.deletedBatch || `single-${t.id}`;
      const list = groups.get(key) ?? [];
      list.push(t);
      groups.set(key, list);
    }
    for (const list of groups.values()) {
      const ids = new Set(list.map((t) => t.id));
      const root = list.find((t) => t.parentId == null || !ids.has(t.parentId)) ?? list[0];
      items.push({
        type: 'task',
        id: root.id,
        batch: root.deletedBatch ?? null,
        title: root.name,
        subtitle: `${root.projectName ?? 'Boîte de réception'}${list.length > 1 ? ` · ${list.length - 1} sous-tâche(s)` : ''}`,
        deletedAt: root.deletedAt,
        projectId: root.projectId ?? null,
        extraCount: list.length - 1,
      });
    }

    for (const d of db.all<any>(
      `SELECT d.*, p.name AS project_name FROM documents d LEFT JOIN projects p ON p.id = d.project_id WHERE d.deleted_at IS NOT NULL`,
    )) {
      items.push({
        type: 'document',
        id: d.id,
        batch: null,
        title: d.name,
        subtitle: `Document · ${d.folder}${d.projectName ? ` · ${d.projectName}` : ''}`,
        deletedAt: d.deletedAt,
        projectId: d.projectId ?? null,
      });
    }

    for (const n of db.all<any>(
      `SELECT n.*, p.name AS project_name FROM notes n LEFT JOIN projects p ON p.id = n.project_id WHERE n.deleted_at IS NOT NULL`,
    )) {
      items.push({
        type: 'note',
        id: n.id,
        batch: null,
        title: n.title,
        subtitle: `Note · ${NOTE_KINDS.find((k) => k.value === n.kind)?.label ?? 'Note'}${n.projectName ? ` · ${n.projectName}` : ''}`,
        deletedAt: n.deletedAt,
        projectId: n.projectId ?? null,
      });
    }

    for (const t of db.all<any>(
      `SELECT t.*, p.name AS project_name FROM transactions t LEFT JOIN projects p ON p.id = t.project_id WHERE t.deleted_at IS NOT NULL`,
    )) {
      items.push({
        type: 'transaction',
        id: t.id,
        batch: null,
        title: t.label,
        subtitle: `${t.type === 'expense' ? 'Dépense' : 'Revenu'} · ${t.projectName ?? ''}`,
        deletedAt: t.deletedAt,
        projectId: t.projectId ?? null,
      });
    }

    for (const r of db.all<any>(
      `SELECT r.*, p.name AS project_name FROM risks r LEFT JOIN projects p ON p.id = r.project_id WHERE r.deleted_at IS NOT NULL`,
    )) {
      items.push({
        type: 'risk',
        id: r.id,
        batch: null,
        title: r.title,
        subtitle: `${RISK_TYPES.find((t) => t.value === r.type)?.label ?? 'Risque'} · ${r.projectName ?? ''}`,
        deletedAt: r.deletedAt,
        projectId: r.projectId ?? null,
      });
    }

    return items.sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
  }

  restoreTrash(item: { type: TrashItem['type']; id: number; batch?: string | null }): void {
    const db = this.db();
    const now = nowIso();
    if (item.type === 'project') {
      this.engine.projects.restore(item.id);
      return;
    }
    if (item.type === 'task') {
      const rows = item.batch
        ? db.all<any>('SELECT * FROM tasks WHERE deleted_batch = ?', item.batch)
        : db.all<any>('SELECT * FROM tasks WHERE id = ?', item.id);
      if (rows.length === 0) return;
      if (item.batch) {
        db.run('UPDATE tasks SET deleted_at = NULL, deleted_batch = NULL, updated_at = ? WHERE deleted_batch = ?', now, item.batch);
      } else {
        db.run('UPDATE tasks SET deleted_at = NULL, deleted_batch = NULL, updated_at = ? WHERE id = ?', now, item.id);
      }
      const projects = new Set<number>();
      for (const r of rows) if (r.projectId != null) projects.add(r.projectId);
      for (const pid of projects) {
        this.engine.touchProject(pid);
        this.engine.recomputeProject(pid, { fireEvents: false });
      }
      this.engine.log('task', item.id, 'restored', `Tâche « ${rows[0].name} » restaurée depuis la corbeille.`, rows[0].projectId ?? null);
      return;
    }
    if (item.type === 'document') {
      const row = db.get<any>('SELECT * FROM documents WHERE id = ?', item.id);
      if (!row) return;
      db.run('UPDATE documents SET deleted_at = NULL WHERE id = ?', item.id);
      this.engine.touchProject(row.projectId);
      this.engine.log('document', item.id, 'restored', `Document « ${row.name} » restauré.`, row.projectId);
      return;
    }
    if (item.type === 'note') {
      const row = db.get<any>('SELECT * FROM notes WHERE id = ?', item.id);
      if (!row) return;
      db.run('UPDATE notes SET deleted_at = NULL, updated_at = ? WHERE id = ?', now, item.id);
      this.engine.touchProject(row.projectId);
      this.engine.log('note', item.id, 'restored', `Note « ${row.title} » restaurée.`, row.projectId);
      return;
    }
    if (item.type === 'transaction') {
      const row = db.get<any>('SELECT * FROM transactions WHERE id = ?', item.id);
      if (!row) return;
      db.run('UPDATE transactions SET deleted_at = NULL, updated_at = ? WHERE id = ?', now, item.id);
      this.engine.touchProject(row.projectId);
      this.engine.log('transaction', item.id, 'restored', `Transaction « ${row.label} » restaurée.`, row.projectId);
      this.engine.recomputeProject(row.projectId, { fireEvents: false });
      return;
    }
    if (item.type === 'risk') {
      const row = db.get<any>('SELECT * FROM risks WHERE id = ?', item.id);
      if (!row) return;
      db.run('UPDATE risks SET deleted_at = NULL, updated_at = ? WHERE id = ?', now, item.id);
      this.engine.touchProject(row.projectId);
      this.engine.log('risk', item.id, 'restored', `Élément « ${row.title} » restauré.`, row.projectId);
      this.engine.recomputeProject(row.projectId, { fireEvents: false });
      return;
    }
  }

  private deleteManagedIfUnreferenced(filePath: string | null | undefined): void {
    if (!filePath) return;
    const db = this.db();
    const docs = Number(db.get<{ c: number }>('SELECT COUNT(*) AS c FROM documents WHERE file_path = ?', filePath)?.c ?? 0);
    const txs = Number(db.get<{ c: number }>('SELECT COUNT(*) AS c FROM transactions WHERE attachment_path = ?', filePath)?.c ?? 0);
    if (docs === 0 && txs === 0) this.engine.deleteManagedFile(filePath);
  }

  purgeTrash(item: { type: TrashItem['type']; id: number; batch?: string | null }): void {
    const db = this.db();
    if (item.type === 'project') {
      const docs = db.all<any>('SELECT file_path FROM documents WHERE project_id = ?', item.id);
      const txs = db.all<any>('SELECT attachment_path FROM transactions WHERE project_id = ?', item.id);
      db.run('DELETE FROM projects WHERE id = ?', item.id);
      for (const d of docs) this.deleteManagedIfUnreferenced(d.filePath);
      for (const t of txs) this.deleteManagedIfUnreferenced(t.attachmentPath);
      return;
    }
    if (item.type === 'task') {
      const rows = item.batch
        ? db.all<any>('SELECT id, project_id FROM tasks WHERE deleted_batch = ?', item.batch)
        : db.all<any>('SELECT id, project_id FROM tasks WHERE id = ?', item.id);
      if (rows.length === 0) return;
      const projects = new Set<number>();
      for (const r of rows) {
        if (r.projectId != null) projects.add(r.projectId);
        db.run('DELETE FROM tasks WHERE id = ?', r.id);
      }
      for (const pid of projects) this.engine.recomputeProject(pid, { fireEvents: false });
      return;
    }
    if (item.type === 'document') {
      const row = db.get<any>('SELECT * FROM documents WHERE id = ?', item.id);
      if (!row) return;
      db.run('DELETE FROM documents WHERE id = ?', item.id);
      this.deleteManagedIfUnreferenced(row.filePath);
      return;
    }
    if (item.type === 'note') {
      db.run('DELETE FROM notes WHERE id = ?', item.id);
      return;
    }
    if (item.type === 'transaction') {
      const row = db.get<any>('SELECT * FROM transactions WHERE id = ?', item.id);
      if (!row) return;
      db.run('DELETE FROM transactions WHERE id = ?', item.id);
      this.deleteManagedIfUnreferenced(row.attachmentPath);
      if (row.projectId != null) this.engine.recomputeProject(row.projectId, { fireEvents: false });
      return;
    }
    if (item.type === 'risk') {
      db.run('DELETE FROM risks WHERE id = ?', item.id);
    }
  }

  emptyTrash(): void {
    const items = this.listTrash();
    for (const item of items) this.purgeTrash(item);
  }
}
