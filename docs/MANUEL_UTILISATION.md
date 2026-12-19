# Pilotis — Manuel d’utilisation

**Pilotis** est un logiciel de gestion, d’organisation et de pilotage de projets pour Windows 10 et Windows 11.
Vos données sont rattachées à votre **compte Pilotis** (adresse e-mail et mot de passe) et synchronisées entre vos ordinateurs par le serveur Pilotis Cloud. Chaque appareil garde un cache local SQLite et les fichiers gérés pour travailler **hors ligne** ; le cache est supprimé à la déconnexion. Voir `SYNCHRONISATION.md` pour la création du compte et l’hébergement du serveur.

> **Tutoriels pas à pas** : des guides complets et illustrés d’exemples sont disponibles dans [tutoriels/README.md](tutoriels/README.md) (installation, premiers projets, Cockpit, sauvegardes et synchronisation, personnalisation, TeraBox, dépannage).

---

## 1. Installation et premier démarrage

1. Double-cliquez sur **`Pilotis-Setup-1.3.0.exe`** (ou lancez **`Pilotis-Portable-1.3.0.exe`** pour une utilisation sans installation).
2. Choisissez le dossier d’installation, puis laissez l’assistant se terminer. Un raccourci **Pilotis** est créé sur le Bureau et dans le menu Démarrer.
3. Au premier lancement, l’écran d’accueil propose **Créer un compte** et **Se connecter**. Le champ **Serveur de synchronisation** indique déjà le serveur hébergé Pilotis Cloud (`https://pilotis-cloud-7nynde.freebuff.site`) : ne le modifiez pas, sauf si vous utilisez votre propre serveur.
   - **Créer un compte** : saisissez votre nom (facultatif), votre adresse e-mail et un mot de passe d’au moins 8 caractères. Le compte est actif immédiatement et vos données sont envoyées sur le serveur.
   - **Se connecter** : sur un autre ordinateur, saisissez la même adresse e-mail et le même mot de passe ; vos projets arrivent automatiquement.
4. Pilotis crée ensuite votre espace de travail local (cache de travail et fichiers) :
   - base de données locale : `%APPDATA%\Pilotis\data\pilotis.db` ;
   - fichiers gérés (documents, justificatifs) : `%APPDATA%\Pilotis\data\fichiers\` ;
   - sauvegardes locales : `%APPDATA%\Pilotis\backups\` ;
   - configuration : `%APPDATA%\Pilotis\config.json`.
   Ce cache permet de travailler **hors ligne** ; il est supprimé à la déconnexion et remplacé par les données du compte à la connexion. La base initiale ne contient **aucune donnée fictive** : elle contient le schéma, les réglages par défaut, les colonnes Kanban, 9 règles d’automatisation prêtes à l’emploi et 5 modèles de projet/tâche.
5. Pour découvrir l’application avec des exemples, ouvrez **Paramètres → Sauvegardes & système** puis cliquez sur **Charger les données de démonstration**. Tous les exemples sont préfixés « Démo — » et peuvent être retirés depuis la corbeille ; **Réinitialiser toutes les données** vide tout l’espace de travail après une sauvegarde de sécurité (si vous êtes connecté à un compte, ces suppressions sont aussi envoyées au compte et aux autres appareils, comme indiqué dans la confirmation).

> Mettre à jour ou réinstaller Pilotis ne supprime pas vos données : le cache local et les sauvegardes sont stockés hors du dossier d’installation, et le compte conserve toutes vos données sur le serveur. **Mot de passe oublié** : sur le serveur hébergé, aucune réinitialisation n’est possible ; notez votre mot de passe en lieu sûr. Pour le détail du compte, des appareils connectés et du dépannage, voir `SYNCHRONISATION.md`.

---

## 2. Interface générale

- **Barre latérale** : interface simplifiée par défaut avec 5 rubriques essentielles (Cockpit, Mes projets, Tâches, Planning, Paramètres). Le bouton **Options avancées** affiche les 15 autres rubriques, regroupées en 4 familles (Pilotage, Travail, Suivi & ressources, Analyse & système). Le bouton en bas de la barre réduit le menu en icônes.
- **Barre supérieure** : fil d’Ariane, recherche globale (`Ctrl+K`), bouton **Nouvelle tâche**, compteur de notifications, bascule mode sombre/clair. Le chronomètre en cours s’affiche à côté quand il est actif. Plein écran avec `F11`.
- **Interface simplifiée et options avancées** : par défaut, la barre latérale montre 5 rubriques essentielles, les Paramètres montrent 6 onglets principaux (Apparence, Général & formats, Compte & synchro, TeraBox, Sauvegardes & système, À propos & aide) et le Cockpit affiche 5 widgets principaux. Le bouton **Options avancées** (dans la barre latérale ou dans la page Paramètres) active le mode complet : 15 rubriques supplémentaires, 5 onglets avancés (Progression & santé, Productivité, Notifications, Profils, Modèles) et 6 widgets supplémentaires. Ce choix est mémorisé sur cet ordinateur et n’est pas synchronisé. Une page avancée ouverte par raccourci clavier, recherche ou notification s’affiche automatiquement avec sa rubrique ; le bouton **Options avancées** de la barre latérale replie ou déplie la liste des rubriques.
- **Thème** : design monochrome noir et blanc, mode sombre et mode clair, 6 nuances d’accent monochromes (Encre, Graphite, Ardoise, Zinc, Étain, Sable), densité Confortable ou Compacte. Tout se règle dans **Paramètres → Apparence**.
- **Fenêtre** : redimensionnable (minimum 1080 × 700), interface adaptative, panneaux et tableaux défilants.

### Raccourcis clavier

| Raccourci | Action |
|---|---|
| `Ctrl+K` | Ouvrir / fermer la recherche globale |
| `Ctrl+Maj+N` | Nouvelle tâche |
| `Ctrl+Maj+P` | Nouveau projet |
| `Alt+1` … `Alt+9` | Cockpit, Tableau de bord, Mes projets, Création de projet, Tâches, Planning, Calendrier, Kanban, Gantt |
| `Ctrl+/` | Afficher l’aide des raccourcis |
| `F11` | Basculer en plein écran |
| `Échap` | Fermer une fenêtre, un menu ou la recherche |
| `Entrée` | Valider un formulaire ou une recherche |

---

## 3. Cockpit — centre de contrôle intelligent

Page d’accueil de Pilotis, le Cockpit calcule en temps réel une synthèse complète de votre activité à partir de vos données réelles.

En interface simplifiée, seuls les widgets 1 à 5 (Vue globale, Progression globale, 10 prochaines actions, Objectifs du jour, Objectifs de la semaine) sont affichés. Les widgets 6 à 11 apparaissent avec **Options avancées** dans la barre latérale, ou pendant la personnalisation.

### Widgets disponibles (11)

1. **Vue globale** : cartes statistiques (projets par statut, avancement moyen, tâches totales/terminées/restantes/urgentes/en retard, budget, dépenses, temps total et du jour). Les blocs Projets / Tâches / Finances & temps sont activables individuellement.
2. **Progression globale** : anneau de progression pondérée, progression réelle, prévue, écart, évolution sur 7 et 30 jours, courbe historique réel/prévu.
3. **10 prochaines actions prioritaires** : classement automatique (urgence, échéance, priorité, importance, dépendances, retard, santé du projet). Chaque ligne permet de terminer la tâche, changer sa priorité ou ouvrir sa fiche. Le nombre affiché est réglable (5 ou 10).
4. **Objectifs du jour** : objectifs quotidiens (ajout, coche, suppression), tâches du jour, tâches urgentes et en retard, temps prévu/effectué, pourcentage d’objectifs atteints. Le bouton **Choisir** permet de sélectionner manuellement les tâches du jour.
5. **Objectifs de la semaine** : objectifs hebdomadaires, projets à faire avancer, tâches importantes, jalons et échéances de la semaine, temps prévu, progression hebdomadaire.
6. **Classement intelligent des projets** : 9 classements (plus urgents, plus avancés, moins avancés, en retard, proches de la date limite, récemment modifiés, inactifs, nécessitant attention, budget presque épuisé), avec filtre et tri croissant/décroissant.
7. **Santé des projets** : statut Excellent / Normal / À surveiller / En difficulté / Critique et raisons détaillées. Le bouton **Règles de calcul** ouvre la configuration des pénalités.
8. **Projets inactifs** : projets sans activité au-delà du seuil configuré (par défaut 7 jours), avec dernière activité, date et tâches restantes.
9. **Bilan quotidien** : tâches terminées, temps consacré, objectifs atteints, projets ayant avancé ou non, tâches reportées, prochaines priorités.
10. **Bilan hebdomadaire** : progression globale et par projet, tâches terminées et en retard, temps passé, budget consommé, objectifs, difficultés, points bloquants, priorités de la semaine suivante.
11. **Indicateur de productivité** : score sur 100 expliqué en détail (voir § 8).

### Personnalisation

- Cliquez sur **Personnaliser** : une barre d’outils apparaît.
- **Déplacer** un widget : glissez sa poignée « Déplacer » et déposez-le sur un autre widget.
- **Redimensionner** : utilisez la poignée en bas à droite du widget (tailles 3, 4, 6, 8 ou 12 colonnes) ou les boutons de taille.
- **Nuance d’accent** : choisissez parmi les pastilles monochromes du widget.
- **Masquer** : bouton « Masquer » ; **Ajouter** un widget masqué : cliquez sur son nom dans la barre de personnalisation.
- **Dispositions multiples** : créez, renommez, supprimez et basculez entre plusieurs dispositions (« Matin », « Revue hebdo »…). **Restaurer la disposition par défaut** remet la disposition d’origine sans toucher à vos données.

### Calculs transparents

- **Progression d’un projet** : 5 modes au choix (voir § 4) ; les projets archivés et abandonnés sont exclus de la progression globale.
- **Progression globale** : moyenne des progressions des projets actifs pondérée par le « poids dans la progression globale » de chaque projet.
- **Progression prévue** : interpolation linéaire entre la date de début prévue et la date de fin prévue.
- **Santé** : score de 100 moins des pénalités configurables (retard, tâches bloquées, budget dépassé, inactivité, jalons en retard, dépendances non résolues). Statuts : ≥ 85 Excellent, ≥ 70 Normal, ≥ 55 À surveiller, ≥ 35 En difficulté, < 35 Critique (seuils et pénalités modifiables dans **Paramètres → Progression & santé**).
- **Actions prioritaires** : score = priorité + urgence selon l’échéance + importance + bonus/malus (dépendances, retard, santé du projet). Le détail du score est affiché au survol.
- **Productivité** : voir § 8 ; chaque critère, son poids et son explication sont visibles dans la modale « Détails du score ».

---

## 4. Projets

### Créer un projet

**Création de projet** (ou **Mes projets → Nouveau projet**) permet de définir : nom, description, icône, couleur, catégorie, type, statut, priorité, dates prévues/réelles, budgets, objectif, résultat attendu, difficulté, temps estimé, notes, tags, champs personnalisés, mode de progression, poids, et éventuellement un **modèle** avec date de démarrage relative.

Statuts disponibles : Idée, À planifier, Prêt à démarrer, En cours, En pause, En attente, À surveiller, En difficulté, Terminé, Archivé, Abandonné.

### Fiche projet (15 onglets)

Vue d’ensemble · Tâches · Phases & jalons · Planning · Calendrier · Kanban · Gantt · Budget · Temps · Documents · Notes · Risques · Historique · Versions · Paramètres.

- **Vue d’ensemble** : avancement, courbe d’évolution, répartition des tâches, pilotage (dont avancement manuel), objectif, résultat attendu, repères financiers, prochaines tâches, jalons, risque budgétaire.
- **Paramètres** : modification complète de la fiche, mode de progression, poids, archivage, duplication, export JSON, enregistrement comme modèle, mise à la corbeille.
- **Versions** : créez des instantanés nommés du projet (projet, phases, tâches, jalons) et restaurez une version antérieure.
- **Historique** : journal complet des créations, modifications, changements de statut, suppressions et restaurations.

### Modes de progression

1. **Par tâches terminées** : part des tâches feuilles terminées (les tâches parentes ne sont pas comptées deux fois).
2. **Pondérée par importance** : moyenne pondérée par le poids de chaque tâche.
3. **Par phases** : moyenne pondérée des phases (poids de phase).
4. **Par jalons** : part des jalons atteints.
5. **Manuelle** : pourcentage saisi manuellement (curseur dans la vue d’ensemble).

L’historique de progression est enregistré quotidiennement pour tracer les courbes d’évolution.

### Modèles

Enregistrez n’importe quel projet comme modèle (**Fiche projet → menu ⋯ → Enregistrer comme modèle**) ou une tâche depuis sa fiche. Cinq modèles sont livrés (Site web, Application mobile, Identité visuelle, Campagne marketing, Formation). Les modèles sont gérés dans **Paramètres → Modèles** et utilisables depuis **Création de projet**.

### Comparaison, duplication, import/export

- **Comparer** : dans Mes projets, cochez « Comparer » sur 2 projets ou plus pour afficher un tableau comparatif (avancement, tâches, budget, temps, santé, échéance).
- **Dupliquer** un projet (phases, tâches, checklists, jalons) ou une tâche (avec ses sous-tâches).
- **Exporter un projet en JSON** et **importer un projet** depuis Mes projets.

---

## 5. Tâches et sous-tâches

- Champs : nom, description, projet, phase, tâche parente (sous-tâches multiniveaux), catégorie, priorité (Très faible, Faible, Normale, Haute, Urgente), statut (À faire, En cours, En attente, Bloquée, À vérifier, Terminée), dates de début/échéance/fin, temps estimé, progression, notes, tags, assigné, dépendances, importance (poids), récurrence, checklist.
- **Saisie rapide** en haut de la page Tâches.
- **Arborescence** : repli/dépli des sous-tâches, modification rapide du statut et de la priorité dans le tableau, drapeaux « Jour » et « Semaine » pour alimenter le Cockpit.
- **Dépendances** : une tâche dont un prérequis n’est pas terminé est signalée « En attente de prérequis ».
- **Récurrence** : quotidienne, jours ouvrés, hebdomadaire, mensuelle, annuelle… La tâche suivante est créée automatiquement à la clôture.
- **Modèles de tâches** : checklist et sous-tâches réutilisables.
- **Checklists** : éléments cochables avec barre de progression.
- **Historique** : chaque fiche de tâche affiche son journal de modifications et ses sessions de temps.
- **Suppression** : confirmation obligatoire puis mise à la corbeille (restaurable dans Archives).

---

## 6. Planning, Calendrier, Kanban et Gantt

### Planning et Calendrier

Vues **Jour**, **Semaine**, **Mois**, **Année** et **Chronologie**. Les événements regroupent les échéances de tâches, les jalons et les dates de projets (début/fin) ; les retards sont signalés en rouge.

- **Glisser-déposer** une tâche sur un autre jour pour modifier sa date limite.
- Filtre par projet, recherche texte, option « Masquer terminées ».
- Calendrier individuel par projet (onglets Planning et Calendrier de la fiche projet).
- Les événements s’ouvrent directement dans la fiche tâche ou projet.

### Kanban

Colonnes par défaut : À faire, En cours, En attente, À vérifier, Terminé. Créez, renommez, colorez et supprimez des colonnes personnalisées (les colonnes système ne peuvent pas être supprimées). Glissez-déposez les cartes entre colonnes ; la carte affiche priorité, échéance, projet, avancement, checklist, tags, prérequis bloquants. Filtres par recherche, projet et priorité ; ajout rapide d’une tâche dans chaque colonne.

### Diagramme de Gantt

- Lignes hiérarchiques : projets, phases, tâches et sous-tâches.
- **Barres interactives** : glissez une barre pour déplacer la période ; tirez les poignées gauche/droite pour ajuster le début ou la fin (les dates sont enregistrées).
- **Dépendances** affichées par flèches, **chemin critique** calculé à partir des durées et dépendances (en rouge), retards en rouge, avancement réel superposé.
- Zoom (4 niveaux : 20, 30, 44 et 60 px/jour), colonne gauche figée, ligne « Aujourd’hui ».

---

## 7. Objectifs, jalons, phases et risques

- **Jalons** : nom, description, date cible, importance, statut Atteint/En attente, projet. Les jalons atteints, à venir et en retard sont distingués ; un jalon peut être marqué atteint d’un clic.
- **Phases** : nom, description, poids, dates, couleur ; chaque phase regroupe des tâches et jalons et peut servir de base au calcul de progression.
- **Objectifs** : quotidiens ou hebdomadaires, rattachés à un projet, avec suivi d’atteinte.
- **Risques et problèmes** : type (risque, problème, tâche bloquée, dépendance, retard, autre), probabilité 1–5, impact 1–5, criticité = probabilité × impact (Faible < 4, Modéré < 9, Élevé < 15, Critique ≥ 15), statut (Ouvert, Sous surveillance, Résolu), cause, solution, échéance de traitement.
- **Matrice probabilité / impact** interactive : cliquez sur une case pour filtrer les risques correspondants.
- Les tâches bloquées et dépendances non résolues sont listées dans l’onglet Risques de la fiche projet.

---

## 8. Temps et productivité

### Suivi du temps

- **Chronomètre** : démarrez sur une tâche, un projet ou une description libre ; mettez en pause, reprenez, arrêtez. Le chronomètre actif reste visible dans la barre supérieure sur toutes les pages.
- **Saisie manuelle** : date, heures/minutes, projet, tâche, description ; possibilité de copier une session existante.
- **Historique** filtrable par période, graphiques de répartition par projet et par jour, comparaison temps estimé / temps réel.
- Une seule session peut être en cours à la fois ; l’arrêt enregistre la durée et met à jour le temps réel du projet et de la tâche.

### Productivité

Le score (0–100) est calculé à partir de critères réels pondérés :

- tâches terminées sur 7 jours ;
- objectifs atteints ;
- temps pointé sur 7 jours (comparé au temps estimé des tâches terminées) ;
- régularité (jours actifs sur 7) ;
- respect des échéances (tâches terminées à temps).

Chaque critère affiche sa valeur brute, son poids modifiable et son explication. La modale **Détails du score** permet d’ajuster les pondérations (enregistrées dans les réglages).

La page **Productivité** propose en plus : **mode concentration** (minuteur travail/pause 25/5, 30/10, 45/15 ou 60/15 min, avec synchronisation optionnelle du chronomètre réel), boîte de réception de tâches rapides, matrice d’Eisenhower (priorisation), favoris, projets épinglés, idées récentes et journal de bord.

---

## 9. Budget et finances

- Par projet : budget initial, budget prévisionnel, dépenses, revenus, disponible, pourcentage consommé, comparaison prévision/réalité.
- **Transactions** : dépense ou revenu, catégorie, libellé, montant, date, notes, justificatif joint (copié dans `fichiers/justificatifs`).
- **Alertes** : dépassement (rouge) et seuil d’avertissement (orange, 80 % par défaut, réglable dans Paramètres → Notifications).
- Synthèse multi-projets, graphiques et export des données via les rapports.

---

## 10. Documents, notes et idées

### Documents

- Importez PDF, images et documents : une copie gérée est enregistrée dans `%APPDATA%\Pilotis\data\fichiers\documents`. Le fichier d’origine n’est jamais modifié.
- Ajoutez des **liens externes** (ouverts dans le navigateur système).
- Classez par **dossiers**, associez à un projet et/ou une tâche, ajoutez des notes.
- Ouvrez, localisez dans l’Explorateur ou supprimez (corbeille avec restauration possible) ; recherche plein texte sur les noms, notes, projets.

### Notes et idées

Types : note rapide, journal de bord, compte rendu, idée, note privée. Édition, épinglage, tags, rattachement projet/tâche. Le journal de bord alimente la page Productivité.

---

## 11. Automatisations et notifications

### Automatisations

Moteur de règles **Déclencheur → Condition → Action**, activables/désactivables, exécutées automatiquement au démarrage puis toutes les 5 minutes (intervalle réglable), et à la demande via **Exécuter maintenant**.

Déclencheurs : échéance proche, tâche en retard, tâche bloquée, tâche terminée, projet en retard, budget dépassé, budget presque épuisé, projet inactif, jalon atteint, objectif atteint, projet terminé, projet archivé proposé.
Conditions : toujours, priorité égale, projet concerné.
Actions : créer une notification (niveau info/succès/avertissement/danger), proposer l’archivage du projet.
Chaque exécution est tracée dans le journal des automatisations.

Neuf règles intégrées sont fournies (échéance proche, tâche en retard, tâche bloquée, budget dépassé, budget presque épuisé, projet inactif, jalon atteint, objectif atteint, projet terminé). Vous pouvez les modifier, les désactiver ou créer vos propres règles.

### Centre de notifications

Filtres (toutes / non lues / lues / par gravité), compteur sur la cloche de la barre supérieure (et dans la barre latérale quand la rubrique Notifications est affichée). Actions : ouvrir l’élément concerné, marquer comme lue, tout marquer comme lu, supprimer, supprimer les lues.

Des **notifications Windows** (toasts) sont émises lorsque l’option est active et que Windows les autorise. Un clic sur la notification ouvre le centre de notifications. Les délais (échéance proche, inactivité, budget) et la fréquence se règlent dans **Paramètres → Notifications**.

---

## 12. Recherche globale

`Ctrl+K` ou barre supérieure. La recherche parcourt projets, tâches et sous-tâches, documents, notes, objectifs, jalons, transactions et événements (échéances). Filtres par catégorie, navigation clavier (↑ ↓ Entrée Échap) et **recherches enregistrées** (nom + requête), réutilisables ou supprimables.

---

## 13. Rapports et statistiques

9 types de rapports : **Synthèse**, **Par projet**, **Par période**, **Par catégorie**, **Par statut**, **Par priorité**, **Temps**, **Budget**, **Progression & productivité**. Filtres : projet, période (date de début/fin), statut, priorité, catégorie. Graphiques, KPI et tableaux issus des données réelles.

Export en **PDF** (paysage A4, en-tête et pagination), **Excel (.xlsx)**, **CSV** et **HTML** autonome.

---

## 14. Archives et corbeille

- **Archives** : projets et tâches archivés (consultables, restaurables, supprimables vers la corbeille).
- **Corbeille** : éléments supprimés (projets, tâches, documents, notes, risques, transactions, jalons, phases, objectifs, automatisations). Restauration en un clic ou suppression définitive **toujours confirmée**. La corbeille peut être vidée entièrement après confirmation.
- Un document supprimé reste restaurable ; sa copie gérée n’est effacée qu’à la purge définitive, et seulement si aucun autre élément ne la référence.
- Pour les documents, le JSON d’un projet contient les métadonnées et références ; les copies binaires ne sont pas incluses (voir le guide de sauvegarde pour l’export ZIP complet).

---

## 15. Paramètres

Les onglets principaux sont **Apparence**, **Général & formats**, **Compte & synchro**, **TeraBox**, **Sauvegardes & système** et **À propos & aide**. Le bouton **Options avancées** (dans la page ou dans la barre latérale) active le mode complet et affiche les onglets avancés : **Progression & santé**, **Productivité**, **Notifications**, **Profils** et **Modèles**.

- **Apparence** : thème noir et blanc (clair ou sombre), nuance d’accent monochrome, densité.
- **Général & formats** : devise (EUR, USD, GBP, CHF, CAD), format de date, début de semaine, mode de progression par défaut.
- **Progression & santé** : mode par défaut, règles de santé (pénalités et seuils).
- **Productivité** : pondérations du score.
- **Notifications** : notifications Windows, délais d’échéance, seuil budgétaire, seuil d’inactivité, intervalle des automatisations.
- **Compte & synchro** : compte Pilotis, synchronisation, appareils connectés, mot de passe, suppression du compte.
- **TeraBox** : connexion à votre compte TeraBox (API officielle Open Platform) pour consulter, envoyer, télécharger et supprimer des fichiers dans le dossier réservé à l’application (voir ci-dessous).
- **Sauvegardes & système** : sauvegarde automatique (fréquence et nombre à conserver), sauvegardes manuelles, restauration, emplacements, vérification d’intégrité, export/import complet ZIP, données de démonstration, réinitialisation.
- **Profils** : enregistrez/appliquez/supprimez des configurations complètes (thème, Cockpit, règles, formats…) ; restauration des paramètres par défaut.
- **Modèles** : gestion des modèles de projets et de tâches.
- **À propos & aide** : version, documentation, raccourcis.

### TeraBox (Paramètres → TeraBox)

Pilotis peut se connecter à votre compte **TeraBox** avec l’**API officielle TeraBox Open Platform** pour consulter et échanger des fichiers depuis le logiciel. Cette intégration est facultative et soumise à deux limites : TeraBox doit approuver une demande d’intégration avant de délivrer les identifiants, et l’API officielle ne donne accès qu’au dossier réservé à l’application dans votre compte TeraBox (pas à l’ensemble de vos fichiers TeraBox).

**Prérequis — identifiants TeraBox.** L’API TeraBox n’est pas ouverte à tous : TeraBox doit d’abord approuver une demande d’intégration et remet alors un `client_id`, un `client_secret` et un `private_secret`. La demande se fait depuis la page d’intégration TeraBox (`https://www.terabox.com/integrations`, bouton « Contact us ») ; le bouton **Ouvrir la page d’intégration TeraBox** de Pilotis ouvre cette page dans votre navigateur. Sans ces trois identifiants, la connexion TeraBox ne peut pas fonctionner.

**Mise en route :**

1. Ouvrez **Paramètres → TeraBox**, saisissez le `client_id`, le `client_secret` et le `private_secret` fournis par TeraBox, puis cliquez sur **Enregistrer les identifiants**.
2. Cliquez sur **Connecter mon compte TeraBox** : un code QR s’affiche. Ouvrez l’application TeraBox sur votre téléphone, scannez le code puis validez l’autorisation. Pilotis se connecte automatiquement dès que l’autorisation est accordée.
3. Le compte connecté affiche le nom du compte, l’espace utilisé sur le quota TeraBox et la date de fin d’autorisation (30 jours, renouvelée automatiquement pendant cette période).

**Fichiers :** la carte « Fichiers TeraBox » liste le contenu du dossier réservé à l’application. Vous pouvez ouvrir un dossier, revenir au dossier parent, **Envoyer un fichier…** depuis cet ordinateur (4 Go maximum ; un fichier identique déjà présent n’est pas renvoyé), **Télécharger** un fichier vers l’ordinateur (choix de l’emplacement) et **Supprimer** un élément (il reste dans la corbeille TeraBox).

**Dossier de l’application.** L’API officielle TeraBox limite toutes les opérations au dossier réservé à l’application dans votre compte (affiché par défaut : `/From: Other Applications/Pilotis`). Ce dossier est rappelé par TeraBox lors de l’approbation ; s’il diffère, corrigez-le dans le champ **Dossier TeraBox réservé à l’application** puis cliquez sur **Enregistrer le dossier**. Pilotis refuse tout chemin situé hors de ce dossier : il ne peut ni parcourir ni modifier le reste de votre compte TeraBox.

**Confidentialité.** Les identifiants d’application, les jetons d’accès et le dossier TeraBox sont enregistrés uniquement sur cet ordinateur (fichier `%APPDATA%\Pilotis\terabox.json`, secrets chiffrés par Windows) et ne sont **jamais** synchronisés avec votre compte Pilotis ni inclus dans les sauvegardes ou exports Pilotis. **Déconnecter TeraBox** oublie l’autorisation ; **Supprimer la configuration** efface aussi les identifiants. Aucun fichier n’est supprimé dans TeraBox par ces deux actions. La déconnexion de votre compte Pilotis (ou sa suppression) retire aussi l’autorisation TeraBox de cet ordinateur : les identifiants d’application restent enregistrés et il suffit de rescanner un code QR pour reconnecter TeraBox.

**Limites.** L’API officielle ne donne pas accès à l’arborescence complète de votre TeraBox : seuls les fichiers placés dans le dossier de l’application sont visibles et gérables depuis Pilotis. Les fichiers de plus de 4 Go ne sont pas envoyés par Pilotis. Au-delà de 30 jours sans renouvellement (ou si l’autorisation est révoquée côté TeraBox), reconnectez-vous avec un nouveau code QR.

Voir aussi **`SAUVEGARDE_RESTAURATION.md`** pour les procédures détaillées de sauvegarde et de restauration.

---

## 16. Données de démonstration et limites connues

- Les données de démonstration sont chargées uniquement à votre demande ; elles portent toutes le préfixe « Démo — ».
- Pilotis se connecte uniquement au serveur de synchronisation de votre compte (Pilotis Cloud par défaut, `https://pilotis-cloud-7nynde.freebuff.site`) pour les comptes, la synchronisation et les fichiers ; si vous connectez TeraBox dans **Paramètres → TeraBox**, Pilotis échange aussi avec les serveurs TeraBox (API officielle Open Platform) pour les opérations que vous demandez. Aucune télémétrie n’est envoyée. Hors connexion, le logiciel continue de fonctionner avec son cache local et synchronise au retour du réseau. Les notifications Windows dépendent des autorisations système.
- Les mises à jour s’effectuent en installant une version plus récente : le cache local et les sauvegardes sont conservés, et le compte garde toutes les données sur le serveur.
- Le format des dates et la devise s’appliquent à l’affichage et aux rapports ; les montants sont stockés en nombre décimal.
