import type { Engine } from './engine';
import { theoreticalProgressAt } from './analytics';
import {
  addDays,
  nowIso,
  startOfWeek,
  todayStr,
} from '../shared/date';
import type { Task } from '../shared/types';

function isoAt(date: string, hour = 17, minute = 0): string {
  return new Date(`${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`).toISOString();
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function loadDemoData(engine: Engine): void {
  const db = engine.db;
  const today = todayStr();
  const existing = db.get<{ id: number }>("SELECT id FROM projects WHERE name LIKE 'Démo — %' AND deleted_at IS NULL LIMIT 1");
  if (existing) throw new Error('Les données d’exemple sont déjà chargées.');
  if (Number(db.get<{ c: number }>('SELECT COUNT(*) AS c FROM projects')?.c ?? 0) > 0) {
    // On autorise l'ajout de la démo à côté de projets réels : les noms sont préfixés « Démo — ».
  }

  const prevSuppress = engine.suppressNotifications;
  engine.suppressNotifications = true;
  try {
    const templates = engine.projects.templates.list('project');
    const tplWeb = templates.find((t) => t.name === 'Site web vitrine');
    const tplMobile = templates.find((t) => t.name === 'Application mobile');
    const tplLaunch = templates.find((t) => t.name === 'Lancement de produit');

    const tasksOf = (projectId: number) => engine.tasks.list({ projectId });
    const byName = (projectId: number, part: string): Task | undefined => tasksOf(projectId).find((t) => t.name.toLowerCase().includes(part.toLowerCase()));
    const done = (task: Task | undefined, date: string, progress = 100) => {
      if (!task) return;
      db.run('UPDATE tasks SET status = ?, progress = ?, completed_at = ?, end_date = ?, updated_at = ? WHERE id = ?', 'done', progress, isoAt(date, 16), date, isoAt(date, 16), task.id);
    };
    const active = (task: Task | undefined, progress: number, status = 'in_progress', extra: Record<string, any> = {}) => {
      if (!task) return;
      db.update('tasks', task.id, { status, progress, completedAt: null, ...extra });
    };
    const todo = (task: Task | undefined, extra: Record<string, any> = {}) => {
      if (!task) return;
      db.update('tasks', task.id, { status: 'todo', progress: 0, completedAt: null, ...extra });
    };
    const addDep = (task: Task | undefined, dep: Task | undefined) => {
      if (!task || !dep || task.id === dep.id) return;
      db.run('INSERT OR IGNORE INTO task_dependencies (task_id, depends_on_task_id) VALUES (?, ?)', task.id, dep.id);
    };
    const addTime = (projectId: number, taskPart: string | null, daysAgo: number, minutes: number, description: string) => {
      const task = taskPart ? byName(projectId, taskPart) : undefined;
      engine.tracking.saveManualTime({
        projectId,
        taskId: task?.id ?? null,
        description,
        date: addDays(today, -daysAgo),
        durationMin: minutes,
      });
    };

    // ================================================================
    // 1. Refonte du site web
    // ================================================================
    const p1 = engine.projects.create({
      name: 'Démo — Refonte du site web',
      templateId: tplWeb?.id,
      templateStartDate: addDays(today, -24),
      status: 'in_progress',
      priority: 'high',
      color: '#0b0b0c',
      icon: '🌐',
      category: 'Web',
      type: 'Site web',
      budgetInitial: 5500,
      budgetPlanned: 6000,
      startPlanned: addDays(today, -24),
      startActual: addDays(today, -24),
      endPlanned: addDays(today, 18),
      difficulty: 3,
      progressWeight: 1.5,
      tags: ['démo', 'web', 'client'],
      objective: 'Livrer un site vitrine rapide, accessible et facile à administrer.',
      expectedResult: 'Site en ligne, validé par le client, avec un formulaire de contact opérationnel.',
      notes: 'Données d’exemple : ce projet illustre le suivi des phases, du temps et du budget.',
    });
    if (!tplWeb) {
      engine.projects.savePhase({ projectId: p1.id, name: 'Réalisation', weight: 100, color: '#0b0b0c' });
    }
    {
      const t = (part: string) => byName(p1.id, part);
      done(t('Analyser les besoins'), addDays(today, -19));
      done(t('Étudier les sites concurrents'), addDays(today, -16));
      done(t('Créer l’arborescence'), addDays(today, -13));
      done(t('Concevoir les maquettes'), addDays(today, -8));
      done(t('Valider les maquettes'), today); // terminée aujourd'hui pour le bilan quotidien
      active(t('Intégrer les pages et composants'), 62, 'in_progress', { startDate: addDays(today, -7), dueDate: addDays(today, 10) });
      active(t('Développer les formulaires'), 15, 'in_progress', { startDate: addDays(today, -2), dueDate: addDays(today, 14) });
      const seo = t('Optimiser le référencement');
      active(seo, 30, 'in_progress', { startDate: addDays(today, -5), dueDate: addDays(today, -2) }); // en retard
      todo(t('Configurer l’hébergement'), { startDate: addDays(today, 12), dueDate: addDays(today, 16) });
      todo(t('Tester sur navigateurs'), { startDate: addDays(today, 11), dueDate: addDays(today, 15) });
      todo(t('Corriger les anomalies'), { startDate: addDays(today, 14), dueDate: addDays(today, 17) });
      todo(t('Recette finale'), { startDate: addDays(today, 17), dueDate: addDays(today, 18) });
      todo(t('Déployer en production'), { startDate: addDays(today, 16), dueDate: addDays(today, 17) });
      todo(t('Former l’équipe'), { startDate: addDays(today, 17), dueDate: addDays(today, 18) });
      todo(t('Livrer la documentation'), { startDate: addDays(today, 18), dueDate: addDays(today, 18) });

      // Sous-tâches de l'intégration
      const integration = t('Intégrer les pages');
      if (integration) {
        const chk = [
          { id: 'demo-c1', text: 'Gabarit commun et en-tête', done: true },
          { id: 'demo-c2', text: 'Page d’accueil et sections', done: true },
          { id: 'demo-c3', text: 'Pages intérieures', done: false },
          { id: 'demo-c4', text: 'Version mobile', done: false },
        ];
        db.update('tasks', integration.id, { checklist: chk });
        const s1 = engine.tasks.save({ projectId: p1.id, phaseId: integration.phaseId, parentId: integration.id, name: 'Intégrer le gabarit et l’en-tête', status: 'done', progress: 100, estimatedMin: 180, weight: 1, dueDate: addDays(today, 2) });
        db.run('UPDATE tasks SET completed_at = ? WHERE id = ?', isoAt(addDays(today, -1)), s1.id);
        engine.tasks.save({ projectId: p1.id, phaseId: integration.phaseId, parentId: integration.id, name: 'Intégrer la page d’accueil', status: 'in_progress', progress: 70, estimatedMin: 300, weight: 2, dueDate: addDays(today, 6) });
        engine.tasks.save({ projectId: p1.id, phaseId: integration.phaseId, parentId: integration.id, name: 'Intégrer les pages intérieures', status: 'todo', progress: 0, estimatedMin: 360, weight: 2, dueDate: addDays(today, 9) });
      }
      addDep(t('Développer les formulaires'), t('Intégrer les pages'));
      addDep(seo, t('Intégrer les pages'));

      const milestones = engine.projects.listMilestones(p1.id);
      const mCahier = milestones.find((m) => m.name.includes('Cahier des charges'));
      const mMaquettes = milestones.find((m) => m.name.includes('Maquettes validées'));
      if (mCahier) engine.projects.setMilestoneReached(mCahier.id, true);
      if (mMaquettes) engine.projects.setMilestoneReached(mMaquettes.id, true);
      // Dates de jalons cohérentes
      if (mCahier) db.run('UPDATE milestones SET target_date = ?, reached_at = ? WHERE id = ?', addDays(today, -13), isoAt(addDays(today, -13)), mCahier.id);
      // Jalon de la semaine en cours (lundi), quel que soit le jour où la démo est chargée.
      const monday = startOfWeek(today, 1);
      if (mMaquettes) db.run('UPDATE milestones SET target_date = ?, reached_at = ? WHERE id = ?', monday, isoAt(monday), mMaquettes.id);

      engine.content.saveNote({ projectId: p1.id, title: 'Compte rendu — validation des maquettes', kind: 'report', tags: ['démo', 'client'], content: 'Le client valide les maquettes desktop et mobile.\n\nPoints relevés :\n- Renforcer le contraste du bouton principal.\n- Ajouter un lien vers la page Recrutement dans le pied de page.\n- Prévoir une version anglaise pour la phase 2.\n\nProchaine étape : intégration des pages intérieures.' });
      engine.content.saveNote({ projectId: p1.id, title: 'Journal de bord — semaine en cours', kind: 'journal', tags: ['démo'], content: 'Avancement correct sur l’intégration. Le référencement prend du retard : les contenus définitifs ne sont pas tous disponibles. Relancer le client cette semaine.' });
      engine.content.saveNote({ projectId: p1.id, title: 'Idée — calculateur de devis en ligne', kind: 'idea', tags: ['démo', 'idée'], content: 'Ajouter un simulateur de devis sur la page Services pour qualifier les demandes entrantes.' });

      engine.tracking.saveTransaction({ projectId: p1.id, type: 'expense', category: 'Logiciels et abonnements', label: 'Abonnement outils de design', amount: 29.99, date: addDays(today, -20) });
      engine.tracking.saveTransaction({ projectId: p1.id, type: 'expense', category: 'Hébergement', label: 'Hébergement web (1 an)', amount: 120, date: addDays(today, -15) });
      engine.tracking.saveTransaction({ projectId: p1.id, type: 'expense', category: 'Prestataires', label: 'Rédaction des contenus', amount: 850, date: addDays(today, -7) });
      engine.tracking.saveTransaction({ projectId: p1.id, type: 'expense', category: 'Administratif', label: 'Nom de domaine', amount: 18, date: addDays(today, -22) });
      engine.tracking.saveTransaction({ projectId: p1.id, type: 'expense', category: 'Logiciels et abonnements', label: 'Bibliothèque d’icônes', amount: 49, date: addDays(today, -2) });
      engine.tracking.saveTransaction({ projectId: p1.id, type: 'income', category: 'Prestation', label: 'Acompte client (40 %)', amount: 2500, date: addDays(today, -18) });

      engine.content.saveRisk({ projectId: p1.id, title: 'Le client tarde à valider les contenus', description: 'Les textes définitifs ne sont pas transmis, ce qui retarde le référencement et les tests.', type: 'risk', probability: 3, impact: 4, status: 'open', cause: 'Disponibilité limitée du contact client', solution: 'Planifier un point de 30 minutes et proposer une relecture par lot.' });
      engine.content.addDocumentLink({ projectId: p1.id, name: 'Spécifications du site (démo)', url: 'https://example.com/demo/specifications-site', folder: 'Conception', notes: 'Document d’exemple.' });
      engine.content.addDocumentLink({ projectId: p1.id, name: 'Maquettes de référence (démo)', url: 'https://example.com/demo/maquettes-site', folder: 'Design', notes: 'Lien d’exemple.' });

      addTime(p1.id, 'Analyser les besoins', 20, 180, 'Cadrage initial');
      addTime(p1.id, 'Étudier les sites', 17, 120, 'Benchmark concurrentiel');
      addTime(p1.id, 'Créer l’arborescence', 13, 110, 'Arborescence du site');
      addTime(p1.id, 'Concevoir les maquettes', 9, 240, 'Maquettes desktop');
      addTime(p1.id, 'Concevoir les maquettes', 7, 200, 'Maquettes mobile');
      addTime(p1.id, 'Valider les maquettes', 4, 75, 'Échanges et ajustements');
      addTime(p1.id, 'Intégrer les pages', 3, 180, 'Intégration du gabarit');
      addTime(p1.id, 'Intégrer les pages', 1, 210, 'Page d’accueil');
      addTime(p1.id, 'Valider les maquettes', 0, 60, 'Validation finale des maquettes');
      addTime(p1.id, 'Intégrer les pages', 0, 90, 'Intégration en cours');
    }

    // ================================================================
    // 2. Application mobile
    // ================================================================
    const p2 = engine.projects.create({
      name: 'Démo — Application mobile',
      templateId: tplMobile?.id,
      templateStartDate: addDays(today, -40),
      status: 'watch',
      priority: 'urgent',
      color: '#3f3f46',
      icon: '📱',
      category: 'Développement',
      type: 'Application',
      budgetInitial: 16000,
      budgetPlanned: 18000,
      startPlanned: addDays(today, -40),
      startActual: addDays(today, -40),
      endPlanned: addDays(today, 12),
      difficulty: 4,
      progressWeight: 1.4,
      tags: ['démo', 'mobile', 'développement'],
      objective: 'Publier une application mobile fiable pour les clients de l’entreprise.',
      expectedResult: 'Application disponible sur iOS et Android avec connexion sécurisée et suivi des commandes.',
      notes: 'Données d’exemple : projet à surveiller (budget, tâche bloquée, risque critique).',
    });
    if (!tplMobile) {
      engine.projects.savePhase({ projectId: p2.id, name: 'Réalisation', weight: 100, color: '#3f3f46' });
    }
    {
      const t = (part: string) => byName(p2.id, part);
      done(t('Définir les personas'), addDays(today, -34));
      done(t('Rédiger le cahier des charges'), addDays(today, -29));
      done(t('Créer les parcours'), addDays(today, -22));
      done(t('Définir l’architecture technique'), addDays(today, -18));
      active(t('Réaliser l’interface visuelle'), 85, 'in_progress', { startDate: addDays(today, -20), dueDate: addDays(today, 4) });
      active(t('Développer les écrans principaux'), 55, 'in_progress', { startDate: addDays(today, -16), dueDate: addDays(today, 8) });
      const api = t('Connecter l’application');
      active(api, 35, 'blocked', { startDate: addDays(today, -10), dueDate: addDays(today, -3), notes: 'En attente de la spécification de l’API tierce.' });
      active(t('Gérer les comptes'), 30, 'in_progress', { startDate: addDays(today, -6), dueDate: addDays(today, 9) });
      todo(t('Implémenter la recherche'), { startDate: addDays(today, 4), dueDate: addDays(today, 11) });
      todo(t('Tester sur appareils'), { startDate: addDays(today, 7), dueDate: addDays(today, 11) });
      todo(t('Corriger les anomalies'), { startDate: addDays(today, 9), dueDate: addDays(today, 12) });
      todo(t('Préparer les fiches'), { startDate: addDays(today, 8), dueDate: addDays(today, 11) });
      todo(t('Publier la version 1.0'), { startDate: addDays(today, 12), dueDate: addDays(today, 12) });
      addDep(t('Connecter l’application'), t('Développer les écrans'));
      addDep(t('Développer les écrans'), t('Réaliser l’interface'));

      const screens = t('Développer les écrans');
      if (screens) {
        db.update('tasks', screens.id, {
          checklist: [
            { id: 'demo-m1', text: 'Écran de connexion', done: true },
            { id: 'demo-m2', text: 'Écran d’accueil', done: true },
            { id: 'demo-m3', text: 'Écran de profil', done: false },
            { id: 'demo-m4', text: 'Écran des commandes', done: false },
          ],
        });
        const s1 = engine.tasks.save({ projectId: p2.id, phaseId: screens.phaseId, parentId: screens.id, name: 'Écran de connexion', status: 'done', progress: 100, estimatedMin: 240, weight: 2, dueDate: addDays(today, -2) });
        db.run('UPDATE tasks SET completed_at = ? WHERE id = ?', isoAt(addDays(today, -2)), s1.id);
        engine.tasks.save({ projectId: p2.id, phaseId: screens.phaseId, parentId: screens.id, name: 'Écran d’accueil', status: 'in_progress', progress: 70, estimatedMin: 360, weight: 2, dueDate: addDays(today, 3) });
        engine.tasks.save({ projectId: p2.id, phaseId: screens.phaseId, parentId: screens.id, name: 'Écran de profil', status: 'todo', progress: 0, estimatedMin: 240, weight: 1, dueDate: addDays(today, 6) });
        engine.tasks.save({ projectId: p2.id, phaseId: screens.phaseId, parentId: screens.id, name: 'Écran des commandes', status: 'todo', progress: 0, estimatedMin: 420, weight: 2, dueDate: addDays(today, 8) });
      }

      const milestones = engine.projects.listMilestones(p2.id);
      const mPerimeter = milestones.find((m) => m.name.includes('Périmètre'));
      if (mPerimeter) {
        engine.projects.setMilestoneReached(mPerimeter.id, true);
        db.run('UPDATE milestones SET target_date = ?, reached_at = ? WHERE id = ?', addDays(today, -29), isoAt(addDays(today, -29)), mPerimeter.id);
      }
      engine.projects.saveMilestone({ projectId: p2.id, name: 'Validation technique de l’API', description: 'Validation de l’intégration avec le partenaire.', targetDate: addDays(today, -5), importance: 5 });

      engine.content.saveNote({ projectId: p2.id, title: 'Point de blocage — API partenaire', kind: 'journal', tags: ['démo', 'blocage'], content: 'Le partenaire n’a pas encore fourni les identifiants de test.\n\nActions :\n- Relancer le contact technique.\n- Prévoir un mode bouchonné pour ne pas bloquer les écrans.\n- Replanifier la validation technique.' });
      engine.content.saveNote({ projectId: p2.id, title: 'Compte rendu — revue de conception', kind: 'report', tags: ['démo'], content: 'La conception est validée. L’équipe concentre l’effort sur les écrans principaux et la sécurité des comptes.' });

      engine.tracking.saveTransaction({ projectId: p2.id, type: 'expense', category: 'Prestataires', label: 'Développement sous-traité', amount: 7500, date: addDays(today, -28) });
      engine.tracking.saveTransaction({ projectId: p2.id, type: 'expense', category: 'Prestataires', label: 'Design d’interface', amount: 2400, date: addDays(today, -22) });
      engine.tracking.saveTransaction({ projectId: p2.id, type: 'expense', category: 'Logiciels et abonnements', label: 'Licences outils de développement', amount: 600, date: addDays(today, -20) });
      engine.tracking.saveTransaction({ projectId: p2.id, type: 'expense', category: 'Matériel', label: 'Appareils de test', amount: 899, date: addDays(today, -12) });
      engine.tracking.saveTransaction({ projectId: p2.id, type: 'expense', category: 'Hébergement', label: 'Serveurs de préproduction', amount: 240, date: addDays(today, -8) });
      engine.tracking.saveTransaction({ projectId: p2.id, type: 'expense', category: 'Administratif', label: 'Comptes développeur', amount: 99, date: addDays(today, -6) });
      engine.tracking.saveTransaction({ projectId: p2.id, type: 'expense', category: 'Prestataires', label: 'Tests qualité (QA)', amount: 900, date: addDays(today, -3) });
      engine.tracking.saveTransaction({ projectId: p2.id, type: 'expense', category: 'Marketing et publicité', label: 'Visuels pour les stores', amount: 3200, date: addDays(today, -5) });
      engine.tracking.saveTransaction({ projectId: p2.id, type: 'income', category: 'Prestation', label: 'Acompte projet mobile', amount: 6000, date: addDays(today, -35) });

      engine.content.saveRisk({ projectId: p2.id, taskId: t('Connecter l’application')?.id ?? null, title: 'API tierce indisponible ou instable', description: 'Le partenaire n’a pas fourni les accès de test et ne garantit pas la disponibilité.', type: 'blocker', probability: 4, impact: 4, status: 'open', cause: 'Dépendance à un prestataire externe', solution: 'Mettre en place un mode bouchonné et escalader au contact commercial.' });
      engine.content.saveRisk({ projectId: p2.id, title: 'Retard de la validation technique', description: 'La validation technique est déjà dépassée et conditionne la publication.', type: 'issue', probability: 3, impact: 4, status: 'open', cause: 'Blocage API', solution: 'Replanifier au retour des identifiants de test.' });
      engine.content.addDocumentLink({ projectId: p2.id, name: 'Documentation API partenaire (démo)', url: 'https://example.com/demo/api-mobile', folder: 'Technique' });

      addTime(p2.id, 'Définir les personas', 36, 180, 'Ateliers utilisateurs');
      addTime(p2.id, 'Rédiger le cahier des charges', 30, 240, 'Rédaction du cahier des charges');
      addTime(p2.id, 'Créer les parcours', 24, 200, 'Parcours et wireframes');
      addTime(p2.id, 'Réaliser l’interface', 20, 260, 'Design system');
      addTime(p2.id, 'Réaliser l’interface', 16, 240, 'Écrans principaux');
      addTime(p2.id, 'Définir l’architecture', 18, 150, 'Architecture technique');
      addTime(p2.id, 'Développer les écrans', 12, 300, 'Développement des écrans');
      addTime(p2.id, 'Développer les écrans', 8, 280, 'Écran d’accueil');
      addTime(p2.id, 'Développer les écrans', 4, 260, 'Écran de profil');
      addTime(p2.id, 'Connecter l’application', 6, 120, 'Préparation de l’intégration API');
      addTime(p2.id, 'Gérer les comptes', 2, 180, 'Authentification');
      addTime(p2.id, 'Développer les écrans', 0, 120, 'Développement en cours');
    }

    // ================================================================
    // 3. Campagne de lancement (en difficulté, inactive, budget dépassé)
    // ================================================================
    const p3 = engine.projects.create({
      name: 'Démo — Campagne de lancement',
      templateId: tplLaunch?.id,
      templateStartDate: addDays(today, -30),
      status: 'difficulty',
      priority: 'high',
      color: '#71717a',
      icon: '📣',
      category: 'Marketing',
      type: 'Lancement',
      budgetInitial: 4000,
      budgetPlanned: 4000,
      startPlanned: addDays(today, -30),
      startActual: addDays(today, -30),
      endPlanned: addDays(today, -4),
      difficulty: 4,
      progressWeight: 1,
      tags: ['démo', 'marketing', 'lancement'],
      objective: 'Lancer la nouvelle offre sur le marché cible.',
      expectedResult: 'Offre disponible, campagne active et premiers clients signés.',
      notes: 'Données d’exemple : projet en difficulté (retard, budget dépassé, inactivité).',
    });
    if (!tplLaunch) {
      engine.projects.savePhase({ projectId: p3.id, name: 'Lancement', weight: 100, color: '#71717a' });
    }
    {
      const t = (part: string) => byName(p3.id, part);
      done(t('Étudier le marché'), addDays(today, -24));
      done(t('Définir l’offre'), addDays(today, -19));
      done(t('Valider le budget'), addDays(today, -15));
      active(t('Finaliser le produit'), 70, 'in_progress', { startDate: addDays(today, -14), dueDate: addDays(today, 5) });
      active(t('Créer les supports'), 45, 'in_progress', { startDate: addDays(today, -10), dueDate: addDays(today, 3) });
      const page = t('Préparer la page de vente');
      todo(page, { startDate: addDays(today, -12), dueDate: addDays(today, -6), notes: 'En retard : attend les visuels définitifs.' });
      todo(t('Mettre en place le suivi'), { startDate: addDays(today, -8), dueDate: addDays(today, -2) });
      active(t('Lancer la campagne de préinscription'), 20, 'waiting', { startDate: addDays(today, -6), dueDate: addDays(today, 8) });
      todo(t('Ouvrir les ventes'), { startDate: addDays(today, 6), dueDate: addDays(today, 12) });
      todo(t('Animer la communication'), { startDate: addDays(today, 12), dueDate: addDays(today, 20) });
      todo(t('Analyser les premiers résultats'), { startDate: addDays(today, 20), dueDate: addDays(today, 26) });
      addDep(t('Lancer la campagne de préinscription'), page);

      const milestones = engine.projects.listMilestones(p3.id);
      const go = milestones.find((m) => m.name.includes('Go / No-go'));
      if (go) {
        engine.projects.setMilestoneReached(go.id, true);
        db.run('UPDATE milestones SET target_date = ?, reached_at = ? WHERE id = ?', addDays(today, -15), isoAt(addDays(today, -15)), go.id);
      }
      engine.projects.saveMilestone({ projectId: p3.id, name: 'Jour de lancement', description: 'Ouverture commerciale de l’offre.', targetDate: addDays(today, -3), importance: 5 });

      engine.content.saveNote({ projectId: p3.id, title: 'Journal de bord — retard de campagne', kind: 'journal', tags: ['démo', 'retard'], content: 'La campagne devait être lancée cette semaine. Les visuels manquent et le budget publicitaire a été dépassé.\n\nDécisions :\n- Geler les dépenses non essentielles.\n- Replanifier le lancement.\n- Prévenir les parties prenantes.' });
      engine.content.saveRisk({ projectId: p3.id, title: 'Budget publicitaire dépassé', description: 'Les dépenses de production et de publicité dépassent le budget prévisionnel.', type: 'blocker', probability: 5, impact: 4, status: 'open', cause: 'Coûts de production sous-estimés', solution: 'Suspendre les campagnes payantes et renégocier avec le prestataire.' });

      engine.tracking.saveTransaction({ projectId: p3.id, type: 'expense', category: 'Production', label: 'Production des visuels', amount: 2800, date: addDays(today, -22) });
      engine.tracking.saveTransaction({ projectId: p3.id, type: 'expense', category: 'Marketing et publicité', label: 'Campagne publicitaire', amount: 1200, date: addDays(today, -14) });
      engine.tracking.saveTransaction({ projectId: p3.id, type: 'expense', category: 'Prestataires', label: 'Montage vidéo', amount: 650, date: addDays(today, -10) });
      engine.content.addDocumentLink({ projectId: p3.id, name: 'Plan de campagne (démo)', url: 'https://example.com/demo/plan-campagne', folder: 'Marketing' });

      addTime(p3.id, 'Étudier le marché', 26, 180, 'Étude de marché');
      addTime(p3.id, 'Définir l’offre', 20, 160, 'Définition de l’offre');
      addTime(p3.id, 'Valider le budget', 15, 90, 'Validation budgétaire');
      addTime(p3.id, 'Finaliser le produit', 12, 240, 'Finalisation du produit');
      addTime(p3.id, 'Créer les supports', 10, 180, 'Supports de communication');
    }

    // ================================================================
    // 4. Formation en ligne (idée inactive)
    // ================================================================
    const p4 = engine.projects.create({
      name: 'Démo — Formation en ligne',
      status: 'idea',
      priority: 'low',
      color: '#52525b',
      icon: '📚',
      category: 'Formation',
      type: 'Formation',
      budgetInitial: 0,
      budgetPlanned: 2500,
      startPlanned: addDays(today, 5),
      endPlanned: addDays(today, 40),
      difficulty: 2,
      progressWeight: 0.6,
      tags: ['démo', 'formation', 'idée'],
      objective: 'Concevoir une formation en ligne sur la gestion de projet.',
      expectedResult: 'Modules filmés, supports téléchargeables et première session pilote.',
      notes: 'Données d’exemple : projet à l’état d’idée, sans activité récente.',
    });
    engine.projects.savePhase({ projectId: p4.id, name: 'Cadrage', weight: 40, color: '#52525b', startDate: addDays(today, 5), endDate: addDays(today, 15) });
    engine.projects.savePhase({ projectId: p4.id, name: 'Production', weight: 60, color: '#a1a1aa', startDate: addDays(today, 15), endDate: addDays(today, 40) });
    const p4tasks = tasksOf(p4.id);
    void p4tasks;

    // ================================================================
    // 5. Identité visuelle (terminé)
    // ================================================================
    const p5 = engine.projects.create({
      name: 'Démo — Identité visuelle',
      status: 'in_progress',
      priority: 'normal',
      color: '#78716c',
      icon: '🎨',
      category: 'Design',
      type: 'Identité de marque',
      budgetInitial: 2800,
      budgetPlanned: 3000,
      startPlanned: addDays(today, -35),
      startActual: addDays(today, -35),
      endPlanned: addDays(today, -2),
      difficulty: 2,
      progressWeight: 1,
      tags: ['démo', 'design', 'terminé'],
      objective: 'Créer une identité visuelle complète et cohérente.',
      expectedResult: 'Logo, charte graphique et fichiers sources livrés.',
      notes: 'Données d’exemple : projet terminé pour illustrer l’archivage.',
    });
    {
      const createDoneTask = (name: string, date: string, estimated: number, importance: number, weight: number) => {
        const task = engine.tasks.save({ projectId: p5.id, name, status: 'todo', estimatedMin: estimated, importance, weight, dueDate: date, priority: 'normal' });
        db.run('UPDATE tasks SET status = ?, progress = 100, completed_at = ?, end_date = ?, updated_at = ? WHERE id = ?', 'done', isoAt(date, 16), date, isoAt(date, 16), task.id);
        return task;
      };
      createDoneTask('Recherche et benchmark', addDays(today, -30), 180, 4, 2);
      createDoneTask('Création de trois pistes créatives', addDays(today, -22), 360, 4, 3);
      createDoneTask('Finalisation du logo et de la charte', addDays(today, -6), 480, 5, 4);
      createDoneTask('Livraison des fichiers sources', addDays(today, -2), 60, 4, 1);
      engine.projects.saveMilestone({ projectId: p5.id, name: 'Pistes créatives présentées', targetDate: addDays(today, -22), status: 'reached', importance: 4 });
      engine.projects.saveMilestone({ projectId: p5.id, name: 'Charte graphique livrée', targetDate: addDays(today, -2), status: 'reached', importance: 5 });
      engine.tracking.saveTransaction({ projectId: p5.id, type: 'expense', category: 'Logiciels et abonnements', label: 'Polices typographiques', amount: 150, date: addDays(today, -26) });
      engine.tracking.saveTransaction({ projectId: p5.id, type: 'expense', category: 'Prestataires', label: 'Illustrations sur mesure', amount: 1800, date: addDays(today, -14) });
      engine.tracking.saveTransaction({ projectId: p5.id, type: 'expense', category: 'Production', label: 'Impression des planches', amount: 800, date: addDays(today, -4) });
      engine.tracking.saveTransaction({ projectId: p5.id, type: 'income', category: 'Prestation', label: 'Facturation finale', amount: 3200, date: addDays(today, -1) });
      engine.content.saveNote({ projectId: p5.id, title: 'Compte rendu — livraison finale', kind: 'report', tags: ['démo', 'livraison'], content: 'La cliente valide la charte complète. Les fichiers sources et les déclinaisons sont transmis. Projet terminé.' });
      addTime(p5.id, 'Recherche et benchmark', 32, 180, 'Recherche');
      addTime(p5.id, 'Création de trois pistes', 24, 300, 'Pistes créatives');
      addTime(p5.id, 'Finalisation du logo', 10, 300, 'Finalisation de la charte');
      addTime(p5.id, 'Livraison des fichiers', 3, 60, 'Préparation de la livraison');
    }
    engine.projects.update(p5.id, { status: 'done', endActual: addDays(today, -1) });

    // ================================================================
    // Objectifs, documents transverses
    // ================================================================
    const weekStart = startOfWeek(today, 1);
    engine.tracking.saveObjective({ title: 'Finaliser la page d’accueil du site', period: 'day', dateRef: today, projectId: p1.id, completed: 1 });
    engine.tracking.saveObjective({ title: 'Préparer le plan de tests navigateurs', period: 'day', dateRef: today, projectId: p1.id, completed: 0 });
    engine.tracking.saveObjective({ title: 'Débloquer l’intégration de l’API mobile', period: 'day', dateRef: today, projectId: p2.id, completed: 0 });
    engine.tracking.saveObjective({ title: 'Livrer les maquettes du site', period: 'week', dateRef: weekStart, projectId: p1.id, completed: 1 });
    engine.tracking.saveObjective({ title: 'Obtenir la validation technique mobile', period: 'week', dateRef: weekStart, projectId: p2.id, completed: 0 });
    engine.content.addDocumentLink({ name: 'Guide de démarrage Pilotis (démo)', url: 'https://example.com/demo/guide-pilotis', folder: 'Ressources', notes: 'Lien d’exemple pour la bibliothèque documentaire.' });
    engine.content.saveNote({ title: 'Idée — suivi des habitudes', kind: 'idea', tags: ['démo', 'idée'], content: 'Créer un petit tableau de bord personnel pour suivre les habitudes et les objectifs hebdomadaires.' });
    engine.content.addDocumentLink({ projectId: p4.id, name: 'Plan de formation (démo)', url: 'https://example.com/demo/plan-formation', folder: 'Pédagogie' });

    // ================================================================
    // Dates & historique cohérents
    // ================================================================
    const touchDates: { id: number; created: string; updated: string; lastActivity: string; completed?: string }[] = [
      { id: p1.id, created: addDays(today, -26), updated: isoAt(today, 10), lastActivity: isoAt(today, 10) },
      { id: p2.id, created: addDays(today, -42), updated: isoAt(today, 9), lastActivity: isoAt(today, 9) },
      { id: p3.id, created: addDays(today, -32), updated: isoAt(addDays(today, -9), 17), lastActivity: isoAt(addDays(today, -9), 17) },
      { id: p4.id, created: addDays(today, -16), updated: isoAt(addDays(today, -14), 12), lastActivity: isoAt(addDays(today, -14), 12) },
      { id: p5.id, created: addDays(today, -38), updated: isoAt(addDays(today, -1), 16), lastActivity: isoAt(addDays(today, -1), 16), completed: isoAt(addDays(today, -1), 16) },
    ];
    for (const t of touchDates) {
      db.run(
        'UPDATE projects SET created_at = ?, updated_at = ?, last_activity_at = ?, completed_at = COALESCE(?, completed_at) WHERE id = ?',
        isoAt(t.created, 9),
        t.updated,
        t.lastActivity,
        t.completed ?? null,
        t.id,
      );
    }
    // Les tâches terminées de p5 sont datées d'hier pour le bilan.
    // L'activité de démonstration est antérieure à aujourd'hui (sauf ce qui est déjà daté aujourd'hui).
    db.run('UPDATE activity_log SET created_at = ? WHERE created_at > ?', isoAt(addDays(today, -1), 20), isoAt(addDays(today, -1), 20));

    for (const p of [p1, p2, p3, p4, p5]) engine.recomputeProject(p.id, { fireEvents: false });

    // Trace de progression sur 30 jours
    const historySpecs: { id: number; base: number }[] = [
      { id: p1.id, base: 18 },
      { id: p2.id, base: 14 },
      { id: p3.id, base: 8 },
      { id: p4.id, base: 0 },
      { id: p5.id, base: 82 },
    ];
    for (const spec of historySpecs) {
      const proj = db.get<any>('SELECT * FROM projects WHERE id = ?', spec.id);
      if (!proj) continue;
      const current = Number(proj.progress) || 0;
      const createdDate = String(proj.createdAt).slice(0, 10);
      for (let i = 29; i >= 1; i -= 1) {
        const date = addDays(today, -i);
        const localCreated = new Date(proj.createdAt);
        const createdLocal = `${localCreated.getFullYear()}-${String(localCreated.getMonth() + 1).padStart(2, '0')}-${String(localCreated.getDate()).padStart(2, '0')}`;
        if (date < createdLocal && date < createdDate) continue;
        const frac = (29 - i) / 29;
        // Courbe douce avec un léger palier en milieu de période.
        const eased = Math.pow(frac, 1.08);
        let value = spec.base + (current - spec.base) * eased;
        if (i === 1) value = Math.max(spec.base, current - Math.max(0.8, (current - spec.base) / 12));
        value = round1(Math.min(current, Math.max(0, value)));
        const planned = round1(theoreticalProgressAt(proj, date));
        db.run(
          `INSERT INTO progress_history (project_id, date, progress, planned_progress, created_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(project_id, date) DO UPDATE SET progress = excluded.progress, planned_progress = excluded.planned_progress`,
          spec.id,
          date,
          value,
          planned,
          isoAt(date, 20),
        );
      }
    }
    for (const p of [p1, p2, p3, p4, p5]) engine.recomputeProject(p.id, { fireEvents: false });

    // Statuts finaux (après recalculs)
    db.run('UPDATE projects SET status = ? WHERE id = ?', 'watch', p2.id);
    db.run('UPDATE projects SET status = ? WHERE id = ?', 'difficulty', p3.id);

    // Lance un balayage pour alimenter le centre de notifications.
    engine.automations.runScheduled();
  } finally {
    engine.suppressNotifications = prevSuppress;
  }
  void nowIso;
}
