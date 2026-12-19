import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  CalendarClock,
  CalendarRange,
  ChartColumnBig,
  Check,
  CheckCheck,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  ClipboardCheck,
  Clock,
  EyeOff,
  Flame,
  FolderKanban,
  GripVertical,
  HeartPulse,
  LayoutDashboard,
  ListTodo,
  Pause,
  Percent,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  SquareCheckBig,
  Target,
  TrendingUp,
  TriangleAlert,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { motion } from 'framer-motion';
import { useApp } from '../context';
const MonochromeScene = React.lazy(() => import('../components/ThreeScene').then((m) => ({ default: m.MonochromeScene })));
import { ProjectGlyph } from '../components/ProjectGlyph';
import { api, errText } from '../api';
import {
  DEFAULT_COCKPIT_LAYOUT,
  DEFAULT_HEALTH_RULES,
  DEFAULT_LAYOUT_ID,
  PRIORITIES,
  WIDGET_CATALOG,
  priorityLabel,
  taskStatusLabel,
} from '@shared/constants';
import {
  addDays,
  clamp,
  formatDate,
  formatMinutes,
  formatMoney,
  relativeDayLabel,
  todayStr,
} from '@shared/date';
import type {
  CockpitData,
  CockpitLayout,
  CockpitWidget,
  NextAction,
  Objective,
  Priority,
  ProductivityResult,
  ProductivityWeights,
  ProjectSummary,
  Task,
  WidgetSize,
  WidgetType,
} from '@shared/types';
import {
  EmptyState,
  Field,
  HealthBadge,
  KpiCard,
  Modal,
  Pill,
  PriorityBadge,
  ProgressBar,
  ProgressRing,
  Spinner,
  Tabs,
  cx,
} from '../components/ui';
import { AreaProgressChart, ChartLegend } from '../components/charts';

const SPAN_BY_SIZE: Record<WidgetSize, number> = { small: 3, third: 4, medium: 6, large: 8, full: 12 };
const SIZE_BY_SPAN: Record<number, WidgetSize> = { 3: 'small', 4: 'third', 6: 'medium', 8: 'large', 12: 'full' };
const SIZE_OPTIONS: { size: WidgetSize; label: string }[] = [
  { size: 'small', label: 'Petit' },
  { size: 'third', label: 'Tiers' },
  { size: 'medium', label: 'Moitié' },
  { size: 'large', label: 'Grand' },
  { size: 'full', label: 'Plein' },
];
const WIDGET_COLORS = ['', '#0b0b0c', '#3f3f46', '#52525b', '#71717a', '#a1a1aa', '#d4d4d8'];
// Widgets principaux affichés en interface simplifiée ; les autres reviennent avec « Options avancées » ou pendant « Personnaliser ».
const SIMPLE_WIDGET_TYPES: WidgetType[] = ['stats', 'globalProgress', 'priorityActions', 'daily', 'weekly'];
const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const WIDGET_ICONS: Record<WidgetType, LucideIcon> = {
  stats: ChartColumnBig,
  globalProgress: TrendingUp,
  priorityActions: Flame,
  daily: Target,
  weekly: CalendarRange,
  ranking: Trophy,
  health: HeartPulse,
  inactive: Clock,
  dailyReview: ClipboardCheck,
  weeklyReview: CalendarClock,
  productivity: Zap,
};

function catalogEntry(type: WidgetType) {
  return WIDGET_CATALOG.find((w) => w.type === type) ?? { type, title: type, description: '', defaultSize: 'medium' as WidgetSize };
}

function cloneDefaultLayout(): CockpitLayout {
  return {
    id: DEFAULT_LAYOUT_ID,
    name: DEFAULT_COCKPIT_LAYOUT.name,
    widgets: DEFAULT_COCKPIT_LAYOUT.widgets.map((w) => ({ ...w, options: w.options ? { ...w.options } : undefined })),
  };
}

// ===========================================================================
// Page
// ===========================================================================
export function CockpitPage() {
  const app = useApp();
  const { dataVersion, refresh, settings, applySettings, openProject, openTaskModal, navigate, toast, confirm, advancedMode, setAdvancedMode } = app;
  const [data, setData] = useState<CockpitData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [customizing, setCustomizing] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [picker, setPicker] = useState<null | 'isToday' | 'isWeek'>(null);
  const [prodModal, setProdModal] = useState(false);
  const [layoutModal, setLayoutModal] = useState<null | { mode: 'new' | 'rename'; name: string }>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const res = await api['cockpit.get']();
      setData(res);
      setError('');
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void load(data === null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  const layouts = settings.cockpitLayouts.length > 0 ? settings.cockpitLayouts : [cloneDefaultLayout()];
  const activeLayout = layouts.find((l) => l.id === settings.activeLayoutId) ?? layouts[0];
  const visibleWidgets = activeLayout.widgets.filter((w) => w.visible && (advancedMode || customizing || SIMPLE_WIDGET_TYPES.includes(w.type)));

  const persistLayouts = async (nextLayouts: CockpitLayout[], activeId = activeLayout.id) => {
    try {
      const updated = await api['settings.update']({ cockpitLayouts: nextLayouts, activeLayoutId: activeId });
      applySettings(updated);
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const patchActive = (fn: (layout: CockpitLayout) => CockpitLayout) => {
    void persistLayouts(layouts.map((l) => (l.id === activeLayout.id ? fn(l) : l)));
  };

  const patchWidget = (widgetId: string, patch: Partial<CockpitWidget>) => {
    patchActive((l) => ({ ...l, widgets: l.widgets.map((w) => (w.id === widgetId ? { ...w, ...patch, options: patch.options ? { ...w.options, ...patch.options } : w.options } : w)) }));
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await load();
    await refresh();
    toast('Cockpit actualisé.', 'success');
  };

  const completeTask = async (task: NextAction | Task) => {
    setBusyId(task.id);
    try {
      await api['tasks.updateStatus'](task.id, 'done');
      toast(`« ${task.name} » terminée.`, 'success');
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const changePriority = async (taskId: number, priority: Priority) => {
    try {
      await api['tasks.updatePriority'](taskId, priority);
      toast('Priorité mise à jour.', 'success');
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const toggleObjective = async (objective: Objective) => {
    try {
      await api['objectives.toggle'](objective.id, !objective.completed);
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const addObjective = async (period: 'day' | 'week', dateRef: string, title: string) => {
    if (!title.trim() || !data) return;
    try {
      await api['objectives.save']({ title: title.trim(), period, dateRef, completed: 0 });
      await refresh();
      await load();
      toast('Objectif ajouté.', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const deleteObjective = async (id: number) => {
    try {
      await api['objectives.delete'](id);
      await refresh();
      await load();
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const onDropWidget = (targetId: string) => {
    if (!draggedId || draggedId === targetId) return;
    patchActive((l) => {
      const list = [...l.widgets];
      const from = list.findIndex((w) => w.id === draggedId);
      const to = list.findIndex((w) => w.id === targetId);
      if (from < 0 || to < 0) return l;
      const [moved] = list.splice(from, 1);
      list.splice(to, 0, moved);
      return { ...l, widgets: list };
    });
    setDraggedId(null);
  };

  const addWidget = (type: WidgetType) => {
    patchActive((l) => {
      const existing = l.widgets.find((w) => w.type === type);
      if (existing) {
        return { ...l, widgets: l.widgets.map((w) => (w.id === existing.id ? { ...w, visible: true } : w)) };
      }
      const meta = catalogEntry(type);
      return {
        ...l,
        widgets: [...l.widgets, { id: `w-${type}-${Date.now()}`, type, size: meta.defaultSize, visible: true }],
      };
    });
    toast(`Widget « ${catalogEntry(type).title} » ajouté.`, 'info');
  };

  const restoreDefault = async () => {
    const ok = await confirm({
      title: 'Restaurer la disposition par défaut ?',
      message: 'Toutes vos dispositions personnalisées du Cockpit seront remplacées par la disposition d’origine. Vos données ne sont pas affectées.',
      confirmLabel: 'Restaurer',
      danger: true,
    });
    if (!ok) return;
    const fresh = cloneDefaultLayout();
    await persistLayouts([fresh], fresh.id);
    toast('Disposition par défaut restaurée.', 'success');
  };

  const deleteLayout = async () => {
    if (layouts.length <= 1) {
      toast('Vous devez conserver au moins une disposition.', 'warning');
      return;
    }
    const ok = await confirm({
      title: 'Supprimer cette disposition ?',
      message: `La disposition « ${activeLayout.name} » sera supprimée. Vos données ne sont pas affectées.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    const remaining = layouts.filter((l) => l.id !== activeLayout.id);
    await persistLayouts(remaining, remaining[0].id);
  };

  const submitLayoutModal = async () => {
    if (!layoutModal) return;
    const name = layoutModal.name.trim();
    if (!name) return;
    if (layoutModal.mode === 'new') {
      const id = `layout-${Date.now()}`;
      const created: CockpitLayout = {
        id,
        name,
        widgets: activeLayout.widgets.map((w, i) => ({ ...w, id: `w-${Date.now()}-${i}`, options: w.options ? { ...w.options } : undefined })),
      };
      await persistLayouts([...layouts, created], id);
      toast(`Disposition « ${name} » créée.`, 'success');
    } else {
      await persistLayouts(layouts.map((l) => (l.id === activeLayout.id ? { ...l, name } : l)));
      toast('Disposition renommée.', 'success');
    }
    setLayoutModal(null);
  };

  const renderWidget = (widget: CockpitWidget) => {
    if (!data) return null;
    switch (widget.type) {
      case 'stats':
        return <StatsWidget data={data} widget={widget} currency={settings.currency} navigate={navigate} />;
      case 'globalProgress':
        return <GlobalProgressWidget data={data} />;
      case 'priorityActions':
        return <PriorityActionsWidget data={data} limit={Number(widget.options?.limit ?? 10)} busyId={busyId} onComplete={completeTask} onChangePriority={changePriority} onOpen={openTaskModal} />;
      case 'daily':
        return (
          <DailyWidget
            data={data}
            onToggleObjective={toggleObjective}
            onAddObjective={(title) => addObjective('day', data.daily.date, title)}
            onDeleteObjective={deleteObjective}
            onCompleteTask={completeTask}
            onOpenTask={openTaskModal}
            onPick={() => setPicker('isToday')}
            onNavigate={navigate}
          />
        );
      case 'weekly':
        return (
          <WeeklyWidget
            data={data}
            onToggleObjective={toggleObjective}
            onAddObjective={(title) => addObjective('week', data.weekly.weekStart, title)}
            onDeleteObjective={deleteObjective}
            onCompleteTask={completeTask}
            onOpenTask={openTaskModal}
            onOpenProject={openProject}
            onPick={() => setPicker('isWeek')}
          />
        );
      case 'ranking':
        return <RankingWidget data={data} onOpenProject={openProject} />;
      case 'health':
        return <HealthWidget data={data} onOpenProject={openProject} onOpenRules={() => navigate('settings', { tab: 'progress' })} />;
      case 'inactive':
        return <InactiveWidget data={data} onOpenProject={openProject} onOpenSettings={() => navigate('settings', { tab: 'progress' })} />;
      case 'dailyReview':
        return <DailyReviewWidget data={data} onOpenTask={openTaskModal} />;
      case 'weeklyReview':
        return <WeeklyReviewWidget data={data} currency={settings.currency} onOpenTask={openTaskModal} />;
      case 'productivity':
        return <ProductivityWidget data={data} onDetails={() => setProdModal(true)} />;
      default:
        return null;
    }
  };

  if (loading && !data) {
    return (
      <div className="page-container">
        <Spinner label="Préparation du Cockpit…" />
      </div>
    );
  }

  return (
    <div className="page-container cockpit-page">
      <motion.section
        className="cockpit-hero"
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: EASE }}
      >
        <div className="cockpit-hero-copy">
          <div className="eyebrow">Centre de contrôle</div>
          <h1>Cockpit</h1>
          <p className="cockpit-hero-lead">
            {data
              ? `Vision complète de votre activité au ${formatDate(data.generatedAt.slice(0, 10))} — ${data.stats.totalProjects} projet(s), ${data.stats.totalTasks} tâche(s). Priorités, avancement et signaux faibles réunis sur une seule page.`
              : 'Vue d’ensemble de votre activité.'}
          </p>
          <div className="cockpit-hero-actions">
            <button type="button" className="btn btn-secondary" onClick={handleRefresh} disabled={refreshing}>
              <RefreshCw size={15} className={refreshing ? 'spinning' : ''} /> Actualiser
            </button>
            <button type="button" className={cx('btn', customizing ? 'btn-primary' : 'btn-secondary')} onClick={() => setCustomizing((v) => !v)}>
              <SlidersHorizontal size={15} /> {customizing ? 'Terminer' : 'Personnaliser'}
            </button>
          </div>
          {data && (
            <div className="cockpit-hero-facts">
              <div className="cockpit-hero-fact"><span>Projets</span><b>{data.stats.totalProjects}</b></div>
              <div className="cockpit-hero-fact"><span>En cours</span><b>{data.stats.inProgress}</b></div>
              <div className="cockpit-hero-fact"><span>À traiter</span><b>{data.stats.remainingTasks}</b></div>
              <div className="cockpit-hero-fact"><span>Avancement</span><b>{Math.round(data.stats.avgProgress)} %</b></div>
            </div>
          )}
        </div>
        <div className="cockpit-hero-art">
          <React.Suspense fallback={<div className="scene3d" aria-hidden="true" />}>
            <MonochromeScene variant="hero" />
          </React.Suspense>
        </div>
      </motion.section>

      {error && (
        <div className="danger-box mb-16">
          <TriangleAlert size={16} />
          <div className="grow">{error}</div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => load(true)}>Réessayer</button>
        </div>
      )}

      {customizing && (
        <div className="card custom-bar animate-in">
          <div className="row wrap gap-12">
            <div className="row gap-8">
              <span className="field-label">Disposition</span>
              <select
                className="select input-sm"
                style={{ width: 220 }}
                value={activeLayout.id}
                onChange={(e) => persistLayouts(layouts, e.target.value)}
              >
                {layouts.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLayoutModal({ mode: 'new', name: `Disposition ${layouts.length + 1}` })}>
                <Plus size={14} /> Nouvelle
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLayoutModal({ mode: 'rename', name: activeLayout.name })}>
                Renommer
              </button>
              <button type="button" className="btn btn-ghost btn-sm danger" onClick={deleteLayout} disabled={layouts.length <= 1}>
                Supprimer
              </button>
            </div>
            <div className="row gap-8" style={{ marginLeft: 'auto' }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={restoreDefault}>
                <RotateCcw size={14} /> Restaurer la disposition par défaut
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setCustomizing(false)}>
                <Check size={14} /> Terminer
              </button>
            </div>
          </div>
          <div className="divider" />
          <div className="row wrap gap-8">
            <span className="muted" style={{ fontSize: 12 }}>
              Glissez les widgets pour les déplacer, utilisez la poignée en bas à droite pour les redimensionner, masquez-les ou ajoutez-en :
            </span>
            {WIDGET_CATALOG.map((w) => {
              const present = activeLayout.widgets.some((x) => x.type === w.type && x.visible);
              return (
                <button key={w.type} type="button" className={cx('chip-filter', present && 'active')} onClick={() => addWidget(w.type)} title={w.description}>
                  {present ? <Check size={12} /> : <Plus size={12} />} {w.title}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!data ? (
        <div className="card"><Spinner label="Chargement des données…" /></div>
      ) : data.stats.totalProjects === 0 ? (
        <div className="card">
          <EmptyState
            icon={LayoutDashboard}
            title="Votre Cockpit est prêt à décoller"
            text="Créez votre premier projet pour voir apparaître ici la progression globale, les actions prioritaires, la santé des projets et vos bilans quotidiens et hebdomadaires. Vous pouvez aussi charger des données d’exemple depuis les Paramètres."
            action={
              <>
                <button type="button" className="btn btn-primary" onClick={() => navigate('project-create')}><Plus size={15} /> Créer un projet</button>
                <button type="button" className="btn btn-secondary" onClick={() => navigate('projects')}>Voir les modèles</button>
              </>
            }
          />
        </div>
      ) : visibleWidgets.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={LayoutDashboard}
            title="Aucun widget à afficher"
            text={advancedMode
              ? "Tous les widgets de cette disposition sont masqués. Ouvrez « Personnaliser » pour en réafficher."
              : "Les widgets principaux sont masqués dans cette disposition. Ouvrez « Personnaliser » pour les réafficher, ou activez les options avancées."}
            action={
              <>
                <button type="button" className="btn btn-primary" onClick={() => setCustomizing(true)}><SlidersHorizontal size={15} /> Personnaliser</button>
                {!advancedMode && <button type="button" className="btn btn-secondary" onClick={() => setAdvancedMode(true)}><SlidersHorizontal size={15} /> Options avancées</button>}
              </>
            }
          />
        </div>
      ) : (
        <div className={cx('grid-12 cockpit-grid', customizing && 'editing')}>
          {visibleWidgets.map((widget, index) => {
            const meta = catalogEntry(widget.type);
            const Icon = WIDGET_ICONS[widget.type];
            const span = SPAN_BY_SIZE[widget.size] ?? 6;
            const dragging = draggedId === widget.id;
            return (
              <motion.div
                key={widget.id}
                layout
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.32, delay: Math.min(index * 0.03, 0.24), ease: EASE }}
                className={cx('cockpit-widget', `span-${span}`, customizing && 'is-editing', dragging && 'is-dragging')}
                style={{ ['--widget-color' as any]: widget.color || 'var(--accent)' }}
                draggable={false}
                onDragOver={(e) => {
                  if (customizing && draggedId) e.preventDefault();
                }}
                onDrop={(e) => {
                  if (!customizing) return;
                  e.preventDefault();
                  onDropWidget(widget.id);
                }}
              >
                <div className="card widget-card">
                  {customizing && (
                    <div className="widget-edit-bar">
                      <span
                        className="widget-grip"
                        draggable
                        onDragStart={(e) => {
                          setDraggedId(widget.id);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', widget.id);
                        }}
                        onDragEnd={() => setDraggedId(null)}
                        title="Glisser pour déplacer le widget"
                      >
                        <GripVertical size={15} />
                        <span>Déplacer</span>
                      </span>
                      <div className="row gap-4 wrap">
                        {SIZE_OPTIONS.map((opt) => (
                          <button key={opt.size} type="button" className={cx('size-btn', widget.size === opt.size && 'active')} onClick={() => patchWidget(widget.id, { size: opt.size })} title={`Taille : ${opt.label}`}>
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      {widget.type === 'stats' && (
                        <div className="row gap-8 wrap widget-option-group">
                          <label className="checkbox-row"><input type="checkbox" checked={widget.options?.showProjects !== false} onChange={(e) => patchWidget(widget.id, { options: { showProjects: e.target.checked } })} /> Projets</label>
                          <label className="checkbox-row"><input type="checkbox" checked={widget.options?.showTasks !== false} onChange={(e) => patchWidget(widget.id, { options: { showTasks: e.target.checked } })} /> Tâches</label>
                          <label className="checkbox-row"><input type="checkbox" checked={widget.options?.showFinance !== false} onChange={(e) => patchWidget(widget.id, { options: { showFinance: e.target.checked } })} /> Finances & temps</label>
                        </div>
                      )}
                      {widget.type === 'priorityActions' && (
                        <label className="row gap-6" style={{ fontSize: 12 }}>
                          Afficher
                          <select className="select input-sm" style={{ width: 70 }} value={Number(widget.options?.limit ?? 10)} onChange={(e) => patchWidget(widget.id, { options: { limit: Number(e.target.value) } })}>
                            <option value={5}>5</option>
                            <option value={10}>10</option>
                          </select>
                        </label>
                      )}
                      {widget.type === 'ranking' && (
                        <label className="row gap-6" style={{ fontSize: 12 }}>
                          Classement
                          <select
                            className="select input-sm"
                            style={{ width: 190 }}
                            value={String(widget.options?.ranking ?? 'urgent')}
                            onChange={(e) => patchWidget(widget.id, { options: { ranking: e.target.value } })}
                          >
                            <option value="urgent">Les plus urgents</option>
                            <option value="advanced">Les plus avancés</option>
                            <option value="least_advanced">Les moins avancés</option>
                            <option value="late">Projets en retard</option>
                            <option value="deadline">Proches date limite</option>
                            <option value="recent">Récemment modifiés</option>
                            <option value="inactive">Projets inactifs</option>
                            <option value="attention">Nécessitent attention</option>
                            <option value="budget">Budget presque épuisé</option>
                          </select>
                        </label>
                      )}
                      <div className="row gap-4 widget-edit-right">
                        <div className="color-dots" title="Couleur d’accent du widget">
                          {WIDGET_COLORS.map((c) => (
                            <button
                              key={c || 'default'}
                              type="button"
                              className={cx('color-dot-btn', (widget.color || '') === c && 'active')}
                              style={{ background: c || 'var(--accent)' }}
                              onClick={() => patchWidget(widget.id, { color: c || undefined })}
                              aria-label={c ? `Couleur ${c}` : 'Couleur par défaut'}
                            />
                          ))}
                        </div>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => patchWidget(widget.id, { visible: false })} title="Masquer le widget">
                          <EyeOff size={14} /> Masquer
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="widget-head">
                    <div className="card-title"><Icon size={16} /> {widget.title || meta.title}</div>
                    <span className="widget-head-hint">{meta.description}</span>
                  </div>
                  <div className="widget-body">{renderWidget(widget)}</div>
                  {customizing && (
                    <div
                      className="widget-resize-handle"
                      title="Glisser pour redimensionner"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        const startX = e.clientX;
                        const startSpan = SPAN_BY_SIZE[widget.size] ?? 6;
                        const grid = (e.currentTarget as HTMLElement).closest('.cockpit-grid') as HTMLElement | null;
                        const gridWidth = grid?.getBoundingClientRect().width ?? 1200;
                        const colW = (gridWidth - 11 * 18) / 12 || 60;
                        let latest = startSpan;
                        const onMove = (ev: PointerEvent) => {
                          const raw = startSpan + Math.round((ev.clientX - startX) / colW);
                          const allowed = [3, 4, 6, 8, 12];
                          latest = allowed.reduce((a, b) => (Math.abs(b - raw) < Math.abs(a - raw) ? b : a));
                        };
                        const onUp = () => {
                          window.removeEventListener('pointermove', onMove);
                          window.removeEventListener('pointerup', onUp);
                          if (latest !== startSpan) patchWidget(widget.id, { size: SIZE_BY_SPAN[latest] });
                        };
                        window.addEventListener('pointermove', onMove);
                        window.addEventListener('pointerup', onUp);
                      }}
                    >
                      <ArrowUpDown size={13} />
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {picker && data && (
        <FlagTaskPicker
          flag={picker}
          title={picker === 'isToday' ? 'Choisir les tâches du jour' : 'Choisir les tâches de la semaine'}
          onClose={() => setPicker(null)}
          onDone={async () => {
            await refresh();
            await load();
          }}
        />
      )}
      {prodModal && data && (
        <ProductivityModal
          result={data.productivity}
          onClose={() => setProdModal(false)}
          onSaved={async () => {
            await refresh();
            await load();
            setProdModal(false);
          }}
        />
      )}
      {layoutModal && (
        <Modal
          title={layoutModal.mode === 'new' ? 'Nouvelle disposition' : 'Renommer la disposition'}
          icon={SlidersHorizontal}
          size="sm"
          onClose={() => setLayoutModal(null)}
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setLayoutModal(null)}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={submitLayoutModal} disabled={!layoutModal.name.trim()}>
                {layoutModal.mode === 'new' ? 'Créer la disposition' : 'Renommer'}
              </button>
            </>
          }
        >
          <Field label="Nom de la disposition" hint={layoutModal.mode === 'new' ? 'Une copie de la disposition actuelle sera créée. Vous pourrez ensuite la réorganiser librement.' : undefined}>
            <input className="input" value={layoutModal.name} onChange={(e) => setLayoutModal({ ...layoutModal, name: e.target.value })} autoFocus onKeyDown={(e) => e.key === 'Enter' && submitLayoutModal()} />
          </Field>
        </Modal>
      )}
    </div>
  );
}

// ===========================================================================
// Widgets
// ===========================================================================
function StatsWidget({ data, widget, currency, navigate }: { data: CockpitData; widget: CockpitWidget; currency: string; navigate: any }) {
  const s = data.stats;
  const showProjects = widget.options?.showProjects !== false;
  const showTasks = widget.options?.showTasks !== false;
  const showFinance = widget.options?.showFinance !== false;
  const totalBudget = data.projects.reduce((sum, p) => sum + p.budget.planned, 0);
  const totalExpenses = data.projects.reduce((sum, p) => sum + p.budget.expenses, 0);
  const totalTime = data.projects.reduce((sum, p) => sum + p.timeActualMin, 0);
  return (
    <div className="stack gap-18">
      {showProjects && (
        <div>
          <div className="mini-section-title"><FolderKanban size={13} /> Projets</div>
          <div className="grid-kpi">
            <KpiCard compact label="Total projets" value={s.totalProjects} icon={FolderKanban} tone="slate" onClick={() => navigate('projects')} />
            <KpiCard compact label="En cours" value={s.inProgress} icon={Play} tone="blue" onClick={() => navigate('projects', { filter: 'status:in_progress' })} />
            <KpiCard compact label="Terminés" value={s.completed} icon={CheckCheck} tone="green" onClick={() => navigate('projects', { filter: 'status:done' })} />
            <KpiCard compact label="En attente" value={s.waiting} icon={Clock} tone="violet" onClick={() => navigate('projects', { filter: 'status:waiting' })} />
            <KpiCard compact label="En pause" value={s.paused} icon={Pause} tone="amber" onClick={() => navigate('projects', { filter: 'status:paused' })} />
            <KpiCard compact label="En retard" value={s.late} icon={TriangleAlert} tone="red" onClick={() => navigate('projects', { filter: 'late' })} />
            <KpiCard compact label="Bloqués" value={s.blocked} icon={CircleAlert} tone="red" onClick={() => navigate('projects', { filter: 'blocked' })} />
            <KpiCard compact label="Abandonnés" value={s.abandoned} icon={Ban} tone="slate" onClick={() => navigate('projects', { filter: 'status:abandoned' })} />
            <KpiCard compact label="Avancement moyen" value={`${Math.round(s.avgProgress)} %`} icon={Percent} tone="accent" />
          </div>
        </div>
      )}
      {showTasks && (
        <div>
          <div className="mini-section-title"><SquareCheckBig size={13} /> Tâches</div>
          <div className="grid-kpi">
            <KpiCard compact label="Total tâches" value={s.totalTasks} icon={ListTodo} tone="slate" onClick={() => navigate('tasks')} />
            <KpiCard compact label="Terminées" value={s.doneTasks} icon={CircleCheck} tone="green" onClick={() => navigate('tasks', { filter: 'status:done' })} />
            <KpiCard compact label="Restantes" value={s.remainingTasks} icon={Clock} tone="blue" onClick={() => navigate('tasks', { filter: 'open' })} />
            <KpiCard compact label="Urgentes" value={s.urgentTasks} icon={Flame} tone="red" onClick={() => navigate('tasks', { filter: 'urgent' })} />
            <KpiCard compact label="En retard" value={s.overdueTasks} icon={CalendarClock} tone="red" onClick={() => navigate('tasks', { filter: 'overdue' })} />
          </div>
        </div>
      )}
      {showFinance && (
        <div>
          <div className="mini-section-title"><Activity size={13} /> Finances & temps</div>
          <div className="grid-kpi">
            <KpiCard compact label="Budget prévisionnel" value={formatMoney(totalBudget, currency)} icon={Target} tone="accent" onClick={() => navigate('budget')} />
            <KpiCard compact label="Dépenses engagées" value={formatMoney(totalExpenses, currency)} icon={TrendingUp} tone="amber" onClick={() => navigate('budget')} />
            <KpiCard compact label="Temps total suivi" value={formatMinutes(totalTime)} icon={Clock} tone="violet" onClick={() => navigate('time')} />
            <KpiCard compact label="Temps aujourd’hui" value={formatMinutes(data.dailyReview.minutesToday)} icon={Activity} tone="blue" onClick={() => navigate('time')} />
          </div>
        </div>
      )}
    </div>
  );
}

function GlobalProgressWidget({ data }: { data: CockpitData }) {
  const p = data.progress;
  const deltaSign = (v: number) => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1));
  return (
    <div className="progress-widget">
      <div className="progress-widget-top">
        <ProgressRing value={p.value} size={152} stroke={13} label={`${Math.round(p.value)} %`} sublabel="Progression globale" />
        <div className="progress-metrics">
          <div className="progress-metric">
            <span>Réel</span>
            <b>{p.actual.toFixed(1)} %</b>
          </div>
          <div className="progress-metric">
            <span>Prévu</span>
            <b>{p.planned.toFixed(1)} %</b>
          </div>
          <div className="progress-metric">
            <span>Écart réel / prévu</span>
            <b className={p.diff >= 0 ? 'success' : 'warning'}>{p.diff >= 0 ? '+' : ''}{p.diff.toFixed(1)} pts</b>
          </div>
          <div className="progress-metric">
            <span>Évolution 7 jours</span>
            <b className={p.delta7 >= 0 ? 'success' : 'warning'}>{deltaSign(p.delta7)} pts</b>
          </div>
          <div className="progress-metric">
            <span>Évolution 30 jours</span>
            <b className={p.delta30 >= 0 ? 'success' : 'warning'}>{deltaSign(p.delta30)} pts</b>
          </div>
        </div>
      </div>
      <div className="mt-12">
        <ChartLegend items={[{ label: 'Progression réelle', color: 'var(--accent)' }, { label: 'Progression prévue', color: '#94a3b8', dashed: true }]} />
        <AreaProgressChart data={p.history} height={190} />
      </div>
      <p className="widget-note">Moyenne pondérée par le poids de chaque projet actif (les projets archivés et abandonnés sont exclus). La progression prévue est calculée entre la date de début et la date de fin prévue.</p>
    </div>
  );
}

function PriorityActionsWidget({
  data,
  limit,
  busyId,
  onComplete,
  onChangePriority,
  onOpen,
}: {
  data: CockpitData;
  limit: number;
  busyId: number | null;
  onComplete: (task: NextAction) => void;
  onChangePriority: (id: number, p: Priority) => void;
  onOpen: (id: number) => void;
}) {
  const actions = data.nextActions.slice(0, limit);
  if (actions.length === 0) {
    return <EmptyState compact icon={CircleCheck} title="Aucune action en attente" text="Toutes vos tâches sont terminées. Profitez-en pour planifier la suite !" />;
  }
  return (
    <div className="action-list">
      {actions.map((task, idx) => (
        <div key={task.id} className={cx('action-row', busyId === task.id && 'busy')}>
          <button type="button" className="check-box action-check" onClick={() => onComplete(task)} title="Terminer la tâche" aria-label="Terminer la tâche" disabled={busyId === task.id}>
            <Check size={13} />
          </button>
          <button type="button" className="action-main" onClick={() => onOpen(task.id)}>
            <span className="action-name">{task.name}</span>
            <span className="action-meta">
              <span className="project-dot" style={{ backgroundColor: task.projectColor ?? '#64748b' }} />
              {task.projectName ?? 'Boîte de réception'}
              <span>·</span>
              <span className={task.isOverdue ? 'danger' : task.dueDate === todayStr() ? 'warning' : ''}>{relativeDayLabel(task.dueDate)}</span>
              {task.estimatedMin > 0 && <><span>·</span><span>{formatMinutes(task.estimatedMin)}</span></>}
              {task.status === 'blocked' && <><span>·</span><span className="danger">Bloquée</span></>}
            </span>
          </button>
          <div className="action-progress" title={`Avancement : ${Math.round(task.progress)} %`}>
            <ProgressBar value={task.progress} height={5} />
            <span>{Math.round(task.progress)} %</span>
          </div>
          <span className="action-score" title={`Score de priorité ${task.score}\n${task.scoreReasons.join('\n')}`}>#{idx + 1} · {task.score}</span>
          <select
            className="select input-sm action-priority"
            value={task.priority}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onChangePriority(task.id, e.target.value as Priority)}
            title="Modifier la priorité"
          >
            {PRIORITIES.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
        </div>
      ))}
      <p className="widget-note">Classement automatique : priorité, échéance, importance, dépendances, retard et santé du projet. Survolez le score pour voir le détail du calcul.</p>
    </div>
  );
}

function ObjectiveRow({ objective, onToggle, onDelete }: { objective: Objective; onToggle: () => void; onDelete?: () => void }) {
  return (
    <div className={cx('objective-row', objective.completed && 'is-done')}>
      <button type="button" className={cx('check-box', objective.completed && 'checked')} onClick={onToggle} aria-label="Marquer l’objectif">
        {objective.completed && <Check size={12} />}
      </button>
      <span className="grow">{objective.title}</span>
      {objective.projectColor && <span className="project-dot" style={{ backgroundColor: objective.projectColor }} title={objective.projectName ?? ''} />}
      {onDelete && (
        <button type="button" className="icon-btn subtle objective-del" onClick={onDelete} aria-label="Supprimer l’objectif">
          <X size={12} />
        </button>
      )}
    </div>
  );
}

function InlineObjectiveAdd({ onAdd, placeholder }: { onAdd: (title: string) => void; placeholder: string }) {
  const [text, setText] = useState('');
  const submit = () => {
    if (!text.trim()) return;
    onAdd(text.trim());
    setText('');
  };
  return (
    <div className="inline-add">
      <input className="input input-sm" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} onKeyDown={(e) => e.key === 'Enter' && submit()} />
      <button type="button" className="btn btn-secondary btn-sm" onClick={submit} disabled={!text.trim()}><Plus size={13} /></button>
    </div>
  );
}

function DailyWidget({
  data,
  onToggleObjective,
  onAddObjective,
  onDeleteObjective,
  onCompleteTask,
  onOpenTask,
  onPick,
  onNavigate,
}: {
  data: CockpitData;
  onToggleObjective: (o: Objective) => void;
  onAddObjective: (title: string) => void;
  onDeleteObjective: (id: number) => void;
  onCompleteTask: (t: Task) => void;
  onOpenTask: (id: number) => void;
  onPick: () => void;
  onNavigate: any;
}) {
  const d = data.daily;
  return (
    <div className="cockpit-panel">
      <div className="panel-top">
        <ProgressRing value={d.percent} size={82} stroke={8} label={`${Math.round(d.percent)} %`} sublabel="Objectifs du jour" />
        <div className="panel-top-stats">
          <div className="mini-stat"><span>Temps prévu</span><b>{formatMinutes(d.plannedMin)}</b></div>
          <div className="mini-stat"><span>Temps effectué</span><b>{formatMinutes(d.doneMin)}</b></div>
          <div className="row gap-6 wrap mt-4">
            <button type="button" className="chip-filter" onClick={() => onNavigate('tasks', { filter: 'urgent' })}><Flame size={12} /> {d.urgentTasks.length} urgente(s)</button>
            <button type="button" className="chip-filter" onClick={() => onNavigate('tasks', { filter: 'overdue' })}><TriangleAlert size={12} /> {d.overdueTasks.length} en retard</button>
          </div>
        </div>
      </div>

      <div className="mini-section-title mt-12"><Target size={13} /> Objectifs du jour</div>
      <div className="objective-list">
        {d.objectives.length === 0 && <span className="muted" style={{ fontSize: 12 }}>Aucun objectif quotidien pour l’instant.</span>}
        {d.objectives.map((o) => (
          <ObjectiveRow key={o.id} objective={o} onToggle={() => onToggleObjective(o)} onDelete={() => onDeleteObjective(o.id)} />
        ))}
      </div>
      <InlineObjectiveAdd onAdd={onAddObjective} placeholder="Ajouter un objectif du jour…" />

      <div className="row-between mt-16 mb-8">
        <div className="mini-section-title" style={{ margin: 0 }}><SquareCheckBig size={13} /> Tâches à terminer aujourd’hui ({d.tasksToday.length})</div>
        <button type="button" className="btn btn-ghost btn-xs" onClick={onPick}><Plus size={12} /> Choisir</button>
      </div>
      <div className="objective-list">
        {d.tasksToday.length === 0 && <span className="muted" style={{ fontSize: 12 }}>Aucune tâche prévue aujourd’hui. Sélectionnez-en avec « Choisir ».</span>}
        {d.tasksToday.slice(0, 6).map((t) => (
          <div key={t.id} className={cx('objective-row task-today-row', t.status === 'done' && 'is-done')}>
            <button type="button" className={cx('check-box', t.status === 'done' && 'checked')} onClick={() => t.status !== 'done' && onCompleteTask(t)} aria-label="Terminer la tâche">
              {t.status === 'done' && <Check size={12} />}
            </button>
            <button type="button" className="row-link grow truncate" onClick={() => onOpenTask(t.id)}>{t.name}</button>
            {t.priority === 'urgent' && <Flame size={12} className="danger" />}
            <span className="project-dot" style={{ backgroundColor: t.projectColor ?? '#64748b' }} title={t.projectName ?? ''} />
          </div>
        ))}
        {d.tasksToday.length > 6 && <span className="muted" style={{ fontSize: 11.5 }}>+ {d.tasksToday.length - 6} autre(s) tâche(s) du jour</span>}
      </div>
    </div>
  );
}

function WeeklyWidget({
  data,
  onToggleObjective,
  onAddObjective,
  onDeleteObjective,
  onCompleteTask,
  onOpenTask,
  onOpenProject,
  onPick,
}: {
  data: CockpitData;
  onToggleObjective: (o: Objective) => void;
  onAddObjective: (title: string) => void;
  onDeleteObjective: (id: number) => void;
  onCompleteTask: (t: Task) => void;
  onOpenTask: (id: number) => void;
  onOpenProject: (id: number) => void;
  onPick: () => void;
}) {
  const w = data.weekly;
  return (
    <div className="cockpit-panel">
      <div className="panel-top">
        <ProgressRing value={w.progress} size={82} stroke={8} label={`${Math.round(w.progress)} %`} sublabel="Semaine" />
        <div className="panel-top-stats">
          <div className="mini-stat"><span>Période</span><b>{formatDate(w.weekStart).slice(0, 5)} → {formatDate(w.weekEnd).slice(0, 5)}</b></div>
          <div className="mini-stat"><span>Temps prévu</span><b>{formatMinutes(w.plannedMin)}</b></div>
          <div className="mini-stat"><span>Échéances</span><b>{w.deadlines.length + w.projectDeadlines.length}</b></div>
        </div>
      </div>

      <div className="mini-section-title mt-12"><Target size={13} /> Objectifs de la semaine</div>
      <div className="objective-list">
        {w.objectives.length === 0 && <span className="muted" style={{ fontSize: 12 }}>Aucun objectif hebdomadaire.</span>}
        {w.objectives.map((o) => (
          <ObjectiveRow key={o.id} objective={o} onToggle={() => onToggleObjective(o)} onDelete={() => onDeleteObjective(o.id)} />
        ))}
      </div>
      <InlineObjectiveAdd onAdd={onAddObjective} placeholder="Ajouter un objectif de la semaine…" />

      <div className="mini-section-title mt-16"><FolderKanban size={13} /> Projets à faire avancer</div>
      <div className="mini-list">
        {w.focusProjects.length === 0 && <span className="muted" style={{ fontSize: 12 }}>Aucun projet actif à piloter.</span>}
        {w.focusProjects.slice(0, 4).map((p) => (
          <button key={p.id} type="button" className="mini-list-row" onClick={() => onOpenProject(p.id)}>
            <ProjectGlyph icon={p.icon} bare />
            <span className="grow truncate">{p.name}</span>
            <ProgressBar value={p.progress} height={5} className="mini-progress" />
            <b className="mini-value">{Math.round(p.progress)} %</b>
          </button>
        ))}
      </div>

      <div className="row-between mt-16 mb-8">
        <div className="mini-section-title" style={{ margin: 0 }}><Flame size={13} /> Tâches importantes</div>
        <button type="button" className="btn btn-ghost btn-xs" onClick={onPick}><Plus size={12} /> Choisir</button>
      </div>
      <div className="objective-list">
        {w.importantTasks.length === 0 && <span className="muted" style={{ fontSize: 12 }}>Aucune tâche importante cette semaine.</span>}
        {w.importantTasks.slice(0, 5).map((t) => (
          <div key={t.id} className="objective-row task-today-row">
            <button type="button" className="check-box" onClick={() => onCompleteTask(t)} aria-label="Terminer la tâche"><Check size={12} /></button>
            <button type="button" className="row-link grow truncate" onClick={() => onOpenTask(t.id)}>{t.name}</button>
            <PriorityBadge priority={t.priority} dotOnly />
            <span className={cx('mini-date', t.isOverdue && 'danger')}>{relativeDayLabel(t.dueDate)}</span>
          </div>
        ))}
      </div>

      <div className="mini-section-title mt-16"><CalendarClock size={13} /> Jalons & échéances</div>
      <div className="mini-list">
        {w.milestones.map((m) => (
          <div key={m.id} className="mini-list-row static">
            <span className={cx('milestone-dot', m.status === 'reached' && 'reached', m.isLate && 'late')} />
            <span className="grow truncate">{m.name}</span>
            <span className={cx('mini-date', m.isLate && 'danger')}>{m.status === 'reached' ? 'Atteint' : formatDate(m.targetDate).slice(0, 5)}</span>
          </div>
        ))}
        {w.projectDeadlines.map((p) => (
          <div key={`pd-${p.id}`} className="mini-list-row static">
            <span className="project-dot" style={{ backgroundColor: p.color }} />
            <span className="grow truncate">Fin de projet — {p.name}</span>
            <span className="mini-date">{formatDate(p.endPlanned).slice(0, 5)}</span>
          </div>
        ))}
        {w.deadlines.slice(0, 4).map((t) => (
          <button key={t.id} type="button" className="mini-list-row" onClick={() => onOpenTask(t.id)}>
            <span className="project-dot" style={{ backgroundColor: t.projectColor ?? '#64748b' }} />
            <span className="grow truncate">{t.name}</span>
            <span className="mini-date">{formatDate(t.dueDate).slice(0, 5)}</span>
          </button>
        ))}
        {w.milestones.length + w.projectDeadlines.length + w.deadlines.length === 0 && <span className="muted" style={{ fontSize: 12 }}>Aucune échéance cette semaine.</span>}
      </div>
    </div>
  );
}

function RankingWidget({ data, onOpenProject }: { data: CockpitData; onOpenProject: (id: number) => void }) {
  const [rankingId, setRankingId] = useState('urgent');
  const [query, setQuery] = useState('');
  const [asc, setAsc] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const ranking = data.rankings.find((r) => r.id === rankingId) ?? data.rankings[0];
  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = [...ranking.items];
    if (q) list = list.filter((i) => i.project.name.toLowerCase().includes(q));
    list.sort((a, b) => (asc ? a.metric - b.metric : b.metric - a.metric));
    return list;
  }, [ranking, query, asc]);
  const shown = expanded ? items : items.slice(0, 6);
  return (
    <div className="cockpit-panel">
      <div className="ranking-controls">
        <select className="select input-sm" value={rankingId} onChange={(e) => { setRankingId(e.target.value); setExpanded(false); }}>
          {data.rankings.map((r) => (
            <option key={r.id} value={r.id}>{r.title} ({r.items.length})</option>
          ))}
        </select>
        <div className="search-box grow">
          <Search size={13} />
          <input className="input input-sm" placeholder="Filtrer…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <button type="button" className="icon-btn" onClick={() => setAsc((v) => !v)} title={asc ? 'Trier par ordre décroissant' : 'Trier par ordre croissant'}>
          {asc ? <ArrowUp size={15} /> : <ArrowDown size={15} />}
        </button>
      </div>
      <p className="muted" style={{ fontSize: 11.5, marginBottom: 8 }}>{ranking.description}</p>
      <div className="ranking-list">
        {items.length === 0 && <EmptyState compact icon={Trophy} title="Aucun projet dans ce classement" text="Les projets correspondant à ce critère apparaîtront ici automatiquement." />}
        {shown.map((item, idx) => (
          <button key={item.project.id} type="button" className="ranking-row" onClick={() => onOpenProject(item.project.id)}>
            <span className="ranking-pos">{asc ? items.length - idx : idx + 1}</span>
            <ProjectGlyph icon={item.project.icon} bare />
            <span className="grow">
              <span className="ranking-name">{item.project.name}</span>
              <span className="ranking-sub">
                <ProgressBar value={item.project.progress} height={4} />
                <span>{Math.round(item.project.progress)} %</span>
              </span>
            </span>
            <span className="ranking-metric">{item.metricLabel}</span>
            <HealthBadge health={item.project.health} showScore={false} />
          </button>
        ))}
      </div>
      {items.length > 6 && (
        <button type="button" className="btn btn-ghost btn-sm mt-8" onClick={() => setExpanded((v) => !v)}>
          {expanded ? 'Réduire' : `Voir les ${items.length} projets`} <ChevronRight size={14} style={{ transform: expanded ? 'rotate(-90deg)' : undefined }} />
        </button>
      )}
    </div>
  );
}

function HealthWidget({ data, onOpenProject, onOpenRules }: { data: CockpitData; onOpenProject: (id: number) => void; onOpenRules: () => void }) {
  const [onlyRisk, setOnlyRisk] = useState(true);
  const projects = onlyRisk ? data.healthProjects.filter((p) => ['watch', 'difficult', 'critical'].includes(p.health.status)) : data.healthProjects;
  return (
    <div className="cockpit-panel">
      <div className="row wrap gap-6 mb-12">
        <button type="button" className={cx('chip-filter', onlyRisk && 'active')} onClick={() => setOnlyRisk(true)}>À surveiller et plus ({data.healthProjects.filter((p) => ['watch', 'difficult', 'critical'].includes(p.health.status)).length})</button>
        <button type="button" className={cx('chip-filter', !onlyRisk && 'active')} onClick={() => setOnlyRisk(false)}>Tous les projets actifs ({data.healthProjects.length})</button>
        <button type="button" className="btn btn-ghost btn-xs" style={{ marginLeft: 'auto' }} onClick={onOpenRules}><Settings size={12} /> Règles de calcul</button>
      </div>
      <div className="health-list">
        {projects.length === 0 && <EmptyState compact icon={HeartPulse} title="Tous les projets sont en bonne santé" text="Aucun projet ne nécessite d’attention particulière selon vos règles de calcul." />}
        {projects.map((p) => (
          <button key={p.id} type="button" className="health-row" onClick={() => onOpenProject(p.id)}>
            <div className="health-row-top">
              <span className="row gap-8 grow" style={{ minWidth: 0 }}>
                <ProjectGlyph icon={p.icon} bare />
                <span className="truncate" style={{ fontWeight: 650 }}>{p.name}</span>
              </span>
              <HealthBadge health={p.health} />
            </div>
            <div className="health-reasons">
              {p.health.reasons.length === 0 ? (
                <span className="muted">Aucun facteur de risque détecté · avancement {Math.round(p.progress)} %</span>
              ) : (
                p.health.reasons.slice(0, 3).map((r) => (
                  <span key={r.label} className="health-reason">{r.label} <b>{r.penalty}</b></span>
                ))
              )}
              {p.health.reasons.length > 3 && <span className="muted">+{p.health.reasons.length - 3}</span>}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function InactiveWidget({ data, onOpenProject, onOpenSettings }: { data: CockpitData; onOpenProject: (id: number) => void; onOpenSettings: () => void }) {
  return (
    <div className="cockpit-panel">
      <div className="info-box mb-12">
        <Clock size={16} />
        <div className="grow">
          Seuil d’inactivité actuel : <b>{data.inactiveThreshold} jour(s)</b> sans activité. {data.inactiveProjects.length} projet(s) concerné(s).
        </div>
        <button type="button" className="btn btn-ghost btn-xs" onClick={onOpenSettings}>Modifier</button>
      </div>
      {data.inactiveProjects.length === 0 ? (
        <EmptyState compact icon={Activity} title="Aucun projet inactif" text={`Tous vos projets ont eu une activité dans les ${data.inactiveThreshold} derniers jours.`} />
      ) : (
        <div className="inactive-list">
          {data.inactiveProjects.map((p) => (
            <button key={p.id} type="button" className="inactive-row" onClick={() => onOpenProject(p.id)}>
              <ProjectGlyph icon={p.icon} bare />
              <span className="grow">
                <span className="truncate" style={{ fontWeight: 650, display: 'block' }}>{p.name}</span>
                <span className="muted" style={{ fontSize: 11.5 }}>Dernière activité : {formatDate(p.lastActivityAt.slice(0, 10))} · {p.taskCounts.remaining} tâche(s) restante(s)</span>
              </span>
              <Pill label={`${p.inactiveDays} j`} color="#fbbf24" icon={Clock} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function DailyReviewWidget({ data, onOpenTask }: { data: CockpitData; onOpenTask: (id: number) => void }) {
  const r = data.dailyReview;
  return (
    <div className="cockpit-panel">
      <div className="review-kpis">
        <div className="review-kpi"><CircleCheck size={15} /><b>{r.completedTasks.length}</b><span>tâche(s) terminée(s)</span></div>
        <div className="review-kpi"><Clock size={15} /><b>{formatMinutes(r.minutesToday)}</b><span>de travail</span></div>
        <div className="review-kpi"><Target size={15} /><b>{r.objectivesReached}/{r.objectivesReached + r.objectivesMissed}</b><span>objectif(s) atteint(s)</span></div>
        <div className="review-kpi"><CalendarClock size={15} /><b>{r.postponedTasks}</b><span>tâche(s) reportée(s)</span></div>
      </div>
      {r.completedTasks.length > 0 && (
        <>
          <div className="mini-section-title mt-12"><CheckCheck size={13} /> Terminées aujourd’hui</div>
          <div className="mini-list">
            {r.completedTasks.map((t) => (
              <button key={t.id} type="button" className="mini-list-row" onClick={() => onOpenTask(t.id)}>
                <CircleCheck size={13} className="success" />
                <span className="grow truncate">{t.name}</span>
                <span className="muted" style={{ fontSize: 11 }}>{t.projectName ?? 'Réception'}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="mini-section-title mt-12"><TrendingUp size={13} /> Projets ayant avancé</div>
      <div className="row wrap gap-6">
        {r.projectsAdvanced.length === 0 && <span className="muted" style={{ fontSize: 12 }}>Aucun projet n’a encore avancé aujourd’hui.</span>}
        {r.projectsAdvanced.map((p) => <Pill key={p.id} label={p.name} color={p.color} />)}
      </div>
      {r.projectsNotAdvanced.length > 0 && (
        <>
          <div className="mini-section-title mt-12"><Pause size={13} /> Sans avancement aujourd’hui</div>
          <div className="row wrap gap-6">
            {r.projectsNotAdvanced.map((p) => <Pill key={p.id} label={p.name} color="#94a3b8" />)}
          </div>
        </>
      )}
      <div className="mini-section-title mt-12"><Flame size={13} /> Prochaines priorités</div>
      <div className="mini-list">
        {r.nextPriorities.slice(0, 3).map((t) => (
          <button key={t.id} type="button" className="mini-list-row" onClick={() => onOpenTask(t.id)}>
            <span className="priority-dot" style={{ backgroundColor: t.priority === 'urgent' ? '#ef4444' : t.priority === 'high' ? '#f59e0b' : '#2dd4bf' }} />
            <span className="grow truncate">{t.name}</span>
            <span className={cx('mini-date', t.isOverdue && 'danger')}>{relativeDayLabel(t.dueDate)}</span>
          </button>
        ))}
        {r.nextPriorities.length === 0 && <span className="muted" style={{ fontSize: 12 }}>Aucune priorité en attente.</span>}
      </div>
    </div>
  );
}

function WeeklyReviewWidget({ data, currency, onOpenTask }: { data: CockpitData; currency: string; onOpenTask: (id: number) => void }) {
  const w = data.weeklyReview;
  return (
    <div className="cockpit-panel weekly-review">
      <div className="review-kpis">
        <div className="review-kpi"><TrendingUp size={15} /><b>{Math.round(w.progressGlobal)} %</b><span>{w.progressDelta >= 0 ? '+' : ''}{w.progressDelta.toFixed(1)} pts cette semaine</span></div>
        <div className="review-kpi"><CircleCheck size={15} /><b>{w.tasksDone}</b><span>tâche(s) terminée(s)</span></div>
        <div className="review-kpi"><TriangleAlert size={15} /><b>{w.tasksOverdue}</b><span>en retard</span></div>
        <div className="review-kpi"><Clock size={15} /><b>{formatMinutes(w.minutesSpent)}</b><span>cette semaine</span></div>
        <div className="review-kpi"><Target size={15} /><b>{formatMoney(w.budgetSpent, currency)}</b><span>dépensés</span></div>
        <div className="review-kpi"><Target size={15} /><b>{w.objectivesReached}/{w.objectivesReached + w.objectivesMissed}</b><span>objectif(s)</span></div>
      </div>
      {w.perProject.length > 0 && (
        <>
          <div className="mini-section-title mt-12">Progression par projet</div>
          <div className="mini-list">
            {w.perProject.slice(0, 5).map((p) => (
              <div key={p.id} className="mini-list-row static">
                <span className="project-dot" style={{ backgroundColor: p.color }} />
                <span className="grow truncate">{p.name}</span>
                <ProgressBar value={p.progress} height={4} className="mini-progress" />
                <span className={cx('mini-value', p.delta > 0 ? 'success' : p.delta < 0 ? 'warning' : 'muted')}>{p.delta > 0 ? '+' : ''}{p.delta.toFixed(1)}</span>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="mini-section-title mt-12">Difficultés & points bloquants</div>
      <div className="mini-list">
        {w.difficulties.slice(0, 3).map((d, i) => (
          <div key={`d-${i}`} className="mini-list-row static">
            <TriangleAlert size={13} className="warning" />
            <span className="grow truncate">{d.title}</span>
            <span className="muted" style={{ fontSize: 11 }}>{d.projectName}</span>
          </div>
        ))}
        {w.blockers.slice(0, 3).map((b, i) => (
          <div key={`b-${i}`} className="mini-list-row static">
            <CircleAlert size={13} className="danger" />
            <span className="grow truncate">{b.title}</span>
            <span className="muted" style={{ fontSize: 11 }}>{b.kind}</span>
          </div>
        ))}
        {w.difficulties.length + w.blockers.length === 0 && <span className="muted" style={{ fontSize: 12 }}>Aucune difficulté ni point bloquant signalé.</span>}
      </div>
      <div className="mini-section-title mt-12">Priorités de la semaine suivante</div>
      <div className="mini-list">
        {w.nextWeekPriorities.map((t) => (
          <button key={t.id} type="button" className="mini-list-row" onClick={() => onOpenTask(t.id)}>
            <span className="project-dot" style={{ backgroundColor: t.projectColor ?? '#64748b' }} />
            <span className="grow truncate">{t.name}</span>
            <span className={cx('mini-date', t.isOverdue && 'danger')}>{relativeDayLabel(t.dueDate)}</span>
          </button>
        ))}
        {w.nextWeekPriorities.length === 0 && <span className="muted" style={{ fontSize: 12 }}>Aucune priorité planifiée pour l’instant.</span>}
      </div>
    </div>
  );
}

function ProductivityWidget({ data, onDetails }: { data: CockpitData; onDetails: () => void }) {
  const p = data.productivity;
  return (
    <div className="cockpit-panel">
      <div className="prod-top">
        <ProgressRing value={p.score} size={112} stroke={10} label={`${p.score}`} sublabel="Score / 100" />
        <div className="grow stack gap-8">
          {p.breakdown.map((b) => (
            <div key={b.key} className="prod-breakdown-row">
              <div className="row-between" style={{ fontSize: 12 }}>
                <span className="soft">{b.label}</span>
                <span className="muted">{b.measurable ? `${Math.round(b.raw)} % × ${b.weight}` : 'Non mesurable'}</span>
              </div>
              <ProgressBar value={b.raw} height={5} color={b.measurable ? 'var(--accent)' : '#64748b'} />
            </div>
          ))}
        </div>
      </div>
      <div className="row-between mt-12">
        <span className="muted" style={{ fontSize: 11.5 }}>
          {p.metrics.tasksDone7} tâche(s) et {p.metrics.activeDays7}/7 jour(s) actif(s) sur 7 jours.
        </span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onDetails}><SlidersHorizontal size={13} /> Détails & pondérations</button>
      </div>
    </div>
  );
}

// ===========================================================================
// Modales du Cockpit
// ===========================================================================
function FlagTaskPicker({ flag, title, onClose, onDone }: { flag: 'isToday' | 'isWeek'; title: string; onClose: () => void; onDone: () => Promise<void> }) {
  const { toast } = useApp();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [initial, setInitial] = useState<Set<number>>(new Set());
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api['tasks.list']()
      .then((list) => {
        setTasks(list);
        const setIds = new Set(list.filter((t) => (flag === 'isToday' ? t.isToday === 1 : t.isWeek === 1)).map((t) => t.id));
        setSelected(new Set(setIds));
        setInitial(new Set(setIds));
      })
      .catch((e) => toast(errText(e), 'error'));
  }, [flag, toast]);

  const filtered = useMemo(() => {
    if (!tasks) return [];
    const q = query.trim().toLowerCase();
    return tasks.filter((t) => !t.archived && (!q || t.name.toLowerCase().includes(q) || (t.projectName ?? '').toLowerCase().includes(q)));
  }, [tasks, query]);

  const toggle = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const added = [...selected].filter((id) => !initial.has(id));
      const removed = [...initial].filter((id) => !selected.has(id));
      if (added.length) await api['tasks.setFlag'](added, flag, true);
      if (removed.length) await api['tasks.setFlag'](removed, flag, false);
      await onDone();
      toast('Sélection enregistrée.', 'success');
      onClose();
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={title}
      subtitle="Cochez les tâches à suivre dans votre Cockpit. Les tâches terminées restent visibles pour le bilan."
      icon={flag === 'isToday' ? Target : CalendarRange}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <span className="left muted" style={{ fontSize: 12 }}>{selected.size} tâche(s) sélectionnée(s)</span>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Annuler</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={saving || !tasks}>{saving ? 'Enregistrement…' : 'Valider la sélection'}</button>
        </>
      }
    >
      <div className="search-box mb-12">
        <Search size={15} />
        <input className="input" placeholder="Rechercher une tâche ou un projet…" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
      </div>
      {!tasks ? (
        <Spinner label="Chargement des tâches…" />
      ) : (
        <div className="picker-list">
          {filtered.length === 0 && <EmptyState compact icon={SquareCheckBig} title="Aucune tâche" text="Créez d’abord des tâches pour les sélectionner." />}
          {filtered.map((t) => {
            const checked = selected.has(t.id);
            return (
              <label key={t.id} className={cx('picker-row', checked && 'selected')}>
                <input type="checkbox" checked={checked} onChange={() => toggle(t.id)} />
                <span className={cx('check-box', checked && 'checked')}>{checked && <Check size={12} />}</span>
                <span className="grow">
                  <span className="picker-title">{t.name}</span>
                  <span className="picker-sub">
                    <span className="project-dot" style={{ backgroundColor: t.projectColor ?? '#64748b' }} />
                    {t.projectName ?? 'Boîte de réception'} · {taskStatusLabel(t.status)} · {relativeDayLabel(t.dueDate)}
                  </span>
                </span>
                <PriorityBadge priority={t.priority} />
              </label>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

function ProductivityModal({ result, onClose, onSaved }: { result: ProductivityResult; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useApp();
  const [weights, setWeights] = useState<ProductivityWeights>({ ...result.weights });
  const [saving, setSaving] = useState(false);
  const totalWeight = Object.values(weights).reduce((s, v) => s + (Number(v) || 0), 0);

  const save = async () => {
    setSaving(true);
    try {
      await api['settings.update']({ productivityWeights: { tasks: Number(weights.tasks) || 0, objectives: Number(weights.objectives) || 0, timeEfficiency: Number(weights.timeEfficiency) || 0, regularity: Number(weights.regularity) || 0, deadlines: Number(weights.deadlines) || 0 } });
      toast('Pondérations de productivité enregistrées.', 'success');
      await onSaved();
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Indicateur de productivité"
      subtitle="Un score transparent, calculé uniquement à partir de vos données réelles sur les 7 derniers jours."
      icon={Zap}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <span className="left muted" style={{ fontSize: 12 }}>Total des poids : <b className="soft">{totalWeight}</b> — les critères sans données sont exclus et les poids redistribués proportionnellement.</span>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Fermer</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={saving || totalWeight <= 0}>Enregistrer les pondérations</button>
        </>
      }
    >
      <div className="prod-modal-top">
        <ProgressRing value={result.score} size={130} stroke={11} label={`${result.score}`} sublabel="Score / 100" />
        <div className="info-box grow">
          <Activity size={16} />
          <div>
            <b>Formule du score :</b> moyenne pondérée des critères mesurables. Pour chaque critère : note brute sur 100 × poids. Le total est divisé par la somme des poids des critères mesurables, puis multiplié par 100.
            <div className="mt-8">
              Exemple : si seuls « Tâches terminées » (25) et « Régularité » (20) sont mesurables, leurs notes sont divisées par 45 et non par 100.
            </div>
          </div>
        </div>
      </div>

      <div className="table-wrap mt-16">
        <table className="table">
          <thead>
            <tr>
              <th>Critère</th>
              <th>Note brute</th>
              <th>Poids</th>
              <th>Contribution</th>
              <th>Calcul détaillé</th>
            </tr>
          </thead>
          <tbody>
            {result.breakdown.map((b) => (
              <tr key={b.key}>
                <td><span className="cell-main">{b.label}</span></td>
                <td>
                  {b.measurable ? (
                    <div style={{ minWidth: 100 }}>
                      <ProgressBar value={b.raw} height={6} showLabel />
                    </div>
                  ) : (
                    <span className="muted">Non mesurable</span>
                  )}
                </td>
                <td style={{ width: 92 }}>
                  <input
                    className="input input-sm"
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    value={weights[b.key as keyof ProductivityWeights] ?? 0}
                    onChange={(e) => setWeights((w) => ({ ...w, [b.key]: Math.max(0, Number(e.target.value) || 0) }))}
                  />
                </td>
                <td className="num">{b.measurable && totalWeight > 0 ? `${((Number(weights[b.key as keyof ProductivityWeights] ?? 0) * b.raw) / totalWeight).toFixed(1)} pts` : '—'}</td>
                <td style={{ fontSize: 12, color: 'var(--text-muted)', maxWidth: 300 }}>{b.explanation}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid-auto-sm mt-16">
        <div className="review-kpi"><SquareCheckBig size={15} /><b>{result.metrics.tasksDone7}</b><span>tâche(s) terminée(s) sur 7 jours</span></div>
        <div className="review-kpi"><Target size={15} /><b>{result.metrics.objectivesDone}/{result.metrics.objectivesTotal}</b><span>objectif(s) atteint(s)</span></div>
        <div className="review-kpi"><Clock size={15} /><b>{formatMinutes(result.metrics.minutesActual7)}</b><span>de temps pointé sur 7 jours</span></div>
        <div className="review-kpi"><Activity size={15} /><b>{result.metrics.activeDays7}/7</b><span>jour(s) actif(s)</span></div>
      </div>
    </Modal>
  );
}

void DEFAULT_HEALTH_RULES;
void addDays;
void clamp;
void priorityLabel;
