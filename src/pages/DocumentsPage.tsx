import React, { useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  File as FileIcon,
  FileImage,
  FileText,
  Folder,
  FolderOpen,
  Link2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import type { DocumentItem, Task } from '@shared/types';
import { formatDate } from '@shared/date';
import {
  ActionMenu,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  Spinner,
  cx,
} from '../components/ui';

function docIcon(type: string): LucideIcon {
  if (type === 'pdf') return FileText;
  if (type === 'image') return FileImage;
  if (type === 'link') return Link2;
  return FileIcon;
}
function docColor(type: string): string {
  if (type === 'pdf') return '#fb7185';
  if (type === 'image') return '#a78bfa';
  if (type === 'doc') return '#60a5fa';
  if (type === 'link') return '#2dd4bf';
  return '#94a3b8';
}
function fileSize(bytes: number): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

interface DocForm {
  id?: number;
  name: string;
  folder: string;
  projectId: string;
  taskId: string;
  notes: string;
  url?: string;
}

export function DocumentsPage() {
  const { dataVersion, refresh, params, projectsLite, toast, confirm, openProject, openTaskModal, navigate } = useApp();
  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [folder, setFolder] = useState<string>('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [editModal, setEditModal] = useState<DocForm | null>(null);
  const [linkModal, setLinkModal] = useState<DocForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const [view, setView] = useState<'grid' | 'list'>('grid');

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const [d, t] = await Promise.all([api['documents.list'](), api['tasks.list']()]);
      setDocs(d);
      setTasks(t);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(docs.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  useEffect(() => {
    if (params.projectId != null) setProjectFilter(String(params.projectId));
    const f = params.filter ?? '';
    if (f.startsWith('doc:')) {
      const id = Number(f.slice(4));
      setHighlightId(id);
      setFolder('all');
      window.setTimeout(() => document.getElementById(`doc-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200);
    }
  }, [params.filter, params.projectId, docs.length]);

  const folders = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of docs) {
      const f = (d.folder || 'Sans dossier').trim() || 'Sans dossier';
      map.set(f, (map.get(f) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [docs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return docs.filter((d) => {
      if (folder !== 'all') {
        const f = d.folder || 'Sans dossier';
        if (f !== folder) return false;
      }
      if (projectFilter === 'inbox' && d.projectId != null) return false;
      if (projectFilter !== 'all' && projectFilter !== 'inbox' && d.projectId !== Number(projectFilter)) return false;
      if (typeFilter !== 'all' && d.type !== typeFilter) return false;
      if (q && !`${d.name} ${d.folder} ${d.notes} ${d.projectName ?? ''} ${d.taskName ?? ''} ${d.externalUrl ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [docs, folder, projectFilter, typeFilter, search]);

  const defaultFolder = folder !== 'all' ? folder : '';
  const defaultProject = projectFilter !== 'all' && projectFilter !== 'inbox' ? projectFilter : '';

  const importFiles = async () => {
    setImporting(true);
    try {
      const imported = await api['documents.importFiles']({
        projectId: defaultProject ? Number(defaultProject) : null,
        folder: defaultFolder || undefined,
      });
      if (imported.length > 0) {
        await refresh();
        await load();
        toast(`${imported.length} document(s) importé(s).`, 'success');
      }
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setImporting(false);
    }
  };

  const openDoc = async (d: DocumentItem) => {
    try {
      await api['documents.open'](d.id);
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const revealDoc = async (d: DocumentItem) => {
    try {
      await api['documents.reveal'](d.id);
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const openEdit = (d: DocumentItem) => setEditModal({ id: d.id, name: d.name, folder: d.folder || '', projectId: d.projectId != null ? String(d.projectId) : '', taskId: d.taskId != null ? String(d.taskId) : '', notes: d.notes || '' });

  const saveEdit = async () => {
    if (!editModal?.id) return;
    if (!editModal.name.trim()) {
      toast('Le nom du document est obligatoire.', 'warning');
      return;
    }
    setSaving(true);
    try {
      await api['documents.update'](editModal.id, {
        name: editModal.name.trim(),
        folder: editModal.folder.trim(),
        projectId: editModal.projectId ? Number(editModal.projectId) : null,
        taskId: editModal.taskId ? Number(editModal.taskId) : null,
        notes: editModal.notes,
      });
      await refresh();
      await load();
      setEditModal(null);
      toast('Document mis à jour.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveLink = async () => {
    if (!linkModal) return;
    if (!linkModal.name.trim() || !(linkModal.url ?? '').trim()) return;
    setSaving(true);
    try {
      const url = linkModal.url ?? '';
      await api['documents.addLink']({
        name: linkModal.name.trim(),
        url: url.trim(),
        projectId: linkModal.projectId ? Number(linkModal.projectId) : null,
        taskId: linkModal.taskId ? Number(linkModal.taskId) : null,
        folder: linkModal.folder.trim(),
        notes: linkModal.notes,
      });
      await refresh();
      await load();
      setLinkModal(null);
      toast('Lien externe ajouté.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (d: DocumentItem) => {
    const ok = await confirm({
      title: 'Mettre le document à la corbeille ?',
      message: `« ${d.name} » ${d.type === 'link' ? 'sera retiré de la bibliothèque' : 'et sa copie gérée seront placés dans la corbeille'}. Vous pourrez le restaurer depuis les Archives.${d.type === 'link' ? '' : ' Le fichier d’origine hors dossier géré n’est pas modifié.'}`,
      confirmLabel: 'Mettre à la corbeille',
      danger: true,
    });
    if (!ok) return;
    setBusyId(d.id);
    try {
      await api['documents.delete'](d.id);
      await refresh();
      await load();
      toast('Document placé dans la corbeille.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const tasksForForm = (pid: string) => tasks.filter((t) => (pid ? t.projectId === Number(pid) : !t.projectId));

  if (loading && docs.length === 0) return <div className="page-container"><Spinner label="Chargement de la bibliothèque documentaire…" /></div>;

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Bibliothèque documentaire"
        title="Documents"
        subtitle="Importez PDF, images et documents, classez-les par dossiers, associez-les aux projets et tâches, et enregistrez vos liens externes. Les fichiers sont copiés dans votre dossier de données."
        icon={FolderOpen}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setLinkModal({ name: '', folder: defaultFolder, projectId: defaultProject, taskId: '', notes: '', url: '' } as any)}><Link2 size={15} /> Ajouter un lien</button>
            <button type="button" className="btn btn-primary" onClick={importFiles} disabled={importing}><Upload size={15} /> {importing ? 'Importation…' : 'Importer des fichiers'}</button>
          </>
        }
      />

      <div className="docs-layout">
        <aside className="card docs-sidebar">
          <div className="mini-section-title"><Folder size={13} /> Dossiers</div>
          <button type="button" className={cx('docs-folder', folder === 'all' && 'active')} onClick={() => setFolder('all')}>
            <FolderOpen size={15} /> <span className="grow">Tous les documents</span><span className="docs-folder-count">{docs.length}</span>
          </button>
          {folders.map(([f, count]) => (
            <button key={f} type="button" className={cx('docs-folder', folder === f && 'active')} onClick={() => setFolder(f)}>
              <Folder size={15} /> <span className="grow truncate">{f}</span><span className="docs-folder-count">{count}</span>
            </button>
          ))}
          <p className="widget-note">Pour créer un dossier, modifiez un document et saisissez un nom de dossier, ou importez des fichiers avec un dossier actif.</p>
          <div className="divider" />
          <div className="mini-section-title">Types</div>
          {[['all', 'Tous les types'], ['pdf', 'PDF'], ['image', 'Images'], ['doc', 'Documents'], ['link', 'Liens externes'], ['other', 'Autres']].map(([v, l]) => (
            <button key={v} type="button" className={cx('docs-folder', typeFilter === v && 'active')} onClick={() => setTypeFilter(v)}>
              <span className="grow">{l}</span>
              <span className="docs-folder-count">{v === 'all' ? docs.length : docs.filter((d) => d.type === v).length}</span>
            </button>
          ))}
        </aside>

        <div className="grow" style={{ minWidth: 0 }}>
          <div className="card mb-16">
            <div className="toolbar wrap">
              <div className="search-box" style={{ flex: '1 1 220px', maxWidth: 340 }}>
                <Search size={15} />
                <input className="input" placeholder="Rechercher un document, une note, un projet…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <select className="select" style={{ width: 200 }} value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
                <option value="all">Tous les projets</option>
                <option value="inbox">Sans projet</option>
                {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <div className="segmented" style={{ marginLeft: 'auto' }}>
                <button type="button" className={cx(view === 'grid' && 'active')} onClick={() => setView('grid')}>Cartes</button>
                <button type="button" className={cx(view === 'list' && 'active')} onClick={() => setView('list')}>Liste</button>
              </div>
            </div>
            {(folder !== 'all' || projectFilter !== 'all' || typeFilter !== 'all' || search) && (
              <div className="row wrap gap-8 mt-12">
                <span className="muted" style={{ fontSize: 12 }}>{filtered.length} document(s) affiché(s)</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setFolder('all'); setProjectFilter('all'); setTypeFilter('all'); setSearch(''); }}>Réinitialiser les filtres</button>
              </div>
            )}
          </div>

          {docs.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={FolderOpen}
                title="Votre bibliothèque est vide"
                text="Importez vos premiers documents (PDF, images, tableurs, présentations…) ou ajoutez un lien externe. Vous pourrez les associer à vos projets et tâches."
                action={<button type="button" className="btn btn-primary" onClick={importFiles} disabled={importing}><Upload size={15} /> Importer des fichiers</button>}
              />
            </div>
          ) : filtered.length === 0 ? (
            <div className="card"><EmptyState icon={Search} title="Aucun document ne correspond aux filtres" text="Changez de dossier, de type ou réinitialisez la recherche." action={<button type="button" className="btn btn-secondary" onClick={() => { setFolder('all'); setProjectFilter('all'); setTypeFilter('all'); setSearch(''); }}>Réinitialiser</button>} /></div>
          ) : view === 'grid' ? (
            <div className="docs-grid">
              {filtered.map((d) => {
                const Icon = docIcon(d.type);
                const color = docColor(d.type);
                return (
                  <div key={d.id} id={`doc-${d.id}`} className={cx('card doc-card', busyId === d.id && 'row-muted', highlightId === d.id && 'is-highlighted')}>
                    <div className="doc-card-top">
                      <button type="button" className="doc-icon-btn" style={{ background: `${color}1c`, color, borderColor: `${color}3a` }} onClick={() => openDoc(d)} title="Ouvrir le document">
                        <Icon size={22} />
                      </button>
                      <div className="grow" style={{ minWidth: 0 }}>
                        <button type="button" className="doc-name" onClick={() => openDoc(d)} title={d.name}>{d.name}</button>
                        <div className="muted" style={{ fontSize: 11.5 }}>{d.type === 'link' ? 'Lien externe' : `${d.type.toUpperCase()} · ${fileSize(d.sizeBytes)}`} · {formatDate(d.createdAt.slice(0, 10))}</div>
                      </div>
                      <ActionMenu
                        items={[
                          { label: 'Ouvrir', icon: ExternalLink, onClick: () => openDoc(d) },
                          ...(d.type !== 'link' ? [{ label: 'Afficher dans le dossier', icon: FolderOpen, onClick: () => revealDoc(d) }] : []),
                          { label: 'Modifier / déplacer', icon: Pencil, onClick: () => openEdit(d) },
                          { label: 'Supprimer (corbeille)', icon: Trash2, danger: true, onClick: () => remove(d), divider: true },
                        ]}
                      />
                    </div>
                    <div className="row wrap gap-6">
                      {d.folder && <span className="pill pill-soft" style={{ color: '#60a5fa', backgroundColor: 'rgba(96,165,250,.1)', borderColor: 'rgba(96,165,250,.25)' }}><Folder size={11} /> {d.folder}</span>}
                      {d.projectId != null && (
                        <button type="button" className="row-link" style={{ fontSize: 12 }} onClick={() => openProject(d.projectId!)}>
                          <span className="project-dot" style={{ backgroundColor: projectsLite.find((p) => p.id === d.projectId)?.color ?? '#64748b' }} /> {d.projectName ?? 'Projet'}
                        </button>
                      )}
                    </div>
                    {d.taskName && (
                      <button type="button" className="row-link" style={{ fontSize: 12 }} onClick={() => d.taskId && openTaskModal(d.taskId)}>Tâche : {d.taskName}</button>
                    )}
                    {d.notes && <p className="muted clamp-2" style={{ fontSize: 12.5 }}>{d.notes}</p>}
                    {d.type === 'link' && d.externalUrl && <div className="muted truncate" style={{ fontSize: 11.5 }}>{d.externalUrl}</div>}
                    <div className="doc-card-foot">
                      <button type="button" className="btn btn-secondary btn-sm grow" onClick={() => openDoc(d)}><ExternalLink size={13} /> Ouvrir</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(d)}><Pencil size={13} /> Modifier</button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="card table-card">
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Document</th><th>Dossier</th><th>Projet / tâche</th><th>Taille</th><th>Ajouté le</th><th /></tr></thead>
                  <tbody>
                    {filtered.map((d) => {
                      const Icon = docIcon(d.type);
                      const color = docColor(d.type);
                      return (
                        <tr key={d.id} id={`doc-${d.id}`} className={cx(highlightId === d.id && 'row-highlighted', busyId === d.id && 'row-muted')}>
                          <td>
                            <button type="button" className="row-link" style={{ gap: 10 }} onClick={() => openDoc(d)}>
                              <span className="doc-list-icon" style={{ background: `${color}1c`, color }}><Icon size={15} /></span>
                              <span className="cell-main">{d.name}</span>
                            </button>
                          </td>
                          <td>{d.folder ? <span className="row gap-4"><Folder size={13} className="muted" /> {d.folder}</span> : <span className="muted">—</span>}</td>
                          <td>
                            {d.projectId != null && <button type="button" className="row-link" onClick={() => openProject(d.projectId!)}>{d.projectName ?? 'Projet'}</button>}
                            {d.taskId != null && <button type="button" className="row-link" style={{ display: 'block', fontSize: 12 }} onClick={() => openTaskModal(d.taskId!)}>{d.taskName}</button>}
                            {d.projectId == null && d.taskId == null && <span className="muted">Non associé</span>}
                          </td>
                          <td className="nowrap">{d.type === 'link' ? '—' : fileSize(d.sizeBytes)}</td>
                          <td className="nowrap">{formatDate(d.createdAt.slice(0, 10))}</td>
                          <td>
                            <ActionMenu
                              items={[
                                { label: 'Ouvrir', icon: ExternalLink, onClick: () => openDoc(d) },
                                ...(d.type !== 'link' ? [{ label: 'Afficher dans le dossier', icon: FolderOpen, onClick: () => revealDoc(d) }] : []),
                                { label: 'Modifier / déplacer', icon: Pencil, onClick: () => openEdit(d) },
                                { label: 'Supprimer (corbeille)', icon: Trash2, danger: true, onClick: () => remove(d), divider: true },
                              ]}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {editModal && (
        <Modal
          title="Modifier le document"
          icon={Pencil}
          size="md"
          onClose={() => setEditModal(null)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setEditModal(null)}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={saveEdit} disabled={saving || !editModal.name.trim()}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
            </>
          }
        >
          <div className="form-grid">
            <Field label="Nom du document" required className="full">
              <input className="input" value={editModal.name} onChange={(e) => setEditModal({ ...editModal, name: e.target.value })} autoFocus />
            </Field>
            <Field label="Dossier" hint="Saisissez un dossier existant ou un nouveau nom pour créer un dossier.">
              <input className="input" list="doc-folders" value={editModal.folder} onChange={(e) => setEditModal({ ...editModal, folder: e.target.value })} placeholder="Ex. Contrats, Maquettes, Factures…" />
              <datalist id="doc-folders">
                {folders.map(([f]) => f !== 'Sans dossier' && <option key={f} value={f} />)}
              </datalist>
            </Field>
            <Field label="Projet associé">
              <select className="select" value={editModal.projectId} onChange={(e) => setEditModal({ ...editModal, projectId: e.target.value, taskId: '' })}>
                <option value="">Aucun projet</option>
                {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Tâche associée">
              <select className="select" value={editModal.taskId} onChange={(e) => setEditModal({ ...editModal, taskId: e.target.value })}>
                <option value="">Aucune tâche</option>
                {tasksForForm(editModal.projectId).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Notes" className="full">
              <textarea className="textarea" rows={2} value={editModal.notes} onChange={(e) => setEditModal({ ...editModal, notes: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}

      {linkModal && (
        <Modal
          title="Ajouter un lien externe"
          icon={Link2}
          size="md"
          onClose={() => setLinkModal(null)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setLinkModal(null)}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={saveLink} disabled={saving || !linkModal.name.trim() || !((linkModal as any).url ?? '').trim()}>{saving ? 'Enregistrement…' : 'Ajouter le lien'}</button>
            </>
          }
        >
          <div className="form-grid">
            <Field label="Nom du lien" required className="full">
              <input className="input" value={linkModal.name} onChange={(e) => setLinkModal({ ...linkModal, name: e.target.value })} placeholder="Ex. Tableau de suivi partagé, Documentation de l’API…" autoFocus />
            </Field>
            <Field label="Adresse (URL)" required className="full">
              <input className="input" value={(linkModal as any).url ?? ''} onChange={(e) => setLinkModal({ ...linkModal, url: e.target.value } as any)} placeholder="https://…" />
            </Field>
            <Field label="Dossier">
              <input className="input" list="doc-folders-link" value={linkModal.folder} onChange={(e) => setLinkModal({ ...linkModal, folder: e.target.value })} placeholder="Ex. Ressources" />
              <datalist id="doc-folders-link">
                {folders.map(([f]) => f !== 'Sans dossier' && <option key={f} value={f} />)}
              </datalist>
            </Field>
            <Field label="Projet associé">
              <select className="select" value={linkModal.projectId} onChange={(e) => setLinkModal({ ...linkModal, projectId: e.target.value, taskId: '' })}>
                <option value="">Aucun projet</option>
                {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Tâche associée">
              <select className="select" value={linkModal.taskId} onChange={(e) => setLinkModal({ ...linkModal, taskId: e.target.value })}>
                <option value="">Aucune tâche</option>
                {tasksForForm(linkModal.projectId).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Notes" className="full">
              <textarea className="textarea" rows={2} value={linkModal.notes} onChange={(e) => setLinkModal({ ...linkModal, notes: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

void Plus;
