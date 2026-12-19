import path from 'node:path';
import { createCloudServer } from './app';
import { runCli } from './cli';

async function main(): Promise<void> {
  const dataDir = path.resolve(process.env.PILOTIS_SERVER_DATA || 'server-data');
  const argv = process.argv.slice(2);
  if (argv.length > 0) {
    // Commandes d’administration (list-accounts, reset-password, --help) : le serveur n’est pas démarré.
    process.exitCode = await runCli(argv, { dataDir });
    return;
  }
  const port = Number(process.env.PORT || 8787);
  const host = process.env.HOST || '127.0.0.1';
  if (!Number.isFinite(port) || port <= 0 || port > 65535) {
    throw new Error('PORT invalide.');
  }
  const backupHoursRaw = process.env.PILOTIS_SERVER_BACKUP_HOURS;
  const backupHoursParsed = backupHoursRaw === undefined || backupHoursRaw.trim() === '' ? 24 : Number(backupHoursRaw);
  const backupHoursValid = Number.isFinite(backupHoursParsed) && backupHoursParsed >= 0;
  if (!backupHoursValid) {
    console.warn(`PILOTIS_SERVER_BACKUP_HOURS invalide (« ${backupHoursRaw} ») : valeur par défaut de 24 h utilisée.`);
  }
  const backupHours = backupHoursValid ? backupHoursParsed : 24;
  const autoBackup = backupHours > 0;
  const effectiveHours = Math.max(1, backupHours || 24);
  const cloud = createCloudServer({
    dataDir,
    autoBackup,
    backupIntervalMs: effectiveHours * 60 * 60_000,
    backupKeep: 7,
  });
  const info = await cloud.listen(port, host);
  console.log(`Pilotis Cloud — serveur de comptes et de synchronisation`);
  console.log(`Adresse : ${info.url}`);
  console.log(`Écoute : ${host}:${info.port}`);
  console.log(`Données : ${dataDir}`);
  console.log(
    autoBackup
      ? `Sauvegardes : ${path.join(dataDir, 'backups')} (base seule, toutes les ${effectiveHours} h, 7 conservées)`
      : 'Sauvegardes automatiques désactivées (PILOTIS_SERVER_BACKUP_HOURS=0).',
  );
  if (host === '127.0.0.1' || host === 'localhost') {
    console.log('Accès local uniquement. Définissez HOST=0.0.0.0 pour un accès réseau (derrière HTTPS de préférence).');
  }
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void cloud.close().then(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  console.error('Impossible de démarrer le serveur Pilotis Cloud :', err?.message || err);
  process.exit(1);
});
