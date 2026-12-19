# Pilotis

**Pilotis** est une application de bureau Windows 10/11 de gestion, d’organisation et de pilotage de projets. Elle réunit un Cockpit de synthèse, la gestion complète des projets et des tâches, le planning, le calendrier, le Kanban, le Gantt, le suivi du temps, le budget, les documents, les notes, les objectifs, les risques, les automatisations, les notifications et les rapports — avec un compte utilisateur et une synchronisation multi-appareils, tout en restant utilisable hors ligne.

Version actuelle : **1.3.0**

## Points clés

- **Interface simplifiée par défaut** : 5 rubriques essentielles dans la barre latérale, 6 onglets principaux dans les Paramètres et 5 widgets principaux dans le Cockpit. Le bouton **Options avancées** active le mode complet (20 rubriques, 11 onglets, 11 widgets). Le choix est mémorisé sur l’ordinateur, sans être synchronisé.
- **Compte et synchronisation** : chaque appareil garde un cache SQLite local (fonctionne hors ligne) et se synchronise avec un serveur Pilotis Cloud (Node.js ou Cloudflare Workers + D1 + R2). Voir [docs/SYNCHRONISATION.md](docs/SYNCHRONISATION.md).
- **Sauvegardes et restauration** : sauvegardes automatiques et manuelles, sauvegardes de sécurité avant toute opération sensible, export/import complet ZIP, vérification d’intégrité. Voir [docs/SAUVEGARDE_RESTAURATION.md](docs/SAUVEGARDE_RESTAURATION.md).
- **TeraBox (facultatif)** : connexion au compte TeraBox par code QR avec l’API officielle Open Platform, liste, envoi, téléchargement et suppression dans le dossier réservé à l’application. L’accès à l’API nécessite des identifiants délivrés par TeraBox après approbation (`client_id`, `client_secret`, `private_secret`) et l’API officielle ne donne accès qu’au dossier de l’application (`/From: Other Applications/Pilotis`), pas à tout le compte TeraBox. Les identifiants et jetons restent chiffrés localement et ne sont jamais synchronisés.
- **Design monochrome** : thèmes clair et sombre, nuances d’accent monochromes, densité réglable, interface entièrement en français.

## Technologies

| Couche | Technologie |
|---|---|
| Bureau | Electron 45, esbuild, electron-builder 26 (NSIS + portable) |
| Interface | React 19, TypeScript 5.9, Vite 8, Framer Motion, Three.js, Recharts, lucide-react |
| Données locales | SQLite via `node:sqlite` (`DatabaseSync`) |
| Serveur de synchronisation | Node.js + SQLite (`server/`) ou Cloudflare Workers + D1 + R2 (`worker/`, `sites/pilotis-cloud/`) |
| Tests | Vitest 5 (65 tests : moteur, synchronisation, régressions, API, worker, TeraBox) |

## Prérequis

- Windows 10 ou 11 (x64)
- Node.js 24 ou plus récent (testé avec Node 24 ; `node:sqlite` est requis)
- npm

## Démarrage

```bash
npm install
npm run dev          # Vite (127.0.0.1:5173) + Electron en développement
npm test             # 65 tests Vitest
npm run typecheck    # Vérification TypeScript (interface + processus principal)
npm run build        # Build du rendu et des bundles Electron
npm run dist         # Build complet + installateur NSIS + fichier portable dans release/
PILOTIS_BUILD_SYNC_URL=https://pilotis-cloud-7nynde.freebuff.site npm run dist   # idem avec l’instance Pilotis Cloud hébergée par défaut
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
docs/         Manuel d’utilisation, documentation technique, synchronisation, sauvegarde, déploiement
scripts/      Scripts de build, d’icône et de base initiale
build/        Icônes de l’application
```

## Documentation

- [Manuel d’utilisation](docs/MANUEL_UTILISATION.md)
- [Documentation technique](docs/DOCUMENTATION_TECHNIQUE.md)
- [Guide de synchronisation](docs/SYNCHRONISATION.md)
- [Sauvegarde et restauration](docs/SAUVEGARDE_RESTAURATION.md)
- [Déploiement du serveur](docs/DEPLOIEMENT.md)

## Compte et synchronisation

Au premier lancement, l’application propose de créer un compte ou de se connecter. Les données sont rattachées au compte et synchronisées sur tous les appareils ; le cache local est supprimé à la déconnexion. Le serveur utilisé par défaut est l’instance Pilotis Cloud hébergée (`https://pilotis-cloud-7nynde.freebuff.site`) ; une autre adresse peut être saisie sur l’écran d’accueil pour utiliser votre propre serveur (voir [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md)).

## Sécurité et confidentialité

- Aucune télémétrie. Les seuls échanges réseau sont ceux du serveur de synchronisation configuré et, si vous connectez TeraBox, ceux de l’API officielle TeraBox.
- Mots de passe des comptes hachés côté serveur (scrypt sur le serveur Node.js, PBKDF2-SHA256 sur la variante Worker), jetons de session hachés, sessions de 30 jours.
- Identifiants et jetons TeraBox stockés uniquement sur l’ordinateur (`%APPDATA%\Pilotis\terabox.json`), secrets chiffrés par Windows (`safeStorage`), jamais synchronisés ni journalisés.
- Aucun secret, jeton ou fichier `.env` n’est versionné dans ce dépôt.

## Licence

Projet propriétaire — tous droits réservés.
