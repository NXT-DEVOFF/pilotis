import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_COCKPIT_LAYOUT,
  DEFAULT_HEALTH_RULES,
  DEFAULT_LAYOUT_ID,
  DEFAULT_PRODUCTIVITY_WEIGHTS,
  KANBAN_COLORS,
  PHASE_COLORS,
} from '../shared/constants';
import { nowIso } from '../shared/date';
import type { AppSettings, ProjectTemplateData, TaskTemplateData } from '../shared/types';

const JSON_COLUMNS = new Set([
  'tags',
  'custom_fields',
  'checklist',
  'trigger_config',
  'condition_config',
  'action_config',
  'filters',
  'data',
]);

export function camelToSnake(key: string): string {
  return key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
}

export function snakeToCamel(key: string): string {
  return key.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
}

function mapRow(row: Record<string, any>): any {
  if (!row) return row;
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(row)) {
    const camel = snakeToCamel(key);
    if (JSON_COLUMNS.has(key) && typeof value === 'string') {
      try {
        out[camel] = JSON.parse(value);
      } catch {
        out[camel] = value;
      }
    } else {
      out[camel] = value;
    }
  }
  return out;
}

function serializeValue(column: string, value: any): any {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (JSON_COLUMNS.has(column)) return JSON.stringify(value ?? (column === 'tags' || column === 'checklist' ? [] : {}));
  if (Array.isArray(value) || (typeof value === 'object' && !(value instanceof Date))) return JSON.stringify(value);
  return value;
}

export function defaultSettings(): AppSettings {
  return {
    theme: 'light',
    accent: 'teal',
    density: 'comfortable',
    currency: 'EUR',
    dateFormat: 'dd/MM/yyyy',
    weekStart: 1,
    defaultProgressMode: 'weighted',
    inactivityDays: 7,
    autoBackup: true,
    autoBackupFrequencyHours: 24,
    autoBackupKeep: 10,
    windowsNotifications: true,
    notificationDueDays: 2,
    notificationBudgetWarn: 80,
    automationIntervalMin: 5,
    healthRules: { ...DEFAULT_HEALTH_RULES },
    productivityWeights: { ...DEFAULT_PRODUCTIVITY_WEIGHTS },
    cockpitLayouts: [{ ...DEFAULT_COCKPIT_LAYOUT, widgets: DEFAULT_COCKPIT_LAYOUT.widgets.map((w) => ({ ...w, options: w.options ? { ...w.options } : undefined })) }],
    activeLayoutId: DEFAULT_LAYOUT_ID,
    profiles: [],
  };
}

export function mergeSettings(base: AppSettings, patch: Partial<AppSettings>): AppSettings {
  const out: AppSettings = {
    ...base,
    ...patch,
    healthRules: { ...base.healthRules, ...(patch.healthRules ?? {}) },
    productivityWeights: { ...base.productivityWeights, ...(patch.productivityWeights ?? {}) },
    cockpitLayouts: patch.cockpitLayouts ?? base.cockpitLayouts,
    profiles: patch.profiles ?? base.profiles,
  };
  if (!Array.isArray(out.cockpitLayouts) || out.cockpitLayouts.length === 0) {
    out.cockpitLayouts = defaultSettings().cockpitLayouts;
  }
  if (!out.cockpitLayouts.some((l) => l.id === out.activeLayoutId)) {
    out.activeLayoutId = out.cockpitLayouts[0].id;
  }
  return out;
}

const BUILTIN_RULES = [
  {
    name: 'Échéance proche',
    description: 'Alerte lorsqu’une tâche arrive à échéance dans le délai configuré.',
    trigger_type: 'due_soon',
    trigger_config: { days: 2 },
    condition_type: 'always',
    condition_config: {},
    action_type: 'notify',
    action_config: { level: 'warning' },
    builtin: 1,
  },
  {
    name: 'Tâche en retard',
    description: 'Alerte lorsqu’une tâche non terminée dépasse sa date limite.',
    trigger_type: 'task_overdue',
    trigger_config: {},
    condition_type: 'always',
    condition_config: {},
    action_type: 'notify',
    action_config: { level: 'danger' },
    builtin: 1,
  },
  {
    name: 'Tâche bloquée — projet à surveiller',
    description: 'Passe le projet en « À surveiller » dès qu’une tâche est bloquée.',
    trigger_type: 'task_blocked',
    trigger_config: {},
    condition_type: 'always',
    condition_config: {},
    action_type: 'flag_attention',
    action_config: { level: 'warning' },
    builtin: 1,
  },
  {
    name: 'Budget dépassé',
    description: 'Signale le projet lorsque les dépenses dépassent le budget disponible.',
    trigger_type: 'budget_overrun',
    trigger_config: {},
    condition_type: 'always',
    condition_config: {},
    action_type: 'flag_attention',
    action_config: { level: 'danger' },
    builtin: 1,
  },
  {
    name: 'Budget presque épuisé',
    description: 'Alerte lorsque le budget prévisionnel est consommé au-delà du seuil.',
    trigger_type: 'budget_near_limit',
    trigger_config: { percent: 80 },
    condition_type: 'always',
    condition_config: {},
    action_type: 'notify',
    action_config: { level: 'warning' },
    builtin: 1,
  },
  {
    name: 'Projet inactif',
    description: 'Signale les projets sans activité depuis le nombre de jours configuré.',
    trigger_type: 'project_inactive',
    trigger_config: { days: 7 },
    condition_type: 'always',
    condition_config: {},
    action_type: 'notify',
    action_config: { level: 'warning' },
    builtin: 1,
  },
  {
    name: 'Projet terminé — proposer l’archivage',
    description: 'Propose d’archiver un projet terminé pour garder le Cockpit lisible.',
    trigger_type: 'project_completed',
    trigger_config: {},
    condition_type: 'always',
    condition_config: {},
    action_type: 'suggest_archive',
    action_config: { level: 'success' },
    builtin: 1,
  },
  {
    name: 'Jalon atteint',
    description: 'Journalise et notifie chaque jalon atteint.',
    trigger_type: 'milestone_reached',
    trigger_config: {},
    condition_type: 'always',
    condition_config: {},
    action_type: 'notify',
    action_config: { level: 'success' },
    builtin: 1,
  },
  {
    name: 'Tâche terminée — progression actualisée',
    description: 'Trace la mise à jour automatique de la progression du projet.',
    trigger_type: 'task_completed',
    trigger_config: {},
    condition_type: 'always',
    condition_config: {},
    action_type: 'log',
    action_config: {},
    builtin: 1,
  },
];

const SEED_TEMPLATES: { name: string; description: string; kind: 'project' | 'task'; data: ProjectTemplateData | TaskTemplateData }[] = [
  {
    name: 'Site web vitrine',
    description: 'Recherche, maquettes, développement, tests et mise en ligne.',
    kind: 'project',
    data: {
      category: 'Web',
      type: 'Site web',
      priority: 'normal',
      difficulty: 3,
      objective: 'Livrer un site web professionnel, rapide et responsive.',
      expectedResult: 'Site en ligne, testé et validé par le client.',
      tags: ['web', 'vitrine'],
      phases: [
        {
          name: 'Recherche',
          weight: 10,
          color: PHASE_COLORS[1],
          startOffset: 0,
          endOffset: 7,
          tasks: [
            { name: 'Analyser les besoins et le positionnement', estimatedMin: 180, priority: 'high', importance: 4, weight: 2, startOffset: 0, dueOffset: 3 },
            { name: 'Étudier les sites concurrents', estimatedMin: 120, priority: 'normal', importance: 3, startOffset: 2, dueOffset: 5 },
          ],
          milestones: [{ name: 'Cahier des charges validé', targetOffset: 7, importance: 4 }],
        },
        {
          name: 'Maquettes',
          weight: 20,
          color: PHASE_COLORS[3],
          startOffset: 7,
          endOffset: 21,
          tasks: [
            { name: 'Créer l’arborescence du site', estimatedMin: 120, priority: 'high', importance: 4, startOffset: 7, dueOffset: 10 },
            { name: 'Concevoir les maquettes desktop et mobile', estimatedMin: 480, priority: 'high', importance: 5, weight: 2, startOffset: 10, dueOffset: 19 },
            { name: 'Valider les maquettes avec le client', estimatedMin: 90, priority: 'normal', importance: 4, startOffset: 19, dueOffset: 21 },
          ],
          milestones: [{ name: 'Maquettes validées', targetOffset: 21, importance: 4 }],
        },
        {
          name: 'Développement',
          weight: 40,
          color: PHASE_COLORS[2],
          startOffset: 21,
          endOffset: 50,
          tasks: [
            { name: 'Intégrer les pages et composants', estimatedMin: 1200, priority: 'high', importance: 5, weight: 3, startOffset: 21, dueOffset: 40 },
            { name: 'Développer les formulaires et interactions', estimatedMin: 480, priority: 'normal', importance: 4, startOffset: 30, dueOffset: 45 },
            { name: 'Optimiser le référencement naturel', estimatedMin: 240, priority: 'normal', importance: 3, startOffset: 38, dueOffset: 48 },
            { name: 'Configurer l’hébergement et le nom de domaine', estimatedMin: 120, priority: 'normal', importance: 4, startOffset: 45, dueOffset: 50 },
          ],
        },
        {
          name: 'Tests',
          weight: 20,
          color: PHASE_COLORS[4],
          startOffset: 48,
          endOffset: 60,
          tasks: [
            { name: 'Tester sur navigateurs et appareils', estimatedMin: 240, priority: 'high', importance: 5, startOffset: 48, dueOffset: 56 },
            { name: 'Corriger les anomalies relevées', estimatedMin: 300, priority: 'high', importance: 4, startOffset: 53, dueOffset: 59 },
            { name: 'Recette finale avec le client', estimatedMin: 90, priority: 'normal', importance: 4, startOffset: 59, dueOffset: 60 },
          ],
          milestones: [{ name: 'Recette validée', targetOffset: 60, importance: 5 }],
        },
        {
          name: 'Mise en ligne',
          weight: 10,
          color: PHASE_COLORS[5],
          startOffset: 60,
          endOffset: 66,
          tasks: [
            { name: 'Déployer en production', estimatedMin: 90, priority: 'urgent', importance: 5, startOffset: 60, dueOffset: 62 },
            { name: 'Former l’équipe à l’administration du site', estimatedMin: 120, priority: 'normal', importance: 3, startOffset: 63, dueOffset: 65 },
            { name: 'Livrer la documentation et clôturer le projet', estimatedMin: 60, priority: 'normal', importance: 3, startOffset: 65, dueOffset: 66 },
          ],
          milestones: [{ name: 'Site livré et en ligne', targetOffset: 66, importance: 5 }],
        },
      ],
    },
  },
  {
    name: 'Lancement de produit',
    description: 'De l’étude de marché au lancement commercial.',
    kind: 'project',
    data: {
      category: 'Marketing',
      type: 'Lancement',
      priority: 'high',
      difficulty: 4,
      objective: 'Lancer un nouveau produit sur le marché ciblé.',
      expectedResult: 'Produit disponible, première campagne active et objectifs commerciaux suivis.',
      tags: ['produit', 'lancement'],
      phases: [
        {
          name: 'Étude et cadrage',
          weight: 20,
          startOffset: 0,
          endOffset: 14,
          tasks: [
            { name: 'Étudier le marché et la concurrence', estimatedMin: 360, priority: 'high', importance: 5, startOffset: 0, dueOffset: 7 },
            { name: 'Définir l’offre, le prix et la cible', estimatedMin: 240, priority: 'high', importance: 5, startOffset: 5, dueOffset: 12 },
            { name: 'Valider le budget de lancement', estimatedMin: 90, priority: 'normal', importance: 4, startOffset: 10, dueOffset: 14 },
          ],
          milestones: [{ name: 'Go / No-go validé', targetOffset: 14, importance: 5 }],
        },
        {
          name: 'Préparation',
          weight: 35,
          startOffset: 14,
          endOffset: 38,
          tasks: [
            { name: 'Finaliser le produit ou le service', estimatedMin: 1800, priority: 'high', importance: 5, weight: 3, startOffset: 14, dueOffset: 32 },
            { name: 'Créer les supports de communication', estimatedMin: 480, priority: 'normal', importance: 4, startOffset: 18, dueOffset: 30 },
            { name: 'Préparer la page de vente', estimatedMin: 360, priority: 'high', importance: 4, startOffset: 22, dueOffset: 34 },
            { name: 'Mettre en place le suivi des ventes', estimatedMin: 120, priority: 'normal', importance: 3, startOffset: 28, dueOffset: 36 },
          ],
        },
        {
          name: 'Campagne et lancement',
          weight: 30,
          startOffset: 36,
          endOffset: 52,
          tasks: [
            { name: 'Lancer la campagne de préinscription', estimatedMin: 240, priority: 'high', importance: 4, startOffset: 36, dueOffset: 40 },
            { name: 'Ouvrir les ventes et annoncer le lancement', estimatedMin: 180, priority: 'urgent', importance: 5, startOffset: 43, dueOffset: 45 },
            { name: 'Animer la communication pendant la semaine de lancement', estimatedMin: 360, priority: 'high', importance: 4, startOffset: 45, dueOffset: 51 },
          ],
          milestones: [{ name: 'Jour de lancement', targetOffset: 45, importance: 5 }],
        },
        {
          name: 'Suivi et bilan',
          weight: 15,
          startOffset: 52,
          endOffset: 66,
          tasks: [
            { name: 'Analyser les premiers résultats', estimatedMin: 180, priority: 'high', importance: 4, startOffset: 52, dueOffset: 58 },
            { name: 'Corriger les points faibles identifiés', estimatedMin: 300, priority: 'normal', importance: 4, startOffset: 55, dueOffset: 62 },
            { name: 'Rédiger le bilan du lancement', estimatedMin: 150, priority: 'normal', importance: 3, startOffset: 62, dueOffset: 66 },
          ],
          milestones: [{ name: 'Bilan de lancement présenté', targetOffset: 66, importance: 4 }],
        },
      ],
    },
  },
  {
    name: 'Application mobile',
    description: 'Conception et développement d’une application mobile complète.',
    kind: 'project',
    data: {
      category: 'Développement',
      type: 'Application',
      priority: 'normal',
      difficulty: 4,
      objective: 'Concevoir et publier une application mobile utile et stable.',
      expectedResult: 'Application publiée sur les stores et adoptée par les premiers utilisateurs.',
      tags: ['mobile', 'application'],
      phases: [
        {
          name: 'Cadrage',
          weight: 15,
          startOffset: 0,
          endOffset: 10,
          tasks: [
            { name: 'Définir les personas et cas d’usage', estimatedMin: 240, priority: 'high', importance: 4, startOffset: 0, dueOffset: 5 },
            { name: 'Rédiger le cahier des charges fonctionnel', estimatedMin: 300, priority: 'high', importance: 5, startOffset: 3, dueOffset: 10 },
          ],
          milestones: [{ name: 'Périmètre fonctionnel validé', targetOffset: 10, importance: 4 }],
        },
        {
          name: 'Design et architecture',
          weight: 20,
          startOffset: 10,
          endOffset: 25,
          tasks: [
            { name: 'Créer les parcours utilisateurs et wireframes', estimatedMin: 360, priority: 'high', importance: 4, startOffset: 10, dueOffset: 17 },
            { name: 'Réaliser l’interface visuelle (UI)', estimatedMin: 480, priority: 'high', importance: 5, startOffset: 14, dueOffset: 23 },
            { name: 'Définir l’architecture technique', estimatedMin: 180, priority: 'normal', importance: 4, startOffset: 15, dueOffset: 22 },
          ],
        },
        {
          name: 'Développement',
          weight: 40,
          startOffset: 25,
          endOffset: 65,
          tasks: [
            { name: 'Développer les écrans principaux', estimatedMin: 2400, priority: 'high', importance: 5, weight: 3, startOffset: 25, dueOffset: 52 },
            { name: 'Connecter l’application à l’API', estimatedMin: 720, priority: 'high', importance: 4, startOffset: 32, dueOffset: 56 },
            { name: 'Implémenter la recherche et les filtres', estimatedMin: 360, priority: 'normal', importance: 3, startOffset: 42, dueOffset: 58 },
            { name: 'Gérer les comptes et la sécurité', estimatedMin: 480, priority: 'high', importance: 5, startOffset: 38, dueOffset: 60 },
          ],
        },
        {
          name: 'Tests et publication',
          weight: 25,
          startOffset: 60,
          endOffset: 80,
          tasks: [
            { name: 'Tester sur appareils réels', estimatedMin: 480, priority: 'high', importance: 5, startOffset: 60, dueOffset: 70 },
            { name: 'Corriger les anomalies', estimatedMin: 480, priority: 'high', importance: 4, startOffset: 66, dueOffset: 75 },
            { name: 'Préparer les fiches et visuels des stores', estimatedMin: 180, priority: 'normal', importance: 3, startOffset: 66, dueOffset: 74 },
            { name: 'Publier la version 1.0', estimatedMin: 120, priority: 'urgent', importance: 5, startOffset: 76, dueOffset: 80 },
          ],
          milestones: [{ name: 'Version 1.0 publiée', targetOffset: 80, importance: 5 }],
        },
      ],
    },
  },
  {
    name: 'Réunion de cadrage',
    description: 'Préparer, animer et clôturer une réunion de cadrage efficace.',
    kind: 'task',
    data: {
      name: 'Réunion de cadrage',
      description: 'Préparer les supports, animer la réunion et partager le compte rendu.',
      category: 'Réunion',
      priority: 'high',
      estimatedMin: 120,
      importance: 4,
      weight: 2,
      tags: ['réunion', 'cadrage'],
      checklist: [
        { text: 'Définir l’ordre du jour' },
        { text: 'Inviter les participants' },
        { text: 'Préparer les supports' },
        { text: 'Rédiger et diffuser le compte rendu' },
      ],
    },
  },
  {
    name: 'Revue de tâche',
    description: 'Contrôler le résultat avant de valider une tâche.',
    kind: 'task',
    data: {
      name: 'Revue de tâche',
      description: 'Vérifier le résultat attendu, les critères de qualité et les points à corriger.',
      category: 'Test',
      priority: 'normal',
      estimatedMin: 45,
      importance: 4,
      weight: 1,
      checklist: [
        { text: 'Vérifier le résultat attendu' },
        { text: 'Contrôler les cas limites' },
        { text: 'Corriger les anomalies' },
        { text: 'Valider la tâche' },
      ],
    },
  },
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '🚀',
  color TEXT NOT NULL DEFAULT '#3f3f46',
  category TEXT NOT NULL DEFAULT 'Général',
  type TEXT NOT NULL DEFAULT 'Standard',
  status TEXT NOT NULL DEFAULT 'in_progress',
  priority TEXT NOT NULL DEFAULT 'normal',
  start_planned TEXT,
  start_actual TEXT,
  end_planned TEXT,
  end_actual TEXT,
  budget_initial REAL NOT NULL DEFAULT 0,
  budget_planned REAL NOT NULL DEFAULT 0,
  objective TEXT NOT NULL DEFAULT '',
  expected_result TEXT NOT NULL DEFAULT '',
  difficulty INTEGER NOT NULL DEFAULT 3,
  time_estimated_min INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  custom_fields TEXT NOT NULL DEFAULT '{}',
  progression_mode TEXT NOT NULL DEFAULT 'weighted',
  manual_progress REAL NOT NULL DEFAULT 0,
  progress REAL NOT NULL DEFAULT 0,
  progress_weight REAL NOT NULL DEFAULT 1,
  archived INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_activity_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS phases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  weight REAL NOT NULL DEFAULT 1,
  start_date TEXT,
  end_date TEXT,
  color TEXT NOT NULL DEFAULT '#52525b',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kanban_columns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT UNIQUE,
  title TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#8a8a92',
  position INTEGER NOT NULL DEFAULT 0,
  is_system INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  phase_id INTEGER REFERENCES phases(id) ON DELETE SET NULL,
  parent_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  kanban_column_id INTEGER REFERENCES kanban_columns(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Autre',
  priority TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'todo',
  start_date TEXT,
  due_date TEXT,
  end_date TEXT,
  estimated_min INTEGER NOT NULL DEFAULT 0,
  progress REAL NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  importance INTEGER NOT NULL DEFAULT 3,
  weight REAL NOT NULL DEFAULT 1,
  assignee TEXT NOT NULL DEFAULT '',
  recurrence_rule TEXT NOT NULL DEFAULT '',
  recurrence_end TEXT,
  checklist TEXT NOT NULL DEFAULT '[]',
  is_today INTEGER NOT NULL DEFAULT 0,
  is_week INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  deleted_batch TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS task_dependencies (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  depends_on_task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, depends_on_task_id)
);

CREATE TABLE IF NOT EXISTS milestones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  target_date TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  importance INTEGER NOT NULL DEFAULT 3,
  reached_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS objectives (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  period TEXT NOT NULL DEFAULT 'day',
  date_ref TEXT NOT NULL,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS time_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  description TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  is_running INTEGER NOT NULL DEFAULT 0,
  is_paused INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Divers',
  label TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  attachment_path TEXT,
  attachment_name TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  folder TEXT NOT NULL DEFAULT 'Général',
  type TEXT NOT NULL DEFAULT 'other',
  file_path TEXT,
  external_url TEXT,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  deleted_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'note',
  tags TEXT NOT NULL DEFAULT '[]',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS risks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'risk',
  probability INTEGER NOT NULL DEFAULT 3,
  impact INTEGER NOT NULL DEFAULT 3,
  status TEXT NOT NULL DEFAULT 'open',
  cause TEXT NOT NULL DEFAULT '',
  solution TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  resolved_at TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  severity TEXT NOT NULL DEFAULT 'info',
  dedupe_key TEXT UNIQUE,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS automation_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  trigger_type TEXT NOT NULL,
  trigger_config TEXT NOT NULL DEFAULT '{}',
  condition_type TEXT NOT NULL DEFAULT 'always',
  condition_config TEXT NOT NULL DEFAULT '{}',
  action_type TEXT NOT NULL,
  action_config TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  builtin INTEGER NOT NULL DEFAULT 0,
  last_run_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS automation_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_id INTEGER REFERENCES automation_rules(id) ON DELETE SET NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'project',
  data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS progress_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  progress REAL NOT NULL DEFAULT 0,
  planned_progress REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(project_id, date)
);

CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_id INTEGER NOT NULL DEFAULT 0,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_searches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  query TEXT NOT NULL DEFAULT '',
  filters TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_phases_project ON phases(project_id);
CREATE INDEX IF NOT EXISTS idx_milestones_project ON milestones(project_id);
CREATE INDEX IF NOT EXISTS idx_time_project ON time_entries(project_id);
CREATE INDEX IF NOT EXISTS idx_time_task ON time_entries(task_id);
CREATE INDEX IF NOT EXISTS idx_time_date ON time_entries(date);
CREATE INDEX IF NOT EXISTS idx_transactions_project ON transactions(project_id);
CREATE INDEX IF NOT EXISTS idx_documents_project ON documents(project_id);
CREATE INDEX IF NOT EXISTS idx_notes_project ON notes(project_id);
CREATE INDEX IF NOT EXISTS idx_risks_project ON risks(project_id);
CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(is_read);
CREATE INDEX IF NOT EXISTS idx_activity_project ON activity_log(project_id);
CREATE INDEX IF NOT EXISTS idx_history_project ON progress_history(project_id, date);
CREATE INDEX IF NOT EXISTS idx_objectives_date ON objectives(date_ref);
CREATE INDEX IF NOT EXISTS idx_tasks_phase ON tasks(phase_id);
CREATE INDEX IF NOT EXISTS idx_tasks_kanban ON tasks(kanban_column_id);
CREATE INDEX IF NOT EXISTS idx_deps_depends_on ON task_dependencies(depends_on_task_id);
CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);
CREATE INDEX IF NOT EXISTS idx_documents_task ON documents(task_id);
CREATE INDEX IF NOT EXISTS idx_notes_task ON notes(task_id);
CREATE INDEX IF NOT EXISTS idx_risks_task ON risks(task_id);
CREATE INDEX IF NOT EXISTS idx_notifications_project ON notifications(project_id);
CREATE INDEX IF NOT EXISTS idx_versions_project ON project_versions(project_id);
CREATE INDEX IF NOT EXISTS idx_automation_logs_rule ON automation_logs(rule_id);
CREATE INDEX IF NOT EXISTS idx_time_project_date ON time_entries(project_id, date);
CREATE INDEX IF NOT EXISTS idx_activity_entity ON activity_log(entity_type, entity_id);

-- Suivi local de synchronisation (jamais envoyé au serveur).
CREATE TABLE IF NOT EXISTS _sync_shadow (
  table_name TEXT NOT NULL,
  row_key TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (table_name, row_key)
);

CREATE TABLE IF NOT EXISTS _sync_files (
  path TEXT PRIMARY KEY,
  size INTEGER NOT NULL DEFAULT 0,
  mtime_ms INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT NOT NULL DEFAULT ''
);
`;

export class Db {
  raw: DatabaseSync;
  private columns = new Map<string, Set<string>>();
  private stmts = new Map<string, any>();
  private txDepth = 0;

  constructor(public filePath: string) {
    if (filePath !== ':memory:') {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
    }
    this.raw = new DatabaseSync(filePath);
    this.raw.exec('PRAGMA foreign_keys = ON;');
    if (filePath !== ':memory:') {
      this.raw.exec('PRAGMA journal_mode = WAL;');
      this.raw.exec('PRAGMA synchronous = NORMAL;');
    }
    this.raw.exec(SCHEMA);
    this.raw.exec('PRAGMA user_version = 1;');
    this.seed();
  }

  private stmt(sql: string): any {
    let stmt = this.stmts.get(sql);
    if (!stmt) {
      // Plafonne le cache : les requêtes IN (?, …) dynamiques créent une entrée par taille de liste.
      if (this.stmts.size >= 250) this.stmts.clear();
      stmt = this.raw.prepare(sql);
      this.stmts.set(sql, stmt);
    }
    return stmt;
  }

  all<T = any>(sql: string, ...params: any[]): T[] {
    const rows = this.stmt(sql).all(...params) as Record<string, any>[];
    return rows.map((r) => mapRow(r)) as T[];
  }

  get<T = any>(sql: string, ...params: any[]): T | null {
    const row = this.stmt(sql).get(...params) as Record<string, any> | undefined;
    return row ? (mapRow(row) as T) : null;
  }

  run(sql: string, ...params: any[]): { changes: number; lastInsertRowid: number } {
    const res = this.stmt(sql).run(...params);
    return { changes: Number(res.changes), lastInsertRowid: Number(res.lastInsertRowid) };
  }

  private tableColumns(table: string): Set<string> {
    let set = this.columns.get(table);
    if (!set) {
      const info = this.raw.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
      set = new Set(info.map((c) => c.name));
      this.columns.set(table, set);
    }
    return set;
  }

  insert(table: string, data: Record<string, any>): number {
    const cols = this.tableColumns(table);
    const keys: string[] = [];
    const values: any[] = [];
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue;
      const col = camelToSnake(key);
      if (!cols.has(col)) continue;
      keys.push(col);
      values.push(serializeValue(col, value));
    }
    if (keys.length === 0) throw new Error(`Aucune colonne valide pour ${table}`);
    const sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`;
    return this.run(sql, ...values).lastInsertRowid;
  }

  update(table: string, id: number, data: Record<string, any>, idColumn = 'id'): void {
    const cols = this.tableColumns(table);
    const sets: string[] = [];
    const values: any[] = [];
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined || key === 'id') continue;
      const col = camelToSnake(key);
      if (!cols.has(col) || col === idColumn) continue;
      sets.push(`${col} = ?`);
      values.push(serializeValue(col, value));
    }
    if (sets.length === 0) return;
    values.push(id);
    this.run(`UPDATE ${table} SET ${sets.join(', ')} WHERE ${idColumn} = ?`, ...values);
  }

  private seed(): void {
    const now = nowIso();
    // Réglages par défaut
    const existing = this.raw.prepare("SELECT value FROM settings WHERE key = 'app'").get() as { value?: string } | undefined;
    if (!existing) {
      this.raw.prepare("INSERT INTO settings (key, value) VALUES ('app', ?)").run(JSON.stringify(defaultSettings()));
    }
    // Colonnes Kanban par défaut
    const colCount = (this.raw.prepare('SELECT COUNT(*) AS c FROM kanban_columns').get() as { c: number }).c;
    if (Number(colCount) === 0) {
      const defaults = [
        { key: 'todo', title: 'À faire', color: KANBAN_COLORS[3], position: 0, is_system: 1 },
        { key: 'in_progress', title: 'En cours', color: KANBAN_COLORS[1], position: 1, is_system: 1 },
        { key: 'waiting', title: 'En attente', color: KANBAN_COLORS[2], position: 2, is_system: 1 },
        { key: 'review', title: 'À vérifier', color: KANBAN_COLORS[0], position: 3, is_system: 1 },
        { key: 'done', title: 'Terminé', color: KANBAN_COLORS[4], position: 4, is_system: 1 },
      ];
      for (const c of defaults) this.insert('kanban_columns', c);
    }
    // Automatisations intégrées
    const ruleCount = (this.raw.prepare('SELECT COUNT(*) AS c FROM automation_rules').get() as { c: number }).c;
    if (Number(ruleCount) === 0) {
      for (const r of BUILTIN_RULES) {
        this.insert('automation_rules', { ...r, enabled: 1, created_at: now, updated_at: now });
      }
    }
    // Modèles initiaux
    const tplCount = (this.raw.prepare('SELECT COUNT(*) AS c FROM templates').get() as { c: number }).c;
    if (Number(tplCount) === 0) {
      for (const t of SEED_TEMPLATES) {
        this.insert('templates', { ...t, created_at: now, updated_at: now });
      }
    }
  }

  getSettings(): AppSettings {
    const row = this.raw.prepare("SELECT value FROM settings WHERE key = 'app'").get() as { value?: string } | undefined;
    let stored: Partial<AppSettings> = {};
    if (row?.value) {
      try {
        stored = JSON.parse(row.value);
      } catch {
        stored = {};
      }
    }
    return mergeSettings(defaultSettings(), stored);
  }

  saveSettings(settings: AppSettings): void {
    this.raw
      .prepare("INSERT INTO settings (key, value) VALUES ('app', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(JSON.stringify(settings));
  }

  close(): void {
    this.stmts.clear();
    try {
      this.raw.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      /* ignore */
    }
    this.raw.close();
  }

  transaction<T>(fn: () => T): T {
    if (this.txDepth > 0) {
      const name = `pilotis_sp_${this.txDepth}`;
      this.raw.exec(`SAVEPOINT ${name}`);
      this.txDepth += 1;
      try {
        const result = fn();
        this.raw.exec(`RELEASE ${name}`);
        return result;
      } catch (e) {
        try {
          this.raw.exec(`ROLLBACK TO ${name}`);
          this.raw.exec(`RELEASE ${name}`);
        } catch {
          /* ignore */
        }
        throw e;
      } finally {
        this.txDepth -= 1;
      }
    }
    this.raw.exec('BEGIN');
    this.txDepth = 1;
    try {
      const result = fn();
      this.raw.exec('COMMIT');
      return result;
    } catch (e) {
      try {
        this.raw.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw e;
    } finally {
      this.txDepth = 0;
    }
  }
}
