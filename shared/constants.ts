import type {
  AccentTheme,
  CockpitLayout,
  HealthRules,
  Priority,
  ProductivityWeights,
  ProgressMode,
  ProjectStatus,
  TaskStatus,
  WidgetSize,
  WidgetType,
} from './types';

export const PROJECT_STATUSES: { value: ProjectStatus; label: string; color: string }[] = [
  { value: 'idea', label: 'Idée', color: '#8b5cf6' },
  { value: 'to_plan', label: 'À planifier', color: '#64748b' },
  { value: 'ready', label: 'Prêt à démarrer', color: '#06b6d4' },
  { value: 'in_progress', label: 'En cours', color: '#3b82f6' },
  { value: 'paused', label: 'En pause', color: '#f59e0b' },
  { value: 'waiting', label: 'En attente', color: '#a855f7' },
  { value: 'watch', label: 'À surveiller', color: '#fb923c' },
  { value: 'difficulty', label: 'En difficulté', color: '#ef4444' },
  { value: 'done', label: 'Terminé', color: '#10b981' },
  { value: 'archived', label: 'Archivé', color: '#94a3b8' },
  { value: 'abandoned', label: 'Abandonné', color: '#6b7280' },
];

export const PRIORITIES: { value: Priority; label: string; color: string; score: number }[] = [
  { value: 'very_low', label: 'Très faible', color: '#94a3b8', score: 3 },
  { value: 'low', label: 'Faible', color: '#60a5fa', score: 8 },
  { value: 'normal', label: 'Normale', color: '#2dd4bf', score: 18 },
  { value: 'high', label: 'Haute', color: '#f59e0b', score: 30 },
  { value: 'urgent', label: 'Urgente', color: '#ef4444', score: 40 },
];

export const TASK_STATUSES: { value: TaskStatus; label: string; color: string }[] = [
  { value: 'todo', label: 'À faire', color: '#94a3b8' },
  { value: 'in_progress', label: 'En cours', color: '#3b82f6' },
  { value: 'waiting', label: 'En attente', color: '#a855f7' },
  { value: 'blocked', label: 'Bloquée', color: '#ef4444' },
  { value: 'review', label: 'À vérifier', color: '#f59e0b' },
  { value: 'done', label: 'Terminée', color: '#10b981' },
];

export const PROGRESS_MODES: { value: ProgressMode; label: string; help: string }[] = [
  { value: 'tasks', label: 'Par tâches terminées', help: 'Part des tâches feuilles terminées.' },
  { value: 'weighted', label: 'Pondérée par importance', help: 'Moyenne des tâches pondérée par leur poids.' },
  { value: 'phases', label: 'Par phases', help: 'Moyenne des phases pondérée par leur poids.' },
  { value: 'milestones', label: 'Par jalons', help: 'Part des jalons atteints.' },
  { value: 'manual', label: 'Manuelle', help: 'Pourcentage saisi manuellement.' },
];

export const HEALTH_STATUSES: Record<string, { label: string; color: string; bg: string }> = {
  excellent: { label: 'Excellent', color: '#10b981', bg: 'rgba(16,185,129,.14)' },
  normal: { label: 'Normal', color: '#38bdf8', bg: 'rgba(56,189,248,.14)' },
  watch: { label: 'À surveiller', color: '#f59e0b', bg: 'rgba(245,158,11,.14)' },
  difficult: { label: 'En difficulté', color: '#fb7185', bg: 'rgba(251,113,133,.14)' },
  critical: { label: 'Critique', color: '#ef4444', bg: 'rgba(239,68,68,.16)' },
};

export const NOTE_KINDS: { value: string; label: string; color: string }[] = [
  { value: 'note', label: 'Note rapide', color: '#38bdf8' },
  { value: 'journal', label: 'Journal de bord', color: '#a78bfa' },
  { value: 'report', label: 'Compte rendu', color: '#2dd4bf' },
  { value: 'idea', label: 'Idée', color: '#fbbf24' },
  { value: 'private', label: 'Note privée', color: '#f472b6' },
];

export const RISK_TYPES: { value: string; label: string }[] = [
  { value: 'risk', label: 'Risque potentiel' },
  { value: 'issue', label: 'Problème rencontré' },
  { value: 'blocker', label: 'Point bloquant' },
];

export const RISK_STATUSES: { value: string; label: string }[] = [
  { value: 'open', label: 'Ouvert' },
  { value: 'monitoring', label: 'Sous surveillance' },
  { value: 'resolved', label: 'Résolu' },
];

export const ACCENTS: { value: AccentTheme; label: string; color: string }[] = [
  { value: 'teal', label: 'Encre', color: '#0b0b0c' },
  { value: 'blue', label: 'Graphite', color: '#3f3f46' },
  { value: 'violet', label: 'Ardoise', color: '#52525b' },
  { value: 'amber', label: 'Zinc', color: '#71717a' },
  { value: 'rose', label: 'Étain', color: '#6b6b72' },
  { value: 'emerald', label: 'Sable', color: '#78716c' },
];

export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'CAD', 'XAF'] as const;

export const PROJECT_ICONS = [
  '🚀', '💼', '💻', '🎨', '📈', '🧪', '🏗️', '📱', '🌐', '📊', '🎯', '🧩', '📚', '🎬', '🛠️', '🏠', '💡', '🌱', '🛒', '✈️', '🔬', '🤝', '📣', '🧠',
];

export const PROJECT_COLORS = [
  '#0b0b0c', '#171717', '#262626', '#3f3f46', '#52525b', '#71717a', '#78716c', '#8a8a92', '#a1a1aa', '#b0aca8', '#c4c4c8', '#d4d4d8',
];

export const PHASE_COLORS = ['#0b0b0c', '#262626', '#3f3f46', '#52525b', '#71717a', '#78716c', '#8a8a92', '#a1a1aa', '#b8b8bd', '#d4d4d8'];

export const KANBAN_COLORS = ['#8a8a92', '#52525b', '#71717a', '#a1a1aa', '#262626'];

export const EXPENSE_CATEGORIES = [
  'Logiciels et abonnements',
  'Matériel',
  'Prestataires',
  'Marketing et publicité',
  'Formation',
  'Déplacements',
  'Hébergement',
  'Production',
  'Administratif',
  'Divers',
];

export const INCOME_CATEGORIES = [
  'Vente',
  'Prestation',
  'Subvention',
  'Apport',
  'Remboursement',
  'Autre revenu',
];

export const TASK_CATEGORIES = [
  'Analyse', 'Conception', 'Développement', 'Design', 'Rédaction', 'Recherche', 'Test', 'Déploiement', 'Réunion', 'Administration', 'Commercial', 'Autre',
];

export const WIDGET_CATALOG: { type: WidgetType; title: string; description: string; defaultSize: WidgetSize }[] = [
  { type: 'stats', title: 'Vue globale', description: 'Cartes statistiques de tous les projets et tâches.', defaultSize: 'full' },
  { type: 'globalProgress', title: 'Progression globale', description: 'Avancement réel, prévu et évolution 7 / 30 jours.', defaultSize: 'medium' },
  { type: 'priorityActions', title: '10 prochaines actions', description: 'Tâches classées par urgence, priorité et dépendances.', defaultSize: 'medium' },
  { type: 'daily', title: 'Objectifs du jour', description: 'Objectifs quotidiens, tâches du jour et temps.', defaultSize: 'third' },
  { type: 'weekly', title: 'Objectifs de la semaine', description: 'Pilotage hebdomadaire et jalons.', defaultSize: 'third' },
  { type: 'ranking', title: 'Classements intelligents', description: 'Urgents, avancés, en retard, inactifs, budget…', defaultSize: 'third' },
  { type: 'health', title: 'Santé des projets', description: 'Projets à risque avec raisons détaillées.', defaultSize: 'medium' },
  { type: 'inactive', title: 'Projets inactifs', description: 'Projets sans activité depuis le seuil configuré.', defaultSize: 'medium' },
  { type: 'dailyReview', title: 'Bilan quotidien', description: 'Ce qui a avancé aujourd’hui et les prochaines priorités.', defaultSize: 'third' },
  { type: 'weeklyReview', title: 'Bilan hebdomadaire', description: 'Synthèse automatique de la semaine.', defaultSize: 'third' },
  { type: 'productivity', title: 'Productivité', description: 'Score expliqué et détaillé sur 7 jours.', defaultSize: 'third' },
];

export const DEFAULT_HEALTH_RULES: HealthRules = {
  excellent: 85,
  normal: 65,
  watch: 45,
  difficult: 25,
  lateTaskPenalty: 6,
  overdueProjectPenalty: 25,
  blockedTaskPenalty: 7,
  blockedTaskCap: 25,
  budgetOverrunPenalty: 20,
  budgetWarningPercent: 90,
  budgetWarningPenalty: 10,
  inactivityPenalty: 10,
  riskPenalty: 8,
  missedMilestonePenalty: 10,
  behindPenalty: 10,
};

export const DEFAULT_PRODUCTIVITY_WEIGHTS: ProductivityWeights = {
  tasks: 25,
  objectives: 15,
  timeEfficiency: 20,
  regularity: 20,
  deadlines: 20,
};

export const DEFAULT_LAYOUT_ID = 'default';

export const DEFAULT_COCKPIT_LAYOUT: CockpitLayout = {
  id: DEFAULT_LAYOUT_ID,
  name: 'Disposition par défaut',
  widgets: [
    { id: 'w-stats', type: 'stats', size: 'full', visible: true, options: { showProjects: true, showTasks: true, showFinance: true } },
    { id: 'w-progress', type: 'globalProgress', size: 'medium', visible: true },
    { id: 'w-actions', type: 'priorityActions', size: 'medium', visible: true, options: { limit: 10 } },
    { id: 'w-daily', type: 'daily', size: 'third', visible: true },
    { id: 'w-weekly', type: 'weekly', size: 'third', visible: true },
    { id: 'w-ranking', type: 'ranking', size: 'third', visible: true },
    { id: 'w-health', type: 'health', size: 'medium', visible: true },
    { id: 'w-inactive', type: 'inactive', size: 'medium', visible: true },
    { id: 'w-daily-review', type: 'dailyReview', size: 'third', visible: true },
    { id: 'w-weekly-review', type: 'weeklyReview', size: 'third', visible: true },
    { id: 'w-productivity', type: 'productivity', size: 'third', visible: true },
  ],
};

export function statusLabel(value: string): string {
  return PROJECT_STATUSES.find((s) => s.value === value)?.label ?? value;
}
export function statusColor(value: string): string {
  return PROJECT_STATUSES.find((s) => s.value === value)?.color ?? '#64748b';
}
export function priorityLabel(value: string): string {
  return PRIORITIES.find((s) => s.value === value)?.label ?? value;
}
export function priorityColor(value: string): string {
  return PRIORITIES.find((s) => s.value === value)?.color ?? '#94a3b8';
}
export function priorityScore(value: string): number {
  return PRIORITIES.find((s) => s.value === value)?.score ?? 0;
}
export function taskStatusLabel(value: string): string {
  return TASK_STATUSES.find((s) => s.value === value)?.label ?? value;
}
export function taskStatusColor(value: string): string {
  return TASK_STATUSES.find((s) => s.value === value)?.color ?? '#94a3b8';
}
export function progressModeLabel(value: string): string {
  return PROGRESS_MODES.find((m) => m.value === value)?.label ?? value;
}
export function healthInfo(value: string) {
  return HEALTH_STATUSES[value] ?? HEALTH_STATUSES.normal;
}
export function noteKindLabel(value: string) {
  return NOTE_KINDS.find((k) => k.value === value) ?? NOTE_KINDS[0];
}

export const TRIGGER_OPTIONS: { value: string; label: string; help: string; param?: { key: string; label: string; suffix: string; default: number } }[] = [
  { value: 'due_soon', label: 'Échéance proche', help: 'Tâche dont la date limite approche.', param: { key: 'days', label: 'Dans combien de jours', suffix: 'jours', default: 2 } },
  { value: 'task_overdue', label: 'Tâche en retard', help: 'Tâche non terminée dont la date limite est dépassée.' },
  { value: 'task_blocked', label: 'Tâche bloquée', help: 'Tâche passée au statut Bloquée.' },
  { value: 'task_completed', label: 'Tâche terminée', help: 'Tâche passée au statut Terminée.' },
  { value: 'budget_overrun', label: 'Budget dépassé', help: 'Dépenses supérieures au budget prévisionnel.' },
  { value: 'budget_near_limit', label: 'Budget presque épuisé', help: 'Budget consommé au-delà d’un seuil.', param: { key: 'percent', label: 'Seuil de consommation', suffix: '%', default: 80 } },
  { value: 'project_inactive', label: 'Projet inactif', help: 'Aucune activité depuis un nombre de jours.', param: { key: 'days', label: 'Depuis combien de jours', suffix: 'jours', default: 7 } },
  { value: 'project_completed', label: 'Projet terminé', help: 'Projet arrivé à 100 % ou passé en Terminé.' },
  { value: 'milestone_reached', label: 'Jalon atteint', help: 'Un jalon vient d’être atteint.' },
];

export const ACTION_OPTIONS: { value: string; label: string; help: string; needsLevel?: boolean }[] = [
  { value: 'notify', label: 'Créer une notification', help: 'Ajoute une alerte dans le centre de notifications (et toast Windows si activé).', needsLevel: true },
  { value: 'flag_attention', label: 'Signaler le projet', help: 'Passe le projet en « À surveiller » et crée une notification.', needsLevel: true },
  { value: 'suggest_archive', label: 'Proposer l’archivage', help: 'Crée une notification proposant d’archiver le projet terminé.', needsLevel: true },
  { value: 'log', label: 'Journaliser seulement', help: 'Écrit une ligne dans le journal des automatisations.' },
];
