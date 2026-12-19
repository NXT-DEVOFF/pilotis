import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Lightbulb,
  Pencil,
  Pin,
  Plus,
  Search,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import type { Note, Task } from '@shared/types';
import { NOTE_KINDS, noteKindLabel } from '@shared/constants';
import { formatDateTime, formatDate } from '@shared/date';
import {
  ActionMenu,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  PageHeader as _PH,
  Pill,
  Spinner,
  TagInput,
  Toggle,
  cx,
} from '../components/ui';

interface NoteForm {
  id?: number;
  title: string;
  content: string;
  kind: string;
  projectId: string;
  taskId: string;
  tags: string[];
  isPinned: boolean;
}

function noteToForm(n: Note): NoteForm {
  return {
    id: n.id,
    title: n.title,
    content: n.content ?? '',
    kind: n.kind,
    projectId: n.projectId != null ? String(n.projectId) : '',
    taskId: n.taskId != null ? String(n.taskId) : '',
    tags: Array.isArray(n.tags) ? n.tags : [],
    isPinned: Boolean(n.isPinned),
  };
}

export function NotesPage() {
  const { dataVersion, refresh, params, projectsLite, toast, confirm, openProject, openTaskModal, settings } = useApp();
  const [notes, setNotes] = useState<Note[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [modal, setModal] = useState<NoteForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [highlightId, setHighlightId] = useState<number | null>(null);

  const load = async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const [n, t] = await Promise.all([api['notes.list'](), api['tasks.list']()]);
      setNotes(n);
      setTasks(t);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(notes.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  useEffect(() => {
    if (params.projectId != null) setProjectFilter(String(params.projectId));
    const f = params.filter ?? '';
    if (f.startsWith('note:')) {
      const id = Number(f.slice(5));
      setHighlightId(id);
      window.setTimeout(() => document.getElementById(`note-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200);
    }
  }, [params.filter, params.projectId, notes.length]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes
      .filter((n) => {
        if (kindFilter !== 'all' && n.kind !== kindFilter) return false;
        if (projectFilter === 'inbox' && n.projectId != null) return false;
        if (projectFilter !== 'all' && projectFilter !== 'inbox' && n.projectId !== Number(projectFilter)) return false;
        if (q && !`${n.title} ${n.content} ${(n.tags ?? []).join(' ')} ${n.projectName ?? ''}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (b.isPinned !== a.isPinned) return b.isPinned - a.isPinned;
        return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
      });
  }, [notes, search, kindFilter, projectFilter]);

  const openNew = (kind = 'note') => {
    const pid = projectFilter !== 'all' && projectFilter !== 'inbox' ? projectFilter : '';
    setModal({ title: '', content: '', kind, projectId: pid, taskId: '', tags: [], isPinned: false });
  };

  const save = async () => {
    if (!modal) return;
    if (!modal.title.trim() && !modal.content.trim()) {
      toast('Ajoutez au moins un titre ou un contenu.', 'warning');
      return;
    }
    setSaving(true);
    try {
      await api['notes.save']({
        id: modal.id,
        title: modal.title.trim() || modal.content.trim().slice(0, 60),
        content: modal.content,
        kind: modal.kind,
        projectId: modal.projectId ? Number(modal.projectId) : null,
        taskId: modal.taskId ? Number(modal.taskId) : null,
        tags: modal.tags,
        isPinned: modal.isPinned ? 1 : 0,
      });
      await refresh();
      await load();
      setModal(null);
      toast(modal.id ? 'Note mise à jour.' : 'Note enregistrée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const togglePin = async (n: Note) => {
    try {
      await api['notes.save']({
        id: n.id,
        title: n.title,
        content: n.content,
        kind: n.kind,
        projectId: n.projectId,
        taskId: n.taskId,
        tags: n.tags,
        isPinned: n.isPinned ? 0 : 1,
      });
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const remove = async (n: Note) => {
    const ok = await confirm({ title: 'Mettre la note à la corbeille ?', message: `« ${n.title} » sera placée dans la corbeille. Vous pourrez la restaurer depuis les Archives.`, confirmLabel: 'Mettre à la corbeille', danger: true });
    if (!ok) return;
    setBusyId(n.id);
    try {
      await api['notes.delete'](n.id);
      await refresh();
      await load();
      toast('Note placée dans la corbeille.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const tasksForProject = (pid: string) => tasks.filter((t) => (pid ? t.projectId === Number(pid) : true));

  if (loading && notes.length === 0) return <div className="page-container"><Spinner label="Chargement des notes…" /></div>;

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Mémoire du projet"
        title="Notes et idées"
        subtitle="Notes rapides, journal de bord, comptes rendus, idées à développer et notes privées : capturez tout ce qui compte et rattachez-le à vos projets."
        icon={StickyNote}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => openNew('journal')}><BookOpen size={15} /> Journal de bord</button>
            <button type="button" className="btn btn-secondary" onClick={() => openNew('idea')}><Lightbulb size={15} /> Nouvelle idée</button>
            <button type="button" className="btn btn-primary" onClick={() => openNew('note')}><Plus size={15} /> Nouvelle note</button>
          </>
        }
      />

      <div className="card mb-16">
        <div className="toolbar wrap">
          <div className="search-box" style={{ flex: '1 1 240px', maxWidth: 360 }}>
            <Search size={15} />
            <input className="input" placeholder="Rechercher dans les titres, contenus et tags…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="row wrap gap-6">
            <button type="button" className={cx('chip-filter', kindFilter === 'all' && 'active')} onClick={() => setKindFilter('all')}>Toutes ({notes.length})</button>
            {NOTE_KINDS.map((k) => (
              <button key={k.value} type="button" className={cx('chip-filter', kindFilter === k.value && 'active')} onClick={() => setKindFilter(k.value)}>
                {k.label} ({notes.filter((n) => n.kind === k.value).length})
              </button>
            ))}
          </div>
          <select className="select" style={{ width: 200 }} value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
            <option value="all">Tous les projets</option>
            <option value="inbox">Sans projet</option>
            {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </div>

      {notes.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={StickyNote}
            title="Aucune note pour l’instant"
            text="Consignez une idée, un compte rendu de réunion, votre journal de bord quotidien ou une note privée. Vous pourrez les retrouver par la recherche globale."
            action={<button type="button" className="btn btn-primary" onClick={() => openNew('note')}><Plus size={15} /> Écrire une première note</button>}
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="card"><EmptyState icon={Search} title="Aucune note ne correspond" text="Modifiez le type, le projet ou la recherche." action={<button type="button" className="btn btn-secondary" onClick={() => { setSearch(''); setKindFilter('all'); setProjectFilter('all'); }}>Réinitialiser les filtres</button>} /></div>
      ) : (
        <div className="notes-grid">
          {filtered.map((n) => {
            const kind = noteKindLabel(n.kind);
            return (
              <div key={n.id} id={`note-${n.id}`} className={cx('card note-card', n.isPinned && 'is-pinned', busyId === n.id && 'row-muted', highlightId === n.id && 'is-highlighted')} style={{ ['--note-color' as any]: kind.color }} onDoubleClick={() => setModal(noteToForm(n))}>
                <div className="note-head">
                  <Pill label={kind.label} color={kind.color} />
                  {n.isPinned ? <Pin size={13} className="accent" /> : null}
                  <div style={{ marginLeft: 'auto' }}>
                    <ActionMenu
                      items={[
                        { label: 'Modifier', icon: Pencil, onClick: () => setModal(noteToForm(n)) },
                        { label: n.isPinned ? 'Désépingler' : 'Épingler', icon: Pin, onClick: () => togglePin(n) },
                        { label: 'Supprimer (corbeille)', icon: Trash2, danger: true, onClick: () => remove(n), divider: true },
                      ]}
                    />
                  </div>
                </div>
                <button type="button" className="note-title" onClick={() => setModal(noteToForm(n))}>{n.title}</button>
                {n.content && <p className="note-content clamp-3">{n.content}</p>}
                {(n.tags ?? []).length > 0 && (
                  <div className="row wrap gap-4">
                    {n.tags.map((t) => <span key={t} className="task-inline-tag">#{t}</span>)}
                  </div>
                )}
                <div className="note-foot">
                  <div className="row wrap gap-8" style={{ fontSize: 11.5 }}>
                    {n.projectId != null ? (
                      <button type="button" className="row-link" onClick={() => openProject(n.projectId!)}>
                        <span className="project-dot" style={{ backgroundColor: n.projectColor ?? '#64748b' }} /> {n.projectName ?? 'Projet'}
                      </button>
                    ) : <span className="muted">Sans projet</span>}
                    {n.taskId != null && <button type="button" className="row-link" onClick={() => n.taskId && openTaskModal(n.taskId)}>Tâche liée</button>}
                  </div>
                  <span className="muted" style={{ fontSize: 11 }} title={formatDateTime(n.updatedAt, settings.dateFormat)}>Modifiée le {formatDate(n.updatedAt.slice(0, 10), settings.dateFormat)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modal && (
        <Modal
          title={modal.id ? 'Modifier la note' : modal.kind === 'journal' ? 'Nouvelle entrée de journal' : modal.kind === 'idea' ? 'Nouvelle idée' : 'Nouvelle note'}
          icon={modal.kind === 'journal' ? BookOpen : modal.kind === 'idea' ? Lightbulb : StickyNote}
          size="lg"
          onClose={() => setModal(null)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Enregistrement…' : modal.id ? 'Enregistrer' : 'Créer la note'}</button>
            </>
          }
        >
          <div className="stack gap-14">
            <div className="form-grid">
              <Field label="Type de note">
                <select className="select" value={modal.kind} onChange={(e) => setModal({ ...modal, kind: e.target.value })}>
                  {NOTE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                </select>
              </Field>
              <Field label="Projet associé">
                <select className="select" value={modal.projectId} onChange={(e) => setModal({ ...modal, projectId: e.target.value, taskId: '' })}>
                  <option value="">Sans projet</option>
                  {projectsLite.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="Titre" className="full">
                <input className="input" value={modal.title} onChange={(e) => setModal({ ...modal, title: e.target.value })} placeholder="Ex. Compte rendu réunion client du 12 mars, Idée d’automatisation…" autoFocus />
              </Field>
              <Field label="Contenu" className="full" hint="Le contenu est inclus dans la recherche globale et la recherche dans les notes.">
                <textarea className="textarea" rows={10} value={modal.content} onChange={(e) => setModal({ ...modal, content: e.target.value })} placeholder="Écrivez librement…" />
              </Field>
              <Field label="Tâche associée (optionnelle)">
                <select className="select" value={modal.taskId} onChange={(e) => setModal({ ...modal, taskId: e.target.value })}>
                  <option value="">Aucune tâche</option>
                  {tasksForProject(modal.projectId).slice(0, 200).map((t) => <option key={t.id} value={t.id}>{t.name}{!modal.projectId && t.projectName ? ` — ${t.projectName}` : ''}</option>)}
                </select>
              </Field>
              <Field label="Tags">
                <TagInput value={modal.tags} onChange={(tags) => setModal({ ...modal, tags })} />
              </Field>
              <div className="full">
                <Toggle checked={modal.isPinned} onChange={(v) => setModal({ ...modal, isPinned: v })} label="Épingler cette note en haut de la liste" />
              </div>
            </div>
            {modal.kind === 'private' && <p className="widget-note">Note privée : identifiée comme personnelle dans Pilotis. Elle est synchronisée avec votre compte comme le reste de vos données.</p>}
          </div>
        </Modal>
      )}
    </div>
  );
}

void _PH;
