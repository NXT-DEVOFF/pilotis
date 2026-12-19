# Guide de contribution

Pilotis est un projet propriétaire. Toute contribution (code, documentation, tests) se fait avec l’accord du mainteneur du dépôt.

## Prérequis

- Windows 10 ou Windows 11 (x64) ;
- Node.js 22.5 ou plus récent (testé avec Node 24 ; `node:sqlite` est requis) ;
- npm.

## Installation et commandes

```bash
npm install
npm run dev          # Vite + Electron en développement
npm run typecheck    # Vérification TypeScript (interface + processus principal)
npm test             # 65 tests Vitest
npm run build        # Build du rendu et des bundles Electron
npm run dist         # Installateur NSIS + fichier portable dans release/
```

Autres scripts utiles : `node scripts/render-brand.mjs` (régénère les PNG du logo et de la bannière depuis les SVG de `assets/`), `node scripts/make-release-notes.mjs` (ajoute le tableau des téléchargements et les empreintes SHA-256 aux notes de version ; utilisé par le workflow de release), `npm run build:server`, `npm run build:worker`, `npm run db:initial`, `npm run icon`.

## Avant de proposer une modification

1. Vérifiez que `npm run typecheck`, `npm test` et `npm run build` passent.
2. Ajoutez ou adaptez les tests Vitest pour toute modification du moteur métier, de la synchronisation, de l’API, du serveur Worker ou de TeraBox.
3. Mettez à jour la documentation concernée : `README.md`, `docs/MANUEL_UTILISATION.md`, `docs/DOCUMENTATION_TECHNIQUE.md`, `docs/tutoriels/` et `CHANGELOG.md`.
4. Ouvrez une pull request avec le modèle proposé et décrivez ce qui change et pourquoi.

## Images et capture d’écran

- **Logo et bannière** : sources SVG dans `assets/`, PNG régénérés par `node scripts/render-brand.mjs`.
- **Capture du README** (`assets/screenshot-cockpit.png`) : image réelle de l’application, prise dans l’interface simplifiée avec les données de démonstration et un dossier de données temporaire (`PILOTIS_USER_DATA_DIR`), sans compte réel (serveur de synchronisation local temporaire via `PILOTIS_SYNC_URL`). Pour la refaire : lancer l’application avec ces deux variables, créer un compte local, charger les données de démonstration (`system.loadDemoData`), ouvrir le Cockpit, puis capturer la fenêtre sur 1440 px de large avec une hauteur coupant entre la première et la deuxième rangée de widgets (1440 × 996 pour la version 1.3.0). Refaire la capture si l’interface du Cockpit change.

## Publier une release

Procédure réservée au mainteneur. L’exemple publie la version `1.4.0` : adaptez le numéro de version et le tag. Les commandes ci-dessous utilisent Git Bash (équivalents PowerShell indiqués).

1. **Préparer la version** : mettez à jour `version` dans `package.json` et `package-lock.json` (`npm version 1.4.0 --no-git-tag-version`), `CHANGELOG.md` et les références versionnées dans `docs/tutoriels/01-installation-et-compte.md`, `docs/MANUEL_UTILISATION.md` et `docs/DOCUMENTATION_TECHNIQUE.md` (section 9, artefacts attendus). Vérifiez que `npm run typecheck`, `npm test` et `npm run build` passent, poussez sur `main` et attendez que l’intégration continue soit verte.
2. **Créer le tag et déclencher la publication** :
   ```bash
   git tag -a v1.4.0 -m "Pilotis 1.4.0"
   git push origin v1.4.0
   ```
   Le workflow GitHub Actions [`.github/workflows/release.yml`](.github/workflows/release.yml) se déclenche sur le tag `v1.4.0`. Il vérifie que le tag correspond à la version de `package.json`, installe les dépendances (`npm ci`), puis construit les installeurs avec l’adresse du serveur hébergé intégrée par défaut (`PILOTIS_BUILD_SYNC_URL=https://pilotis-cloud-7nynde.freebuff.site`). Il joint ensuite `Pilotis-Setup-1.4.0.exe` (NSIS) et `Pilotis-Portable-1.4.0.exe` (portable) à la release GitHub du tag, puis ajoute aux notes de version le tableau des téléchargements, les tailles (Mo et octets) et les empreintes SHA-256 des deux fichiers, comme pour la release 1.3.0 ; si la release n’existe pas encore, il génère les notes avec GitHub, les complète, puis crée la release avec les fichiers en une seule fois. Suivez le résultat dans l’onglet **Actions** du dépôt. Si la release du tag existe déjà (brouillon ou release publiée), il remplace les fichiers du même nom par les nouveaux et met à jour le bloc des téléchargements sans modifier le reste des notes. Un tag qui ne correspond pas à la version de `package.json` arrête le workflow sans rien publier.
3. **Vérifier les fichiers et les empreintes SHA-256** : sur GitHub, ouvrez la release `v1.4.0` et vérifiez la présence de `Pilotis-Setup-1.4.0.exe` et `Pilotis-Portable-1.4.0.exe`, leur taille et les empreintes SHA-256 affichées dans les notes de version. Dans l’API GitHub, le champ `digest` de chaque asset (`sha256:…`) doit correspondre à l’empreinte des notes et au fichier téléchargé. Pour calculer l’empreinte locale d’un fichier téléchargé ou construit :
   ```bash
   sha256sum release/Pilotis-Setup-1.4.0.exe release/Pilotis-Portable-1.4.0.exe
   ```
   Sous PowerShell : `Get-FileHash release\Pilotis-Setup-1.4.0.exe -Algorithm SHA256` (même commande pour le fichier portable). Si nécessaire, reconstruisez les fichiers localement : `npm ci` puis `PILOTIS_BUILD_SYNC_URL=https://pilotis-cloud-7nynde.freebuff.site npm run dist` (sous PowerShell : `$env:PILOTIS_BUILD_SYNC_URL = 'https://pilotis-cloud-7nynde.freebuff.site'; npm run dist`). Le script produit `release/Pilotis-Setup-1.4.0.exe` et `release/Pilotis-Portable-1.4.0.exe` ; le dossier `release/` est ignoré par Git, les `.exe` sont joints uniquement à la release GitHub.
4. **Compléter les notes de version** : le tableau des téléchargements, les tailles en Mo (octets ÷ 1 000 000, arrondi à une décimale) et les empreintes SHA-256 sont ajoutés automatiquement par le workflow. Complétez le reste des notes : nouveautés, documentation et étapes d’installation (modèle : release 1.3.0).
5. **Mettre à jour le README** : dans la section **Téléchargement**, remplacez la version, les deux liens `https://github.com/NXT-DEVOFF/pilotis/releases/download/v1.4.0/Pilotis-Setup-1.4.0.exe` et `https://github.com/NXT-DEVOFF/pilotis/releases/download/v1.4.0/Pilotis-Portable-1.4.0.exe`, les tailles en Mo (octets ÷ 1 000 000, arrondi à une décimale) et le lien vers la release ; mettez à jour le badge **Télécharger**, le badge **Version** et le lien **Notes de version** (section Documentation). Poussez, puis vérifiez que l’intégration continue reste verte.

## Conventions

- **Langue** : interface, messages d’erreur, documentation et commentaires de code en français ; identifiants et noms de fichiers techniques en anglais.
- **Design** : interface monochrome (noir, blanc, gris), pictogrammes Lucide au trait, pas de couleur décorative.
- **Documentation utilisateur** : le README et les tutoriels (`docs/tutoriels/`) ne contiennent aucune adresse locale ou adresse d’exemple ; ils utilisent l’instance hébergée `https://pilotis-cloud-7nynde.freebuff.site`. Les adresses locales restent réservées aux guides de développement et d’auto-hébergement (`docs/DEPLOIEMENT.md`, `docs/SYNCHRONISATION.md`, `docs/DOCUMENTATION_TECHNIQUE.md`).
- **Sécurité** : aucun secret, jeton, mot de passe, identifiant TeraBox réel ni fichier `.env` dans le dépôt ou les captures. Ne joignez pas de données réelles dans les issues.
- **Commits** : messages courts en français, à l’impératif ou au présent, décrivant le pourquoi de la modification.

## Signaler un problème

- **Bug** : utilisez le modèle « Signaler un bug » dans l’onglet **Issues** (version, étapes de reproduction, comportement attendu).
- **Idée** : utilisez le modèle « Proposer une amélioration ».
- **Vulnérabilité** : suivez [SECURITY.md](SECURITY.md), sans ouvrir d’issue publique.
- **Question d’utilisation** : consultez d’abord les [tutoriels](docs/tutoriels/README.md) et le [manuel d’utilisation](docs/MANUEL_UTILISATION.md).
