import { build } from 'esbuild';

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  sourcemap: false,
  logLevel: 'info',
  define: {
    'process.env.NODE_ENV': '"production"',
    // Adresse de serveur par défaut facultative, figée à la compilation (surchargée à l'exécution par PILOTIS_SYNC_URL).
    'process.env.PILOTIS_BUILD_SYNC_URL': JSON.stringify(process.env.PILOTIS_BUILD_SYNC_URL || ''),
  },
};

await build({
  ...common,
  entryPoints: ['electron/main.ts'],
  outfile: 'dist-electron/main.cjs',
  alias: { '@shared': './shared' },
});

await build({
  ...common,
  entryPoints: ['electron/preload.ts'],
  outfile: 'dist-electron/preload.cjs',
  alias: { '@shared': './shared' },
});
