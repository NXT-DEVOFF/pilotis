import path from 'node:path';
import { findServerAccount, listServerAccounts, resetAccountPassword } from './admin';

export const CLI_USAGE = `Pilotis Cloud — administration du serveur

Utilisation :
  node server.mjs                                Démarre le serveur (voir les variables PORT, HOST,
                                                 PILOTIS_SERVER_DATA, PILOTIS_SERVER_BACKUP_HOURS).
  node server.mjs list-accounts                  Liste les comptes enregistrés sur le serveur.
  node server.mjs reset-password <e-mail>        Définit un nouveau mot de passe pour ce compte
                                                 (mot de passe oublié) et déconnecte tous ses appareils.
  node server.mjs --help                         Affiche cette aide.

Le dossier de données est celui de PILOTIS_SERVER_DATA (par défaut ./server-data).

Exemples :
  # Docker Compose (depuis le dossier contenant docker-compose.yml)
  docker compose exec pilotis-sync node /app/server.mjs list-accounts
  docker compose exec pilotis-sync node /app/server.mjs reset-password alice@exemple.fr

  # systemd (VPS sans Docker)
  sudo -u pilotis env PILOTIS_SERVER_DATA=/var/lib/pilotis node /opt/pilotis/server.mjs reset-password alice@exemple.fr

  # Envoi du mot de passe par l’entrée standard (utile sans terminal interactif)
  echo 'nouveau-mot-de-passe' | docker compose exec -T pilotis-sync node /app/server.mjs reset-password alice@exemple.fr

Pour reset-password, le nouveau mot de passe (8 caractères minimum) est demandé deux fois sans
s’afficher. Il peut aussi être fourni par la variable d’environnement PILOTIS_NEW_PASSWORD
(visible dans l’environnement du processus : à réserver aux scripts) ou par l’entrée standard.
`;

// Caractères de contrôle, séparateurs de ligne Unicode et caractères de direction (bidi) :
// les valeurs issues de la base (nom, e-mail) ne doivent jamais être écrites telles quelles
// dans le terminal de l’administrateur (risque d’injection de séquences d’échappement).
const UNSAFE_CHARS = /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/g;

export function displaySafe(value: unknown): string {
  return String(value ?? '')
    .replace(UNSAFE_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function readPipedLine(input: NodeJS.ReadStream): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    let done = false;
    const finish = (value: string) => {
      if (done) return;
      done = true;
      input.off('data', onData);
      input.off('end', onEnd);
      input.off('error', onError);
      try {
        input.pause();
      } catch {
        /* ignore */
      }
      resolve(value);
    };
    const onData = (chunk: string | Buffer) => {
      data += chunk.toString();
      if (data.includes('\n')) finish(data.split(/\r?\n/)[0] ?? '');
    };
    const onEnd = () => finish(data.split(/\r?\n/)[0] ?? '');
    const onError = (err: Error) => {
      if (done) return;
      done = true;
      reject(err);
    };
    input.setEncoding('utf8');
    input.on('data', onData);
    input.on('end', onEnd);
    input.on('error', onError);
    input.resume();
  });
}

function readHiddenLine(input: NodeJS.ReadStream, output: NodeJS.WriteStream, prompt: string): Promise<string> {
  return new Promise((resolve) => {
    output.write(prompt);
    let value = '';
    let done = false;
    let inEscape = false;
    const wasRaw = Boolean((input as any).isRaw);
    const cleanup = () => {
      input.off('data', onData);
      input.off('end', onEnd);
      try {
        (input as any).setRawMode?.(wasRaw);
      } catch {
        /* ignore */
      }
      try {
        input.pause();
      } catch {
        /* ignore */
      }
    };
    const finish = (result: string) => {
      if (done) return;
      done = true;
      cleanup();
      output.write('\n');
      resolve(result);
    };
    const onEnd = () => finish(value);
    const onData = (chunk: string | Buffer) => {
      for (const ch of chunk.toString()) {
        if (inEscape) {
          // Séquence d’échappement (flèches, F1-F12, etc.) : on ignore jusqu’au caractère final.
          if (/[A-Za-z~]/.test(ch)) inEscape = false;
          continue;
        }
        if (ch === '\u001b') {
          inEscape = true;
          continue;
        }
        if (ch === '\r' || ch === '\n' || ch === '\u0004') {
          finish(value);
          return;
        }
        if (ch === '\u0003') {
          // Ctrl+C : abandon propre.
          done = true;
          cleanup();
          output.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        if (ch >= ' ') value += ch;
      }
    };
    input.setEncoding('utf8');
    input.on('data', onData);
    input.on('end', onEnd);
    input.resume();
    try {
      (input as any).setRawMode?.(true);
    } catch {
      /* ignore */
    }
  });
}

async function resolveNewPassword(input: NodeJS.ReadStream, output: NodeJS.WriteStream): Promise<string> {
  const fromEnv = process.env.PILOTIS_NEW_PASSWORD;
  if (fromEnv !== undefined && fromEnv !== '') return fromEnv;
  if (input.isTTY && typeof (input as any).setRawMode === 'function') {
    const first = await readHiddenLine(input, output, 'Nouveau mot de passe : ');
    const second = await readHiddenLine(input, output, 'Confirmez le nouveau mot de passe : ');
    if (first !== second) throw new Error('Les deux mots de passe ne correspondent pas.');
    return first;
  }
  return readPipedLine(input);
}

export interface CliIO {
  stdin?: NodeJS.ReadStream;
  stdout?: NodeJS.WriteStream;
  stderr?: NodeJS.WriteStream;
  dataDir: string;
}

export async function runCli(argv: string[], io: CliIO): Promise<number> {
  const input = io.stdin ?? process.stdin;
  const output = io.stdout ?? process.stdout;
  const error = io.stderr ?? process.stderr;
  const [command, ...rest] = argv;

  if (command === 'help' || command === '--help' || command === '-h') {
    output.write(CLI_USAGE);
    return 0;
  }

  if (command === 'list-accounts') {
    try {
      const accounts = listServerAccounts(io.dataDir);
      if (accounts.length === 0) {
        output.write('Aucun compte enregistré sur ce serveur.\n');
        return 0;
      }
      output.write(`${accounts.length} compte(s) dans ${path.resolve(io.dataDir)} :\n`);
      for (const account of accounts) {
        const created = account.createdAt ? account.createdAt.replace('T', ' ').slice(0, 16) : 'date inconnue';
        const email = displaySafe(account.email);
        const name = displaySafe(account.name);
        output.write(
          `- ${email}${name ? ` (${name})` : ''} — créé le ${created} UTC — ${account.sessions} session(s) active(s), ${account.devices} appareil(s) enregistré(s), ${account.rows} élément(s)\n`,
        );
      }
      return 0;
    } catch (err: any) {
      error.write(`Erreur : ${displaySafe(err?.message || err)}\n`);
      return 1;
    }
  }

  if (command === 'reset-password') {
    if (rest.length !== 1 || !rest[0] || rest[0].startsWith('-')) {
      error.write('Usage : node server.mjs reset-password <adresse-e-mail>\n');
      return 1;
    }
    try {
      // Vérifie la base et le compte avant de demander le nouveau mot de passe.
      const target = findServerAccount(io.dataDir, rest[0]);
      const password = await resolveNewPassword(input, output);
      const result = resetAccountPassword(io.dataDir, target.email, password);
      const name = displaySafe(result.name);
      output.write(`Mot de passe réinitialisé pour ${displaySafe(result.email)}${name ? ` (${name})` : ''}.\n`);
      output.write(
        `${result.revokedSessions} session(s) déconnectée(s). Tous les appareils devront se reconnecter avec le nouveau mot de passe.\n`,
      );
      return 0;
    } catch (err: any) {
      error.write(`Erreur : ${displaySafe(err?.message || err)}\n`);
      return 1;
    }
  }

  error.write(`Commande inconnue : « ${displaySafe(command)} ». Utilisez « node server.mjs --help » pour voir les commandes disponibles.\n`);
  return 1;
}
