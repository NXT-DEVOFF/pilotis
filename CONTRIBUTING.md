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

Autres scripts utiles : `node scripts/render-brand.mjs` (régénère les PNG du logo et de la bannière depuis les SVG de `assets/`), `npm run build:server`, `npm run build:worker`, `npm run db:initial`, `npm run icon`.

## Avant de proposer une modification

1. Vérifiez que `npm run typecheck`, `npm test` et `npm run build` passent.
2. Ajoutez ou adaptez les tests Vitest pour toute modification du moteur métier, de la synchronisation, de l’API, du serveur Worker ou de TeraBox.
3. Mettez à jour la documentation concernée : `README.md`, `docs/MANUEL_UTILISATION.md`, `docs/DOCUMENTATION_TECHNIQUE.md`, `docs/tutoriels/` et `CHANGELOG.md`.
4. Ouvrez une pull request avec le modèle proposé et décrivez ce qui change et pourquoi.

## Images et capture d’écran

- **Logo et bannière** : sources SVG dans `assets/`, PNG régénérés par `node scripts/render-brand.mjs`.
- **Capture du README** (`assets/screenshot-cockpit.png`) : image réelle de l’application, prise dans l’interface simplifiée avec les données de démonstration et un dossier de données temporaire (`PILOTIS_USER_DATA_DIR`), sans compte réel (serveur de synchronisation local temporaire via `PILOTIS_SYNC_URL`). Pour la refaire : lancer l’application avec ces deux variables, créer un compte local, charger les données de démonstration (`system.loadDemoData`), ouvrir le Cockpit, puis capturer la fenêtre sur 1440 px de large avec une hauteur coupant entre la première et la deuxième rangée de widgets (1440 × 996 pour la version 1.3.0). Refaire la capture si l’interface du Cockpit change.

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
