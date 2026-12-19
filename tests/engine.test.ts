import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Engine } from '../electron/engine';
import { loadDemoData } from '../electron/demo';
import { addDays, todayStr } from '../shared/date';

function makeEngine(): { engine: Engine; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilotis-test-'));
  const engine = new Engine({ dbPath: path.join(dir, 'pilotis.db'), docsDir: path.join(dir, 'fichiers') });
  engine.suppressNotifications = true;
  return { engine, dir };
}

describe('Pilotis — moteur métier', () => {
  let engine: Engine;
  let dir: string;

  beforeEach(() => {
    const made = makeEngine();
    engine = made.engine;
    dir = made.dir;
  });

  afterEach(() => {
    engine.close();
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  it('crée un projet avec phases, tâches et calcule la progression sans double comptage', () => {
    const p = engine.projects.create({ name: 'Test progression', progressionMode: 'weighted', startPlanned: addDays(todayStr(), -5), endPlanned: addDays(todayStr(), 5) });
    const phase = engine.projects.savePhase({ projectId: p.id, name: 'Phase 1', weight: 1 });
    const parent = engine.tasks.save({ projectId: p.id, phaseId: phase.id, name: 'Parent', weight: 10, progress: 0, status: 'in_progress' });
    const child1 = engine.tasks.save({ projectId: p.id, phaseId: phase.id, parentId: parent.id, name: 'Enfant 1', weight: 1, status: 'done' });
    const child2 = engine.tasks.save({ projectId: p.id, phaseId: phase.id, parentId: parent.id, name: 'Enfant 2', weight: 1, status: 'todo' });
    const sibling = engine.tasks.save({ projectId: p.id, phaseId: phase.id, name: 'Autre', weight: 1, status: 'done' });
    void child1;
    void child2;
    void sibling;

    engine.recomputeProject(p.id, { fireEvents: false });
    let summary = engine.getSummaryById(p.id)!;
    // Feuilles : 2 enfants (100, 0) + Autre (100) => 66.7 ; le parent (poids 10) ne compte pas.
    expect(summary.progress).toBeCloseTo(66.7, 1);

    // Le parent affiché reprend la progression de ses enfants (50 %).
    const tasks = engine.tasks.list({ projectId: p.id });
    expect(tasks.find((t) => t.id === parent.id)!.progress).toBe(50);

    // Mode par nombre de tâches : 2 feuilles terminées sur 3.
    engine.projects.update(p.id, { progressionMode: 'tasks' });
    summary = engine.getSummaryById(p.id)!;
    expect(summary.progress).toBeCloseTo(66.7, 1);

    // Mode manuel
    engine.projects.setManualProgress(p.id, 42);
    summary = engine.getSummaryById(p.id)!;
    expect(summary.progress).toBe(42);
    expect(summary.progressionMode).toBe('manual');

    // Mode jalons
    engine.projects.update(p.id, { progressionMode: 'milestones' });
    const m1 = engine.projects.saveMilestone({ projectId: p.id, name: 'J1', targetDate: addDays(todayStr(), 2) });
    engine.projects.saveMilestone({ projectId: p.id, name: 'J2', targetDate: addDays(todayStr(), 3) });
    engine.projects.setMilestoneReached(m1.id, true);
    expect(engine.getSummaryById(p.id)!.progress).toBe(50);

    // Mode phases : deux phases pondérées 1 et 3
    engine.projects.update(p.id, { progressionMode: 'phases' });
    const phase2 = engine.projects.savePhase({ projectId: p.id, name: 'Phase 2', weight: 3 });
    engine.tasks.save({ projectId: p.id, phaseId: phase2.id, name: 'Tâche phase 2', status: 'done', weight: 1 });
    // Phase 1 = 66.7 (3 feuilles), Phase 2 = 100 -> (66.7*1 + 100*3)/4 = 91.7
    engine.recomputeProject(p.id, { fireEvents: false });
    expect(engine.getSummaryById(p.id)!.progress).toBeCloseTo(91.7, 1);
  });

  it('empêche les cycles de dépendances et de hiérarchie', () => {
    const p = engine.projects.create({ name: 'Dépendances' });
    const a = engine.tasks.save({ projectId: p.id, name: 'A' });
    const b = engine.tasks.save({ projectId: p.id, name: 'B', dependsOn: [a.id] });
    expect(() => engine.tasks.save({ id: a.id, name: 'A', dependsOn: [b.id] })).toThrow(/circulaire/i);
    expect(() => engine.tasks.save({ projectId: p.id, name: 'C', parentId: a.id, status: 'todo' })).not.toThrow();
    const c = engine.tasks.list({ projectId: p.id }).find((t) => t.name === 'C')!;
    expect(() => engine.tasks.save({ id: a.id, name: 'A', parentId: c.id })).toThrow(/sous-tâche/i);
    expect(() => engine.tasks.save({ projectId: p.id, name: 'Self', parentId: c.id })).not.toThrow();
  });

  it('gère les sous-tâches multi-niveaux, la duplication, la récurrence et le déplacement', () => {
    const p1 = engine.projects.create({ name: 'P1' });
    const p2 = engine.projects.create({ name: 'P2' });
    const root = engine.tasks.save({ projectId: p1.id, name: 'Racine', dueDate: todayStr(), recurrenceRule: 'weekly', estimatedMin: 60 });
    const child = engine.tasks.save({ projectId: p1.id, parentId: root.id, name: 'Enfant' });
    const grand = engine.tasks.save({ projectId: p1.id, parentId: child.id, name: 'Petit-enfant' });
    const done = engine.tasks.updateStatus(root.id, 'done');
    expect(done.status).toBe('done');
    const all = engine.tasks.list({ projectId: p1.id });
    expect(all.find((t) => t.id === root.id)!.status).toBe('done');
    // Occurrence récurrente créée pour dans 7 jours
    const next = all.find((t) => t.name === 'Racine' && t.id !== root.id);
    expect(next).toBeTruthy();
    expect(next!.dueDate).toBe(addDays(todayStr(), 7));
    expect(next!.status).toBe('todo');

    // Duplication de la tâche racine avec ses descendants
    const dup = engine.tasks.duplicate(root.id);
    expect(dup.name).toContain('(copie)');
    const dupChildren = engine.tasks.list({ projectId: p1.id }).filter((t) => t.parentId === dup.id);
    expect(dupChildren.length).toBe(1);
    const dupGrand = engine.tasks.list({ projectId: p1.id }).filter((t) => t.parentId === dupChildren[0].id);
    expect(dupGrand.length).toBe(1);

    // Déplacement d'un parent vers un autre projet : les descendants suivent.
    engine.tasks.save({ id: root.id, name: 'Racine', projectId: p2.id });
    const moved = engine.tasks.list({ projectId: p2.id }).map((t) => t.id);
    expect(moved).toContain(root.id);
    expect(moved).toContain(child.id);
    expect(moved).toContain(grand.id);
    expect(engine.tasks.list({ projectId: p1.id }).map((t) => t.id)).not.toContain(child.id);
  });

  it('gère le chronomètre (pause, reprise, arrêt) et la saisie manuelle', () => {
    const p = engine.projects.create({ name: 'Temps' });
    const t = engine.tasks.save({ projectId: p.id, name: 'Tâche chronométrée', estimatedMin: 120 });
    const started = engine.tracking.startTimer({ taskId: t.id, description: 'Session' });
    expect(started.isRunning).toBe(1);
    expect(started.projectId).toBe(p.id);
    engine.db.run('UPDATE time_entries SET start_time = ? WHERE id = ?', new Date(Date.now() - 10 * 60_000).toISOString(), started.id);
    const paused = engine.tracking.pauseTimer()!;
    expect(paused.isPaused).toBe(1);
    expect(paused.elapsedSec).toBeGreaterThanOrEqual(599);
    expect(paused.elapsedSec).toBeLessThanOrEqual(602);
    const pausedDuration = paused.elapsedSec!;
    // Le temps ne s'écoule plus en pause
    engine.db.run('UPDATE time_entries SET start_time = ? WHERE id = ?', new Date(Date.now() - 60 * 60_000).toISOString(), started.id);
    expect(engine.tracking.activeTimer()!.elapsedSec).toBe(pausedDuration);
    const resumed = engine.tracking.resumeTimer()!;
    expect(resumed.isPaused).toBe(0);
    engine.db.run('UPDATE time_entries SET start_time = ? WHERE id = ?', new Date(Date.now() - 5 * 60_000).toISOString(), started.id);
    const stopped = engine.tracking.stopTimer()!;
    expect(stopped.isRunning).toBe(0);
    expect(stopped.durationSec).toBeGreaterThanOrEqual(899);
    expect(engine.tracking.activeTimer()).toBeNull();

    // Nouveau chronomètre : un seul actif à la fois
    const second = engine.tracking.startTimer({ projectId: p.id });
    engine.tracking.startTimer({ taskId: t.id });
    const active = engine.tracking.activeTimer()!;
    expect(active.taskId).toBe(t.id);
    expect(active.id).not.toBe(second.id);
    engine.tracking.stopTimer();

    engine.tracking.saveManualTime({ projectId: p.id, taskId: t.id, date: todayStr(), durationMin: 30, description: 'Saisie manuelle' });
    const entries = engine.tracking.listTime({ taskId: t.id });
    expect(entries.length).toBeGreaterThanOrEqual(3);
    const task = engine.tasks.list({ projectId: p.id }).find((x) => x.id === t.id)!;
    expect(task.actualMin).toBeGreaterThan(20);
  });

  it('calcule les budgets, alerte en cas de dépassement et gère les justificatifs', () => {
    const p = engine.projects.create({ name: 'Budget', budgetInitial: 900, budgetPlanned: 1000 });
    engine.tracking.saveTransaction({ projectId: p.id, type: 'expense', category: 'Logiciels et abonnements', label: 'Outils', amount: 850, date: todayStr() });
    let summary = engine.getSummaryById(p.id)!;
    expect(summary.budget.expenses).toBe(850);
    expect(summary.budget.percent).toBe(85);
    expect(summary.budget.overBudget).toBe(false);
    expect(summary.budget.warning).toBe(true);

    engine.tracking.saveTransaction({ projectId: p.id, type: 'income', category: 'Prestation', label: 'Acompte', amount: 500, date: todayStr() });
    engine.tracking.saveTransaction({ projectId: p.id, type: 'expense', category: 'Matériel', label: 'Serveur', amount: 400, date: todayStr() });
    summary = engine.getSummaryById(p.id)!;
    expect(summary.budget.expenses).toBe(1250);
    expect(summary.budget.incomes).toBe(500);
    expect(summary.budget.available).toBe(250);
    expect(summary.budget.overBudget).toBe(false);

    engine.tracking.saveTransaction({ projectId: p.id, type: 'expense', category: 'Matériel', label: 'Disque', amount: 400, date: todayStr() });
    summary = engine.getSummaryById(p.id)!;
    expect(summary.budget.available).toBe(-150);
    expect(summary.budget.overBudget).toBe(true);

    // Notification de dépassement (règle intégrée)
    const notifs = engine.notifications.list();
    expect(notifs.some((n) => n.type === 'budget_overrun' && n.projectId === p.id)).toBe(true);

    // Justificatif
    const src = path.join(dir, 'facture.txt');
    fs.writeFileSync(src, 'Facture de test', 'utf8');
    const tx = engine.tracking.listTransactions({ projectId: p.id })[0];
    const updated = engine.tracking.setTransactionAttachment(tx.id, src);
    expect(updated.attachmentName).toBe('facture.txt');
    expect(fs.existsSync(engine.resolveManaged(updated.attachmentPath!))).toBe(true);
    engine.tracking.deleteTransaction(tx.id);
    const trash = engine.content.listTrash();
    expect(trash.some((i) => i.type === 'transaction' && i.id === tx.id)).toBe(true);
    engine.content.restoreTrash({ type: 'transaction', id: tx.id });
    expect(engine.tracking.listTransactions({ projectId: p.id }).some((t) => t.id === tx.id)).toBe(true);
  });

  it('gère documents, notes, risques, recherche et corbeille hiérarchique', () => {
    const p = engine.projects.create({ name: 'Contenu', color: '#38bdf8' });
    const parent = engine.tasks.save({ projectId: p.id, name: 'Tâche parente pour suppression' });
    engine.tasks.save({ projectId: p.id, parentId: parent.id, name: 'Sous-tâche à supprimer' });

    const src = path.join(dir, 'document test.pdf');
    fs.writeFileSync(src, '%PDF-1.4 test', 'utf8');
    const doc = engine.content.addDocumentFromPath(src, { projectId: p.id, folder: 'Contrats' });
    expect(doc.type).toBe('pdf');
    expect(fs.existsSync(engine.resolveManaged(doc.filePath!))).toBe(true);
    const link = engine.content.addDocumentLink({ projectId: p.id, name: 'Site utile', url: 'example.com' });
    expect(link.externalUrl).toBe('https://example.com');

    const note = engine.content.saveNote({ projectId: p.id, title: 'Note de test', content: 'Contenu recherchable licorne', kind: 'private' });
    const risk = engine.content.saveRisk({ projectId: p.id, title: 'Risque majeur', probability: 4, impact: 4, type: 'risk' });
    expect(risk.probability * risk.impact).toBe(16);

    const results = engine.content.searchAll('licorne');
    expect(results.notes.some((n) => n.id === note.id)).toBe(true);
    expect(engine.content.searchAll('Contenu').projects.some((x) => x.id === p.id)).toBe(true);

    // Suppression d'une tâche parente : les descendants vont dans le même lot de corbeille.
    engine.tasks.delete(parent.id);
    let trash = engine.content.listTrash();
    const taskTrash = trash.find((i) => i.type === 'task');
    expect(taskTrash).toBeTruthy();
    expect(taskTrash!.extraCount).toBe(1);

    // Restauration du lot complet
    engine.content.restoreTrash({ type: 'task', id: taskTrash!.id, batch: taskTrash!.batch });
    expect(engine.tasks.list({ projectId: p.id }).length).toBe(2);

    // Document : suppression puis restauration
    engine.content.deleteDocument(doc.id);
    trash = engine.content.listTrash();
    expect(trash.some((i) => i.type === 'document' && i.id === doc.id)).toBe(true);
    engine.content.restoreTrash({ type: 'document', id: doc.id });
    expect(engine.content.listDocuments({ projectId: p.id }).some((d) => d.id === doc.id)).toBe(true);

    // Projet : suppression, restauration, suppression définitive
    engine.projects.delete(p.id);
    expect(engine.projects.list({ archived: 'all' }).some((x) => x.id === p.id)).toBe(false);
    expect(engine.content.listTrash().some((i) => i.type === 'project' && i.id === p.id)).toBe(true);
    engine.projects.restore(p.id);
    expect(engine.projects.list().some((x) => x.id === p.id)).toBe(true);
    engine.projects.delete(p.id);
    engine.content.purgeTrash({ type: 'project', id: p.id });
    expect(engine.db.get('SELECT id FROM projects WHERE id = ?', p.id)).toBeNull();
    // Le fichier du document a été retiré du stockage
    expect(fs.existsSync(engine.resolveManaged(doc.filePath!))).toBe(false);
  });

  it('duplique un projet intégralement et protège les fichiers partagés', () => {
    const p = engine.projects.create({ name: 'Original', budgetPlanned: 500 });
    const phase = engine.projects.savePhase({ projectId: p.id, name: 'Phase A', weight: 2 });
    const t1 = engine.tasks.save({ projectId: p.id, phaseId: phase.id, name: 'Tâche 1', status: 'done', estimatedMin: 60 });
    const t2 = engine.tasks.save({ projectId: p.id, phaseId: phase.id, name: 'Tâche 2', dependsOn: [t1.id] });
    engine.projects.saveMilestone({ projectId: p.id, name: 'Jalon A', targetDate: addDays(todayStr(), 3) });
    engine.tracking.saveTransaction({ projectId: p.id, type: 'expense', category: 'Divers', label: 'Dépense', amount: 100, date: todayStr() });
    const src = path.join(dir, 'piece.txt');
    fs.writeFileSync(src, 'contenu', 'utf8');
    engine.content.addDocumentFromPath(src, { projectId: p.id });
    void t2;

    const copy = engine.projects.duplicate(p.id);
    expect(copy.name).toBe('Original (copie)');
    const detail = engine.projects.get(copy.id);
    expect(detail.phases.length).toBe(1);
    expect(detail.tasks.length).toBe(2);
    expect(detail.tasks.find((t) => t.name === 'Tâche 2')!.dependsOn.length).toBe(1);
    expect(detail.milestones.length).toBe(1);
    expect(detail.transactions.length).toBe(1);
    expect(detail.documents.length).toBe(1);

    // Purger l'original ne doit pas supprimer le fichier utilisé par la copie.
    engine.projects.delete(p.id);
    engine.content.restoreTrash; // no-op de référence
    engine.content.purgeTrash({ type: 'project', id: p.id });
    const copyDoc = engine.projects.get(copy.id).documents[0];
    expect(fs.existsSync(engine.resolveManaged(copyDoc.filePath!))).toBe(true);

    // Export / import
    const exported = engine.projects.buildProjectExport(copy.id);
    const imported = engine.projects.importData(exported);
    expect(imported.name).toBe('Original (copie) (importé)');
    const importedDetail = engine.projects.get(imported.id);
    expect(importedDetail.tasks.length).toBe(2);
    expect(importedDetail.phases.length).toBe(1);
  });

  it('exécute les automatisations (tâche bloquée, échéance proche) sans doublon', () => {
    const p = engine.projects.create({ name: 'Automatisations', status: 'in_progress' });
    const blocked = engine.tasks.save({ projectId: p.id, name: 'Tâche bloquée', status: 'blocked', dueDate: todayStr() });
    const project = engine.getSummaryById(p.id)!;
    expect(project.status).toBe('watch');
    const notifsBlocked = engine.notifications.list().filter((n) => n.type === 'task_blocked' && n.taskId === blocked.id);
    expect(notifsBlocked.length).toBe(1);

    engine.automations.runScheduled();
    engine.automations.runScheduled();
    const dueNotifs = engine.notifications.list().filter((n) => n.type === 'due_soon' && n.taskId === blocked.id);
    expect(dueNotifs.length).toBe(1);

    const rules = engine.automations.data().rules;
    expect(rules.length).toBeGreaterThanOrEqual(9);
    expect(() => engine.automations.deleteRule(rules.find((r) => r.builtin)!.id)).toThrow();
    const custom = engine.automations.saveRule({ name: 'Ma règle', triggerType: 'task_overdue', actionType: 'log' });
    expect(custom.builtin).toBe(0);
    engine.automations.deleteRule(custom.id);
  });

  it('charge les données d’exemple et produit un Cockpit complet et cohérent', () => {
    loadDemoData(engine);
    const projects = engine.projects.list({ archived: 'all' });
    expect(projects.length).toBeGreaterThanOrEqual(5);
    expect(projects.every((p) => p.name.startsWith('Démo — '))).toBe(true);

    const cockpit = engine.getCockpit();
    expect(cockpit.stats.totalProjects).toBeGreaterThanOrEqual(5);
    expect(cockpit.stats.doneTasks).toBeGreaterThan(0);
    expect(cockpit.stats.overdueTasks).toBeGreaterThan(0);
    expect(cockpit.nextActions.length).toBe(10);
    expect(cockpit.nextActions.every((a, i, arr) => i === 0 || arr[i - 1].score >= a.score)).toBe(true);
    expect(cockpit.rankings.length).toBe(9);
    expect(cockpit.rankings.find((r) => r.id === 'inactive')!.items.length).toBeGreaterThan(0);
    expect(cockpit.rankings.find((r) => r.id === 'budget')!.items.length).toBeGreaterThan(0);
    expect(cockpit.inactiveProjects.length).toBeGreaterThan(0);
    expect(cockpit.healthProjects.some((p) => ['difficult', 'critical', 'watch'].includes(p.health.status))).toBe(true);
    expect(cockpit.daily.objectives.length).toBeGreaterThan(0);
    expect(cockpit.weekly.milestones.length).toBeGreaterThan(0);
    expect(cockpit.progress.history.length).toBe(30);
    expect(cockpit.progress.delta7).toBeGreaterThan(0);
    expect(cockpit.progress.delta30).toBeGreaterThanOrEqual(cockpit.progress.delta7);
    expect(cockpit.dailyReview.completedTasks.length).toBeGreaterThan(0);
    expect(cockpit.dailyReview.projectsAdvanced.length).toBeGreaterThan(0);
    expect(cockpit.dailyReview.projectsNotAdvanced.length).toBeGreaterThan(0);
    expect(cockpit.weeklyReview.tasksDone).toBeGreaterThan(0);
    expect(cockpit.weeklyReview.blockers.length).toBeGreaterThan(0);
    expect(cockpit.productivity.breakdown.length).toBe(5);
    expect(cockpit.productivity.score).toBeGreaterThan(0);
    expect(() => loadDemoData(engine)).toThrow(/déjà/);
    const notifs = engine.notifications.list();
    expect(notifs.length).toBeGreaterThan(0);
  });

  it('persiste toutes les données après fermeture et réouverture', () => {
    const p = engine.projects.create({ name: 'Persistance' });
    engine.tasks.save({ projectId: p.id, name: 'Tâche persistante', dueDate: todayStr() });
    engine.content.saveNote({ projectId: p.id, title: 'Note persistante', content: 'Texte' });
    engine.tracking.saveTransaction({ projectId: p.id, type: 'expense', label: 'Dépense persistante', amount: 12.5, date: todayStr() });
    engine.close();
    const engine2 = new Engine({ dbPath: path.join(dir, 'pilotis.db'), docsDir: path.join(dir, 'fichiers') });
    const projects = engine2.projects.list();
    expect(projects.some((x) => x.name === 'Persistance')).toBe(true);
    const detail = engine2.projects.get(projects.find((x) => x.name === 'Persistance')!.id);
    expect(detail.tasks.length).toBe(1);
    expect(detail.notes.length).toBe(1);
    expect(detail.transactions.length).toBe(1);
    engine2.close();
    // Empêche le afterEach de fermer une seconde fois le moteur déjà fermé.
    engine = new Engine({ dbPath: ':memory:', docsDir: dir });
  });
});
