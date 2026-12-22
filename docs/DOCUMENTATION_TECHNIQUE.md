# Pilotis — Documentation technique

## 1. Vue d’ensemble

Pilotis est une application de bureau Windows 10/11 construite avec :

| Couche | Technologie |
|---|---|
| Enveloppe bureau | Electron 45.8.1 |
| Interface | React 19.3, TypeScript 5.9, Vite 8.4 |
| Design | Feuilles CSS monochromes (noir & blanc), variables CSS `data-theme` / `data-accent` / `data-density` |
| Animations | Framer Motion 15 (transitions de page, navigation, modales, toasts, widgets) |
| Scène 3D | Three.js 0.187 (WebGL, sculpture monochrome sur l’écran d’accueil et le Cockpit) |
| Graphiques | SVG natif sans dépendance (`src/components/charts.tsx`), rendus en niveaux de gris |
| Icônes | lucide-react (trait fin 1,8 px ; pictogrammes vectoriels des projets via `ProjectGlyph`) |
| Base de données | SQLite via le module natif de Node.js `node:sqlite` (`DatabaseSync`) |
| Exports | jsPDF 4.2 + jspdf-autotable 5, SheetJS (xlsx) 0.18, HTML et CSV natifs |
| Archives ZIP | adm-zip |
| Polices | Inter Variable, Manrope Variable (embarquées via @fontsource-variable) |
| Packaging | esbuild (processus principal/préchargement) + electron-builder 26 (NSIS + portable) |
| Tests backend | Vitest 5 |

L’application fonctionne avec un **compte utilisateur** et un **serveur de synchronisation Pilotis Cloud** (`server/`, Node.js + SQLite ; ou sa variante hébergée `worker/index.ts` sur Cloudflare Workers avec D1 + R2, même API HTTP, voir `docs/DEPLOIEMENT.md` § 4). Chaque appareil conserve un cache SQLite local pour travailler hors ligne ; les modifications sont synchronisées automatiquement avec le compte (voir `docs/SYNCHRONISATION.md`). Le processus de rendu n’a aucun accès direct à Node.js : il communique exclusivement par IPC avec le processus principal via un pont typé `window.pilotis.call(méthode, arguments)` exposé par `preload.cjs` (`contextIsolation: true`, `nodeIntegration: false`).

Pilotis intègre aussi, côté processus principal uniquement (`electron/terabox.ts`), l’**API officielle TeraBox Open Platform** (connexion par code QR « device code », jetons OAuth, liste, envoi par fragments, téléchargement et suppression dans le dossier réservé à l’application). Cette intégration est facultative, indépendante de la synchronisation Pilotis et sans composant serveur : aucun identifiant ni jeton TeraBox ne transite par Pilotis Cloud.

L’interface est **simplifiée par défaut** : la barre latérale montre 5 rubriques essentielles (Cockpit, Mes projets, Tâches, Planning, Paramètres) et un bouton « Options avancées » révèle les 15 autres rubriques ; la page Paramètres montre 6 onglets principaux (5 onglets avancés derrière « Options avancées ») ; le Cockpit affiche 5 widgets principaux (les 6 autres apparaissent en mode avancé ou pendant la personnalisation, avec un état vide et des actions si aucun widget n’est visible) ; la barre supérieure ne montre le chronomètre que lorsqu’il est actif, sans bouton plein écran (touche `F11`). Le bouton « Options avancées » de la barre latérale ou des Paramètres active le même mode complet (`advancedMode`, stocké dans `localStorage` sous `pilotis.advancedMode`, propre à chaque ordinateur et non synchronisé) ; dans la barre latérale, il replie ou déplie toujours la liste des rubriques.

## 2. Arborescence du projet

```text
Project Manager/
├─ electron/                 Processus principal (Node/Electron)
│  ├─ main.ts                Cycle de vie, fenêtre, IPC, notifications Windows, tâches planifiées
│  ├─ preload.ts             Pont contextBridge (call, onNavigate, onRefresh)
│  ├─ api.ts                 Routes IPC, sauvegardes/restauration, import/export ZIP, système
│  ├─ db.ts                  Schéma SQLite (21 tables), seed, réglages, accès bas niveau
│  ├─ engine.ts              Moteur métier (projets, tâches, cockpit, santé, progression…)
│  ├─ analytics.ts           Cockpit, progression, santé, productivité, bilans, classements
│  ├─ demo.ts                Jeu de données de démonstration « Démo — »
│  ├─ sync.ts, sync-core.ts  Compte Pilotis et synchronisation (cache local, conflits, fichiers gérés)
│  ├─ terabox.ts             Connexion TeraBox (API officielle Open Platform) : OAuth, liste, envoi, téléchargement, suppression
│  └─ services/
│     ├─ projects.ts         Projets, phases, jalons, modèles, versions, export/import projet
│     ├─ tasks.ts            Tâches, dépendances, récurrence, Kanban, objectifs
│     ├─ tracking.ts         Temps, transactions, documents, notes, risques
│     └─ automations.ts      Moteur de règles, notifications
├─ shared/                   Contrats partagés processus principal ↔ rendu
│  ├─ types.ts               Types de données
│  ├─ constants.ts           Statuts, priorités, règles par défaut, dispositions Cockpit…
│  ├─ date.ts                Utilitaires de dates (formatage, semaines, relatifs)
│  └─ api.ts                 Interface PilotisBridge (contrat IPC complet)
├─ src/                      Interface React (processus de rendu)
│  ├─ main.tsx, App.tsx      Amorçage, contexte applicatif, navigation, raccourcis
│  ├─ context.tsx            AppContext typé
│  ├─ api.ts                 Proxy d’appels IPC + gestion des messages d’erreur
│  ├─ styles.css, pages.css  Design system monochrome + styles des modules
│  ├─ components/            Layout, UI, ThreeScene, ProjectGlyph, graphiques, TaskModal, SearchPalette, CalendarView, KanbanBoard, GanttView, AccountPanel, TeraBoxPanel
│  └─ pages/                 20 pages (Cockpit, Tableau de bord, Projets, fiche projet, Tâches, …)
├─ scripts/
│  ├─ build-electron.mjs     Bundles esbuild main.cjs + preload.cjs
│  ├─ make-icon.mjs          Icône SVG → PNG + ICO multi-résolutions (sharp, png-to-ico)
│  └─ make-initial-db.mjs    Génère database/pilotage_initial.db
├─ database/
│  └─ pilotage_initial.db    Base initiale livrée (schéma + réglages + modèles, sans données fictives)
├─ docs/                     Manuel, documentation technique, guide sauvegarde/restauration
├─ build/                    icon.ico, icon.png, icon.svg et déclinaisons
├─ tests/                    engine, sync, regressions, api, worker, terabox (Vitest)
└─ release/                  Installateur NSIS, exécutable portable, version décompressée
```

## 3. Flux de démarrage

1. `main.ts` définit le dossier utilisateur : `%APPDATA%\Pilotis` (ou `Pilotis-Dev` en développement, ou `PILOTIS_USER_DATA_DIR` si défini).
2. Lecture facultative de `config.json` (`dataDir`, `backupDir`).
3. `openEngine()` crée `data/`, `backups/` et `data/fichiers/`. Si `data/pilotis.db` n’existe pas et que `resources/database/pilotage_initial.db` est présent, il est copié.
4. Le moteur `Engine` ouvre la base (`Db`), applique le schéma (`CREATE TABLE IF NOT EXISTS`), les index, `user_version = 1`, puis le seed (réglages par défaut, 5 colonnes Kanban, 9 automatisations intégrées, 5 modèles). `PRAGMA foreign_keys = ON`, journal WAL, `synchronous = NORMAL`.
5. La fenêtre Electron (1480 × 940, minimum 1080 × 700) charge `dist/index.html` (ou `http://127.0.0.1:5173` avec `PILOTIS_DEV=1`).
6. Le rendu appelle `bootstrap()` : réglages, colonnes Kanban, chronomètre actif, notifications non lues, projets légers ; applique le thème (`data-theme`, `data-accent`, `data-density`).
7. Tâches d’arrière-plan : automatisations (environ 2,5 s après démarrage puis toutes les 30 s, limitées par `automationIntervalMin`), contrôle de sauvegarde automatique (12 s puis toutes les 15 min).
8. Un seul exemplaire peut fonctionner à la fois (`requestSingleInstanceLock`).

## 4. Modèle de données (21 tables)

| Table | Rôle |
|---|---|
| `settings` | Réglages de l’application (JSON sous la clé `app`) |
| `projects` | Projets (identité, statuts, dates, budgets, progression, archivage, favoris, corbeille, champs JSON) |
| `phases` | Phases d’un projet (poids, dates, couleur, position) |
| `tasks` | Tâches et sous-tâches (`parent_id`, phase, poids, récurrence, checklist JSON, corbeille, archivage) |
| `task_dependencies` | Dépendances entre tâches (clé composite) |
| `milestones` | Jalons (date cible, statut, importance) |
| `objectives` | Objectifs quotidiens/hebdomadaires |
| `time_entries` | Sessions de temps (chronomètre et saisies manuelles) |
| `transactions` | Dépenses et revenus, justificatifs |
| `documents` | Bibliothèque documentaire (fichiers gérés et liens) |
| `notes` | Notes, journal, comptes rendus, idées, notes privées |
| `risks` | Risques et problèmes (probabilité, impact, statut, cause, solution) |
| `notifications` | Centre de notifications |
| `automation_rules` | Règles d’automatisation (déclencheur, condition, action, config JSON) |
| `automation_logs` | Journal d’exécution des règles |
| `activity_log` | Historique des modifications par entité |
| `progress_history` | Historique quotidien de progression par projet |
| `templates` | Modèles de projets et de tâches (JSON) |
| `project_versions` | Instantanés de projets |
| `saved_searches` | Recherches enregistrées |
| `kanban_columns` | Colonnes Kanban (5 système + personnalisées) |

Conventions : colonnes SQL en `snake_case`, conversion automatique vers `camelCase` dans `Db` (`mapRow`, `camelToSnake`, `snakeToCamel`) ; colonnes JSON (`tags`, `custom_fields`, `checklist`, `trigger_config`, `condition_config`, `action_config`, `filters`, `data`) sérialisées/désérialisées automatiquement. Les dates sont stockées en ISO 8601 (`AAAA-MM-JJ` pour les dates métier, horodatage complet pour les événements).

### Intégrité et suppression

- Clés étrangères activées ; suppressions en cascade sur les dépendances d’un projet/tâche.
- Suppression logique (`deleted_at`, `deleted_batch`) pour les projets, tâches, documents, notes, risques, transactions, jalons, phases, objectifs et règles ; la corbeille liste les éléments supprimés et permet restauration ou purge définitive après confirmation.
- Archivage distinct (`archived = 1`) pour projets et tâches.

## 5. Moteur métier

### Progression d’un projet (`engine.ts` / `analytics.ts`)

- **tasks** : tâches feuilles non archivées (les tâches parentes sont exclues pour éviter le double comptage).
- **weighted** : moyenne pondérée par le poids de chaque tâche.
- **phases** : moyenne pondérée par le poids et l’avancement de chaque phase.
- **milestones** : part des jalons atteints.
- **manual** : `manual_progress`.
- La progression prévue est interpolée entre `start_planned` et `end_planned`.
- `progress_history` est alimentée quotidiennement pour les courbes 7/30 jours.

### Santé (`analytics.ts`)

Score initial 100, pénalités configurables (`settings.healthRules`) : retard, tâches bloquées, budget dépassé/proche du plafond, inactivité, jalons en retard, dépendances non résolues. Statuts : `excellent`, `normal`, `watch`, `difficult`, `critical`.

### Cockpit (`analytics.ts`)

- Statistiques globales et par projet, progression pondérée (`progressWeight`).
- **Actions prioritaires** : score combinant priorité, échéance (urgence/retard), importance, dépendances, retard et santé du projet ; tri décroissant, top 10 configurable.
- **Classements** : 9 critères calculés à partir des projets actifs.
- **Bilans quotidien/hebdomadaire** : agrégats des tâches terminées, temps, objectifs, dépenses, difficultés, blocages.
- **Productivité** : critères mesurables pondérés (tâches terminées 7 j, objectifs, temps pointé vs estimé, régularité, respect des échéances) avec détail du calcul et pondérations modifiables.
- **Détection d’inactivité** : écart entre `last_activity_at` et aujourd’hui comparé à `settings.inactivityDays`.

### Automatisations (`services/automations.ts`)

- Règles `trigger_type` + `condition_type` + `action_type`, exécutées par `runNow()` sur les données courantes.
- Déduplication des notifications et journalisation dans `automation_logs`.
- Les notifications créées sont émises vers Windows via `Notification` (si `windowsNotifications` est actif et `PILOTIS_DISABLE_NATIVE_NOTIF` non défini) ; un clic envoie `pilotis:navigate: notifications` au rendu.

### Temps

- Un seul enregistrement actif à la fois (`ended_at IS NULL`). Pause/reprise et arrêt calculent la durée ; le temps réel du projet est la somme des sessions.
- Le chronomètre actif est rechargé via `bootstrap()` et affiché en continu dans la barre supérieure.

### Sauvegardes, restauration, export/import (`api.ts`)

- `createBackupNow()` utilise l’API de sauvegarde SQLite (`VACUUM INTO`) pour produire un fichier cohérent, puis applique la rotation des seules sauvegardes `pilotis-backup-*`.
- `system.restoreBackup` : sauvegarde de sécurité `pilotis-avant-restauration-*`, fermeture du moteur, remplacement du fichier `.db` (et suppression des fichiers `-wal`/`-shm`), réouverture.
- `system.exportAll` : ZIP (base cohérente + `fichiers/`). `system.importAll` : sauvegarde de sécurité, fermeture, extraction validée, redémarrage.
- `system.checkIntegrity` : `PRAGMA integrity_check`, `PRAGMA foreign_key_check` et contrôles de cohérence.
- `system.resetData` : sauvegarde de sécurité, purge des tables et des fichiers gérés.
- `system.loadDemoData` : insertion du jeu « Démo — » (idempotent par nettoyage préalable des données de démo) ; les données existantes sont conservées.

## 6. Interface (rendu)

- **AppContext** (`src/context.tsx`, fourni par `App.tsx`) : page courante, paramètres de navigation, projet sélectionné et onglet, bootstrap, réglages, colonnes Kanban, chronomètre actif, compteur non lu, version de données (`dataVersion` incrémentée après chaque `refresh()`), modale de tâche, recherche, toasts, confirmation asynchrone, aide des raccourcis, mode d’interface (`advancedMode`, `setAdvancedMode`, préférence locale `pilotis.advancedMode`).
- **Navigation** : 20 pages, dont 5 essentielles dans `ESSENTIAL_NAV` et 15 avancées dans `ADVANCED_NAV_GROUPS` (révélées par « Options avancées » ou automatiquement quand la page active est avancée) ; `selectedProjectId` non nul + page `projects` affiche la fiche projet. `openProject(id, tab)` et `closeProject()` gèrent cet état. En interface simplifiée, les Paramètres filtrent leurs onglets (`MAIN_TAB_IDS` / `ADVANCED_TAB_IDS` ; le bouton « Options avancées » active `advancedMode`, et un onglet avancé ouvert par lien profond reste visible) et le Cockpit filtre les widgets visibles (`SIMPLE_WIDGET_TYPES` : Vue globale, Progression globale, 10 prochaines actions, Objectifs du jour, Objectifs de la semaine).
- **Rafraîchissement** : chaque page écoute `dataVersion` et recharge ses données via les routes IPC ; `refresh()` recharge le bootstrap et incrémente `dataVersion`.
- **Thème et design monochrome** : attributs `data-theme`, `data-accent`, `data-density` sur `<html>` ; variables CSS définies dans `styles.css` ; styles de modules dans `pages.css` (importé par `main.tsx`). Le thème clair « papier » est appliqué par défaut, le thème sombre est disponible en un clic. La palette est noir et blanc (encre, papier, gris neutres) ; les couleurs sémantiques et les graphiques sont neutralisés en niveaux de gris, avec un rouge sourd réservé aux actions destructives et retards. Six nuances d’accent monochromes (Encre, Graphite, Ardoise, Zinc, Étain, Sable) restent configurables.
- **Assets et icônes** : logo et icône d’application redessinés (trois pilotis blancs sur case noire) ; pictogrammes Lucide au trait 1,8 px dans toute l’interface ; composant `ProjectGlyph` qui associe chaque icône de projet stockée en base (emoji historique) à un pictogramme vectoriel, sans migration de données ; illustrations d’état vide en anneau pointillé ; fond de page en grille de points très discrète.
- **Scène 3D Three.js** : composant `ThreeScene.tsx` — sculpture de cinq pilotis, socle, sphère chromée en équilibre et anneau incliné, éclairée par un environnement studio (`RoomEnvironment` + `PMREMGenerator`). Elle réagit au pointeur, suit le thème clair/sombre, s’arrête hors écran, respecte `prefers-reduced-motion`, propose un repli SVG sans WebGL et libère son contexte au démontage. Utilisée sur l’écran d’accueil et dans le bandeau du Cockpit.
- **Animations Framer Motion** : indicateur d’onglet actif partagé (`layoutId`) dans la barre latérale, transitions de page (`AnimatePresence`), apparition échelonnée et réorganisation des widgets du Cockpit, entrée des modales, des toasts et de l’écran d’accueil ; `MotionConfig reducedMotion="user"`.
- **Cockpit** : bandeau d’accueil avec chiffres clés et scène 3D ; dispositions persistées dans `settings.cockpitLayouts` ; déplacement HTML5 drag & drop, redimensionnement par pointeur (span 3/4/6/8/12), nuance d’accent, visibilité, options par widget, CRUD des dispositions. Interface simplifiée : seuls les 5 widgets principaux visibles dans la disposition sont rendus ; le mode avancé ou la personnalisation affiche tous les widgets visibles ; si aucun widget n’est visible, un état vide propose « Personnaliser » et « Options avancées ».
- **Calendrier** : événements dérivés des tâches (échéance), jalons (date cible) et projets (début/fin) ; glisser-déposer HTML5 sur les jours ; vues jour/semaine/mois/année/chronologie.
- **Kanban** : glisser-déposer HTML5 des cartes ; colonnes personnalisées ; `kanban.move` met à jour la colonne et le statut de la tâche.
- **Gantt** : lignes construites depuis projets/phases/tâches planifiés ; barres positionnées en pixels selon l’échelle ; édition par pointeur (déplacement/redimensionnement) avec enregistrement `tasks.save` ; flèches SVG de dépendances ; chemin critique par plus long chemin dans le graphe des dépendances ; ligne « aujourd’hui ».
- **Recherche globale** : route `search.query` (SQL `LIKE` sur les principales entités) + filtres par catégorie + recherches enregistrées.
- **Rapports** : construction d’un `ReportModel` (KPI + tableaux) puis export PDF (jsPDF + autoTable, paysage A4), XLSX (SheetJS), CSV et HTML autonome.

## 7. Sécurité

- `contextIsolation: true`, `nodeIntegration: false`, préchargement minimal `contextBridge`.
- Content-Security-Policy dans `index.html` : `default-src 'self'`, scripts uniquement locaux, `connect-src` limité à Vite en développement.
- Les ouvertures de fenêtres et navigations externes sont bloquées et redirigées vers le navigateur système (`shell.openExternal`) uniquement pour `http(s)`.
- Les fichiers importés sont copiés dans le dossier de données géré ; les chemins sont contrôlés pour rester dans `fichiers/`.
- Les erreurs IPC sont nettoyées pour ne transmettre que le message métier lisible.
- Aucune télémétrie. Les seuls échanges réseau sont ceux du serveur de synchronisation configuré pour le compte (mots de passe hachés en scrypt sur le serveur Node.js ou en PBKDF2-SHA256 100 000 itérations sur la variante Worker, jetons de session hachés et sessions de 30 jours) et, uniquement si l’utilisateur connecte TeraBox, ceux de l’API officielle TeraBox Open Platform.
- **TeraBox** (`electron/terabox.ts`) : les identifiants d’application (`client_id`, `client_secret`, `private_secret`) et les jetons OAuth (`access_token` 2 jours, `refresh_token` 30 jours à usage unique) sont stockés dans `%APPDATA%\Pilotis\terabox.json`, secrets chiffrés par `safeStorage` (DPAPI Windows), jamais synchronisés ni journalisés. Leur signature `md5(client_id + timestamp + client_secret + private_secret)` est calculée dans le processus principal ; les requêtes sont faites en HTTPS vers les domaines renvoyés par `/oauth/tokeninfo`. Le QR code est accepté uniquement sous forme d’image `data:image/*` (taille limitée). Toutes les opérations de fichiers sont validées pour rester sous le dossier de l’application (`assertUnderRoot`), les noms distants nettoyés et le téléchargement n’accepte que des liens `http(s)` reçus de l’API TeraBox. La connexion est indépendante de la session Pilotis : déconnecter ou supprimer le compte Pilotis ne transmet rien à TeraBox, mais retire l’autorisation TeraBox de cet ordinateur (les jetons sont effacés, les identifiants d’application restent enregistrés).
- Gestion des appareils connectés : `GET /api/auth/sessions` liste les sessions du compte courant (nom d’appareil, dernière activité, session courante) ; `POST /api/auth/sessions/revoke` révoque un appareil ou toutes les autres sessions. Le serveur autonome expose aussi `list-accounts`, `reset-password <e-mail>` et `--help` en ligne de commande (`server/cli.ts`).

## 8. Scripts npm

| Script | Rôle |
|---|---|
| `npm run dev` | Vite (127.0.0.1:5173) + Electron en mode développement |
| `npm run typecheck` | Vérification TypeScript du rendu et du processus principal |
| `npm run test` | Tests Vitest du moteur backend |
| `npm run build` | Build du rendu (`dist/`) puis bundles Electron (`dist-electron/`) |
| `npm run icon` | Génère `build/icon.png`, `build/icon.ico`, etc. |
| `npm run db:initial` | Génère `database/pilotage_initial.db` |
| `npm run dist` | Build complet + icône + installateur NSIS + exécutable portable + dossier décompressé |
| `npm run dist:dir` | Build + dossier `release/win-unpacked` uniquement |
| `npm run build:worker` | Bundle du serveur hébergé Cloudflare Workers (`sites/pilotis-cloud/worker.js` + `manifest.json`) |
| `npm run preview:app` | Lance Electron sur le build local |

## 9. Packaging Windows

- `electron-builder` cible `nsis` (x64) et `portable` (x64).
- `extraResources` embarque `database/` et `docs/` (accessibles via `process.resourcesPath` une fois installé).
- NSIS : assistant non silencieux (`oneClick: false`), installation par utilisateur (`perMachine: false`), choix du dossier autorisé, raccourcis Bureau et menu Démarrer, désinstallation propre, `deleteAppDataOnUninstall: false`, lancement après installation.
- Artefacts attendus dans `release/` : `Pilotis-Setup-1.3.0.exe`, `Pilotis-Portable-1.3.0.exe` et `win-unpacked/Pilotis.exe`.
- Icône : `build/icon.ico` (16 à 256 px) générée depuis un SVG (identité Pilotis : barres de progression et courbe de pilotage).

## 10. Tests et vérifications

- `tests/engine.test.ts` (Vitest, 10 tests) : moteur backend sur base SQLite en mémoire — création de projets, phases et tâches, progression sans double comptage, cycles de dépendances et de hiérarchie, sous-tâches multiniveaux, duplication, récurrence, déplacement, chronomètre (pause/reprise/arrêt) et saisie manuelle, budgets et justificatifs, documents, notes, risques, recherche, corbeille hiérarchique, duplication complète de projet avec fichiers partagés, automatisations sans doublon, données d’exemple et Cockpit, persistance après fermeture/réouverture.
- `tests/sync.test.ts` (17 tests) : comptes et synchronisation multi-appareils (données et fichiers), conflits et identifiants propres à chaque appareil, isolation des comptes, pagination au-delà de 2 000 lignes, sauvegardes automatiques du serveur, limitation des tentatives, changement de mot de passe, appareils connectés, commandes d’administration ; nombre de requêtes par synchronisation (une seule à vide), message clair pour une réponse 429 sans corps JSON, synchronisation au retour sur la fenêtre limitée à une fois toutes les 15 secondes et absence de double synchronisation au lancement.
- `tests/regressions.test.ts` (16 tests) et `tests/api.test.ts` (5 tests) : non-régressions du moteur et routes IPC.
- `tests/worker.test.ts` (8 tests) : variante Cloudflare Workers avec D1 et R2 simulés — comptes, synchronisation multi-appareils, fichiers, isolation, dernière écriture gagnante (y compris écriture écartée dans un même lot), sessions/révocation, changement de mot de passe, suppression complète, limitation 40 essais/10 min, lignes trop volumineuses ignorées côté client, corps JSON sans Content-Length refusé et pagination au-delà de 2 000 lignes.
- `tests/terabox.test.ts` (9 tests) : connexion TeraBox contre un serveur TeraBox simulé conforme à la documentation Open Platform — signature `md5(client_id + timestamp + client_secret + private_secret)`, flux device code (QR en attente puis autorisé), `tokeninfo` (domaines, expiration), chiffrement des secrets dans `terabox.json`, refus des QR invalides et des chemins hors du dossier de l’application, liste et navigation, téléchargement du contenu exact (y compris un fichier `.json`), envoi en fragments réguliers avec vérification des empreintes MD5 et de la taille des fragments, fichier vide, fichier identique, conflit de nom, renouvellement automatique d’un jeton refusé avec rotation du `refresh_token` à usage unique, renouvellement avant expiration, déconnexion propre si le `refresh_token` est invalide, messages d’erreur lisibles et routes IPC avec boîtes de dialogue simulées.
- Vérifications de compilation : `npx tsc -p tsconfig.json --noEmit`, `npx tsc -p tsconfig.electron.json --noEmit`, `npm run build`, `npm run build:worker`, `npm run dist`.
- Vérification d’exécution : lancement d’Electron avec `PILOTIS_USER_DATA_DIR` isolé, chargement des données de démonstration, parcours des 20 rubriques (5 essentielles + 15 options avancées) et des 15 onglets de la fiche projet, recherche globale, création de tâche, bascule de thème, contrôle de persistance après redémarrage ; vérifications de l’application empaquetée (`release/win-unpacked/Pilotis.exe`) contre le serveur de production (adresse par défaut, création de compte, synchronisation d’un projet et d’une tâche, second appareil, carte « Appareils connectés », suppression du compte et retour à l’écran de connexion), de l’interface simplifiée (barre latérale 5 rubriques puis Options avancées, onglets Paramètres, Cockpit 5 widgets principaux puis 11 en mode avancé, barre supérieure sans bouton plein écran ni chronomètre inactif, onglet TeraBox et formulaire d’identifiants accessibles) et de l’intégration TeraBox (9 tests automatisés contre un serveur TeraBox simulé ; parcours complet de connexion, liste et suppression vérifié dans l’application empaquetée lors de la version 1.2.0, aucun identifiant TeraBox réel n’étant disponible pour un essai en production). Les fichiers `Pilotis-Setup-*.exe` et `Pilotis-Portable-*.exe` sont générés et contrôlés (taille, date, contenu de `app.asar`, documents embarqués) ; le fichier portable a été exécuté et vérifié, l’installateur NSIS n’est pas exécuté par les vérifications automatiques (il modifie le système : raccourcis et entrée de désinstallation).

## 11. Ajouter une fonctionnalité

1. Déclarer les types dans `shared/types.ts` et la méthode IPC dans `shared/api.ts` (`PilotisBridge`).
2. Implémenter la route dans `electron/api.ts` (accès aux services/moteur).
3. Ajouter l’interface correspondante dans `src/pages/` et consommer `api['ma.methode'](...)`, puis `await refresh()`.
4. Ajouter un test dans `tests/engine.test.ts` si la logique est métier.
5. Mettre à jour la documentation dans `docs/`.
