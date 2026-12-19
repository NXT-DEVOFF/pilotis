import { createContext, useContext } from 'react';
import type { AppSettings, BootstrapData, KanbanColumn, TaskInput, TimeEntry } from '@shared/types';

export type PageId =
  | 'cockpit'
  | 'dashboard'
  | 'projects'
  | 'project-create'
  | 'tasks'
  | 'planning'
  | 'calendar'
  | 'kanban'
  | 'gantt'
  | 'goals'
  | 'time'
  | 'budget'
  | 'documents'
  | 'notes'
  | 'productivity'
  | 'reports'
  | 'automations'
  | 'notifications'
  | 'archives'
  | 'settings';

export interface NavParams {
  projectId?: number;
  taskId?: number;
  filter?: string;
  create?: boolean;
  tab?: string;
  templateId?: number;
}

export interface TaskModalState {
  taskId: number | null;
  prefill?: Partial<TaskInput>;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export type ToastKind = 'success' | 'error' | 'info' | 'warning';

export interface AppContextValue {
  page: PageId;
  params: NavParams;
  navigate: (page: PageId, params?: NavParams) => void;
  selectedProjectId: number | null;
  projectTab: string;
  openProject: (id: number, tab?: string) => void;
  closeProject: () => void;
  boot: BootstrapData;
  settings: AppSettings;
  columns: KanbanColumn[];
  activeTimer: TimeEntry | null;
  unread: number;
  projectsLite: BootstrapData['projectsLite'];
  dataVersion: number;
  refresh: () => Promise<void>;
  reloadBootstrap: () => Promise<void>;
  applySettings: (settings: AppSettings) => void;
  setColumns: (columns: KanbanColumn[]) => void;
  setActiveTimer: (timer: TimeEntry | null) => void;
  taskModal: TaskModalState | null;
  openTaskModal: (taskId: number | null, prefill?: Partial<TaskInput>) => void;
  closeTaskModal: () => void;
  openSearch: () => void;
  closeSearch: () => void;
  toast: (message: string, kind?: ToastKind) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  openShortcuts: () => void;
  advancedMode: boolean;
  setAdvancedMode: (value: boolean) => void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('Contexte applicatif indisponible.');
  return ctx;
}
