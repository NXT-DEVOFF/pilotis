import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CalendarClock,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  Copy,
  Link2,
  ListTodo,
  Plus,
  Repeat,
  Search,
  SquareCheckBig,
  Target,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import type { Priority, Task, TaskStatus } from '@shared/types';
import { PRIORITIES, TASK_STATUSES, priorityLabel, taskStatusLabel } from '@shared/constants';
import { formatDate, formatMinutes, relativeDayLabel, todayStr } from '@shared/date';
import {
  ActionMenu,
  EmptyState,
  PageHeader,
  PriorityBadge,
  ProgressBar,
  Spinner,
  cx,
} from '../components/ui';

type SortKey = 'priority' | 'due' | 'created' | 'alpha' | 'progress' | 'importance';

export function TasksPage() {
  const { dataVersion, refresh, params, projectsLite, toast, confirm, openTaskModal, settings } = useApp();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [flagFilter, setFlagFilter] = useState('all');
  const [sort, setSort] = useState<SortKey>('priority');
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [quickName, setQuickName] = useState('');
  const [quickProject, setQuickProject] = useState<string>('');
  const [quickPriority, setQuickPriority] = useState<Priority>('normal');
  const [quickDate, setQuickDate] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const list = await api['tasks.list']({ includeArchived: false });
      setTasks(list);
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

  useEffect(() => {
    const f = params.filter ?? '';
    if (params.projectId != null) setProjectFilter(String(params.projectId));
    if (f === 'overdue') { setFlagFilter('overdue'); setStatusFilter('all'); setPriorityFilter('all'); }
    else if (f === 'urgent') { setPriorityFilter('urgent'); setFlagFilter('all'); setStatusFilter('all'); }
    else if (f === 'open') { setStatusFilter('open'); setFlagFilter('all'); setPriorityFilter('all'); }
    else if (f.startsWith('status:')) { setStatusFilter(f.slice(7)); setFlagFilter('all'); setPriorityFilter('all'); }
    else if (f === 'today' || f === 'week') { setFlagFilter(f); setStatusFilter('all'); }
  }, [params.filter, params.projectId]);

  const filtersActive = Boolean(search.trim()) || projectFilter !== 'all' || statusFilter !== 'all' || priorityFilter !== 'all' || flagFilter !== 'all';

  const matches = (t: Task): boolean => {
    const q = search.trim().toLowerCase();
    if (q && !`${t.name} ${t.description} ${t.category} ${t.assignee} ${(t.tags ?? []).join(' ')} ${t.projectName ?? ''}`.toLowerCase().includes(q)) return false;
    if (projectFilter === 'inbox' && t.projectId != null) return false;
    if (projectFilter !== 'all' && projectFilter !== 'inbox' && t.projectId !== Number(projectFilter)) return false;
    if (statusFilter === 'open' && t.status === 'done') return false;
    if (statusFilter !== 'all' && statusFilter !== 'open' && t.status !== statusFilter) return false;
    if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
    if (flagFilter === 'today' && !t.isToday) return false;
    if (flagFilter === 'week' && !t.isWeek) return false;
    if (flagFilter === 'overdue' && !(t.isOverdue && t.status !== 'done')) return false;
    return true;
  };

  const comparator = (a: Task, b: Task): number => {
    switch (sort) {
      case 'due': {
        const ad = a.dueDate ?? '9999-12-31';
        const bd = b.dueDate ?? '9999-12-31';
        return ad.localeCompare(bd) || b.importance - a.importance;
      }
      case 'created': return b.createdAt.localeCompare(a.createdAt);
      case 'alpha': return a.name.localeCompare(b.name, 'fr');
      case 'progress': return b.progress - a.progress;
      case 'importance': return b.importance - a.importance || b.weight - a.weight;
      default: {
        const rank = (p: Priority) => PRIORITIES.find((x) => x.value === p)?.score ?? 0;
        return rank(b.priority) - rank(a.priority) || (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31') || b.importance - a.importance;
      }
    }
  };

  const { tree, visibleIds, matchedIds, rootCount } = useMemo(() => {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const children = new Map<number | null, Task[]>();
    for (const t of tasks) {
      const parentKey = t.parentId != null && byId.has(t.parentId) ? t.parentId : null;
      const arr = children.get(parentKey) ?? [];
      arr.push(t);
      children.set(parentKey, arr);
    }
    for (const arr of children.values()) arr.sort(comparator);
    const matched = new Set<number>(tasks.filter(matches).map((t) => t.id));
    const visible = new Set<number>();
    const mark = (t: Task): boolean => {
      let any = matched.has(t.id);
      for (const c of children.get(t.id) ?? []) {
        if (mark(c)) any = true;
      }
      if (any) visible.add(t.id);
      return any;
    };
    for (const r of children.get(null) ?? []) mark(r);
    return { tree: children, visibleIds: visible, matchedIds: matched, rootCount: (children.get(null) ?? []).filter((r) => visible.has(r.id)).length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, search, projectFilter, statusFilter, priorityFilter, flagFilter, sort]);

  const flatRows = useMemo(() => {
    const out: { task: Task; depth: number; hasChildren: boolean; contextOnly: boolean }[] = [];
    const walk = (t: Task, depth: number) => {
      if (!visibleIds.has(t.id)) return;
      const kids = (tree.get(t.id) ?? []).filter((c) => visibleIds.has(c.id));
      out.push({ task: t, depth, hasChildren: kids.length > 0, contextOnly: filtersActive && !matchedIds.has(t.id) });
      if (!collapsed.has(t.id)) {
        for (const c of kids) walk(c, depth + 1);
      }
    };
    for (const r of tree.get(null) ?? []) walk(r, 0);
    return out;
  }, [tree, visibleIds, matchedIds, collapsed, filtersActive]);

  const counts = useMemo(() => {
    const scoped = tasks.filter((t) => projectFilter === 'all' ? true : projectFilter === 'inbox' ? t.projectId == null : t.projectId === Number(projectFilter));
    return {
      total: scoped.length,
      open: scoped.filter((t) => t.status !== 'done').length,
      overdue: scoped.filter((t) => t.isOverdue && t.status !== 'done').length,
      done: scoped.filter((t) => t.status === 'done').length,
    };
  }, [tasks, projectFilter]);

  const resetFilters = () => {
    setSearch('');
    setProjectFilter('all');
    setStatusFilter('all');
    setPriorityFilter('all');
    setFlagFilter('all');
  };

  const quickAdd = async () => {
    if (!quickName.trim()) return;
    setQuickBusy(true);
    try {
      await api['tasks.quickAdd']({
        name: quickName.trim(),
        projectId: quickProject ? Number(quickProject) : null,
        priority: quickPriority,
        dueDate: quickDate || null,
      });
      setQuickName('');
      setQuickDate('');
      await refresh();
      await load();
      toast('Tâche ajoutée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setQuickBusy(false);
    }
  };

  const updateStatus = async (t: Task, status: TaskStatus) => {
    setBusyId(t.id);
    try {
      await api['tasks.updateStatus'](t.id, status);
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const updatePriority = async (t: Task, priority: Priority) => {
    try {
      await api['tasks.updatePriority'](t.id, priority);
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const toggleFlag = async (t: Task, flag: 'isToday' | 'isWeek') => {
    try {
      const next = !(flag === 'isToday' ? t.isToday : t.isWeek);
      await api['tasks.setFlag']([t.id], flag, next);
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const duplicate = async (t: Task) => {
    try {
      await api['tasks.duplicate'](t.id);
      await refresh();
      await load();
      toast('Tâche dupliquée avec ses sous-tâches.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const archive = async (t: Task) => {
    try {
      await api['tasks.archive'](t.id, true);
      await refresh();
      await load();
      toast('Tâche archivée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const remove = async (t: Task) => {
    const ok = await confirm({
      title: 'Supprimer la tâche ?',
      message: `« ${t.name} »${t.childCount ? ` et ses ${t.childCount} sous-tâche(s)` : ''} seront placées dans la corbeille. Vous pourrez les restaurer depuis les Archives.`,
      confirmLabel: 'Mettre à la corbeille',
      danger: true,
    });
    if (!ok) return;
    try {
      await api['tasks.delete'](t.id);
      await refresh();
      await load();
      toast('Tâche placée dans la corbeille.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Gestion opérationnelle"
        title="Tâches"
        subtitle="Toutes vos tâches et sous-tâches, hiérarchisées et filtrables. Modifiez le statut et la priorité en un clic, ou ouvrez la fiche complète."
        icon={SquareCheckBig}
        actions={<button type="button" className="btn btn-primary" onClick={() => openTaskModal(null, projectFilter !== 'all' && projectFilter !== 'inbox' ? { projectId: Number(projectFilter) } : undefined)}><Plus size={15} /> Nouvelle tâche</button>}
      />

      <div className="card mb-16 quick-add-card">
        <div className="quick-add">
          <div className="search-box grow">
            <Plus size={15} />
            <input className="input" placeholder="Ajout rapide : saisissez le nom de la tâche puis Entrée…" value={quickName} onChange={(e) => setQuickName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && quickAdd()} />
          </div>
          <select className="select" style={{ width: 190 }} value={quickProject} onChange={(e) => setQuickProject(e.target.value)}>
            <option value="">Boîte de réception</option>
            {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select className="select" style={{ width: 126 }} value={quickPriority} onChange={(e) => setQuickPriority(e.target.value as Priority)}>
            {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <input className="input" type="date" style={{ width: 145 }} value={quickDate} onChange={(e) => setQuickDate(e.target.value)} title="Échéance (optionnelle)" />
          <button type="button" className="btn btn-primary" onClick={quickAdd} disabled={quickBusy || !quickName.trim()}>{quickBusy ? '…' : 'Ajouter'}</button>
        </div>
        <div className="quick-add-hint muted">Appuyez sur Entrée pour créer la tâche. Vous pourrez ensuite ajouter une description, une checklist, des dépendances ou des sous-tâches.</div>
      </div>

      <div className="card mb-16">
        <div className="toolbar wrap">
          <div className="search-box" style={{ flex: '1 1 230px', maxWidth: 330 }}>
            <Search size={15} />
            <input className="input" placeholder="Rechercher une tâche, un tag, un responsable…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className="select" style={{ width: 185 }} value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
            <option value="all">Tous les projets</option>
            <option value="inbox">Boîte de réception</option>
            {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select className="select" style={{ width: 150 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">Tous les statuts</option>
            <option value="open">Non terminées</option>
            {TASK_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <select className="select" style={{ width: 140 }} value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
            <option value="all">Toutes priorités</option>
            {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <select className="select" style={{ width: 160 }} value={flagFilter} onChange={(e) => setFlagFilter(e.target.value)}>
            <option value="all">Tous les drapeaux</option>
            <option value="today">Objectif du jour</option>
            <option value="week">Objectif de la semaine</option>
            <option value="overdue">En retard</option>
          </select>
          <select className="select" style={{ width: 170 }} value={sort} onChange={(e) => setSort(e.target.value as SortKey)} title="Tri des tâches dans chaque niveau">
            <option value="priority">Trier : priorité</option>
            <option value="due">Trier : échéance</option>
            <option value="importance">Trier : importance</option>
            <option value="progress">Trier : avancement</option>
            <option value="created">Trier : plus récentes</option>
            <option value="alpha">Trier : A → Z</option>
          </select>
        </div>
        <div className="row wrap gap-8 mt-12">
          <span className="pill pill-soft" style={{ color: 'var(--text-soft)', backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)' }}>{counts.total} tâche(s)</span>
          <span className="pill pill-soft" style={{ color: '#60a5fa', backgroundColor: 'rgba(96,165,250,.12)', borderColor: 'rgba(96,165,250,.3)' }}>{counts.open} à faire</span>
          <span className="pill pill-soft" style={{ color: counts.overdue > 0 ? '#fb7185' : '#34d399', backgroundColor: counts.overdue > 0 ? 'rgba(251,113,133,.12)' : 'rgba(52,211,153,.12)', borderColor: 'transparent' }}>{counts.overdue} en retard</span>
          <span className="pill pill-soft" style={{ color: '#34d399', backgroundColor: 'rgba(52,211,153,.12)', borderColor: 'rgba(52,211,153,.3)' }}>{counts.done} terminée(s)</span>
          {filtersActive && (
            <>
              <span className="muted" style={{ fontSize: 12 }}>· {flatRows.filter((r) => !r.contextOnly).length} résultat(s) affiché(s) dans {rootCount} branche(s)</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilters}>Réinitialiser les filtres</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCollapsed(new Set())}>Tout déplier</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCollapsed(new Set(tasks.filter((t) => (t.childCount ?? 0) > 0).map((t) => t.id)))}>Tout replier</button>
            </>
          )}
        </div>
      </div>

      {loading && tasks.length === 0 ? (
        <Spinner label="Chargement des tâches…" />
      ) : tasks.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={ListTodo}
            title="Aucune tâche pour le moment"
            text="Ajoutez votre première tâche avec l’ajout rapide ci-dessus, ou créez-en une avec tous les détails (projet, échéance, checklist, dépendances, récurrence)."
            action={<button type="button" className="btn btn-primary" onClick={() => openTaskModal(null)}><Plus size={15} /> Créer une tâche détaillée</button>}
          />
        </div>
      ) : flatRows.length === 0 ? (
        <div className="card">
          <EmptyState icon={Search} title="Aucune tâche ne correspond aux filtres" text="Essayez d’élargir votre recherche ou réinitialisez les filtres." action={<button type="button" className="btn btn-secondary" onClick={resetFilters}>Réinitialiser les filtres</button>} />
        </div>
      ) : (
        <div className="card task-tree-card">
          <div className="task-tree-scroll">
            <div className="task-tree-head">
              <span className="col-name">Tâche</span>
              <span>Statut</span>
              <span>Priorité</span>
              <span>Échéance</span>
              <span>Avancement</span>
              <span>Jour / Semaine</span>
              <span />
            </div>
            {flatRows.map(({ task: t, depth, hasChildren, contextOnly }) => {
              const isCollapsed = collapsed.has(t.id);
              const checklistTotal = t.checklist?.length ?? 0;
              const checklistDone = t.checklist?.filter((c) => c.done).length ?? 0;
              return (
                <div key={t.id} className={cx('task-tree-row', t.status === 'done' && 'is-done', t.isOverdue && t.status !== 'done' && 'is-overdue', contextOnly && 'context-only', busyId === t.id && 'busy')}>
                  <div className="col-name" style={{ paddingLeft: depth * 22 }}>
                    {hasChildren ? (
                      <button
                        type="button"
                        className="tree-toggle"
                        onClick={() => setCollapsed((prev) => { const n = new Set(prev); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })}
                        aria-label={isCollapsed ? 'Déplier les sous-tâches' : 'Replier les sous-tâches'}
                      >
                        {isCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                      </button>
                    ) : <span className="tree-toggle-spacer" />}
                    <button
                      type="button"
                      className={cx('check-box', t.status === 'done' && 'checked')}
                      onClick={() => updateStatus(t, t.status === 'done' ? 'todo' : 'done')}
                      title={t.status === 'done' ? 'Rouvrir la tâche' : 'Marquer comme terminée'}
                    >
                      {t.status === 'done' && <span className="tree-check">✓</span>}
                    </button>
                    <button type="button" className="task-name-btn" onClick={() => openTaskModal(t.id)}>
                      <span className="task-name-line">
                        <span className="task-name-text">{t.name}</span>
                        {t.recurrenceRule && <span className="muted" title={`Récurrente (${t.recurrenceRule})`}><Repeat size={12} /></span>}
                        {t.isBlockedByDeps && t.status !== 'done' && <Link2 size={12} className="warning" />}
                        {t.parentId != null && depth > 0 && <span className="subtask-tag">sous-tâche</span>}
                      </span>
                      <span className="task-sub-line">
                        <span className="project-dot" style={{ backgroundColor: t.projectColor ?? '#64748b' }} />
                        <span className="truncate">{t.projectName ?? 'Boîte de réception'}{t.phaseName ? ` · ${t.phaseName}` : ''}</span>
                        {t.category && t.category !== 'Autre' && <span>· {t.category}</span>}
                        {(t.childCount ?? 0) > 0 && <span>· {t.childCount} sous-tâche(s)</span>}
                        {checklistTotal > 0 && <span>· checklist {checklistDone}/${checklistTotal}</span>}
                        {t.estimatedMin > 0 && <span>· {formatMinutes(t.estimatedMin)}</span>}
                        {t.assignee && <span>· {t.assignee}</span>}
                        {(t.tags ?? []).slice(0, 2).map((tag) => <span key={tag} className="task-inline-tag">#{tag}</span>)}
                        {contextOnly && <span className="context-tag">parent</span>}
                      </span>
                    </button>
                  </div>
                  <div>
                    <select
                      className={cx('select input-sm cell-select', t.status === 'done' && 'select-done')}
                      value={t.status}
                      onChange={(e) => updateStatus(t, e.target.value as TaskStatus)}
                      onClick={(e) => e.stopPropagation()}
                      title={taskStatusLabel(t.status)}
                    >
                      {TASK_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <select
                      className="select input-sm cell-select"
                      value={t.priority}
                      onChange={(e) => updatePriority(t, e.target.value as Priority)}
                      onClick={(e) => e.stopPropagation()}
                      title={priorityLabel(t.priority)}
                    >
                      {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                    </select>
                  </div>
                  <div className={cx('cell-due', t.isOverdue && t.status !== 'done' && 'danger', t.dueDate === todayStr() && t.status !== 'done' && 'warning')}>
                    {t.dueDate ? (
                      <>
                        <span>{relativeDayLabel(t.dueDate)}</span>
                        <span className="muted cell-date-abs">{formatDate(t.dueDate, settings.dateFormat)}</span>
                      </>
                    ) : <span className="muted">—</span>}
                  </div>
                  <div className="cell-progress">
                    <ProgressBar value={t.progress} height={5} showLabel />
                  </div>
                  <div className="cell-flags">
                    <button type="button" className={cx('flag-btn', t.isToday && 'active')} onClick={() => toggleFlag(t, 'isToday')} title="Objectif d’aujourd’hui"><Target size={14} /></button>
                    <button type="button" className={cx('flag-btn', t.isWeek && 'active')} onClick={() => toggleFlag(t, 'isWeek')} title="Objectif de la semaine"><CalendarRange size={14} /></button>
                    {t.isOverdue && t.status !== 'done' && <TriangleAlert size={13} className="danger" />}
                  </div>
                  <div className="cell-actions">
                    <ActionMenu
                      items={[
                        { label: 'Ouvrir la fiche', icon: SquareCheckBig, onClick: () => openTaskModal(t.id) },
                        { label: 'Ajouter une sous-tâche', icon: Plus, onClick: () => openTaskModal(null, { projectId: t.projectId, parentId: t.id, phaseId: t.phaseId }) },
                        { label: 'Dupliquer (avec sous-tâches)', icon: Copy, onClick: () => duplicate(t) },
                        { label: 'Archiver', icon: Archive, onClick: () => archive(t), divider: true },
                        { label: 'Mettre à la corbeille', icon: Trash2, onClick: () => remove(t), danger: true },
                      ]}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="task-tree-foot muted">
            <CalendarClock size={13} /> {flatRows.length} ligne(s) affichée(s) · Les tâches parentes affichent leur avancement effectif ; le double comptage est évité dans la progression du projet.
          </div>
        </div>
      )}
    </div>
  );
}

void PriorityBadge;
