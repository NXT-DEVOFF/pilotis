import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { AppContext } from './context';
import type { AppContextValue, ConfirmOptions, NavParams, PageId, TaskModalState, ToastKind } from './context';
import { api, bootTheme, errText } from './api';
import type { AppSettings, BootstrapData, KanbanColumn, TaskInput, TimeEntry } from '@shared/types';
import { Layout, BrandLogo } from './components/Layout';
import { ConfirmModal, Modal, Spinner, ToastHost } from './components/ui';
import { TaskModal } from './components/TaskModal';
import { SearchPalette } from './components/SearchPalette';
import { AuthScreen } from './components/AuthScreen';
import { CockpitPage } from './pages/CockpitPage';
// Pages chargées à la demande : le démarrage ne télécharge et n'analyse que le Cockpit.
const ProjectsPage = React.lazy(() => import('./pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage })));
const ProjectCreatePage = React.lazy(() => import('./pages/ProjectCreatePage').then((m) => ({ default: m.ProjectCreatePage })));
const TasksPage = React.lazy(() => import('./pages/TasksPage').then((m) => ({ default: m.TasksPage })));
const PlanningPage = React.lazy(() => import('./pages/PlanningPage').then((m) => ({ default: m.PlanningPage })));
const CalendarPage = React.lazy(() => import('./pages/CalendarPage').then((m) => ({ default: m.CalendarPage })));
const KanbanPage = React.lazy(() => import('./pages/KanbanPage').then((m) => ({ default: m.KanbanPage })));
const GanttPage = React.lazy(() => import('./pages/GanttPage').then((m) => ({ default: m.GanttPage })));
const GoalsPage = React.lazy(() => import('./pages/GoalsPage').then((m) => ({ default: m.GoalsPage })));
const TimePage = React.lazy(() => import('./pages/TimePage').then((m) => ({ default: m.TimePage })));
const BudgetPage = React.lazy(() => import('./pages/BudgetPage').then((m) => ({ default: m.BudgetPage })));
const DocumentsPage = React.lazy(() => import('./pages/DocumentsPage').then((m) => ({ default: m.DocumentsPage })));
const NotesPage = React.lazy(() => import('./pages/NotesPage').then((m) => ({ default: m.NotesPage })));
const NotificationsPage = React.lazy(() => import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const ArchivesPage = React.lazy(() => import('./pages/ArchivesPage').then((m) => ({ default: m.ArchivesPage })));

interface ToastItem { id: number; message: string; kind: string }

const ALT_PAGES: PageId[] = ['cockpit', 'dashboard', 'projects', 'project-create', 'tasks', 'planning', 'calendar', 'kanban', 'gantt'];
const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const MonochromeScene = React.lazy(() => import('./components/ThreeScene').then((m) => ({ default: m.MonochromeScene })));
const DashboardPage = React.lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const ProjectDetailPage = React.lazy(() => import('./pages/ProjectDetailPage').then((m) => ({ default: m.ProjectDetailPage })));
const ProductivityPage = React.lazy(() => import('./pages/ProductivityPage').then((m) => ({ default: m.ProductivityPage })));
const ReportsPage = React.lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const AutomationsPage = React.lazy(() => import('./pages/AutomationsPage').then((m) => ({ default: m.AutomationsPage })));
const SettingsPage = React.lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

function Splash({ error, onRetry, onSceneReady }: { error?: string; onRetry?: () => void; onSceneReady?: () => void }) {
  return (
    <div className="splash-screen">
      <div className="splash-scene">
        <React.Suspense fallback={<div className="scene3d scene3d-splash" aria-hidden="true" />}>
          <MonochromeScene variant="splash" onReady={onSceneReady} />
        </React.Suspense>
      </div>
      <motion.div
        className="splash-content"
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: EASE }}
      >
        <div className="splash-brandline">
          <BrandLogo size={48} />
          <span className="splash-wordmark">Pilotage de projets</span>
        </div>
        <h1>Pilotis</h1>
        <p className="splash-tagline">Un espace de travail sobre et précis pour conduire vos projets, partout depuis votre compte.</p>
        <div className="splash-rule" />
        {error ? (
          <>
            <div className="danger-box splash-error" style={{ textAlign: 'left' }}>{error}</div>
            <button type="button" className="btn btn-primary mt-16" onClick={onRetry}>Réessayer</button>
          </>
        ) : (
          <div className="splash-loader"><span className="spinner" /> <span>Initialisation de votre espace de travail…</span></div>
        )}
      </motion.div>
      <div className="splash-foot">Pilotis · Édition monochrome · Synchronisation par compte</div>
    </div>
  );
}

function ShortcutsModal({ onClose }: { onClose: () => void }) {
  const groups: { title: string; items: { keys: string[]; label: string }[] }[] = [
    {
      title: 'Navigation',
      items: [
        { keys: ['Ctrl', 'K'], label: 'Ouvrir la recherche globale' },
        { keys: ['Alt', '1'], label: 'Cockpit' },
        { keys: ['Alt', '2'], label: 'Tableau de bord' },
        { keys: ['Alt', '3'], label: 'Mes projets' },
        { keys: ['Alt', '4'], label: 'Création de projet' },
        { keys: ['Alt', '5'], label: 'Tâches' },
        { keys: ['Alt', '6'], label: 'Planning' },
        { keys: ['Alt', '7'], label: 'Calendrier' },
        { keys: ['Alt', '8'], label: 'Kanban' },
        { keys: ['Alt', '9'], label: 'Diagramme de Gantt' },
      ],
    },
    {
      title: 'Actions',
      items: [
        { keys: ['Ctrl', 'Maj', 'N'], label: 'Nouvelle tâche' },
        { keys: ['Ctrl', 'Maj', 'P'], label: 'Nouveau projet' },
        { keys: ['Ctrl', '/'], label: 'Afficher cette aide' },
        { keys: ['F11'], label: 'Basculer en plein écran' },
        { keys: ['Échap'], label: 'Fermer une fenêtre, un menu ou la recherche' },
        { keys: ['Entrée'], label: 'Valider un formulaire ou une recherche' },
      ],
    },
  ];
  return (
    <Modal
      title="Raccourcis clavier"
      subtitle="Travaillez plus vite avec les raccourcis intégrés de Pilotis."
      icon={Keyboard}
      size="md"
      onClose={onClose}
      footer={<button type="button" className="btn btn-primary" onClick={onClose}>Fermer</button>}
    >
      <div className="grid-2 gap-18">
        {groups.map((g) => (
          <div key={g.title}>
            <div className="mini-section-title" style={{ marginTop: 0 }}>{g.title}</div>
            <div className="shortcut-list">
              {g.items.map((it) => (
                <div key={it.label} className="shortcut-row">
                  <span>{it.label}</span>
                  <span className="shortcut-keys">{it.keys.map((k) => <kbd key={k}>{k}</kbd>)}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="widget-note mt-12">Les raccourcis actifs n’utilisent que les combinaisons compatibles avec Windows. Les raccourcis de navigation Alt+1 à Alt+9 suivent l’ordre des rubriques principales dans la barre latérale.</p>
    </Modal>
  );
}

export function App() {
  const [boot, setBoot] = useState<BootstrapData | null>(null);
  const [bootError, setBootError] = useState('');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [columns, setColumnsState] = useState<KanbanColumn[]>([]);
  const [activeTimer, setActiveTimerState] = useState<TimeEntry | null>(null);
  const [unread, setUnread] = useState(0);
  const [projectsLite, setProjectsLite] = useState<BootstrapData['projectsLite']>([]);
  const [dataVersion, setDataVersion] = useState(0);
  const [page, setPage] = useState<PageId>('cockpit');
  const [params, setParams] = useState<NavParams>({});
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [projectTab, setProjectTab] = useState('overview');
  const [taskModal, setTaskModal] = useState<TaskModalState | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // Préférence locale (non synchronisée) : interface simplifiée par défaut, options avancées masquées.
  const [advancedMode, setAdvancedModeState] = useState<boolean>(() => {
    try { return window.localStorage.getItem('pilotis.advancedMode') === '1'; } catch { return false; }
  });
  const setAdvancedMode = useCallback((value: boolean) => {
    setAdvancedModeState(value);
    try { window.localStorage.setItem('pilotis.advancedMode', value ? '1' : '0'); } catch { /* préférence non persistée */ }
  }, []);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmOptions, setConfirmOptions] = useState<ConfirmOptions | null>(null);
  const confirmResolver = useRef<((v: boolean) => void) | null>(null);
  const toastIdRef = useRef(0);
  const firstBootRef = useRef(true);
  const sceneReadyRef = useRef(false);
  const sceneReadyWaiters = useRef<(() => void)[]>([]);
  const markSceneReady = useCallback(() => {
    sceneReadyRef.current = true;
    sceneReadyWaiters.current.splice(0).forEach((resolve) => resolve());
  }, []);
  const pageRef = useRef(page);
  pageRef.current = page;
  const bootRef = useRef(boot);
  bootRef.current = boot;

  const applyBootstrap = useCallback((b: BootstrapData) => {
    setBoot(b);
    setSettings(b.settings);
    setColumnsState(b.columns);
    setActiveTimerState(b.activeTimer);
    setUnread(b.unreadNotifications);
    setProjectsLite(b.projectsLite);
    bootTheme(b.settings);
  }, []);

  const loadBoot = useCallback(async () => {
    try {
      setBootError('');
      // L’écran d’accueil reste affiché jusqu’à ce que la scène 3D soit prête (700 ms minimum, 1 200 ms maximum).
      let splashDelay: Promise<void> = Promise.resolve();
      if (firstBootRef.current) {
        const minDelay = new Promise<void>((resolve) => window.setTimeout(resolve, 700));
        const sceneReady = sceneReadyRef.current
          ? Promise.resolve()
          : new Promise<void>((resolve) => sceneReadyWaiters.current.push(resolve));
        const cap = new Promise<void>((resolve) => window.setTimeout(resolve, 1200));
        splashDelay = Promise.all([minDelay, Promise.race([sceneReady, cap])]).then(() => undefined);
      }
      const [b] = await Promise.all([api.bootstrap(), splashDelay]);
      firstBootRef.current = false;
      applyBootstrap(b);
    } catch (e) {
      firstBootRef.current = false;
      setBootError(errText(e));
    }
  }, [applyBootstrap]);

  useEffect(() => {
    void loadBoot();
  }, [loadBoot]);

  // Applique le thème, la couleur d'accent et la densité dès qu'ils changent.
  useEffect(() => {
    if (settings) bootTheme(settings);
  }, [settings]);

  const reloadBootstrap = useCallback(async () => {
    const b = await api.bootstrap();
    applyBootstrap(b);
  }, [applyBootstrap]);

  const refresh = useCallback(async () => {
    try {
      await reloadBootstrap();
    } catch (e) {
      toastRef.current?.(errText(e), 'error');
    }
    setDataVersion((v) => v + 1);
  }, [reloadBootstrap]);

  const toast = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = ++toastIdRef.current;
    setToasts((list) => [...list.slice(-3), { id, message, kind }]);
    window.setTimeout(() => {
      setToasts((list) => list.filter((t) => t.id !== id));
    }, kind === 'error' ? 7000 : 4200);
  }, []);
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const navigate = useCallback((nextPage: PageId, nextParams: NavParams = {}) => {
    setSelectedProjectId(null);
    setProjectTab('overview');
    setPage(nextPage);
    setParams(nextParams);
    setSearchOpen(false);
    setTaskModal(null);
  }, []);

  const openProject = useCallback((id: number, tab = 'overview') => {
    setSelectedProjectId(id);
    setProjectTab(tab);
    setPage('projects');
    setParams({});
    setSearchOpen(false);
  }, []);

  const closeProject = useCallback(() => {
    setSelectedProjectId(null);
    setProjectTab('overview');
    setPage('projects');
    setParams({});
  }, []);

  const applySettings = useCallback((next: AppSettings) => {
    setSettings(next);
    bootTheme(next);
    setBoot((b) => (b ? { ...b, settings: next } : b));
  }, []);

  const setColumns = useCallback((cols: KanbanColumn[]) => setColumnsState(cols), []);
  const setActiveTimer = useCallback((t: TimeEntry | null) => setActiveTimerState(t), []);
  const openTaskModal = useCallback((taskId: number | null, prefill?: Partial<TaskInput>) => {
    setSearchOpen(false);
    setTaskModal({ taskId, prefill });
  }, []);
  const closeTaskModal = useCallback(() => setTaskModal(null), []);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  const openShortcuts = useCallback(() => setShortcutsOpen(true), []);

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      confirmResolver.current = resolve;
      setConfirmOptions(options);
    });
  }, []);
  const resolveConfirm = (value: boolean) => {
    const r = confirmResolver.current;
    confirmResolver.current = null;
    setConfirmOptions(null);
    r?.(value);
  };

  // Événements du processus principal : clic sur notification Windows, etc.
  useEffect(() => {
    if (!window.pilotis?.onNavigate) return;
    const offNav = window.pilotis.onNavigate((p) => {
      const target = p as PageId;
      if (target === 'notifications' || target === 'cockpit' || target === 'projects' || target === 'tasks') {
        setSelectedProjectId(null);
        setProjectTab('overview');
        setPage(target);
        setParams({});
        setTaskModal(null);
        setSearchOpen(false);
      }
    });
    const offRefresh = window.pilotis.onRefresh(() => {
      void refresh();
    });
    const offAccount = window.pilotis.onAccount?.((state) => {
      const prev = bootRef.current;
      if (!prev) return;
      if (Boolean(prev.account?.signedIn) !== Boolean(state.signedIn)) {
        // Session expirée ou compte changé : on recharge tout l’état de l’application.
        void loadBoot();
        return;
      }
      setBoot((b) => (b ? { ...b, account: state } : b));
    });
    return () => {
      offNav?.();
      offRefresh?.();
      offAccount?.();
    };
  }, [refresh, loadBoot]);

  // Raccourcis clavier globaux
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable));
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
        return;
      }
      if (e.key === 'F11') return; // géré par le processus principal
      if (typing) return;
      if (mod && e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        openTaskModal(null, selectedProjectId != null ? { projectId: selectedProjectId } : undefined);
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        navigate('project-create');
        return;
      }
      if (mod && e.key === '/') {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      if (e.altKey && !mod && !e.shiftKey && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (ALT_PAGES[idx]) {
          e.preventDefault();
          navigate(ALT_PAGES[idx]);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, openTaskModal, selectedProjectId]);

  // Remonter la page à chaque navigation
  useEffect(() => {
    document.getElementById('page-scroll')?.scrollTo({ top: 0 });
  }, [page, selectedProjectId, projectTab]);

  // Rafraîchit périodiquement le seul compteur de notifications (requête légère, fenêtre visible uniquement).
  // Le chronomètre est mis à jour localement par l'interface et les changements distants arrivent par « onRefresh ».
  const signedIn = Boolean(boot?.account?.signedIn);
  useEffect(() => {
    if (!signedIn) return;
    const refreshUnread = () => {
      if (document.hidden) return;
      api['notifications.unreadCount']()
        .then((count) => setUnread((prev) => (prev === count ? prev : count)))
        .catch(() => {});
    };
    const id = window.setInterval(refreshUnread, 60000);
    return () => window.clearInterval(id);
  }, [signedIn]);

  if (!boot || !settings) {
    return <Splash error={bootError || undefined} onRetry={() => { setBootError(''); void loadBoot(); }} onSceneReady={markSceneReady} />;
  }

  if (!boot.account?.signedIn) {
    return (
      <MotionConfig reducedMotion="user">
        <AuthScreen
          account={boot.account}
          onDone={async () => {
            setPage('cockpit');
            setParams({});
            setSelectedProjectId(null);
            setProjectTab('overview');
            setTaskModal(null);
            setSearchOpen(false);
            await loadBoot();
            setDataVersion((v) => v + 1);
          }}
        />
      </MotionConfig>
    );
  }

  const ctx: AppContextValue = {
    page,
    params,
    navigate,
    selectedProjectId,
    projectTab,
    openProject,
    closeProject,
    boot,
    settings,
    columns,
    activeTimer,
    unread,
    projectsLite,
    dataVersion,
    refresh,
    reloadBootstrap,
    applySettings,
    setColumns,
    setActiveTimer,
    taskModal,
    openTaskModal,
    closeTaskModal,
    openSearch,
    closeSearch,
    toast,
    confirm,
    openShortcuts,
    advancedMode,
    setAdvancedMode,
  };

  const renderPage = () => {
    switch (page) {
      case 'cockpit': return <CockpitPage />;
      case 'dashboard': return <DashboardPage />;
      case 'projects': return selectedProjectId != null ? <ProjectDetailPage /> : <ProjectsPage />;
      case 'project-create': return <ProjectCreatePage />;
      case 'tasks': return <TasksPage />;
      case 'planning': return <PlanningPage />;
      case 'calendar': return <CalendarPage />;
      case 'kanban': return <KanbanPage />;
      case 'gantt': return <GanttPage />;
      case 'goals': return <GoalsPage />;
      case 'time': return <TimePage />;
      case 'budget': return <BudgetPage />;
      case 'documents': return <DocumentsPage />;
      case 'notes': return <NotesPage />;
      case 'productivity': return <ProductivityPage />;
      case 'reports': return <ReportsPage />;
      case 'automations': return <AutomationsPage />;
      case 'notifications': return <NotificationsPage />;
      case 'archives': return <ArchivesPage />;
      case 'settings': return <SettingsPage />;
      default: return <CockpitPage />;
    }
  };

  const pageKey = selectedProjectId != null ? `project-${selectedProjectId}` : page;

  return (
    <MotionConfig reducedMotion="user">
      <AppContext.Provider value={ctx}>
      <Layout>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={pageKey}
            className="page-motion"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
            transition={{ duration: 0.2, ease: EASE }}
          >
            <React.Suspense fallback={<div className="page-container"><Spinner label="Chargement de la page…" /></div>}>
              {renderPage()}
            </React.Suspense>
          </motion.div>
        </AnimatePresence>
      </Layout>
      {taskModal && (
        <TaskModal
          key={`${taskModal.taskId ?? 'new'}-${JSON.stringify(taskModal.prefill ?? {})}-${taskModal.taskId ?? 0}`}
        />
      )}
      {searchOpen && <SearchPalette key="search" />}
      {shortcutsOpen && <ShortcutsModal onClose={() => setShortcutsOpen(false)} />}
      <ConfirmModal
        open={confirmOptions !== null}
        title={confirmOptions?.title ?? ''}
        message={confirmOptions?.message ?? ''}
        confirmLabel={confirmOptions?.confirmLabel}
        cancelLabel={confirmOptions?.cancelLabel}
        danger={confirmOptions?.danger}
        onConfirm={() => resolveConfirm(true)}
        onCancel={() => resolveConfirm(false)}
      />
      <ToastHost toasts={toasts} onDismiss={(id) => setToasts((list) => list.filter((t) => t.id !== id))} />
      </AppContext.Provider>
    </MotionConfig>
  );
}
