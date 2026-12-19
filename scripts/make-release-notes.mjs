// Compose les notes de version de Pilotis : ajoute aux notes existantes le tableau des
// téléchargements (liens, tailles) et les empreintes SHA-256 des deux installeurs.
// Usage : node scripts/make-release-notes.mjs --version 1.4.0 --tag v1.4.0
//   --repository NXT-DEVOFF/pilotis --setup release/Pilotis-Setup-1.4.0.exe
//   --portable release/Pilotis-Portable-1.4.0.exe [--body corps.md] [--output notes.md]
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';

const DEBUT = '<!-- pilotis:telechargements:debut -->';
const FIN = '<!-- pilotis:telechargements:fin -->';

const { values: options } = parseArgs({
  options: {
    version: { type: 'string' },
    tag: { type: 'string' },
    repository: { type: 'string' },
    setup: { type: 'string' },
    portable: { type: 'string' },
    body: { type: 'string' },
    output: { type: 'string' },
  },
});

for (const nom of ['version', 'tag', 'repository', 'setup', 'portable']) {
  if (!options[nom]) {
    console.error(`Option obligatoire manquante : --${nom}`);
    process.exit(1);
  }
}

function empreinteSha256(chemin) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(chemin)
      .on('error', reject)
      .on('data', (bloc) => hash.update(bloc))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

function formaterTaille(octets) {
  const mo = (octets / 1_000_000).toFixed(1).replace('.', ',');
  const espaces = String(octets).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${mo} Mo (${espaces} octets)`;
}

async function decrireFichier(chemin, description, baseUrl) {
  let infos;
  try {
    infos = statSync(chemin);
  } catch {
    infos = null;
  }
  if (!infos || !infos.isFile()) throw new Error(`Installeur introuvable : ${chemin}`);
  const nom = basename(chemin);
  return {
    nom,
    description,
    url: `${baseUrl}/${nom}`,
    taille: formaterTaille(infos.size),
    sha256: await empreinteSha256(chemin),
  };
}

function construireBloc(fichiers) {
  return [
    DEBUT,
    '### Téléchargements',
    '',
    '| Fichier | Description | Taille |',
    '| --- | --- | --- |',
    ...fichiers.map((f) => `| [${f.nom}](${f.url}) | ${f.description} | ${f.taille} |`),
    '',
    'Empreintes SHA-256 des fichiers publiés :',
    '',
    ...fichiers.map((f) => `- \`${f.nom}\` : \`${f.sha256}\``),
    FIN,
  ].join('\n');
}

// En-tête des notes rédigées (modèle de la release 1.3.0), ajouté s’il est absent.
function avecEntete(texte, version) {
  if (/^## Pilotis /m.test(texte)) return texte;
  const entete = [
    `## Pilotis ${version}`,
    '',
    'Version actuelle de Pilotis, application de bureau Windows 10/11 (64 bits) de gestion et de pilotage de projets.',
  ].join('\n');
  return `${entete}\n\n${texte}`;
}

// Remplace le bloc déjà présent (entre marqueurs ou section « ### Téléchargements » d’une
// release rédigée à la main) ou l’ajoute en tête des notes, sans toucher au reste.
function fusionner(corps, bloc, version) {
  const texte = corps.replace(/\r\n/g, '\n');
  const debut = texte.indexOf(DEBUT);
  const fin = debut !== -1 ? texte.indexOf(FIN, debut + DEBUT.length) : -1;
  let resultat;
  if (debut !== -1 && fin !== -1) {
    resultat = (texte.slice(0, debut) + bloc + texte.slice(fin + FIN.length)).trim();
  } else {
    // Retire d’éventuels marqueurs orphelins laissés par une édition interrompue.
    const propre = texte
      .split('\n')
      .filter((ligne) => ligne.trim() !== DEBUT && ligne.trim() !== FIN)
      .join('\n');
    const titre = /^### Téléchargements[ \t]*$/m.exec(propre);
    if (titre) {
      const apres = propre.slice(titre.index + titre[0].length);
      const suivant = /^#{1,3} /m.exec(apres);
      const finSection = suivant ? titre.index + titre[0].length + suivant.index : propre.length;
      const reste = suivant ? `\n\n${propre.slice(finSection)}` : '';
      resultat = (propre.slice(0, titre.index) + bloc + reste).trim();
    } else {
      const contenu = propre.trim();
      resultat = contenu ? `${bloc}\n\n${contenu}` : bloc;
    }
  }
  return `${avecEntete(resultat, version)}\n`;
}

async function main() {
  const baseUrl = `https://github.com/${options.repository}/releases/download/${options.tag}`;
  const setup = await decrireFichier(
    options.setup,
    'Installateur classique (raccourcis sur le Bureau et dans le menu Démarrer)',
    baseUrl,
  );
  const portable = await decrireFichier(options.portable, 'Version portable, sans installation', baseUrl);
  const bloc = construireBloc([setup, portable]);
  let corps = '';
  if (options.body) {
    try {
      corps = readFileSync(options.body, 'utf8');
    } catch {
      throw new Error(`Fichier de notes introuvable : ${options.body}`);
    }
  }
  const notes = fusionner(corps, bloc, options.version);
  if (options.output) writeFileSync(options.output, notes, 'utf8');
  else process.stdout.write(notes);
}

main().catch((erreur) => {
  console.error(erreur.message);
  process.exit(1);
});
