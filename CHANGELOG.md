# Journal des modifications

Toutes les modifications notables de Pilotis sont consignées dans ce fichier. Les versions suivent le versionnage sémantique (`MAJEUR.MINEUR.CORRECTIF`).

## 1.3.0 — Version actuelle

### Ajouté

- **Interface simplifiée par défaut** : 5 rubriques essentielles dans la barre latérale (Cockpit, Mes projets, Tâches, Planning, Paramètres), 6 onglets principaux dans les Paramètres et 5 widgets principaux dans le Cockpit.
- **Bouton Options avancées** : affiche le mode complet (5 rubriques essentielles + 15 rubriques avancées réparties en 4 familles, 11 onglets dans les Paramètres, 11 widgets dans le Cockpit, plus les pages Tableau de bord, Création de projet, Objectifs et jalons, Calendrier, Kanban, Diagramme de Gantt, Suivi du temps, Budget et finances, Documents, Notes et idées, Productivité, Rapports et statistiques, Automatisations, Notifications et Archives). Le choix est mémorisé localement sur l’ordinateur, sans être synchronisé.
- **Barre supérieure épurée** : le chronomètre ne s’affiche que lorsqu’une session est active ; le bouton plein écran dédié est retiré (`F11` reste disponible).
- **Documentation** : 7 tutoriels pas à pas et leur index dans `docs/tutoriels/`, README complet avec capture d’écran réelle du Cockpit simplifié, logo et bannière dans `assets/`.
- **Dépôt GitHub** : intégration continue (vérification des types, tests, build sous Windows avec Node 24), workflow de publication déclenché sur les tags `v*` qui construit les installeurs Setup et Portable, les joint automatiquement à la release GitHub et ajoute aux notes de version le tableau des téléchargements, les tailles et les empreintes SHA-256, Dependabot (mises à jour mineures et correctifs groupés, versions majeures ignorées), modèles de rapport de bug et de proposition d’amélioration, modèle de pull request, guide de contribution, politique de sécurité et release `v1.3.0` avec les installeurs `Pilotis-Setup-1.3.0.exe` et `Pilotis-Portable-1.3.0.exe`.

### Modifié

- **Consommation allégée** : les graphiques sont tracés en SVG léger sans bibliothèque externe (Recharts retiré), les pages autres que le Cockpit sont chargées à la demande, la scène 3D du Cockpit est limitée à 30 images par seconde et mise en pause quand la fenêtre est masquée ou inactive, et le compteur de notifications est rafraîchi par une requête dédiée, uniquement fenêtre visible.
- Le Cockpit affiche un état vide avec accès à la personnalisation et aux options avancées lorsqu’aucun widget n’est visible.
- Les Paramètres sont organisés en 6 onglets principaux et 5 onglets avancés (Progression & santé, Productivité, Notifications, Profils, Modèles).
- Le `.gitignore` exclut les fichiers d’environnement `.env` et `.env.*` (sauf `.env.example`).

## 1.2.0

### Ajouté

- **Intégration TeraBox** via l’API officielle Open Platform : identifiants d’application (`client_id`, `client_secret`, `private_secret`) fournis par TeraBox, connexion du compte par code QR depuis l’application mobile TeraBox, autorisation de 30 jours renouvelée automatiquement.
- Envoi de fichiers (4 Go maximum par fichier), téléchargement et suppression, limités au dossier réservé à l’application dans TeraBox (`/From: Other Applications/Pilotis` par défaut).
- Identifiants et jetons TeraBox stockés uniquement sur l’ordinateur (`%APPDATA%\Pilotis\terabox.json`), secrets chiffrés par Windows (`safeStorage`), jamais synchronisés ni journalisés.
- Tests automatisés dédiés à l’intégration TeraBox (connexion, liste, envoi, téléchargement, suppression).

## Versions antérieures

Les versions antérieures à 1.2.0 ne sont pas détaillées dans ce fichier.
