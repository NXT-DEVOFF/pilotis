# Tutoriel 2 — Créer son premier projet et ses tâches

**Objectif** : créer un projet, ajouter des tâches et sous-tâches, organiser le travail dans le planning, le Kanban et le Gantt, puis suivre l’avancement.

**Durée estimée** : 20 minutes.

**Prérequis** : avoir un compte Pilotis et être connecté (voir le [tutoriel 1](01-installation-et-compte.md)).

---

## Étape 1 — Créer un projet

Vous pouvez partir d’un projet vierge ou d’un modèle prêt à l’emploi.

1. Ouvrez **Mes projets** dans la barre latérale.
2. Cliquez sur **Nouveau projet** (ou sur **Créer un projet** si la liste est vide). La page **Création de projet** s’ouvre. Vous pouvez aussi y accéder par **Options avancées → Création de projet**.
3. Choisissez éventuellement un **modèle** : Site web, Application mobile, Identité visuelle, Campagne marketing ou Formation. Indiquez la **Date de démarrage du modèle** : les échéances des phases et des tâches seront calculées à partir de cette date. Pour un projet vierge, ne sélectionnez aucun modèle.
4. Renseignez la fiche du projet :
   - **Nom du projet** (obligatoire) ; par exemple `Refonte du site web` ;
   - **Catégorie**, **Type de projet**, **Icône**, **Couleur du projet** ;
   - **Description**, **Objectif principal**, **Résultat attendu** ;
   - dates prévues, budget prévisionnel, temps estimé, difficulté, tags, champs personnalisés ;
   - **Mode de calcul de la progression** : par tâches terminées (par défaut), pondérée par importance, par phases, par jalons ou manuelle ;
   - **Poids du projet** : utilisé dans la progression globale du Cockpit (1 = poids standard).
5. Cliquez sur **Créer le projet**.

Le projet est créé et s’ouvre sur sa fiche.

> **Astuce.** Vous pouvez aussi importer un projet exporté au format JSON depuis **Mes projets → Importer un projet**.

---

## Étape 2 — Découvrir la fiche projet

La fiche projet regroupe 15 onglets : **Vue d’ensemble**, **Tâches**, **Phases & jalons**, **Planning**, **Calendrier**, **Kanban**, **Gantt**, **Budget**, **Temps**, **Documents**, **Notes**, **Risques**, **Historique**, **Versions** et **Paramètres**.

- **Vue d’ensemble** : avancement, courbe d’évolution, répartition des tâches, prochaines tâches, jalons, repères financiers.
- **Paramètres** : modifier la fiche, archiver, dupliquer, exporter en JSON, enregistrer comme modèle, mettre à la corbeille.
- **Versions** : créer un instantané nommé du projet et restaurer une version antérieure si besoin.
- **Historique** : journal des créations et modifications.

---

## Étape 3 — Ajouter des tâches

### Avec le formulaire complet

1. Cliquez sur **Nouvelle tâche** : bouton en haut à droite de toutes les pages, ou bouton de la page **Tâches**. Le raccourci `Ctrl+Maj+N` fait la même chose.
2. Remplissez le formulaire **Nouvelle tâche** :
   - **Nom** de la tâche (par exemple `Rédiger le cahier des charges`) ;
   - **Description**, **Projet**, **Phase**, éventuellement **Tâche parente** pour créer une sous-tâche ;
   - **Catégorie**, **Priorité** (Très faible, Faible, Normale, Haute, Urgente), **Statut** (À faire, En cours, En attente, Bloquée, À vérifier, Terminée) ;
   - dates de début, d’échéance et de fin, **Temps estimé**, **Progression**, **Assigné**, **Tags** ;
   - **Dépendances** : tâches qui doivent être terminées avant celle-ci ;
   - **Récurrence** : quotidienne, jours ouvrés, hebdomadaire, mensuelle, annuelle… ;
   - **Checklist** : ajoutez des éléments à cocher ;
   - **Notes** libres.
3. Cliquez sur **Créer la tâche**.

### Avec l’ajout rapide

- Dans la page **Tâches**, utilisez le champ **Ajout rapide : saisissez le nom de la tâche puis Entrée…** puis cliquez sur **Ajouter** (ou appuyez sur `Entrée`). La tâche est créée avec les valeurs par défaut ; ouvrez-la ensuite pour la compléter.
- Dans la fiche d’un projet, l’onglet **Tâches** propose le même ajout rapide, avec le projet déjà sélectionné.

### Sous-tâches et dépendances

- Depuis la page **Tâches** ou la fiche d’un projet, ouvrez le menu d’actions d’une tâche et choisissez **Ajouter une sous-tâche** : le formulaire s’intitule **Nouvelle sous-tâche**. Les sous-tâches s’affichent en arborescence dans la page **Tâches**.
- Une tâche dont un prérequis n’est pas terminé est signalée **En attente de prérequis**.
- À la clôture d’une tâche récurrente, la tâche suivante est créée automatiquement.

---

## Étape 4 — Organiser le travail

### Planning et Calendrier

La rubrique **Planning** est toujours visible dans la barre latérale. Pour le **Calendrier** et le **Kanban**, ouvrez d’abord **Options avancées** dans la barre latérale.

- Vues **Jour**, **Semaine**, **Mois**, **Année** et **Chronologie** : échéances de tâches, jalons et dates de projets.
- **Glissez-déposez** une tâche sur un autre jour pour changer sa date limite.
- Filtrez par projet, recherchez un texte, masquez les tâches terminées.
- Les événements s’ouvrent d’un clic dans la fiche de la tâche ou du projet.

### Kanban

1. Ouvrez **Options avancées → Kanban** (ou l’onglet **Kanban** d’un projet).
2. Les colonnes par défaut sont **À faire**, **En cours**, **En attente**, **À vérifier** et **Terminé**.
3. **Glissez-déposez** une carte d’une colonne à l’autre : le statut de la tâche change automatiquement.
4. Créez ou renommez des colonnes personnalisées, ajoutez une tâche directement dans une colonne, filtrez par projet, priorité ou texte.

### Diagramme de Gantt

1. Ouvrez **Options avancées → Diagramme de Gantt**.
2. Les lignes reprennent projets, phases, tâches et sous-tâches.
3. **Déplacez** une barre pour changer la période, ou tirez ses poignées pour ajuster le début ou la fin : les dates sont enregistrées.
4. Les flèches montrent les dépendances ; le **chemin critique** et les retards apparaissent en rouge. Réglez le zoom (20, 30, 44 ou 60 pixels par jour).

---

## Étape 5 — Suivre l’avancement

1. Ouvrez la fiche du projet, onglet **Phases & jalons** :
   - cliquez sur **Nouvelle phase** pour créer une phase (nom, poids, dates, couleur) ;
   - cliquez sur **Nouveau jalon** pour créer un jalon (nom, date cible, importance) ;
   - marquez un jalon comme atteint d’un clic.
2. L’avancement du projet se calcule selon le **mode de progression** choisi à la création : tâches terminées, importance des tâches, phases, jalons ou saisie manuelle (curseur dans **Vue d’ensemble**).
3. L’historique de progression est enregistré chaque jour pour tracer les courbes d’évolution.
4. Retrouvez la synthèse de tous vos projets dans le **Cockpit** (voir le [tutoriel 3](03-cockpit-et-suivi-quotidien.md)).

> **Recherche rapide.** Appuyez sur `Ctrl+K` pour retrouver un projet, une tâche, un document, une note ou un événement, puis validez avec `Entrée`.

---

## Vérification finale

- [ ] Votre projet apparaît dans **Mes projets** avec son avancement.
- [ ] La fiche projet affiche au moins une tâche dans l’onglet **Tâches**.
- [ ] Une tâche déplacée dans le **Kanban** change bien de statut.
- [ ] Une barre déplacée dans le **Gantt** conserve sa nouvelle date après actualisation.
- [ ] Le **Cockpit** affiche votre projet et vos prochaines actions.

---

[← Précédent : Installer Pilotis et créer son compte](01-installation-et-compte.md) · [Tutoriels Pilotis](README.md) · [Suivant : Utiliser le Cockpit et suivre son activité →](03-cockpit-et-suivi-quotidien.md)
