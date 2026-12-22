# Pilotis

<p align="center">
  <img src="assets/banner.png" alt="Pilotis — Tous vos projets, un seul cockpit. Pilotage de projets pour Windows 10/11." width="100%">
</p>

<p align="center">
  <a href="https://github.com/NXT-DEVOFF/pilotis/releases/tag/v1.3.0"><img src="https://img.shields.io/badge/t%C3%A9l%C3%A9charger-1.3.0-0b0b0c?style=flat-square" alt="Télécharger Pilotis 1.3.0"></a>
  <img src="https://img.shields.io/badge/version-1.3.0-0b0b0c?style=flat-square" alt="Version 1.3.0">
  <img src="https://img.shields.io/badge/plateforme-Windows%2010%20%2F%2011-0b0b0c?style=flat-square" alt="Windows 10 / 11">
  <img src="https://img.shields.io/badge/Electron-45-0b0b0c?style=flat-square" alt="Electron 45">
  <img src="https://img.shields.io/badge/React-19-0b0b0c?style=flat-square" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-5.9-0b0b0c?style=flat-square" alt="TypeScript 5.9">
  <img src="https://img.shields.io/badge/licence-Propri%C3%A9taire-0b0b0c?style=flat-square" alt="Licence propriétaire">
  <a href="https://github.com/NXT-DEVOFF/pilotis/actions/workflows/ci.yml"><img src="https://img.shields.io/badge/CI-GitHub%20Actions-0b0b0c?style=flat-square" alt="Intégration continue (GitHub Actions)"></a>
</p>

**Pilotis** est une application de bureau Windows 10/11 de gestion, d’organisation et de pilotage de projets. Elle réunit un Cockpit de synthèse, la gestion complète des projets et des tâches, le planning, le calendrier, le Kanban, le Gantt, le suivi du temps, le budget, les documents, les notes, les objectifs, les risques, les automatisations, les notifications et les rapports — avec un compte utilisateur et une synchronisation multi-appareils, tout en restant utilisable hors ligne.

## Téléchargement

Version **1.3.0** pour Windows 10/11 (64 bits) :

- **[Pilotis-Setup-1.3.0.exe](https://github.com/NXT-DEVOFF/pilotis/releases/download/v1.3.0/Pilotis-Setup-1.3.0.exe)** — installateur classique (raccourcis sur le Bureau et dans le menu Démarrer), 139,3 Mo.
- **[Pilotis-Portable-1.3.0.exe](https://github.com/NXT-DEVOFF/pilotis/releases/download/v1.3.0/Pilotis-Portable-1.3.0.exe)** — version portable, sans installation, 122,8 Mo.

Empreintes SHA-256 et notes de version : [release Pilotis 1.3.0](https://github.com/NXT-DEVOFF/pilotis/releases/tag/v1.3.0). Le serveur de synchronisation hébergé `https://pilotis-cloud-7nynde.freebuff.site` est intégré par défaut dans les installeurs.

## Points clés

- **Interface simplifiée par défaut** : 5 rubriques essentielles dans la barre latérale, 6 onglets principaux dans les Paramètres et 5 widgets principaux dans le Cockpit. Le bouton **Options avancées** active le mode complet (20 rubriques, 11 onglets, 11 widgets). Le choix est mémorisé sur l’ordinateur, sans être synchronisé.
- **Compte et synchronisation** : chaque appareil garde un cache SQLite local (fonctionne hors ligne) et se synchronise avec un serveur Pilotis Cloud (Node.js ou Cloudflare Workers + D1 + R2). Voir [docs/SYNCHRONISATION.md](docs/SYNCHRONISATION.md).
- **Sauvegardes et restauration** : sauvegardes automatiques et manuelles, sauvegardes de sécurité avant toute opération sensible, export/import complet ZIP, vérification d’intégrité. Voir [docs/SAUVEGARDE_RESTAURATION.md](docs/SAUVEGARDE_RESTAURATION.md).
- **TeraBox (facultatif)** : connexion par code QR via l’API officielle Open Platform (identifiants délivrés par TeraBox requis ; accès limité au dossier de l’application), liste, envoi, téléchargement et suppression. Détails et limites dans le [manuel d’utilisation](docs/MANUEL_UTILISATION.md).
- **Design monochrome** : thèmes clair et sombre, nuances d’accent monochromes, densité réglable, interface entièrement en français.

## Aperçu

<p align="center">
  <img src="assets/screenshot-cockpit.png" alt="Capture d’écran réelle de Pilotis : Cockpit simplifié, Vue globale, 5 projets et 52 tâches de démonstration." width="100%">
</p>

*Capture réelle de l’application en interface simplifiée : le **Cockpit** et sa **Vue globale** (données de démonstration). Les options avancées affichent 11 widgets.*

## Tutoriels

Des guides pas à pas complets, en français, pour prendre en main Pilotis :

1. [Installer Pilotis et créer son compte](docs/tutoriels/01-installation-et-compte.md)
2. [Créer son premier projet et ses tâches](docs/tutoriels/02-premier-projet-et-taches.md)
3. [Utiliser le Cockpit et suivre son activité](docs/tutoriels/03-cockpit-et-suivi-quotidien.md)
4. [Sauvegardes et synchronisation multi-appareils](docs/tutoriels/04-sauvegardes-et-synchronisation.md)
5. [Interface simplifiée, options avancées et personnalisation](docs/tutoriels/05-interface-simplifiee-et-personnalisation.md)
6. [Connecter TeraBox et gérer ses fichiers](docs/tutoriels/06-terabox.md)
7. [Dépannage et questions fréquentes](docs/tutoriels/07-depannage-et-faq.md)

Index et conventions : [docs/tutoriels/README.md](docs/tutoriels/README.md). Pour l’installation, téléchargez l’un des deux fichiers de la section [Téléchargement](#téléchargement) : le serveur de synchronisation hébergé `https://pilotis-cloud-7nynde.freebuff.site` y est déjà intégré.

## Technologies

| Couche | Technologie |
|---|---|
| Bureau | Electron 45, esbuild, electron-builder 26 (NSIS + portable) |
| Interface | React 19, TypeScript 5.9, Vite 8, Framer Motion, Three.js, lucide-react, graphiques SVG natifs |
| Données locales | SQLite via `node:sqlite` (`DatabaseSync`) |
| Serveur de synchronisation | Node.js + SQLite (`server/`) ou Cloudflare Workers + D1 + R2 (`worker/`, `sites/pilotis-cloud/`) |
| Tests | Vitest 5 (65 tests : moteur, synchronisation, régressions, API, worker, TeraBox) |

## Prérequis

- Windows 10 ou 11 (x64)
- Node.js 22.5 ou plus récent (testé avec Node 24 ; `node:sqlite` est requis)
- npm

## Démarrage

```bash
npm install
npm run dev          # Vite + Electron en développement
npm test             # 65 tests Vitest
npm run typecheck    # Vérification TypeScript (interface + processus principal)
npm run build        # Build du rendu et des bundles Electron
npm run dist         # Build complet + installateur NSIS + fichier portable dans release/
PILOTIS_BUILD_SYNC_URL=https://pilotis-cloud-7nynde.freebuff.site npm run dist   # build avec l’instance Pilotis Cloud hébergée intégrée par défaut (recommandé pour les installeurs publiés)
```

Autres scripts : `npm run build:server` (serveur Node.js), `npm run build:worker` (variante Cloudflare Workers), `npm run db:initial` (base initiale), `npm run icon` (icônes).

## Structure du projet

```text
electron/     Processus principal Electron : IPC, moteur métier, SQLite, synchronisation, TeraBox, sauvegardes
shared/       Types, constantes, utilitaires de dates et contrat IPC partagés
src/          Interface React : pages, composants, styles monochromes
tests/        Tests Vitest (moteur, synchronisation, régressions, API, worker, TeraBox)
server/       Serveur de synchronisation Node.js (comptes, synchronisation, fichiers, administration)
worker/       Variante Cloudflare Workers du serveur de synchronisation
sites/        Worker compilé et manifeste de l’instance Pilotis Cloud hébergée
deploy/       Dockerfile, docker-compose et service systemd pour un hébergement personnel
database/     Base SQLite initiale livrée avec l’application (schéma et réglages, sans données)
docs/         Manuel d’utilisation, documentation technique, synchronisation, sauvegarde, déploiement, tutoriels
docs/tutoriels/  Tutoriels pas à pas (7 guides + index)
assets/       Logo, bannière et capture d’écran du Cockpit (SVG et PNG)
scripts/      Scripts de build, d’icône, de base initiale, de notes de version et de rendu du logo et de la bannière
build/        Icônes de l’application
.github/      Workflows GitHub Actions (intégration continue, publication de la release), Dependabot, modèles d’issues et de pull request
CHANGELOG.md  Journal des modifications
SECURITY.md   Politique de sécurité et de signalement des vulnérabilités
CONTRIBUTING.md  Guide de contribution et de développement
```

## Documentation

- [Tutoriels pas à pas](docs/tutoriels/README.md) (7 guides : installation, projets, Cockpit, sauvegardes et synchronisation, personnalisation, TeraBox, dépannage)
- [Manuel d’utilisation](docs/MANUEL_UTILISATION.md)
- [Documentation technique](docs/DOCUMENTATION_TECHNIQUE.md)
- [Guide de synchronisation](docs/SYNCHRONISATION.md)
- [Sauvegarde et restauration](docs/SAUVEGARDE_RESTAURATION.md)
- [Déploiement du serveur](docs/DEPLOIEMENT.md)
- [Notes de version 1.3.0](https://github.com/NXT-DEVOFF/pilotis/releases/tag/v1.3.0) · [Journal des modifications](CHANGELOG.md) · [Politique de sécurité](SECURITY.md) · [Guide de contribution](CONTRIBUTING.md)

## Qualité et intégration continue

- **Intégration continue** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) : sur chaque poussée vers `main`, chaque pull request et à la demande, un runner Windows avec Node.js 24 installe les dépendances (`npm ci`), vérifie les types (`npm run typecheck`), lance les 65 tests Vitest (`npm test`) et construit l’application (`npm run build`).
- **Publication de la release** ([`.github/workflows/release.yml`](.github/workflows/release.yml)) : sur chaque tag `v*`, un runner Windows avec Node.js 24 vérifie que le tag correspond à la version de `package.json`, construit les installeurs Setup et Portable avec l’instance Pilotis Cloud hébergée intégrée, puis les joint automatiquement à la release GitHub du tag (`Pilotis-Setup-<version>.exe` et `Pilotis-Portable-<version>.exe`). Il ajoute aux notes de version le tableau des téléchargements (liens, tailles en Mo et en octets) et les empreintes SHA-256 des deux installeurs ; si la release n’existe pas encore, il génère les notes avec GitHub et crée la release complète en une seule fois.
- **Dependabot** ([`.github/dependabot.yml`](.github/dependabot.yml)) : mise à jour mensuelle et groupée des dépendances npm et des actions GitHub (mineures et correctifs uniquement ; les versions majeures sont ignorées et examinées manuellement).
- **Modèles GitHub** : rapport de bug et proposition d’amélioration dans [`.github/ISSUE_TEMPLATE/`](.github/ISSUE_TEMPLATE/), modèle de pull request dans [`.github/pull_request_template.md`](.github/pull_request_template.md).
- **Fins de ligne** : normalisées par [`.gitattributes`](.gitattributes).

## Compte et synchronisation

Au premier lancement, l’application propose de créer un compte ou de se connecter. Les données sont rattachées au compte et synchronisées sur tous les appareils ; le cache local est supprimé à la déconnexion. Les installeurs publiés sont compilés avec l’instance Pilotis Cloud hébergée `https://pilotis-cloud-7nynde.freebuff.site`, intégrée par défaut. L’adresse reste modifiable sur l’écran d’accueil pour utiliser votre propre serveur (voir [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md)).

## Sécurité et confidentialité

- Aucune télémétrie. Les seuls échanges réseau sont ceux du serveur de synchronisation configuré et, si vous connectez TeraBox, ceux de l’API officielle TeraBox.
- Mots de passe des comptes hachés côté serveur (scrypt sur le serveur Node.js, PBKDF2-SHA256 sur la variante Worker), jetons de session hachés, sessions de 30 jours.
- Identifiants et jetons TeraBox stockés uniquement sur l’ordinateur (`%APPDATA%\Pilotis\terabox.json`), secrets chiffrés par Windows (`safeStorage`), jamais synchronisés ni journalisés.
- Aucun secret, jeton ou fichier `.env` n’est versionné dans ce dépôt.
- Politique complète et procédure de signalement : [SECURITY.md](SECURITY.md).

## Licence

Projet propriétaire — tous droits réservés. Voir [CONTRIBUTING.md](CONTRIBUTING.md) pour les règles de contribution et [SECURITY.md](SECURITY.md) pour le signalement des vulnérabilités.

## Images du projet

- Capture d’écran : [`assets/screenshot-cockpit.png`](assets/screenshot-cockpit.png) (1440 × 996), Cockpit simplifié avec les données de démonstration.
- Logo : [`assets/logo.svg`](assets/logo.svg), `assets/logo.png` (512 × 512) et `assets/logo-128.png`.
- Bannière : [`assets/banner.svg`](assets/banner.svg) et `assets/banner.png` (1280 × 640, format recommandé pour l’aperçu social GitHub : **Settings → Social preview**).
- Régénérer les PNG depuis les SVG : `node scripts/render-brand.mjs` (utilise `sharp`, dépendance de développement).
