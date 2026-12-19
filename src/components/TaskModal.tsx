import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  CircleDollarSign,
  Clock,
  Copy,
  FileText,
  History,
  Link2,
  ListChecks,
  Save,
  SquareCheckBig,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import type { TaskDetailData } from '@shared/api';
import {
  PRIORITIES,
  PROJECT_COLORS,
  TASK_CATEGORIES,
  TASK_STATUSES,
} from '@shared/constants';
import { formatDateTime, formatMinutes, nowIso, todayStr } from '@shared/date';
import type { ChecklistItem, Phase, Priority, Task, TaskInput, TaskStatus, TaskTemplateData, Template } from '@shared/types';
import {
  ChecklistEditor,
  Field,
  Modal,
  PriorityBadge,
  Spinner,
  TagInput,
  Toggle,
  cx,
} from './ui';

interface FormState {
  name: string;
  description: string;
  projectId: string;
  phaseId: string;
  parentId: string;
  category: string;
  priority: Priority;
  status: TaskStatus;
  startDate: string;
  dueDate: string;
  endDate: string;
  estimatedMin: number;
  progress: number;
  notes: string;
  tags: string[];
  importance: number;
  weight: number;
  assignee: string;
  recurrenceRule: '' | 'daily' | 'weekly' | 'monthly';
  recurrenceEnd: string;
  checklist: ChecklistItem[];
  isToday: boolean;
  isWeek: boolean;
  dependsOn: number[];
}

const EMPTY_FORM: FormState = {
  name: '',
  description: '',
  projectId: '',
  phaseId: '',
  parentId: '',
  category: 'Autre',
  priority: 'normal',
  status: 'todo',
  startDate: '',
  dueDate: '',
  endDate: '',
  estimatedMin: 0,
  progress: 0,
  notes: '',
  tags: [],
  importance: 3,
  weight: 1,
  assignee: '',
  recurrenceRule: '',
  recurrenceEnd: '',
  checklist: [],
  isToday: false,
  isWeek: false,
  dependsOn: [],
};

function taskToForm(t: Task): FormState {
  return {
    name: t.name,
    description: t.description ?? '',
    projectId: t.projectId != null ? String(t.projectId) : '',
    phaseId: t.phaseId != null ? String(t.phaseId) : '',
    parentId: t.parentId != null ? String(t.parentId) : '',
    category: t.category || 'Autre',
    priority: t.priority,
    status: t.status,
    startDate: t.startDate ?? '',
    dueDate: t.dueDate ?? '',
    endDate: t.endDate ?? '',
    estimatedMin: Number(t.estimatedMin) || 0,
    progress: Math.round(Number(t.progress) || 0),
    notes: t.notes ?? '',
    tags: Array.isArray(t.tags) ? t.tags : [],
    importance: Number(t.importance) || 3,
    weight: Number(t.weight) || 1,
    assignee: t.assignee ?? '',
    recurrenceRule: (t.recurrenceRule || '') as FormState['recurrenceRule'],
    recurrenceEnd: t.recurrenceEnd ?? '',
    checklist: Array.isArray(t.checklist) ? t.checklist : [],
    isToday: Boolean(t.isToday),
    isWeek: Boolean(t.isWeek),
    dependsOn: t.dependsOn ?? [],
  };
}

export function TaskModal() {
  const app = useApp();
  const { taskModal, closeTaskModal, projectsLite, refresh, toast, confirm, openProject, setActiveTimer, activeTimer } = app;
  const editingId = taskModal?.taskId ?? null;
  const prefill = taskModal?.prefill;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [detail, setDetail] = useState<TaskDetailData | null>(null);
  const [projects, setProjects] = useState<{ id: number; name: string; archived?: number; deletedAt?: string | null; color?: string }[]>(
    projectsLite.map((p) => ({ id: p.id, name: p.name, color: p.color })),
  );
  const [allTasks, setAllTasks] = useState<Task[]>([]);
  const [allPhases, setAllPhases] = useState<Phase[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [pendingSubtasks, setPendingSubtasks] = useState<{ name: string; estimatedMin?: number; priority?: Priority }[]>([]);
  const [depOpen, setDepOpen] = useState(false);
  const [depSearch, setDepSearch] = useState('');
  const depRef = useRef<HTMLDivElement>(null);
  const [tplModal, setTplModal] = useState(false);
  const [tplName, setTplName] = useState('');

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [projectList, taskList, phaseList, tplList] = await Promise.all([
          api['projects.list']({ archived: 'all' }),
          api['tasks.list']({ includeArchived: false }),
          api['phases.listAll'](),
          api['templates.list']('task'),
        ]);
        if (cancelled) return;
        setProjects(projectList.map((p) => ({ id: p.id, name: p.name, archived: p.archived, deletedAt: p.deletedAt, color: p.color })));
        setAllTasks(taskList);
        setAllPhases(phaseList);
        setTemplates(tplList);
        if (editingId != null) {
          const d = await api['tasks.get'](editingId);
          if (cancelled) return;
          setDetail(d);
          setForm(taskToForm(d.task));
          // Si le projet est archivé, ses phases ne figurent pas dans phases.listAll.
          if (d.task.projectId != null && !phaseList.some((p) => p.projectId === d.task.projectId)) {
            try {
              const pd = await api['projects.get'](d.task.projectId);
              if (!cancelled) setAllPhases((prev) => [...prev.filter((p) => p.projectId !== d.task.projectId), ...pd.phases]);
            } catch {
              /* ignore */
            }
          }
        } else {
          const base = { ...EMPTY_FORM };
          if (prefill) {
            base.projectId = prefill.projectId != null ? String(prefill.projectId) : '';
            base.phaseId = prefill.phaseId != null ? String(prefill.phaseId) : '';
            base.parentId = prefill.parentId != null ? String(prefill.parentId) : '';
            base.priority = prefill.priority ?? 'normal';
            base.status = prefill.status ?? 'todo';
            base.dueDate = prefill.dueDate ?? '';
            base.isToday = Boolean(prefill.isToday);
            base.isWeek = Boolean(prefill.isWeek);
            base.name = prefill.name ?? '';
          }
          setForm(base);
          setDetail(null);
        }
      } catch (e) {
        if (!cancelled) setError(errText(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId]);

  useEffect(() => {
    if (!depOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (depRef.current && !depRef.current.contains(e.target as Node)) setDepOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [depOpen]);

  const descendants = useMemo(() => {
    if (editingId == null) return new Set<number>();
    const childrenByParent = new Map<number, number[]>();
    for (const t of allTasks) {
      if (t.parentId == null) continue;
      const list = childrenByParent.get(t.parentId) ?? [];
      list.push(t.id);
      childrenByParent.set(t.parentId, list);
    }
    const setIds = new Set<number>();
    const stack = [...(childrenByParent.get(editingId) ?? [])];
    while (stack.length) {
      const id = stack.pop()!;
      if (setIds.has(id)) continue;
      setIds.add(id);
      stack.push(...(childrenByParent.get(id) ?? []));
    }
    return setIds;
  }, [allTasks, editingId]);

  const selectedProjectId = form.projectId ? Number(form.projectId) : null;
  const phases = useMemo(() => allPhases.filter((p) => p.projectId === selectedProjectId), [allPhases, selectedProjectId]);
  const parentOptions = useMemo(
    () =>
      allTasks.filter((t) => {
        if (editingId != null && (t.id === editingId || descendants.has(t.id))) return false;
        if (t.archived) return false;
        return selectedProjectId != null ? t.projectId === selectedProjectId : t.projectId == null;
      }),
    [allTasks, selectedProjectId, editingId, descendants],
  );
  const depOptions = useMemo(
    () => allTasks.filter((t) => t.id !== editingId && !t.archived),
    [allTasks, editingId],
  );
  const filteredDeps = useMemo(() => {
    const q = depSearch.trim().toLowerCase();
    return depOptions.filter((t) => !q || t.name.toLowerCase().includes(q) || (t.projectName ?? '').toLowerCase().includes(q));
  }, [depOptions, depSearch]);

  const onProjectChange = (value: string) => {
    setForm((f) => {
      const next = { ...f, projectId: value, phaseId: '', parentId: '' };
      if (value) {
        const pid = Number(value);
        const proj = projects.find((p) => p.id === pid);
        if (proj?.archived) next.status = f.status;
      }
      return next;
    });
  };

  const applyTemplate = (id: string) => {
    setTemplateId(id);
    if (!id) return;
    const tpl = templates.find((t) => String(t.id) === id);
    if (!tpl) return;
    const data = tpl.data as TaskTemplateData;
    setForm((f) => ({
      ...f,
      name: f.name || data.name || '',
      description: data.description ?? f.description,
      category: data.category ?? f.category,
      priority: data.priority ?? f.priority,
      estimatedMin: data.estimatedMin ?? f.estimatedMin,
      importance: data.importance ?? f.importance,
      weight: data.weight ?? f.weight,
      tags: data.tags ?? f.tags,
      checklist: (data.checklist ?? []).map((c) => ({ id: `tpl-${Math.random().toString(36).slice(2, 8)}`, text: c.text, done: false })),
    }));
    setPendingSubtasks(data.subtasks ?? []);
    toast(`Modèle « ${tpl.name} » appliqué.`, 'info');
  };

  const buildPayload = (): TaskInput => ({
    name: form.name.trim(),
    description: form.description,
    projectId: selectedProjectId,
    phaseId: form.phaseId ? Number(form.phaseId) : null,
    parentId: form.parentId ? Number(form.parentId) : null,
    category: form.category || 'Autre',
    priority: form.priority,
    status: form.status,
    startDate: form.startDate || null,
    dueDate: form.dueDate || null,
    endDate: form.endDate || null,
    estimatedMin: Math.max(0, Math.round(Number(form.estimatedMin) || 0)),
    progress: form.status === 'done' ? 100 : Math.max(0, Math.min(100, Number(form.progress) || 0)),
    notes: form.notes,
    tags: form.tags,
    importance: form.importance,
    weight: Math.max(0.01, Number(form.weight) || 1),
    assignee: form.assignee,
    recurrenceRule: form.recurrenceRule,
    recurrenceEnd: form.recurrenceRule ? form.recurrenceEnd || null : null,
    checklist: form.checklist,
    isToday: form.isToday ? 1 : 0,
    isWeek: form.isWeek ? 1 : 0,
    dependsOn: form.dependsOn,
  });

  const handleSave = async () => {
    setError('');
    if (!form.name.trim()) {
      setError('Le nom de la tâche est obligatoire.');
      return;
    }
    if (form.startDate && form.dueDate && form.dueDate < form.startDate) {
      setError('La date limite ne peut pas précéder la date de début.');
      return;
    }
    setSaving(true);
    try {
      const payload = buildPayload();
      const saved: Task = editingId != null ? await api['tasks.save']({ ...payload, id: editingId }) : await api['tasks.save'](payload);
      for (const sub of pendingSubtasks) {
        if (!sub.name?.trim()) continue;
        await api['tasks.save']({
          name: sub.name.trim(),
          projectId: saved.projectId,
          phaseId: saved.phaseId,
          parentId: saved.id,
          priority: sub.priority ?? 'normal',
          estimatedMin: sub.estimatedMin ?? 0,
          status: 'todo',
        });
      }
      await refresh();
      toast(
        editingId != null
          ? 'Tâche enregistrée.'
          : pendingSubtasks.length > 0
            ? `Tâche créée avec ${pendingSubtasks.length} sous-tâche(s).`
            : 'Tâche créée.',
        'success',
      );
      closeTaskModal();
    } catch (e) {
      setError(errText(e));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (editingId == null) return;
    const ok = await confirm({
      title: 'Supprimer la tâche ?',
      message: `« ${form.name} » et ses sous-tâches seront placées dans la corbeille. Vous pourrez les restaurer depuis les Archives.`,
      confirmLabel: 'Mettre à la corbeille',
      danger: true,
    });
    if (!ok) return;
    try {
      await api['tasks.delete'](editingId);
      await refresh();
      toast('Tâche placée dans la corbeille.', 'success');
      closeTaskModal();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const handleDuplicate = async () => {
    if (editingId == null) return;
    try {
      await api['tasks.duplicate'](editingId);
      await refresh();
      toast('Tâche dupliquée avec ses sous-tâches.', 'success');
      closeTaskModal();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const handleArchive = async () => {
    if (editingId == null) return;
    try {
      await api['tasks.archive'](editingId, true);
      await refresh();
      toast('Tâche archivée.', 'success');
      closeTaskModal();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const handleSaveTemplate = async () => {
    if (editingId == null) return;
    try {
      const tpl = await api['tasks.saveAsTemplate'](editingId, tplName.trim() || form.name);
      toast(`Modèle « ${tpl.name} » enregistré.`, 'success');
      setTplModal(false);
      setTplName('');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const startTimerOnTask = async () => {
    if (editingId == null) return;
    try {
      const active = await api['time.active']();
      if (active && active.taskId === editingId) {
        toast('Le chronomètre tourne déjà sur cette tâche.', 'info');
        return;
      }
      const entry = await api['time.start']({ taskId: editingId });
      setActiveTimer(entry);
      await refresh();
      toast('Chronomètre démarré sur cette tâche.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const projectColor = projects.find((p) => String(p.id) === form.projectId)?.color ?? 'var(--accent)';
  const parentTask = parentOptions.find((t) => String(t.id) === form.parentId) ?? allTasks.find((t) => String(t.id) === form.parentId);
  const runningHere = activeTimer?.taskId === editingId && activeTimer?.isRunning;

  return (
    <>
      <Modal
        title={editingId != null ? 'Modifier la tâche' : form.parentId ? 'Nouvelle sous-tâche' : 'Nouvelle tâche'}
        subtitle={
          editingId != null
            ? `${taskModal?.prefill ? '' : detail?.task.projectName ?? 'Boîte de réception'} · créée le ${formatDateTime(detail?.task.createdAt)}`
            : form.parentId && parentTask
              ? `Sous-tâche de « ${parentTask.name} »`
              : 'Renseignez l’essentiel puis ajustez la planification.'
        }
        icon={SquareCheckBig}
        size="xl"
        onClose={closeTaskModal}
        footer={
          <>
            {editingId != null && (
              <div className="row gap-6 left">
                <button type="button" className="btn btn-ghost btn-sm danger" onClick={handleDelete}>
                  <Trash2 size={14} /> Supprimer
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={handleDuplicate} title="Dupliquer la tâche et ses sous-tâches">
                  <Copy size={14} /> Dupliquer
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={handleArchive} title="Archiver la tâche">
                  Archiver
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setTplName(form.name); setTplModal(true); }} title="Enregistrer comme modèle">
                  <Save size={14} /> Modèle
                </button>
              </div>
            )}
            <button type="button" className="btn btn-secondary" onClick={closeTaskModal}>
              Annuler
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving || loading}>
              {saving ? 'Enregistrement…' : editingId != null ? 'Enregistrer' : 'Créer la tâche'}
            </button>
          </>
        }
      >
        {loading ? (
          <Spinner label="Chargement de la tâche…" />
        ) : (
          <div className="stack gap-18">
            {error && <div className="danger-box">{error}</div>}
            {editingId != null && detail && (
              <div className="task-modal-topline">
                <span className="row gap-8 wrap">
                  <PriorityBadge priority={form.priority} />
                  <span className="muted">·</span>
                  <span className="muted">Temps passé : <b className="soft">{formatMinutes(detail.task.actualMin)}</b></span>
                  {detail.task.estimatedMin > 0 && <span className="muted">/ estimé {formatMinutes(detail.task.estimatedMin)}</span>}
                  {detail.timeEntries.length > 0 && <span className="muted">· {detail.timeEntries.length} session(s)</span>}
                  {detail.documents.length > 0 && <span className="muted">· {detail.documents.length} document(s)</span>}
                </span>
                <div className="row gap-6">
                  {!runningHere && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={startTimerOnTask}>
                      <Clock size={14} /> Démarrer le chrono
                    </button>
                  )}
                  {runningHere && <span className="pill pill-soft" style={{ color: '#34d399', background: 'rgba(52,211,153,.12)', borderColor: 'rgba(52,211,153,.3)' }}>Chrono en cours</span>}
                  {detail.task.projectId != null && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => { closeTaskModal(); openProject(detail.task.projectId!, 'tasks'); }}>
                      Ouvrir le projet
                    </button>
                  )}
                </div>
              </div>
            )}

            {editingId == null && templates.length > 0 && (
              <div className="template-bar">
                <span className="muted">Gagner du temps :</span>
                <select className="select input-sm" value={templateId} onChange={(e) => applyTemplate(e.target.value)} style={{ maxWidth: 300 }}>
                  <option value="">Appliquer un modèle de tâche…</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                {pendingSubtasks.length > 0 && <span className="pill pill-soft" style={{ color: 'var(--accent)', background: 'var(--active-bg)', borderColor: 'var(--border-accent)' }}>+ {pendingSubtasks.length} sous-tâche(s) à la création</span>}
              </div>
            )}

            <div className="form-section">
              <div className="form-section-title"><SquareCheckBig size={15} /> Essentiel</div>
              <div className="form-grid">
                <Field label="Nom de la tâche" required className="full">
                  <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex. Préparer la présentation du jalon" autoFocus />
                </Field>
                <Field label="Description" className="full">
                  <textarea className="textarea" rows={2} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Contexte, résultat attendu, critères de validation…" />
                </Field>
                <Field label="Projet">
                  <select className="select" value={form.projectId} onChange={(e) => onProjectChange(e.target.value)}>
                    <option value="">Boîte de réception (sans projet)</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.archived ? ' (archivé)' : ''}
                      </option>
                    ))}
                  </select>
                  {selectedProjectId != null && (
                    <span className="field-hint">
                      <span className="priority-dot" style={{ backgroundColor: projectColor, marginRight: 5 }} />
                      La progression de ce projet tiendra compte de la tâche.
                    </span>
                  )}
                </Field>
                <Field label="Phase">
                  <select className="select" value={form.phaseId} onChange={(e) => set('phaseId', e.target.value)} disabled={!selectedProjectId || phases.length === 0}>
                    <option value="">{phases.length === 0 ? 'Aucune phase dans ce projet' : 'Sans phase'}</option>
                    {phases.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Tâche parente">
                  <select className="select" value={form.parentId} onChange={(e) => set('parentId', e.target.value)}>
                    <option value="">Aucune (tâche principale)</option>
                    {parentOptions.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Catégorie">
                  <input className="input" list="task-categories" value={form.category} onChange={(e) => set('category', e.target.value)} placeholder="Ex. Développement" />
                  <datalist id="task-categories">
                    {TASK_CATEGORIES.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </Field>
                <Field label="Responsable / ressource">
                  <input className="input" value={form.assignee} onChange={(e) => set('assignee', e.target.value)} placeholder="Ex. Moi-même, Camille, prestataire…" />
                </Field>
              </div>
            </div>

            <div className="form-section">
              <div className="form-section-title"><Clock size={15} /> Planification & avancement</div>
              <div className="form-grid-3">
                <Field label="Statut">
                  <select
                    className="select"
                    value={form.status}
                    onChange={(e) => {
                      const status = e.target.value as TaskStatus;
                      setForm((f) => ({
                        ...f,
                        status,
                        progress: status === 'done' ? 100 : f.status === 'done' && f.progress >= 100 ? 0 : f.progress,
                      }));
                    }}
                  >
                    {TASK_STATUSES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Priorité">
                  <select className="select" value={form.priority} onChange={(e) => set('priority', e.target.value as Priority)}>
                    {PRIORITIES.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Temps estimé (minutes)" hint={form.estimatedMin > 0 ? `Soit ${formatMinutes(form.estimatedMin)}` : 'Ex. 90 pour 1 h 30'}>
                  <input className="input" type="number" min={0} step={5} value={form.estimatedMin} onChange={(e) => set('estimatedMin', Math.max(0, Number(e.target.value) || 0))} />
                </Field>
                <Field label="Date de début">
                  <input className="input" type="date" value={form.startDate} onChange={(e) => set('startDate', e.target.value)} />
                </Field>
                <Field label="Date limite">
                  <input className="input" type="date" value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} />
                </Field>
                <Field label="Date de fin réelle">
                  <input className="input" type="date" value={form.endDate} onChange={(e) => set('endDate', e.target.value)} />
                </Field>
              </div>
              <div className="form-grid mt-16">
                <Field label={`Avancement : ${form.progress} %`}>
                  <div className="range-row">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={form.status === 'done' ? 100 : form.progress}
                      disabled={form.status === 'done'}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setForm((f) => ({ ...f, progress: v, status: v >= 100 ? 'done' : f.status === 'done' ? 'in_progress' : f.status }));
                      }}
                    />
                    <span className="range-value">{form.status === 'done' ? 100 : form.progress} %</span>
                  </div>
                </Field>
                <Field label={`Importance : ${form.importance}/5`} hint="Utilisée pour classer les actions prioritaires.">
                  <div className="range-row">
                    <input type="range" min={1} max={5} step={1} value={form.importance} onChange={(e) => set('importance', Number(e.target.value))} />
                    <span className="range-value">{['Très faible', 'Faible', 'Moyenne', 'Forte', 'Critique'][form.importance - 1]}</span>
                  </div>
                </Field>
                <Field label="Poids dans la progression" hint="Plus le poids est élevé, plus la tâche compte dans la progression pondérée du projet.">
                  <input className="input" type="number" min={0.1} step={0.1} value={form.weight} onChange={(e) => set('weight', Math.max(0.01, Number(e.target.value) || 0.01))} />
                </Field>
                <Field label="Tâches récurrentes">
                  <div className="input-group">
                    <select className="select" value={form.recurrenceRule} onChange={(e) => set('recurrenceRule', e.target.value as FormState['recurrenceRule'])}>
                      <option value="">Aucune récurrence</option>
                      <option value="daily">Tous les jours</option>
                      <option value="weekly">Toutes les semaines</option>
                      <option value="monthly">Tous les mois</option>
                    </select>
                    {form.recurrenceRule && (
                      <input className="input" type="date" value={form.recurrenceEnd} onChange={(e) => set('recurrenceEnd', e.target.value)} title="Fin de la récurrence (optionnelle)" style={{ width: 160 }} />
                    )}
                  </div>
                  {form.recurrenceRule && <span className="field-hint">Une nouvelle occurrence sera créée automatiquement à la prochaine échéance lorsque la tâche sera terminée.</span>}
                </Field>
              </div>
            </div>

            <div className="form-section">
              <div className="form-section-title"><ListChecks size={15} /> Organisation</div>
              <div className="row wrap gap-18 mb-12">
                <Toggle checked={form.isToday} onChange={(v) => set('isToday', v)} label="Objectif d’aujourd’hui" />
                <Toggle checked={form.isWeek} onChange={(v) => set('isWeek', v)} label="Objectif de la semaine" />
                <span className="muted" style={{ fontSize: 12 }}>
                  Les objectifs sélectionnés apparaissent dans le Cockpit.
                </span>
              </div>
              <div className="form-grid">
                <Field label="Tags">
                  <TagInput value={form.tags} onChange={(tags) => set('tags', tags)} />
                </Field>
                <Field label="Dépendances" hint="La tâche ne pourra être menée à bien qu’après ses prérequis. Les cycles sont refusés.">
                  <div className="multi-select" ref={depRef}>
                    <button type="button" className="multi-trigger" onClick={() => setDepOpen((v) => !v)}>
                      <span className="row gap-6">
                        <Link2 size={14} />
                        {form.dependsOn.length === 0 ? 'Aucune dépendance' : `${form.dependsOn.length} dépendance(s) sélectionnée(s)`}
                      </span>
                      <ChevronDown size={14} />
                    </button>
                    {depOpen && (
                      <div className="multi-pop">
                        <input className="input input-sm" placeholder="Rechercher une tâche…" value={depSearch} onChange={(e) => setDepSearch(e.target.value)} autoFocus />
                        <div className="multi-list">
                          {filteredDeps.length === 0 && <div className="muted" style={{ padding: 10, fontSize: 12 }}>Aucune tâche disponible.</div>}
                          {filteredDeps.map((t) => {
                            const checked = form.dependsOn.includes(t.id);
                            return (
                              <label key={t.id} className={cx('multi-option', checked && 'selected')}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => set('dependsOn', checked ? form.dependsOn.filter((x) => x !== t.id) : [...form.dependsOn, t.id])}
                                />
                                <span className="grow truncate">{t.name}</span>
                                <span className="muted nowrap" style={{ fontSize: 11 }}>{t.projectName ?? 'Réception'}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {form.dependsOn.length > 0 && (
                      <div className="row wrap gap-6 mt-8">
                        {form.dependsOn.map((id) => {
                          const t = allTasks.find((x) => x.id === id);
                          return (
                            <span key={id} className="tag-chip">
                              {t?.name ?? `Tâche #${id}`}
                              <button type="button" onClick={() => set('dependsOn', form.dependsOn.filter((x) => x !== id))} aria-label="Retirer la dépendance">
                                <X size={11} />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </Field>
              </div>
            </div>

            <div className="form-section">
              <div className="form-section-title"><Check size={15} /> Checklist</div>
              <ChecklistEditor items={form.checklist} onChange={(checklist) => set('checklist', checklist)} />
            </div>

            <div className="form-section">
              <div className="form-section-title"><FileText size={15} /> Notes</div>
              <textarea className="textarea" rows={3} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Notes libres, liens utiles, points de vigilance…" />
            </div>

            {detail && (
              <div className="form-section">
                <div className="form-section-title"><History size={15} /> Historique & traçabilité</div>
                <div className="task-history">
                  {detail.activity.length === 0 && <span className="muted">Aucune modification enregistrée.</span>}
                  {detail.activity.slice(0, 8).map((a) => (
                    <div key={a.id} className="task-history-row">
                      <span className="history-dot" />
                      <div className="grow">
                        <div>{a.detail}</div>
                        <div className="muted" style={{ fontSize: 11 }}>{formatDateTime(a.createdAt)}</div>
                      </div>
                    </div>
                  ))}
                </div>
                {detail.timeEntries.length > 0 && (
                  <div className="mt-12">
                    <div className="muted mb-8" style={{ fontSize: 12, fontWeight: 600 }}>Sessions de temps ({detail.timeEntries.length})</div>
                    <div className="table-wrap">
                      <table className="table table-compact">
                        <tbody>
                          {detail.timeEntries.slice(0, 5).map((e) => (
                            <tr key={e.id}>
                              <td>{e.date}</td>
                              <td>{e.description || 'Session'}</td>
                              <td className="num">{formatMinutes(e.durationSec / 60)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
                {detail.documents.length > 0 && (
                  <div className="row wrap gap-6 mt-12">
                    {detail.documents.map((d) => (
                      <span key={d.id} className="tag-chip">
                        <FileText size={12} /> {d.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {tplModal && (
        <Modal
          title="Enregistrer comme modèle de tâche"
          icon={CircleDollarSign}
          size="sm"
          onClose={() => setTplModal(false)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setTplModal(false)}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={handleSaveTemplate}>Enregistrer le modèle</button>
            </>
          }
        >
          <Field label="Nom du modèle" hint="La checklist, les tags et les sous-tâches seront réutilisables lors de la création d’une tâche.">
            <input className="input" value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Ex. Revue de livraison" autoFocus />
          </Field>
        </Modal>
      )}
    </>
  );
}

void PROJECT_COLORS;
void nowIso;
void todayStr;
