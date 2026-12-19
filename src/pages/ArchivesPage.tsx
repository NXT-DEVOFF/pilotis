import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  FileText,
  FolderKanban,
  RotateCcw,
  Search,
  ShieldAlert,
  SquareCheckBig,
  StickyNote,
  Trash2,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useApp } from '../context';
import { ProjectGlyph } from '../components/ProjectGlyph';
import { api, errText } from '../api';
import type { ProjectSummary, Task, TrashItem } from '@shared/types';
import { formatDate, formatDateTime } from '@shared/date';
import {
  EmptyState,
  PageHeader,
  Pill,
  Spinner,
  Tabs,
  cx,
} from '../components/ui';

const TRASH_TYPES: { value: string; label: string; icon: LucideIcon; color: string }[] = [
  { value: 'project', label: 'Projet', icon: FolderKanban, color: '#2dd4bf' },
  { value: 'task', label: 'Tâche', icon: SquareCheckBig, color: '#60a5fa' },
  { value: 'document', label: 'Document', icon: FileText, color: '#a78bfa' },
  { value: 'note', label: 'Note', icon: StickyNote, color: '#fbbf24' },
  { value: 'transaction', label: 'Transaction', icon: Wallet, color: '#fb923c' },
  { value: 'risk', label: 'Risque', icon: ShieldAlert, color: '#fb7185' },
];
function trashMeta(type: string) {
  return TRASH_TYPES.find((t) => t.value === type) ?? { value: type, label: type, icon: Trash2, color: '#94a3b8' };
}

export function ArchivesPage() {
  const { dataVersion, refresh, params, toast, confirm, openProject, openTaskModal, settings } = useApp();
  const [tab, setTab] = useState<'archives' | 'trash'>(params.filter === 'trash' ? 'trash' : 'archives');
  const [loading, setLoading] = useState(true);
  const [archProjects, setArchProjects] = useState<ProjectSummary[]>([]);
  const [archTasks, setArchTasks] = useState<Task[]>([]);
  const [trash, setTrash] = useState<TrashItem[]>([]);
  const [typeFilter, setTypeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const [a, t] = await Promise.all([api['archives.list'](), api['trash.list']()]);
      setArchProjects(a.projects);
      setArchTasks(a.tasks);
      setTrash(t);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(archProjects.length === 0 && archTasks.length === 0 && trash.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  const filteredTrash = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trash.filter((t) => {
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (q && !`${t.title} ${t.subtitle}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [trash, typeFilter, search]);

  const restoreProject = async (p: ProjectSummary) => {
    setBusyKey(`p-${p.id}`);
    try {
      await api['projects.archive'](p.id, false);
      await refresh();
      await load();
      toast(`Projet « ${p.name} » restauré dans les projets actifs.`, 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const restoreTask = async (t: Task) => {
    setBusyKey(`t-${t.id}`);
    try {
      await api['tasks.archive'](t.id, false);
      await refresh();
      await load();
      toast(`Tâche « ${t.name} » restaurée.`, 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const restoreTrash = async (item: TrashItem) => {
    setBusyKey(`tr-${item.type}-${item.id}`);
    try {
      await api['trash.restore']({ type: item.type, id: item.id, batch: item.batch });
      await refresh();
      await load();
      toast(item.batch ? 'Élément(s) du lot restauré(s).' : `« ${item.title} » restauré.`, 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const purgeItem = async (item: TrashItem) => {
    const ok = await confirm({
      title: 'Supprimer définitivement ?',
      message: `« ${item.title} »${item.extraCount ? ` et ${item.extraCount} élément(s) associé(s)` : ''} ${item.batch ? '(lot complet)' : ''} ${item.type === 'document' ? 'ainsi que les fichiers gérés associés ' : ''}seront supprimés DÉFINITIVEMENT. Cette action est irréversible et ne peut pas être annulée.`,
      confirmLabel: 'Supprimer définitivement',
      danger: true,
    });
    if (!ok) return;
    setBusyKey(`tr-${item.type}-${item.id}`);
    try {
      await api['trash.purge']({ type: item.type, id: item.id, batch: item.batch });
      await refresh();
      await load();
      toast('Élément supprimé définitivement.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const emptyTrash = async () => {
    const ok = await confirm({
      title: 'Vider toute la corbeille ?',
      message: `${trash.length} élément(s) de la corbeille seront supprimés DÉFINITIVEMENT, y compris les lots complets et les fichiers copiés dans le dossier de données géré. Cette action est irréversible.`,
      confirmLabel: 'Vider la corbeille définitivement',
      danger: true,
    });
    if (!ok) return;
    try {
      await api['trash.empty']();
      await refresh();
      await load();
      toast('Corbeille vidée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  if (loading && archProjects.length === 0 && archTasks.length === 0 && trash.length === 0) {
    return <div className="page-container"><Spinner label="Chargement des archives…" /></div>;
  }

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Récupération & archivage"
        title="Archives"
        subtitle="Retrouvez les projets et tâches archivés, et gérez la corbeille. Rien n’est supprimé définitivement sans votre confirmation explicite."
        icon={Archive}
      />

      <Tabs
        className="mb-16"
        active={tab}
        onChange={(id) => setTab(id as 'archives' | 'trash')}
        tabs={[
          { id: 'archives', label: 'Éléments archivés', icon: Archive, count: archProjects.length + archTasks.length },
          { id: 'trash', label: 'Corbeille', icon: Trash2, count: trash.length },
        ]}
      />

      {tab === 'archives' && (
        <div className="stack gap-16">
          <div className="info-box">
            <ArchiveRestore size={16} />
            <div>Les projets et tâches archivés sont exclus des vues actives et des calculs du Cockpit. Ils restent consultables et peuvent être restaurés à tout moment sans perte de données.</div>
          </div>
          <div className="card">
            <div className="row-between mb-12">
              <div className="card-title"><FolderKanban size={16} /> Projets archivés</div>
              <span className="muted" style={{ fontSize: 12 }}>{archProjects.length} projet(s)</span>
            </div>
            {archProjects.length === 0 ? (
              <EmptyState compact icon={FolderKanban} title="Aucun projet archivé" text="Archivez un projet depuis « Mes projets » pour le retrouver ici." />
            ) : (
              <div className="stack gap-8">
                {archProjects.map((p) => (
                  <div key={p.id} className="archive-row">
                    <ProjectGlyph icon={p.icon} size={20} bare />
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="row wrap gap-8">
                        <b className="truncate">{p.name}</b>
                        <Pill label="Archivé" color="#94a3b8" />
                        <span className="muted" style={{ fontSize: 12 }}>{Math.round(p.progress)} % · {p.taskCounts.done}/{p.taskCounts.total} tâche(s)</span>
                      </div>
                      <div className="muted" style={{ fontSize: 11.5 }}>Dernière activité : {formatDate(p.lastActivityAt.slice(0, 10), settings.dateFormat)} · archivé le {formatDate((p.updatedAt ?? '').slice(0, 10), settings.dateFormat)}</div>
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => openProject(p.id)}>Consulter</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => restoreProject(p)} disabled={busyKey === `p-${p.id}`}><RotateCcw size={14} /> Restaurer</button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <div className="row-between mb-12">
              <div className="card-title"><SquareCheckBig size={16} /> Tâches archivées</div>
              <span className="muted" style={{ fontSize: 12 }}>{archTasks.length} tâche(s)</span>
            </div>
            {archTasks.length === 0 ? (
              <EmptyState compact icon={SquareCheckBig} title="Aucune tâche archivée" text="Les tâches archivées depuis la liste des tâches ou leur fiche apparaissent ici." />
            ) : (
              <div className="stack gap-8">
                {archTasks.map((t) => (
                  <div key={t.id} className="archive-row">
                    <SquareCheckBig size={17} className="muted" />
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="row wrap gap-8">
                        <b className="truncate">{t.name}</b>
                        <span className="row gap-6 muted" style={{ fontSize: 12 }}><span className="project-dot" style={{ backgroundColor: t.projectColor ?? '#64748b' }} /> {t.projectName ?? 'Sans projet'}</span>
                      </div>
                      <div className="muted" style={{ fontSize: 11.5 }}>Échéance : {t.dueDate ? formatDate(t.dueDate, settings.dateFormat) : 'aucune'} · archivée le {formatDate(t.updatedAt.slice(0, 10), settings.dateFormat)}</div>
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => openTaskModal(t.id)}>Consulter</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => restoreTask(t)} disabled={busyKey === `t-${t.id}`}><RotateCcw size={14} /> Restaurer</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'trash' && (
        <>
          <div className={cx('info-box mb-16', trash.length > 0 && 'warning-box')}>
            <TriangleAlert size={16} />
            <div className="grow">
              La corbeille conserve les projets, tâches, documents, notes, transactions et risques supprimés. Vous pouvez les restaurer à leur emplacement d’origine. La suppression définitive n’a lieu que si vous la confirmez.
            </div>
            {trash.length > 0 && <button type="button" className="btn btn-danger btn-sm" onClick={emptyTrash}><Trash2 size={14} /> Vider la corbeille</button>}
          </div>
          <div className="card mb-16">
            <div className="toolbar wrap">
              <div className="search-box" style={{ flex: '1 1 220px', maxWidth: 320 }}>
                <Search size={15} />
                <input className="input" placeholder="Rechercher dans la corbeille…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <select className="select" style={{ width: 180 }} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                <option value="all">Tous les types ({trash.length})</option>
                {TRASH_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label} ({trash.filter((x) => x.type === t.value).length})</option>)}
              </select>
              <span className="muted" style={{ fontSize: 12, marginLeft: 'auto' }}>{filteredTrash.length} élément(s) affiché(s)</span>
            </div>
          </div>
          {trash.length === 0 ? (
            <div className="card"><EmptyState icon={Trash2} title="La corbeille est vide" text="Les éléments supprimés (projets, tâches, documents, notes, transactions, risques) arriveront ici et pourront être restaurés." /></div>
          ) : filteredTrash.length === 0 ? (
            <div className="card"><EmptyState icon={Search} title="Aucun élément ne correspond" text="Changez de type ou de recherche." action={<button type="button" className="btn btn-secondary" onClick={() => { setTypeFilter('all'); setSearch(''); }}>Réinitialiser</button>} /></div>
          ) : (
            <div className="card table-card">
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Type</th><th>Élément supprimé</th><th>Détails</th><th>Supprimé le</th><th /></tr></thead>
                  <tbody>
                    {filteredTrash.map((item) => {
                      const meta = trashMeta(item.type);
                      const Icon = meta.icon;
                      const key = `tr-${item.type}-${item.id}`;
                      return (
                        <tr key={`${item.type}-${item.id}-${item.batch ?? ''}`} className={cx(busyKey === key && 'row-muted')}>
                          <td><Pill label={meta.label} color={meta.color} icon={Icon} /></td>
                          <td>
                            <div className="cell-main">{item.title}</div>
                            {item.batch && <span className="subtask-tag">Lot {item.batch.slice(0, 8)}{item.extraCount ? ` · ${item.extraCount + 1} éléments` : ''}</span>}
                          </td>
                          <td className="muted">{item.subtitle || '—'}</td>
                          <td className="nowrap">{formatDateTime(item.deletedAt, settings.dateFormat)}</td>
                          <td>
                            <div className="row gap-6" style={{ justifyContent: 'flex-end' }}>
                              <button type="button" className="btn btn-secondary btn-sm" onClick={() => restoreTrash(item)} disabled={busyKey === key}><RotateCcw size={14} /> Restaurer</button>
                              <button type="button" className="btn btn-ghost btn-sm danger" onClick={() => purgeItem(item)} disabled={busyKey === key} title="Supprimer définitivement"><Trash2 size={14} /> Supprimer</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
