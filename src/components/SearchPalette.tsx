import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Bookmark,
  CalendarClock,
  CircleDollarSign,
  FileText,
  Flag,
  FolderKanban,
  Search,
  SquareCheckBig,
  StickyNote,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useApp } from '../context';
import { api, errText } from '../api';
import type { SavedSearch, SearchResults } from '@shared/types';
import { Modal, Spinner, cx } from './ui';

type ResultCategory = 'projects' | 'tasks' | 'documents' | 'notes' | 'objectives' | 'milestones' | 'transactions' | 'events';

const CATEGORY_META: { id: ResultCategory | 'all'; label: string; icon: LucideIcon }[] = [
  { id: 'all', label: 'Tout', icon: Search },
  { id: 'projects', label: 'Projets', icon: FolderKanban },
  { id: 'tasks', label: 'Tâches', icon: SquareCheckBig },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'notes', label: 'Notes', icon: StickyNote },
  { id: 'objectives', label: 'Objectifs', icon: Target },
  { id: 'milestones', label: 'Jalons', icon: Flag },
  { id: 'transactions', label: 'Transactions', icon: CircleDollarSign },
  { id: 'events', label: 'Événements', icon: CalendarClock },
];

interface FlatResult {
  key: string;
  category: ResultCategory;
  id: number | string;
  projectId?: number | null;
  title: string;
  subtitle: string;
  meta: string;
}

const EMPTY_RESULTS: SearchResults = { projects: [], tasks: [], documents: [], notes: [], objectives: [], milestones: [], transactions: [], events: [] };

export function SearchPalette() {
  const app = useApp();
  const { closeSearch, navigate, openProject, openTaskModal, toast, params } = app;
  const [query, setQuery] = useState(params.filter && params.filter.startsWith('q:') ? params.filter.slice(2) : '');
  const [results, setResults] = useState<SearchResults>(EMPTY_RESULTS);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState<ResultCategory | 'all'>('all');
  const [saved, setSaved] = useState<SavedSearch[]>([]);
  const [showSave, setShowSave] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    api['search.saved']().then(setSaved).catch(() => {});
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults(EMPTY_RESULTS);
      setLoading(false);
      return;
    }
    setLoading(true);
    const handle = window.setTimeout(() => {
      api['search.query'](q)
        .then((res) => {
          setResults(res);
          setActiveIndex(0);
        })
        .catch((e) => toast(errText(e), 'error'))
        .finally(() => setLoading(false));
    }, 160);
    return () => window.clearTimeout(handle);
  }, [query, toast]);

  const flat = useMemo<FlatResult[]>(() => {
    const out: FlatResult[] = [];
    if (category === 'all' || category === 'projects') for (const r of results.projects) out.push({ key: `project-${r.id}`, category: 'projects', id: r.id, projectId: r.id, title: r.title, subtitle: r.subtitle, meta: r.meta });
    if (category === 'all' || category === 'tasks') for (const r of results.tasks) out.push({ key: `task-${r.id}`, category: 'tasks', id: r.id, projectId: r.projectId, title: r.title, subtitle: r.subtitle, meta: r.meta });
    if (category === 'all' || category === 'documents') for (const r of results.documents) out.push({ key: `doc-${r.id}`, category: 'documents', id: r.id, projectId: r.projectId, title: r.title, subtitle: r.subtitle, meta: r.meta });
    if (category === 'all' || category === 'notes') for (const r of results.notes) out.push({ key: `note-${r.id}`, category: 'notes', id: r.id, projectId: r.projectId, title: r.title, subtitle: r.subtitle, meta: r.meta });
    if (category === 'all' || category === 'objectives') for (const r of results.objectives) out.push({ key: `objective-${r.id}`, category: 'objectives', id: r.id, title: r.title, subtitle: r.subtitle, meta: r.meta });
    if (category === 'all' || category === 'milestones') for (const r of results.milestones) out.push({ key: `milestone-${r.id}`, category: 'milestones', id: r.id, projectId: r.projectId, title: r.title, subtitle: r.subtitle, meta: r.meta });
    if (category === 'all' || category === 'transactions') for (const r of results.transactions) out.push({ key: `transaction-${r.id}`, category: 'transactions', id: r.id, projectId: r.projectId, title: r.title, subtitle: r.subtitle, meta: r.meta });
    if (category === 'all' || category === 'events') for (const r of results.events) out.push({ key: `event-${r.id}`, category: 'events', id: r.id, title: r.title, subtitle: r.subtitle, meta: r.meta });
    return out;
  }, [results, category]);

  const totalCount = Object.values(results).reduce((s, list) => s + list.length, 0);

  const openResult = async (item: FlatResult) => {
    try {
      if (item.category === 'projects') {
        closeSearch();
        openProject(Number(item.id));
      } else if (item.category === 'tasks') {
        closeSearch();
        openTaskModal(Number(item.id));
      } else if (item.category === 'documents') {
        closeSearch();
        navigate('documents', { filter: `doc:${item.id}` });
      } else if (item.category === 'notes') {
        closeSearch();
        navigate('notes', { filter: `note:${item.id}` });
      } else if (item.category === 'objectives' || item.category === 'milestones') {
        closeSearch();
        navigate('goals', { filter: `goal:${item.id}` });
      } else if (item.category === 'transactions') {
        closeSearch();
        navigate('budget', { filter: `tx:${item.id}` });
      } else if (item.category === 'events') {
        const raw = String(item.id);
        closeSearch();
        if (raw.startsWith('task-')) openTaskModal(Number(raw.slice(5)));
        else if (raw.startsWith('milestone-')) navigate('goals', { filter: `goal:${raw.slice(10)}` });
        else if (raw.startsWith('project-')) openProject(Number(raw.slice(8)));
      }
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const saveSearch = async () => {
    if (!query.trim()) return;
    try {
      await api['search.save']({ name: saveName.trim() || query.trim(), query: query.trim() });
      setSaved(await api['search.saved']());
      setShowSave(false);
      setSaveName('');
      toast('Recherche enregistrée.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const deleteSaved = async (id: number) => {
    try {
      await api['search.deleteSaved'](id);
      setSaved(await api['search.saved']());
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(flat.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && flat[activeIndex]) {
      e.preventDefault();
      void openResult(flat[activeIndex]);
    }
  };

  const groupLabel = (cat: ResultCategory) => CATEGORY_META.find((c) => c.id === cat)?.label ?? '';
  const groupIcon = (cat: ResultCategory) => CATEGORY_META.find((c) => c.id === cat)?.icon ?? Search;

  return (
    <Modal
      title="Recherche globale"
      subtitle="Projets, tâches, documents, notes, objectifs, jalons, transactions et événements."
      icon={Search}
      size="lg"
      onClose={closeSearch}
      bodyClassName="search-modal-body"
    >
      <div className="search-input-wrap">
        <Search size={18} />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Que cherchez-vous ? (ex. maquettes, budget, jalon…)"
          aria-label="Recherche"
        />
        {query && (
          <button type="button" className="icon-btn subtle" onClick={() => setQuery('')} aria-label="Effacer">
            <X size={15} />
          </button>
        )}
        <kbd>Échap</kbd>
      </div>

      <div className="search-toolbar">
        <div className="row wrap gap-6">
          {CATEGORY_META.map((c) => {
            const Icon = c.icon;
            const count = c.id === 'all' ? totalCount : results[c.id].length;
            return (
              <button key={c.id} type="button" className={cx('chip-filter', category === c.id && 'active')} onClick={() => { setCategory(c.id); setActiveIndex(0); }}>
                <Icon size={13} /> {c.label}
                {query.trim() && <span className="muted">({count})</span>}
              </button>
            );
          })}
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowSave((v) => !v)} disabled={!query.trim()}>
          <Bookmark size={14} /> Enregistrer
        </button>
      </div>

      {showSave && (
        <div className="search-save-row">
          <input className="input input-sm" value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="Nom de la recherche (ex. Budget mobile)" onKeyDown={(e) => e.key === 'Enter' && saveSearch()} autoFocus />
          <button type="button" className="btn btn-primary btn-sm" onClick={saveSearch}>Enregistrer</button>
        </div>
      )}

      {saved.length > 0 && (
        <div className="saved-searches">
          <span className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>Recherches enregistrées :</span>
          {saved.map((s) => (
            <span key={s.id} className="saved-chip">
              <button type="button" onClick={() => { setQuery(s.query); setCategory('all'); }}>
                <Bookmark size={12} /> {s.name}
              </button>
              <button type="button" onClick={() => deleteSaved(s.id)} aria-label="Supprimer la recherche enregistrée">
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="search-results">
        {!query.trim() && (
          <div className="search-hint">
            <div className="empty-icon"><Search size={22} /></div>
            <h3>Trouvez tout, instantanément</h3>
            <p>Saisissez un mot-clé. La recherche parcourt l’ensemble de vos données : projets, tâches, sous-tâches, documents, notes, objectifs, jalons, transactions et échéances.</p>
            <div className="search-hint-keys">
              <span><kbd>↑</kbd><kbd>↓</kbd> naviguer</span>
              <span><kbd>Entrée</kbd> ouvrir</span>
              <span><kbd>Échap</kbd> fermer</span>
            </div>
          </div>
        )}
        {loading && <Spinner label="Recherche en cours…" />}
        {!loading && query.trim() && flat.length === 0 && (
          <div className="search-hint">
            <div className="empty-icon"><Search size={22} /></div>
            <h3>Aucun résultat pour « {query.trim()} »</h3>
            <p>Essayez un autre mot-clé ou vérifiez l’orthographe. Vous pouvez aussi chercher par catégorie, tag, nom de projet ou de tâche.</p>
          </div>
        )}
        {!loading && flat.length > 0 && (
          <div className="search-result-list">
            {flat.map((item, idx) => {
              const Icon = groupIcon(item.category);
              const showHeader = idx === 0 || flat[idx - 1].category !== item.category;
              return (
                <React.Fragment key={item.key}>
                  {showHeader && category === 'all' && <div className="search-group-label">{groupLabel(item.category)}</div>}
                  <button
                    type="button"
                    className={cx('search-result-item', idx === activeIndex && 'active')}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => openResult(item)}
                  >
                    <span className="search-result-icon"><Icon size={16} /></span>
                    <span className="grow">
                      <span className="search-result-title">{item.title}</span>
                      <span className="search-result-sub">{item.subtitle}</span>
                    </span>
                    <span className="search-result-meta">{item.meta}</span>
                  </button>
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>
      {query.trim() && !loading && <div className="search-footer-count">{totalCount} résultat(s) — navigation clavier avec ↑ ↓ et Entrée</div>}
    </Modal>
  );
}

void Bell;
void Trash2;
