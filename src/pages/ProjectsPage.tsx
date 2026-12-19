import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowUpDown,
  Check,
  Copy,
  Download,
  FolderKanban,
  GitCompareArrows,
  Grid2X2,
  List,
  Pencil,
  Pin,
  Plus,
  Save,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context';
import { ProjectGlyph } from '../components/ProjectGlyph';
import { api, errText } from '../api';
import type { ProjectSummary } from '@shared/types';
import { PRIORITIES, PROJECT_STATUSES, priorityLabel, statusLabel } from '@shared/constants';
import { formatDate, formatMinutes, formatMoney, relativeDayLabel } from '@shared/date';
import {
  ActionMenu,
  EmptyState,
  Field,
  HealthBadge,
  Modal,
  PageHeader,
  Pill,
  PriorityBadge,
  ProgressBar,
  Spinner,
  StatusBadge,
  cx,
} from '../components/ui';

type SortKey = 'recent' | 'name' | 'progress' | 'deadline' | 'priority' | 'health' | 'budget';

export function ProjectsPage() {
  const { dataVersion, refresh, params, navigate, openProject, toast, confirm, settings } = useApp();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [sort, setSort] = useState<SortKey>('recent');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [templateFor, setTemplateFor] = useState<ProjectSummary | null>(null);
  const [templateName, setTemplateName] = useState('');
  const [busy, setBusy] = useState<number | null>(null);

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const list = await api['projects.list']({ archived: 'active' });
      setProjects(list);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(projects.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  useEffect(() => {
    const f = params.filter ?? '';
    if (f.startsWith('status:')) {
      setStatusFilter(f.slice(7));
      setCategoryFilter('all');
      setPriorityFilter('all');
    } else if (f === 'late' || f === 'blocked' || f === 'favorites' || f === 'pinned') {
      setStatusFilter(f);
      setCategoryFilter('all');
      setPriorityFilter('all');
    }
  }, [params.filter]);

  const categories = useMemo(() => Array.from(new Set(projects.map((p) => p.category).filter(Boolean))).sort(), [projects]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = projects.filter((p) => {
      if (q) {
        const hay = `${p.name} ${p.description} ${p.category} ${p.type} ${p.objective} ${(p.tags ?? []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (statusFilter === 'late' && !p.isLate) return false;
      else if (statusFilter === 'blocked' && p.taskCounts.blocked === 0 && p.status !== 'difficulty') return false;
      else if (statusFilter === 'favorites' && !p.isFavorite) return false;
      else if (statusFilter === 'pinned' && !p.isPinned) return false;
      else if (statusFilter !== 'all' && !['late', 'blocked', 'favorites', 'pinned'].includes(statusFilter) && p.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (priorityFilter !== 'all' && p.priority !== priorityFilter) return false;
      return true;
    });
    const prioRank = (p: string) => PRIORITIES.findIndex((x) => x.value === p);
    list = [...list].sort((a, b) => {
      if (b.isPinned !== a.isPinned) return b.isPinned - a.isPinned;
      switch (sort) {
        case 'name': return a.name.localeCompare(b.name, 'fr');
        case 'progress': return b.progress - a.progress;
        case 'deadline': return (a.endPlanned ?? '9999').localeCompare(b.endPlanned ?? '9999');
        case 'priority': return prioRank(b.priority) - prioRank(a.priority);
        case 'health': return a.health.score - b.health.score;
        case 'budget': return b.budget.planned - a.budget.planned;
        default: return (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? '');
      }
    });
    return list;
  }, [projects, search, statusFilter, categoryFilter, priorityFilter, sort]);

  const toggleCompare = (id: number) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) {
        toast('Vous pouvez comparer jusqu’à 3 projets à la fois.', 'warning');
        return prev;
      }
      return [...prev, id];
    });
  };

  const toggleFlag = async (p: ProjectSummary, flag: 'isFavorite' | 'isPinned') => {
    try {
      await api['projects.setFlags'](p.id, { [flag]: !p[flag] });
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const duplicate = async (p: ProjectSummary) => {
    setBusy(p.id);
    try {
      const copy = await api['projects.duplicate'](p.id);
      await refresh();
      await load();
      toast(`Projet dupliqué : « ${copy.name} ».`, 'success');
      openProject(copy.id);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const exportProject = async (p: ProjectSummary) => {
    try {
      const res = await api['projects.export'](p.id);
      if (res.saved) toast('Projet exporté au format JSON.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const importProject = async () => {
    try {
      const created = await api['projects.import']();
      if (created) {
        await refresh();
        await load();
        toast(`Projet importé : « ${created.name} ».`, 'success');
      }
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const archiveProject = async (p: ProjectSummary) => {
    const ok = await confirm({
      title: 'Archiver ce projet ?',
      message: `« ${p.name} » sera archivé et retiré des vues actives. Vous pourrez le restaurer à tout moment depuis les Archives.`,
      confirmLabel: 'Archiver',
    });
    if (!ok) return;
    try {
      await api['projects.archive'](p.id, true);
      await refresh();
      await load();
      toast('Projet archivé.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const deleteProject = async (p: ProjectSummary) => {
    const ok = await confirm({
      title: 'Mettre le projet à la corbeille ?',
      message: `« ${p.name} », ses tâches, phases, documents et transactions seront placés dans la corbeille. Vous pourrez les restaurer depuis les Archives.`,
      confirmLabel: 'Mettre à la corbeille',
      danger: true,
    });
    if (!ok) return;
    try {
      await api['projects.delete'](p.id);
      await refresh();
      await load();
      toast('Projet placé dans la corbeille.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const saveTemplate = async () => {
    if (!templateFor || !templateName.trim()) return;
    try {
      await api['projects.saveAsTemplate'](templateFor.id, templateName.trim());
      toast(`Modèle « ${templateName.trim()} » enregistré.`, 'success');
      setTemplateFor(null);
      setTemplateName('');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const compared = useMemo(() => compareIds.map((id) => projects.find((p) => p.id === id)).filter(Boolean) as ProjectSummary[], [compareIds, projects]);

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Portefeuille"
        title="Mes projets"
        subtitle="Créez, organisez, comparez et pilotez tous vos projets. Chaque fiche regroupe tâches, planning, budget, documents et risques."
        icon={FolderKanban}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={importProject}><Download size={15} /> Importer un projet</button>
            <button type="button" className="btn btn-primary" onClick={() => navigate('project-create')}><Plus size={15} /> Nouveau projet</button>
          </>
        }
      />

      <div className="card mb-16">
        <div className="toolbar wrap">
          <div className="search-box" style={{ flex: '1 1 260px', maxWidth: 380 }}>
            <Search size={15} />
            <input className="input" placeholder="Rechercher un projet, un tag, une catégorie…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className="select" style={{ width: 190 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">Tous les statuts</option>
            <option value="late">En retard</option>
            <option value="blocked">Bloqués</option>
            <option value="favorites">Favoris</option>
            <option value="pinned">Épinglés</option>
            <option value="in_progress">En cours</option>
            <option value="idea">Idée</option>
            <option value="to_plan">À planifier</option>
            <option value="ready">Prêt à démarrer</option>
            <option value="paused">En pause</option>
            <option value="waiting">En attente</option>
            <option value="watch">À surveiller</option>
            <option value="difficulty">En difficulté</option>
            <option value="done">Terminé</option>
            <option value="abandoned">Abandonné</option>
          </select>
          <select className="select" style={{ width: 165 }} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="all">Toutes catégories</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select className="select" style={{ width: 155 }} value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
            <option value="all">Toutes priorités</option>
            {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <div className="row gap-6">
            <ArrowUpDown size={15} className="muted" />
            <select className="select" style={{ width: 175 }} value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              <option value="recent">Récemment modifiés</option>
              <option value="name">Nom (A → Z)</option>
              <option value="progress">Avancement</option>
              <option value="deadline">Date limite</option>
              <option value="priority">Priorité</option>
              <option value="health">Santé (plus fragile)</option>
              <option value="budget">Budget</option>
            </select>
          </div>
          <div className="segmented" style={{ marginLeft: 'auto' }}>
            <button type="button" className={cx(view === 'grid' && 'active')} onClick={() => setView('grid')} title="Vue cartes"><Grid2X2 size={15} /></button>
            <button type="button" className={cx(view === 'list' && 'active')} onClick={() => setView('list')} title="Vue liste"><List size={15} /></button>
          </div>
        </div>
        {(compareIds.length > 0 || statusFilter !== 'all' || categoryFilter !== 'all' || priorityFilter !== 'all' || search) && (
          <div className="row wrap gap-8 mt-12 filter-summary">
            <span className="muted" style={{ fontSize: 12 }}>{filtered.length} projet(s) affiché(s) sur {projects.length}.</span>
            {compareIds.length > 0 && (
              <>
                <span className="pill pill-soft" style={{ color: 'var(--accent)', backgroundColor: 'var(--active-bg)', borderColor: 'var(--border-accent)' }}>
                  <GitCompareArrows size={12} /> {compareIds.length} projet(s) sélectionné(s) pour comparaison
                </span>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setCompareOpen(true)} disabled={compareIds.length < 2}>Comparer</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCompareIds([])}>Vider la sélection</button>
              </>
            )}
            {(statusFilter !== 'all' || categoryFilter !== 'all' || priorityFilter !== 'all' || search) && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setStatusFilter('all'); setCategoryFilter('all'); setPriorityFilter('all'); setSearch(''); }}>Réinitialiser les filtres</button>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <Spinner label="Chargement des projets…" />
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={FolderKanban}
            title={projects.length === 0 ? 'Aucun projet pour l’instant' : 'Aucun projet ne correspond aux filtres'}
            text={projects.length === 0 ? 'Lancez votre premier projet à partir d’un modèle prêt à l’emploi (site web, application mobile, lancement de produit) ou créez-le de zéro.' : 'Modifiez ou réinitialisez les filtres pour afficher d’autres projets.'}
            action={
              projects.length === 0 ? (
                <button type="button" className="btn btn-primary" onClick={() => navigate('project-create')}><Plus size={15} /> Créer un projet</button>
              ) : (
                <button type="button" className="btn btn-secondary" onClick={() => { setStatusFilter('all'); setCategoryFilter('all'); setPriorityFilter('all'); setSearch(''); }}>Réinitialiser</button>
              )
            }
          />
        </div>
      ) : view === 'grid' ? (
        <div className="grid-cards">
          {filtered.map((p) => {
            const selected = compareIds.includes(p.id);
            return (
              <div key={p.id} className={cx('card project-card', selected && 'is-selected', busy === p.id && 'busy')} onClick={() => openProject(p.id)}>
                <div className="project-card-head">
                  <div className="project-card-id">
                    <div className="project-card-icon"><ProjectGlyph icon={p.icon} size={22} bare /></div>
                    <div className="grow">
                      <div className="row gap-6">
                        <h3 className="project-card-name truncate">{p.name}</h3>
                        {p.isPinned === 1 && <Pin size={13} className="accent" />}
                        {p.isFavorite === 1 && <Star size={13} style={{ color: 'var(--ink)', fill: 'var(--ink)' }} />}
                      </div>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {p.category || 'Sans catégorie'}{p.type ? ` · ${p.type}` : ''}
                      </div>
                    </div>
                  </div>
                  <div onClick={(e) => e.stopPropagation()}>
                    <ActionMenu
                      items={[
                        { label: p.isPinned ? 'Désépingler' : 'Épingler en haut', icon: Pin, onClick: () => toggleFlag(p, 'isPinned') },
                        { label: p.isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris', icon: Star, onClick: () => toggleFlag(p, 'isFavorite') },
                        { label: selected ? 'Retirer de la comparaison' : 'Comparer ce projet', icon: GitCompareArrows, onClick: () => toggleCompare(p.id) },
                        { label: 'Modifier le projet', icon: Pencil, onClick: () => openProject(p.id, 'settings') },
                        { label: 'Dupliquer le projet', icon: Copy, onClick: () => duplicate(p) },
                        { label: 'Enregistrer comme modèle', icon: Save, onClick: () => { setTemplateFor(p); setTemplateName(p.name); } },
                        { label: 'Exporter (JSON)', icon: Download, onClick: () => exportProject(p) },
                        { label: 'Archiver', icon: Archive, onClick: () => archiveProject(p), divider: true },
                        { label: 'Mettre à la corbeille', icon: Trash2, onClick: () => deleteProject(p), danger: true },
                      ]}
                    />
                  </div>
                </div>

                <div className="row wrap gap-6">
                  <StatusBadge status={p.status} />
                  <PriorityBadge priority={p.priority} />
                  <HealthBadge health={p.health} />
                  {p.isLate && <Pill label="En retard" color="#ef4444" />}
                </div>

                {p.description && <p className="muted clamp-2 project-card-desc">{p.description}</p>}

                <div>
                  <div className="row-between mb-6" style={{ fontSize: 12 }}>
                    <span className="muted">Avancement {p.progressionMode === 'manual' ? 'manuel' : p.progressionMode === 'phases' ? 'par phases' : p.progressionMode === 'milestones' ? 'par jalons' : 'pondéré'}</span>
                    <b>{Math.round(p.progress)} %</b>
                  </div>
                  <ProgressBar value={p.progress} height={7} color={p.color} />
                </div>

                <div className="project-card-meta">
                  <div><span className="muted">Tâches</span><b>{p.taskCounts.done}/{p.taskCounts.total}</b></div>
                  <div><span className="muted">Échéance</span><b className={p.isLate ? 'danger' : ''}>{p.endPlanned ? relativeDayLabel(p.endPlanned) : '—'}</b></div>
                  <div><span className="muted">Budget</span><b>{p.budget.planned > 0 ? `${Math.round(p.budget.percent)} %` : '—'}</b></div>
                  <div><span className="muted">Temps</span><b>{formatMinutes(p.timeActualMin)}</b></div>
                </div>

                <div className="project-card-foot" onClick={(e) => e.stopPropagation()}>
                  <label className="checkbox-row" title="Sélectionner pour comparer">
                    <input type="checkbox" checked={selected} onChange={() => toggleCompare(p.id)} /> Comparer
                  </label>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => openProject(p.id)}>Ouvrir le projet</button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 36 }} />
                  <th>Projet</th>
                  <th>Statut</th>
                  <th>Avancement</th>
                  <th>Santé</th>
                  <th>Tâches</th>
                  <th>Échéance</th>
                  <th>Budget</th>
                  <th>Priorité</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr key={p.id} className="clickable-row" onClick={() => openProject(p.id)}>
                    <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={compareIds.includes(p.id)} onChange={() => toggleCompare(p.id)} aria-label="Comparer" /></td>
                    <td>
                      <div className="row gap-8">
                        <ProjectGlyph icon={p.icon} bare />
                        <div style={{ minWidth: 0 }}>
                          <div className="cell-main truncate">{p.name}</div>
                          <div className="muted" style={{ fontSize: 11.5 }}>{p.category || 'Sans catégorie'}</div>
                        </div>
                      </div>
                    </td>
                    <td><StatusBadge status={p.status} /></td>
                    <td style={{ minWidth: 120 }}><ProgressBar value={p.progress} height={6} showLabel color={p.color} /></td>
                    <td><HealthBadge health={p.health} /></td>
                    <td className="nowrap">{p.taskCounts.done}/{p.taskCounts.total}{p.taskCounts.overdue > 0 && <span className="danger"> · {p.taskCounts.overdue} retard</span>}</td>
                    <td className={cx('nowrap', p.isLate && 'danger')}>{p.endPlanned ? relativeDayLabel(p.endPlanned) : '—'}</td>
                    <td className="nowrap">{p.budget.planned > 0 ? `${formatMoney(p.budget.expenses, settings.currency)} / ${formatMoney(p.budget.planned, settings.currency)}` : '—'}</td>
                    <td><PriorityBadge priority={p.priority} /></td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <ActionMenu
                        items={[
                          { label: selected(p, compareIds) ? 'Retirer de la comparaison' : 'Comparer', icon: GitCompareArrows, onClick: () => toggleCompare(p.id) },
                          { label: p.isPinned ? 'Désépingler' : 'Épingler', icon: Pin, onClick: () => toggleFlag(p, 'isPinned') },
                          { label: p.isFavorite ? 'Retirer des favoris' : 'Favori', icon: Star, onClick: () => toggleFlag(p, 'isFavorite') },
                          { label: 'Dupliquer', icon: Copy, onClick: () => duplicate(p) },
                          { label: 'Exporter (JSON)', icon: Download, onClick: () => exportProject(p) },
                          { label: 'Archiver', icon: Archive, onClick: () => archiveProject(p), divider: true },
                          { label: 'Corbeille', icon: Trash2, onClick: () => deleteProject(p), danger: true },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {compareOpen && compared.length >= 2 && (
        <Modal
          title="Comparaison de projets"
          subtitle={`${compared.length} projets comparés sur les indicateurs clés.`}
          icon={GitCompareArrows}
          size="xl"
          onClose={() => setCompareOpen(false)}
          footer={<button type="button" className="btn btn-secondary" onClick={() => setCompareOpen(false)}>Fermer</button>}
        >
          <div className="table-wrap">
            <table className="table compare-table">
              <thead>
                <tr>
                  <th>Indicateur</th>
                  {compared.map((p) => (
                    <th key={p.id}>
                      <div className="row gap-8"><ProjectGlyph icon={p.icon} bare /><span>{p.name}</span></div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr><td>Statut</td>{compared.map((p) => <td key={p.id}><StatusBadge status={p.status} /></td>)}</tr>
                <tr><td>Priorité</td>{compared.map((p) => <td key={p.id}><PriorityBadge priority={p.priority} /></td>)}</tr>
                <tr><td>Avancement</td>{compared.map((p) => <td key={p.id}><ProgressBar value={p.progress} height={6} showLabel color={p.color} /></td>)}</tr>
                <tr><td>Progression prévue</td>{compared.map((p) => <td key={p.id}>{Math.round(p.theoreticalProgress)} %</td>)}</tr>
                <tr><td>Santé</td>{compared.map((p) => <td key={p.id}><HealthBadge health={p.health} /></td>)}</tr>
                <tr><td>Tâches terminées</td>{compared.map((p) => <td key={p.id}>{p.taskCounts.done} / {p.taskCounts.total}</td>)}</tr>
                <tr><td>Tâches en retard / bloquées</td>{compared.map((p) => <td key={p.id}><span className={p.taskCounts.overdue > 0 ? 'danger' : ''}>{p.taskCounts.overdue}</span> / <span className={p.taskCounts.blocked > 0 ? 'danger' : ''}>{p.taskCounts.blocked}</span></td>)}</tr>
                <tr><td>Jalons atteints</td>{compared.map((p) => <td key={p.id}>{p.milestoneReached} / {p.milestoneCount}</td>)}</tr>
                <tr><td>Budget prévu</td>{compared.map((p) => <td key={p.id}>{formatMoney(p.budget.planned, settings.currency)}</td>)}</tr>
                <tr><td>Dépenses</td>{compared.map((p) => <td key={p.id} className={p.budget.overBudget ? 'danger' : p.budget.warning ? 'warning' : ''}>{formatMoney(p.budget.expenses, settings.currency)} ({Math.round(p.budget.percent)} %)</td>)}</tr>
                <tr><td>Temps passé</td>{compared.map((p) => <td key={p.id}>{formatMinutes(p.timeActualMin)}</td>)}</tr>
                <tr><td>Échéance</td>{compared.map((p) => <td key={p.id}>{p.endPlanned ? formatDate(p.endPlanned, settings.dateFormat) : '—'}</td>)}</tr>
                <tr><td>Dernière activité</td>{compared.map((p) => <td key={p.id}>{formatDate(p.lastActivityAt.slice(0, 10), settings.dateFormat)}</td>)}</tr>
              </tbody>
            </table>
          </div>
          <p className="widget-note">Astuce : ouvrez chaque projet pour ajuster les priorités ou réaffecter les ressources.</p>
        </Modal>
      )}

      {templateFor && (
        <Modal
          title="Enregistrer le projet comme modèle"
          subtitle={templateFor.name}
          icon={Save}
          size="sm"
          onClose={() => setTemplateFor(null)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setTemplateFor(null)}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={saveTemplate} disabled={!templateName.trim()}>Enregistrer le modèle</button>
            </>
          }
        >
          <Field label="Nom du modèle" hint="Les phases, tâches, sous-tâches, checklists et jalons seront repris avec des échéances relatives à la date de démarrage.">
            <input className="input" value={templateName} onChange={(e) => setTemplateName(e.target.value)} autoFocus onKeyDown={(e) => e.key === 'Enter' && saveTemplate()} />
          </Field>
        </Modal>
      )}
    </div>
  );
}

function selected(p: ProjectSummary, ids: number[]): boolean {
  return ids.includes(p.id);
}

void Check;
void X;
void priorityLabel;
void statusLabel;
void PROJECT_STATUSES;
