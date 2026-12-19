import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

// Construit le Worker Cloudflare (base D1 `DB` + fichiers R2 `FILES`) et son manifeste
// de déploiement dans sites/pilotis-cloud/. Le dossier obtenu est autonome.
const outDir = 'sites/pilotis-cloud';
fs.mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: ['worker/index.ts'],
  outfile: path.join(outDir, 'worker.js'),
  bundle: true,
  platform: 'neutral',
  format: 'esm',
  target: 'es2022',
  sourcemap: false,
  minify: false,
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"production"' },
});

const manifest = {
  entrypoint: 'worker.js',
  compatibilityDate: '2026-12-01',
  compatibilityFlags: [],
  modules: [{ name: 'worker.js', type: 'esm', path: 'worker.js' }],
  spa: false,
};
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`Worker et manifeste écrits dans ${outDir}/`);
