import React, { useEffect, useState } from 'react';
import {
  Archive,
  Bell,
  CalendarDays,
  CalendarRange,
  ChartColumnBig,
  ChartGantt,
  ChartLine,
  ChevronDown,
  FileText,
  FolderKanban,
  FolderPlus,
  LayoutDashboard,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  SquareCheckBig,
  SquareKanban,
  StickyNote,
  Sun,
  Target,
  Timer,
  Wallet,
  Workflow,
  Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { motion } from 'framer-motion';
import { useApp } from '../context';
import type { PageId } from '../context';
import { api, errText } from '../api';
import { accountInitial, accountName, syncPhaseLabel } from '../lib/account';
import { formatTimer } from '@shared/date';
import { liveElapsed, useNow } from '../lib/hooks';
import { cx } from './ui';

interface NavItem {
  id: PageId;
  label: string;
  icon: LucideIcon;
  badge?: 'unread';
}

// Rubriques essentielles, toujours visibles dans la barre latérale.
export const ESSENTIAL_NAV: NavItem[] = [
  { id: 'cockpit', label: 'Cockpit', icon: LayoutDashboard },
  { id: 'projects', label: 'Mes projets', icon: FolderKanban },
  { id: 'tasks', label: 'Tâches', icon: SquareCheckBig },
  { id: 'planning', label: 'Planning', icon: CalendarRange },
  { id: 'settings', label: 'Paramètres', icon: Settings },
];

// Rubriques avancées, révélées par le bouton « Options avancées » (ou quand la page active en fait partie).
export const ADVANCED_NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: 'Pilotage',
    items: [
      { id: 'dashboard', label: 'Tableau de bord', icon: ChartColumnBig },
      { id: 'project-create', label: 'Création de projet', icon: FolderPlus },
    ],
  },
  {
    label: 'Travail',
    items: [
      { id: 'goals', label: 'Objectifs et jalons', icon: Target },
      { id: 'calendar', label: 'Calendrier', icon: CalendarDays },
      { id: 'kanban', label: 'Kanban', icon: SquareKanban },
      { id: 'gantt', label: 'Diagramme de Gantt', icon: ChartGantt },
    ],
  },
  {
    label: 'Suivi & ressources',
    items: [
      { id: 'time', label: 'Suivi du temps', icon: Timer },
      { id: 'budget', label: 'Budget et finances', icon: Wallet },
      { id: 'documents', label: 'Documents', icon: FileText },
      { id: 'notes', label: 'Notes et idées', icon: StickyNote },
    ],
  },
  {
    label: 'Analyse & système',
    items: [
      { id: 'productivity', label: 'Productivité', icon: Zap },
      { id: 'reports', label: 'Rapports et statistiques', icon: ChartLine },
      { id: 'automations', label: 'Automatisations', icon: Workflow },
      { id: 'notifications', label: 'Notifications', icon: Bell, badge: 'unread' },
      { id: 'archives', label: 'Archives', icon: Archive },
    ],
  },
];

export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  { label: 'Essentiel', items: ESSENTIAL_NAV },
  ...ADVANCED_NAV_GROUPS,
];

const ADVANCED_PAGE_IDS = new Set<PageId>(ADVANCED_NAV_GROUPS.flatMap((g) => g.items.map((i) => i.id)));

export const PAGE_LABELS: Record<PageId, string> = NAV_GROUPS.flatMap((g) => g.items).reduce(
  (acc, item) => ({ ...acc, [item.id]: item.label }),
  {} as Record<PageId, string>,
);

export function BrandLogo({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className="brand-logo" aria-hidden="true">
      <rect x="2" y="2" width="60" height="60" rx="16" fill="currentColor" />
      <rect x="16" y="34" width="7.5" height="15" rx="3.75" fill="var(--paper)" opacity="0.55" />
      <rect x="28.25" y="25" width="7.5" height="24" rx="3.75" fill="var(--paper)" opacity="0.8" />
      <rect x="40.5" y="16" width="7.5" height="33" rx="3.75" fill="var(--paper)" />
      <circle cx="44.25" cy="11.5" r="2.6" fill="var(--paper)" />
    </svg>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const app = useApp();
  const [collapsed, setCollapsed] = useState(false);
  const {
    page,
    selectedProjectId,
    activeTimer,
    unread,
    projectsLite,
    settings,
    navigate,
    openTaskModal,
    openSearch,
    applySettings,
    toast,
    boot,
    advancedMode,
    setAdvancedMode,
  } = app;
  const account = boot.account;

  const activeProject = selectedProjectId != null ? projectsLite.find((p) => p.id === selectedProjectId) : null;
  const title = activeProject ? activeProject.name : PAGE_LABELS[page] ?? 'Pilotis';
  const running = Boolean(activeTimer?.isRunning);
  const now = useNow(running, 1000);
  const timerSec = liveElapsed(activeTimer, now);

  // La section avancée s'ouvre quand la page active en fait partie (raccourci clavier, recherche, notification…)
  // et quand le mode complet est activé ; le bouton « Options avancées » la replie ou la déplie toujours.
  const advancedActive = selectedProjectId == null && ADVANCED_PAGE_IDS.has(page);
  const [navAdvancedOpen, setNavAdvancedOpen] = useState(() => advancedMode || advancedActive);
  // Ouverture automatique à l'arrivée sur une page avancée, ou quand le mode complet est activé ;
  // le passage à false ne force jamais la réouverture (le bouton peut donc toujours replier).
  useEffect(() => {
    if (advancedActive) setNavAdvancedOpen(true);
  }, [advancedActive, page, selectedProjectId]);
  useEffect(() => {
    if (advancedMode) setNavAdvancedOpen(true);
  }, [advancedMode]);
  const toggleAdvancedNav = () => {
    if (navAdvancedOpen) {
      setNavAdvancedOpen(false);
      setAdvancedMode(false);
    } else {
      setNavAdvancedOpen(true);
      setAdvancedMode(true);
    }
  };

  const toggleTheme = async () => {
    try {
      const next = await api['settings.update']({ theme: settings.theme === 'dark' ? 'light' : 'dark' });
      applySettings(next);
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const renderNavItem = (item: NavItem) => {
    const Icon = item.icon;
    const active = !selectedProjectId && page === item.id;
    return (
      <button key={item.id} type="button" className={cx('nav-item', active && 'active')} onClick={() => navigate(item.id)} title={item.label} aria-current={active ? 'page' : undefined}>
        {active && (
          <motion.span
            layoutId="nav-active"
            className="nav-active-bg"
            transition={{ type: 'spring', stiffness: 540, damping: 42, mass: 0.8 }}
          />
        )}
        <Icon size={17} />
        <span className="nav-label">{item.label}</span>
        {item.badge === 'unread' && unread > 0 && <span className="nav-badge danger">{unread > 99 ? '99+' : unread}</span>}
      </button>
    );
  };

  return (
    <div className={cx('app-shell', collapsed && 'collapsed')}>
      <aside className="sidebar">
        <div className="brand">
          <BrandLogo size={40} />
          <div className="brand-text">
            <div className="brand-name">Pilotis</div>
            <div className="brand-sub">Pilotage de projets</div>
          </div>
        </div>
        <nav className="nav-scroll" aria-label="Navigation principale">
          <div className="nav-section-label">Essentiel</div>
          {ESSENTIAL_NAV.map(renderNavItem)}
          <button
            type="button"
            className={cx('nav-item', 'nav-advanced-toggle', navAdvancedOpen && 'is-open')}
            aria-expanded={navAdvancedOpen}
            aria-controls={navAdvancedOpen ? 'nav-advanced' : undefined}
            onClick={toggleAdvancedNav}
            title={navAdvancedOpen ? 'Masquer les options avancées' : 'Afficher les options avancées'}
          >
            <SlidersHorizontal size={17} />
            <span className="nav-label">Options avancées</span>
            <ChevronDown size={15} className="nav-chevron" />
          </button>
          {navAdvancedOpen && (
            <div id="nav-advanced" className="nav-advanced-groups">
              {ADVANCED_NAV_GROUPS.map((group) => (
                <div key={group.label}>
                  <div className="nav-section-label">{group.label}</div>
                  {group.items.map(renderNavItem)}
                </div>
              ))}
            </div>
          )}
        </nav>
        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-footer-account"
            onClick={() => navigate('settings', { tab: 'account' })}
            title="Compte et synchronisation"
            aria-label="Ouvrir le compte et la synchronisation"
          >
            <div className="sidebar-footer-avatar">{accountInitial(account?.user)}</div>
            <div className="sidebar-footer-text">
              <b>{accountName(account?.user)}</b>
              <span className="sidebar-footer-status">
                <span className={cx('sync-dot', `sync-${account?.phase ?? 'signed_out'}`)} /> {syncPhaseLabel(account?.phase)} · v{boot.config.version}
              </span>
            </div>
          </button>
          <button type="button" className="sidebar-foot-btn" onClick={() => setCollapsed((v) => !v)} title={collapsed ? 'Déplier le menu' : 'Réduire le menu'} aria-label="Réduire ou déplier le menu">
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            <span>Réduire</span>
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <span className="topbar-crumb">Pilotis</span>
            <span className="topbar-crumb">/</span>
            {activeProject && (
              <>
                <span className="topbar-crumb">Projets</span>
                <span className="topbar-crumb">/</span>
              </>
            )}
            <span className="topbar-title">{title}</span>
            <button type="button" className="topbar-search" onClick={openSearch} aria-label="Recherche globale">
              <Search size={15} />
              <span>Rechercher projets, tâches, notes…</span>
              <kbd>Ctrl K</kbd>
            </button>
          </div>
          <div className="topbar-actions">
            {activeTimer && (
              <button
                type="button"
                className={cx('timer-chip', running && 'running')}
                onClick={() => navigate('time')}
                title="Ouvrir le suivi du temps"
              >
                <span className="timer-dot" />
                <span className="timer-time">{formatTimer(timerSec)}</span>
                <span className="timer-task">{activeTimer.isPaused ? 'En pause' : activeTimer.taskName || activeTimer.projectName || activeTimer.description || 'Session'}</span>
              </button>
            )}
            <button type="button" className="btn btn-primary btn-sm" onClick={() => openTaskModal(null, selectedProjectId ? { projectId: selectedProjectId } : {})}>
              <Plus size={15} /> Nouvelle tâche
            </button>
            <div className="topbar-divider" />
            <button type="button" className="icon-btn notif-btn" onClick={() => navigate('notifications')} title="Notifications" aria-label="Notifications">
              <Bell size={18} />
              {unread > 0 && <span className="notif-count">{unread > 99 ? '99+' : unread}</span>}
            </button>
            <button type="button" className="icon-btn" onClick={toggleTheme} title={settings.theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre'} aria-label="Changer de thème">
              {settings.theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </header>
        <main className="page-scroll" id="page-scroll">
          {children}
        </main>
      </div>
    </div>
  );
}
