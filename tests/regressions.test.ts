import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Engine } from '../electron/engine';
import { addDays, formatDate, startOfWeek, todayStr } from '../shared/date';
import { KANBAN_COLORS, PHASE_COLORS, PROJECT_COLORS } from '../shared/constants';

function makeEngine(): { engine: Engine; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilotis-reg-'));
  const engine = new Engine({ dbPath: path.join(dir, 'pilotis.db'), docsDir: path.join(dir, 'fichiers') });
  engine.suppressNotifications = true;
  return { engine, dir };
}

describe('Pilotis — non-régressions', () => {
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

  it('utilise le dernier instantané antérieur ou égal à la date demandée et prolonge le premier point connu', () => {
    const today = todayStr();
    const p = engine.projects.create({
      name: 'Historique',
      progressionMode: 'manual',
      manualProgress: 60,
      startPlanned: addDays(today, -20),
      endPlanned: addDays(today, 10),
    });
    engine.projects.setManualProgress(p.id, 60);
    const insertSnapshot = (date: string, progress: number) => {
      engine.db.run(
        `INSERT INTO progress_history (project_id, date, progress, planned_progress, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(project_id, date) DO UPDATE SET progress = excluded.progress`,
        p.id,
        date,
        progress,
        0,
        new Date().toISOString(),
      );
    };
    insertSnapshot(addDays(today, -10), 10);
    insertSnapshot(addDays(today, -5), 40);

    const cockpit = engine.getCockpit();
    const history = cockpit.progress.history;
    expect(history).toHaveLength(30);
    const at = (date: string) => history.find((h) => h.date === date)!;
    expect(at(addDays(today, -7)).actual).toBe(10);
    expect(at(addDays(today, -10)).actual).toBe(10);
    expect(at(addDays(today, -5)).actual).toBe(40);
    expect(at(addDays(today, -20)).actual).toBe(10);
    expect(at(today).actual).toBe(60);
    expect(cockpit.progress.delta7).toBeCloseTo(50, 1);

    const weekStart = startOfWeek(today, 1);
    const before = [addDays(today, -10), addDays(today, -5)].filter((d) => d <= weekStart).sort().pop()!;
    const expectedBefore = before === addDays(today, -10) ? 10 : 40;
    const perProject = cockpit.weeklyReview.perProject.find((x) => x.id === p.id)!;
    expect(perProject.delta).toBeCloseTo(60 - expectedBefore, 1);
  });

  it('masque les dépendances et les tâches bloquées supprimées', () => {
    const p = engine.projects.create({ name: 'Dépendances' });
    const a = engine.tasks.save({ projectId: p.id, name: 'A' });
    const b = engine.tasks.save({ projectId: p.id, name: 'B', dependsOn: [a.id] });
    const c = engine.tasks.save({ projectId: p.id, name: 'C', dependsOn: [b.id] });

    let list = engine.tasks.list({ projectId: p.id });
    expect(list.find((t) => t.id === b.id)!.dependsOn).toEqual([a.id]);
    expect(list.find((t) => t.id === a.id)!.blocks).toEqual([b.id]);
    expect(list.find((t) => t.id === b.id)!.blocks).toEqual([c.id]);

    engine.tasks.delete(a.id);
    list = engine.tasks.list({ projectId: p.id });
    expect(list.find((t) => t.id === b.id)!.dependsOn).toEqual([]);
    expect(list.find((t) => t.id === b.id)!.isBlockedByDeps).toBe(false);
    expect(engine.tasks.get(b.id).task.dependsOn).toEqual([]);

    engine.tasks.delete(c.id);
    list = engine.tasks.list({ projectId: p.id });
    expect(list.find((t) => t.id === b.id)!.blocks).toEqual([]);
  });

  it('refuse les liens aux schémas dangereux et normalise les adresses sans schéma', () => {
    const p = engine.projects.create({ name: 'Liens' });
    for (const bad of ['javascript:alert(1)', 'file:///C:/Windows/win.ini', 'data:text/html,<h1>x</h1>', 'mailto:test@example.com', 'pas un lien']) {
      expect(() => engine.content.addDocumentLink({ projectId: p.id, url: bad })).toThrow();
    }
    const bare = engine.content.addDocumentLink({ projectId: p.id, url: 'example.com' });
    expect(bare.externalUrl).toBe('https://example.com');
    const full = engine.content.addDocumentLink({ projectId: p.id, url: 'https://example.com/page?a=1' });
    expect(full.externalUrl).toBe('https://example.com/page?a=1');
  });

  it('importe un projet robustement : colonne Kanban inconnue, tableaux manquants, URL dangereuse', () => {
    const p = engine.projects.create({ name: 'Source import', status: 'in_progress' });
    const phase = engine.projects.savePhase({ projectId: p.id, name: 'Phase 1' });
    const task = engine.tasks.save({ projectId: p.id, phaseId: phase.id, name: 'Tâche source' });
    engine.content.addDocumentLink({ projectId: p.id, taskId: task.id, name: 'Lien', url: 'https://example.com' });
    engine.tracking.saveTransaction({ projectId: p.id, type: 'expense', label: 'Achat', amount: 42, date: todayStr() });
    const payload = engine.projects.buildProjectExport(p.id);
    payload.project.archived = true;
    payload.project.status = 'in_progress';
    payload.tasks[0].kanbanColumnId = 999999;
    payload.documents[0].externalUrl = 'javascript:alert(1)';
    payload.documents[0].type = 'link';
    delete payload.milestones;
    payload.risks = 'invalide';

    const imported = engine.projects.importData(payload);
    expect(imported.archived).toBe(1);
    expect(imported.status).toBe('archived');
    const importedTasks = engine.tasks.list({ projectId: imported.id, includeArchived: true });
    expect(importedTasks).toHaveLength(1);
    expect(importedTasks[0].kanbanColumnId).toBeNull();
    const importedDocs = engine.content.listDocuments({ projectId: imported.id });
    expect(importedDocs).toHaveLength(1);
    expect(importedDocs[0].externalUrl).toBeNull();
    expect(importedDocs[0].type).toBe('other');
    expect(engine.tracking.listTransactions({ projectId: imported.id })).toHaveLength(1);

    expect(() => engine.projects.importData({ format: 'pilotis-project', project: { name: '   ' } })).toThrow();
  });

  it('restaure une version sans ressusciter les tâches supprimées et sans colonne Kanban disparue', () => {
    const p = engine.projects.create({ name: 'Versions' });
    const phase = engine.projects.savePhase({ projectId: p.id, name: 'Phase' });
    const a = engine.tasks.save({ projectId: p.id, phaseId: phase.id, name: 'A' });
    const b = engine.tasks.save({ projectId: p.id, phaseId: phase.id, name: 'B' });
    const doc = engine.content.addDocumentLink({ projectId: p.id, taskId: a.id, name: 'Doc A', url: 'https://example.com' });
    engine.tasks.delete(b.id);
    const v1 = engine.projects.createVersion(p.id, 'v1');
    engine.projects.restoreVersion(v1.id);
    let tasks = engine.tasks.list({ projectId: p.id });
    expect(tasks.map((t) => t.name)).toEqual(['A']);
    const restoredA = tasks[0];
    expect(restoredA.phaseId).not.toBeNull();
    expect(engine.content.getDocument(doc.id).taskId).toBe(restoredA.id);

    const col = engine.tasks.addColumn({ title: 'Perso' });
    engine.tasks.moveKanban({ taskId: restoredA.id, columnId: col.id });
    const v2 = engine.projects.createVersion(p.id, 'v2');
    engine.tasks.deleteColumn(col.id);
    engine.projects.restoreVersion(v2.id);
    tasks = engine.tasks.list({ projectId: p.id });
    expect(tasks).toHaveLength(1);
    expect(tasks[0].kanbanColumnId).toBeNull();
    expect(engine.content.getDocument(doc.id).taskId).toBe(tasks[0].id);
  });

  it('ne recrée pas une occurrence de récurrence déjà générée', () => {
    const p = engine.projects.create({ name: 'Récurrence' });
    const today = todayStr();
    const task = engine.tasks.save({ projectId: p.id, name: 'Rituel', dueDate: today, recurrenceRule: 'daily' });
    engine.tasks.updateStatus(task.id, 'done');
    const tomorrow = addDays(today, 1);
    let occurrences = engine.tasks.list({ projectId: p.id }).filter((t) => t.name === 'Rituel' && t.dueDate === tomorrow);
    expect(occurrences).toHaveLength(1);

    engine.tasks.updateStatus(task.id, 'todo');
    engine.tasks.updateStatus(task.id, 'done');
    occurrences = engine.tasks.list({ projectId: p.id }).filter((t) => t.name === 'Rituel' && t.dueDate === tomorrow);
    expect(occurrences).toHaveLength(1);
  });

  it('valide les dates de temps, conserve l’heure lors d’un changement de date et valide les objectifs', () => {
    const p = engine.projects.create({ name: 'Temps' });
    expect(() => engine.tracking.saveManualTime({ projectId: p.id, date: '2026-02-31', durationMin: 30 })).toThrow();
    const created = engine.tracking.saveManualTime({ projectId: p.id, date: '2026-03-01', durationMin: 30, description: 'Test' });
    const updated = engine.tracking.saveManualTime({ id: created.id, projectId: p.id, date: '2026-03-05', durationMin: 45 });
    expect(updated.date).toBe('2026-03-05');
    expect(updated.durationSec).toBe(45 * 60);
    const before = new Date(created.startTime);
    const after = new Date(updated.startTime);
    expect(after.getDate()).toBe(5);
    expect(after.getHours()).toBe(before.getHours());
    expect(after.getMinutes()).toBe(before.getMinutes());
    expect(new Date(updated.endTime!).getTime() - after.getTime()).toBe(45 * 60 * 1000);

    const fallback = engine.tracking.saveObjective({ title: 'Objectif', period: 'day', dateRef: '2026-13-99' });
    expect(fallback.dateRef).toBe(todayStr());
    const valid = engine.tracking.saveObjective({ title: 'Objectif 2', period: 'week', dateRef: '2026-03-02' });
    expect(valid.dateRef).toBe('2026-03-02');
  });

  it('gère les transactions imbriquées avec des points de sauvegarde', () => {
    engine.db.transaction(() => {
      engine.db.run("INSERT INTO saved_searches (name, query, filters, created_at) VALUES ('externe', '', '{}', 'x')");
      try {
        engine.db.transaction(() => {
          engine.db.run("INSERT INTO saved_searches (name, query, filters, created_at) VALUES ('interne', '', '{}', 'x')");
          throw new Error('annulation interne');
        });
      } catch {
        /* l'erreur interne est ignorée */
      }
    });
    const names = engine.db.all<{ name: string }>('SELECT name FROM saved_searches').map((r) => r.name);
    expect(names).toEqual(['externe']);

    expect(() =>
      engine.db.transaction(() => {
        engine.db.run("INSERT INTO saved_searches (name, query, filters, created_at) VALUES ('externe2', '', '{}', 'x')");
        engine.db.transaction(() => {
          engine.db.run("INSERT INTO saved_searches (name, query, filters, created_at) VALUES ('interne2', '', '{}', 'x')");
        });
        throw new Error('annulation externe');
      }),
    ).toThrow();
    const after = engine.db.all<{ name: string }>('SELECT name FROM saved_searches').map((r) => r.name);
    expect(after).toEqual(['externe']);
  });

  it('utilise des couleurs monochromes par défaut pour projets, phases, colonnes et modèles', () => {
    const p = engine.projects.create({ name: 'Couleurs' });
    expect(PROJECT_COLORS).toContain(p.color);
    const phase = engine.projects.savePhase({ projectId: p.id, name: 'Phase défaut' });
    expect(PHASE_COLORS).toContain(phase.color);
    const col = engine.tasks.addColumn({ title: 'Colonne défaut' });
    expect(KANBAN_COLORS).toContain(col.color);
    for (const c of engine.tasks.columns()) expect(KANBAN_COLORS).toContain(c.color);
    const templates = engine.projects.templates.list('project');
    expect(templates.length).toBeGreaterThan(0);
    for (const tpl of templates) {
      for (const ph of (tpl.data as any).phases ?? []) {
        if (ph.color !== undefined) expect(PHASE_COLORS).toContain(ph.color);
      }
    }
    const fromTemplate = engine.projects.create({ name: 'Depuis modèle', templateId: templates[0].id });
    for (const ph of engine.projects.listPhases(fromTemplate.id)) expect(PHASE_COLORS).toContain(ph.color);
  });

  it('refuse de déplacer une phase ou un jalon vers un autre projet', () => {
    const p1 = engine.projects.create({ name: 'Projet 1' });
    const p2 = engine.projects.create({ name: 'Projet 2' });
    const phase = engine.projects.savePhase({ projectId: p1.id, name: 'Phase P1' });
    const milestone = engine.projects.saveMilestone({ projectId: p1.id, name: 'Jalon P1' });
    expect(() => engine.projects.savePhase({ id: phase.id, projectId: p2.id, name: 'Déplacée' })).toThrow();
    expect(() => engine.projects.saveMilestone({ id: milestone.id, projectId: p2.id, name: 'Déplacé' })).toThrow();
    expect(engine.projects.listPhases(p1.id).map((x) => x.name)).toEqual(['Phase P1']);
    expect(engine.projects.listMilestones(p1.id).map((x) => x.name)).toEqual(['Jalon P1']);
  });

  it('recherche globale : renseigne les noms de projets, dates et métadonnées', () => {
    const p = engine.projects.create({ name: 'Alpha Projet', endPlanned: '2026-12-31' });
    const t = engine.tasks.save({ projectId: p.id, name: 'Alpha Tâche', dueDate: '2026-12-20' });
    engine.content.addDocumentLink({ projectId: p.id, name: 'Alpha Doc', url: 'https://example.com' });
    engine.content.saveNote({ projectId: p.id, title: 'Alpha Note', content: 'Contenu' });
    engine.tracking.saveObjective({ title: 'Alpha Objectif', period: 'day', dateRef: todayStr(), projectId: p.id });
    engine.projects.saveMilestone({ projectId: p.id, name: 'Alpha Jalon', targetDate: '2026-12-25' });
    engine.tracking.saveTransaction({ projectId: p.id, type: 'expense', label: 'Alpha Achat', amount: 10, date: todayStr() });

    const res = engine.content.searchAll('Alpha');
    expect(res.tasks[0].subtitle).toContain('Alpha Projet');
    expect(res.tasks[0].subtitle).toContain(formatDate('2026-12-20'));
    expect(res.documents[0].subtitle).toContain('Alpha Projet');
    expect(res.notes[0].subtitle).toContain('Alpha Projet');
    expect(res.notes[0].meta).not.toBe('—');
    expect(res.objectives[0].subtitle).toContain('Alpha Projet');
    expect(res.objectives[0].meta).toContain(formatDate(todayStr()));
    expect(res.milestones[0].subtitle).toBe('Alpha Projet');
    expect(res.milestones[0].meta).toContain(formatDate('2026-12-25'));
    expect(res.transactions[0].subtitle).toContain('Alpha Projet');
    expect(res.events.some((e) => e.id === `task-${t.id}` && e.subtitle.includes('Alpha Projet'))).toBe(true);
    expect(res.events.some((e) => e.id === `project-${p.id}` && e.meta === formatDate('2026-12-31'))).toBe(true);
  });

  it('valide les transactions et bloque les chemins hors du dossier géré', () => {
    const p = engine.projects.create({ name: 'Sécurité' });
    expect(() => engine.tracking.saveTransaction({ projectId: p.id, type: 'expense', label: 'X', amount: 10, date: '2026-02-31' })).toThrow();
    const tx = engine.tracking.saveTransaction({ projectId: p.id, type: 'autre' as any, label: 'Revenu', amount: 10, date: todayStr() });
    expect(tx.type).toBe('expense');
    expect(() => engine.resolveManaged('../secret.txt')).toThrow();
    expect(() => engine.resolveManaged('C:/Windows/win.ini')).toThrow();
    expect(engine.resolveManaged('documents/fichier.pdf')).toContain('documents');
  });

  it('isole les résumés de chaque projet (budget, temps, risques)', () => {
    const p1 = engine.projects.create({ name: 'Résumé 1', budgetPlanned: 1000 });
    const p2 = engine.projects.create({ name: 'Résumé 2', budgetPlanned: 2000 });
    engine.tracking.saveTransaction({ projectId: p1.id, type: 'expense', label: 'Dépense 1', amount: 100, date: todayStr() });
    engine.tracking.saveTransaction({ projectId: p2.id, type: 'expense', label: 'Dépense 2', amount: 50, date: todayStr() });
    engine.tracking.saveManualTime({ projectId: p1.id, date: todayStr(), durationMin: 60 });
    engine.tracking.saveManualTime({ projectId: p2.id, date: todayStr(), durationMin: 30 });
    engine.content.saveRisk({ projectId: p1.id, title: 'Risque 1', probability: 5, impact: 5 });
    const s1 = engine.getSummaryById(p1.id)!;
    const s2 = engine.getSummaryById(p2.id)!;
    expect(s1.budget.expenses).toBe(100);
    expect(s2.budget.expenses).toBe(50);
    expect(s1.timeActualMin).toBe(60);
    expect(s2.timeActualMin).toBe(30);
    expect(s1.health.score).not.toBe(s2.health.score);
  });

  it('phases.listAll conserve les statistiques de progression par phase', () => {
    const p = engine.projects.create({ name: 'Phases stats' });
    const ph = engine.projects.savePhase({ projectId: p.id, name: 'Conception' });
    const t1 = engine.tasks.save({ projectId: p.id, phaseId: ph.id, name: 'Tâche 1' });
    engine.tasks.save({ projectId: p.id, phaseId: ph.id, name: 'Tâche 2' });
    engine.tasks.save({ id: t1.id, projectId: p.id, phaseId: ph.id, name: 'Tâche 1', status: 'done' });
    const row = engine.projects.listAllPhases().find((x) => x.id === ph.id)!;
    expect(row.projectName).toBe('Phases stats');
    expect(row.taskCount).toBe(2);
    expect(row.doneCount).toBe(1);
    expect(row.progress).toBeGreaterThan(0);
  });

  it('accepte les liens hôte:port et refuse les schémas dangereux', () => {
    const p = engine.projects.create({ name: 'Liens' });
    expect(engine.content.addDocumentLink({ projectId: p.id, name: 'Local', url: 'localhost:3000' }).externalUrl).toBe('https://localhost:3000');
    expect(engine.content.addDocumentLink({ projectId: p.id, name: 'Port', url: 'example.com:8080/path' }).externalUrl).toBe('https://example.com:8080/path');
    expect(() => engine.content.addDocumentLink({ projectId: p.id, name: 'XSS', url: 'javascript:alert(1)' })).toThrow();
  });

  it('évalue les seuils budgétaires sans balayage complet des tâches', () => {
    const p = engine.projects.create({ name: 'Budget seuil', budgetPlanned: 100 });
    engine.tracking.saveTransaction({ projectId: p.id, type: 'expense', label: 'Achat', amount: 95, date: todayStr() });
    const notes = engine.db.all<{ type: string }>('SELECT type FROM notifications WHERE project_id = ?', p.id);
    expect(notes.some((n) => n.type === 'budget_near_limit')).toBe(true);
    expect(engine.automations.runBudgetChecks([p.id])).toBe(0);
  });
});
