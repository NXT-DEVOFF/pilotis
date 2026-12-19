// Génère la base de données initiale livrée avec Pilotis (sans données de démonstration).
// La base contient le schéma complet, les réglages par défaut, les colonnes Kanban,
// les automatisations intégrées et les modèles de projets/tâches.
import { buildSync } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const outDir = path.resolve('database');
fs.mkdirSync(outDir, { recursive: true });
const target = path.join(outDir, 'pilotage_initial.db');

// Retire une éventuelle base précédente et ses fichiers WAL/SHM.
for (const suffix of ['', '-wal', '-shm']) {
  const f = target + suffix;
  if (fs.existsSync(f)) fs.rmSync(f, { force: true });
}

const bundlePath = path.join(os.tmpdir(), `pilotis-db-bundle-${Date.now()}.cjs`);
buildSync({
  entryPoints: ['electron/db.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: bundlePath,
  logLevel: 'silent',
});

try {
  const mod = require(bundlePath);
  const db = new mod.Db(target);
  const tables = db.raw
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((r) => r.name);
  const counts = {};
  for (const t of ['projects', 'tasks', 'kanban_columns', 'automation_rules', 'templates', 'settings']) {
    counts[t] = Number(db.raw.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c);
  }
  const integrity = db.raw.prepare('PRAGMA integrity_check').get();
  db.close();
  // S'assure qu'aucun fichier annexe WAL/SHM ne reste à côté du livrable.
  for (const suffix of ['-wal', '-shm']) {
    const f = target + suffix;
    if (fs.existsSync(f)) fs.rmSync(f, { force: true });
  }
  const st = fs.statSync(target);
  console.log(`Base initiale générée : ${target} (${st.size} octets)`);
  console.log(`Tables : ${tables.length} — ${tables.join(', ')}`);
  console.log('Contenu :', JSON.stringify(counts));
  console.log('Intégrité :', integrity?.integrity_check ?? 'inconnue');
  if (integrity?.integrity_check !== 'ok') process.exitCode = 1;
} finally {
  fs.rmSync(bundlePath, { force: true });
}
