# Pilotis — Guide de sauvegarde et de restauration

Vos projets, tâches, documents et réglages sont synchronisés dans votre compte Pilotis ; chaque appareil en garde une copie locale (cache). Les sauvegardes décrites ici protègent cette copie locale ; pensez aussi à sauvegarder les données du serveur de synchronisation (`PILOTIS_SERVER_DATA`, voir `SYNCHRONISATION.md`).

---

## 1. Où sont stockées mes données ?

Par défaut, sous Windows :

| Élément | Emplacement |
|---|---|
| Dossier utilisateur Pilotis | `%APPDATA%\Pilotis` (soit `C:\Users\<Vous>\AppData\Roaming\Pilotis`) |
| Base SQLite | `%APPDATA%\Pilotis\data\pilotis.db` |
| Fichiers gérés (documents, justificatifs) | `%APPDATA%\Pilotis\data\fichiers\documents` et `…\fichiers\justificatifs` |
| Sauvegardes | `%APPDATA%\Pilotis\backups\` |
| Configuration | `%APPDATA%\Pilotis\config.json` |
| Journal d’erreurs | `%APPDATA%\Pilotis\pilotis-errors.log` |

Le dossier `config.json` peut contenir deux champs facultatifs, `dataDir` et `backupDir`, pour déplacer le dossier de données ou celui des sauvegardes (chemins absolus). L’application propose aussi ces changements depuis **Paramètres → Sauvegardes & système** (boutons « Déplacer le dossier de données… » et « Changer le dossier de sauvegarde »).

> Les données ne sont **jamais** stockées dans le dossier d’installation (`Program Files`). Une mise à jour, une réinstallation ou une désinstallation ne supprime pas `%APPDATA%\Pilotis` (l’option de désinstallation « deleteAppDataOnUninstall » est désactivée).

---

## 2. Sauvegardes automatiques

- Activées par défaut (**Paramètres → Sauvegardes & système → Sauvegarde automatique**).
- Fréquence par défaut : toutes les **24 heures** (réglable en heures). Nombre de sauvegardes conservées : **10** par défaut.
- Un contrôle a lieu environ 12 secondes après le démarrage puis toutes les 15 minutes ; une sauvegarde est créée si la dernière sauvegarde automatique est plus ancienne que la fréquence configurée.
- Les sauvegardes (automatiques comme manuelles) sont nommées `pilotis-backup-AAAA-MM-JJ_HH-MM-SS.db`. Au-delà du nombre configuré (10 par défaut), les fichiers `pilotis-backup-*` les plus anciens sont supprimés. Les sauvegardes de sécurité `pilotis-avant-*` ne sont pas concernées par cette rotation. Conservez donc une copie externe de vos sauvegardes importantes.
- Les sauvegardes automatiques ne sont pas créées si la base ne contient ni projet ni tâche.

## 3. Sauvegarde manuelle

1. Ouvrez **Paramètres → Sauvegardes & système**.
2. Cliquez sur **Créer une sauvegarde**.
3. Une copie cohérente de la base est créée dans le dossier de sauvegarde (par défaut `%APPDATA%\Pilotis\backups\`). Le nom et la date apparaissent dans la liste « Sauvegardes disponibles ».
4. Pour conserver une copie hors de l’ordinateur, ouvrez le dossier de sauvegarde (**Ouvrir le dossier de sauvegarde**) et copiez le fichier `.db` sur une clé USB, un disque externe ou un stockage cloud.

> Les sauvegardes `.db` contiennent la base (projets, tâches, réglages…) mais pas les fichiers binaires des documents joints, qui résident dans `data\fichiers`. Pour une sauvegarde complète incluant les documents, utilisez l’**Export complet (ZIP)** décrit au § 6.

## 4. Restaurer une sauvegarde

1. Ouvrez **Paramètres → Sauvegardes & système**.
2. Dans la liste des sauvegardes, cliquez sur **Restaurer** sur la ligne choisie.
3. Confirmez. Pilotis crée d’abord automatiquement une sauvegarde de sécurité de la base actuelle (`pilotis-avant-restauration-AAAA-MM-JJ_HH-MM-SS.db`), puis remplace la base par la sauvegarde choisie et rouvre la base.
4. Vérifiez que vos projets sont bien présents. En cas d’erreur, vous pouvez restaurer la sauvegarde de sécurité créée à l’étape 3.

La restauration remplace **toute** la base actuelle par celle de la sauvegarde. Les fichiers gérés (documents) ne sont pas modifiés par une restauration de base : si la sauvegarde provient d’un autre ordinateur, utilisez plutôt l’import d’archive complète (§ 6). Après la restauration, l’application recharge vos données ; si l’affichage ne se met pas à jour immédiatement, fermez puis relancez Pilotis.

## 5. Vérifier l’intégrité de la base

Dans **Paramètres → Sauvegardes & système**, cliquez sur **Vérifier l’intégrité**.
Pilotis exécute le contrôle d’intégrité SQLite, vérifie les clés étrangères et la cohérence des données, puis affiche :
- « Base intègre : aucune anomalie détectée » ou la liste des anomalies ;
- le nombre d’enregistrements par table.

Effectuez ce contrôle avant et après une manipulation importante.

## 6. Exportation et importation complètes (ZIP)

### Exporter tout

1. **Paramètres → Sauvegardes & système → Exporter tout (ZIP)**.
2. Choisissez où enregistrer le fichier ZIP (par exemple `Pilotis-export-2026-12-17.zip`).
3. L’archive contient un instantané cohérent de la base SQLite **et** tous les fichiers gérés (documents, justificatifs, corbeille de fichiers).

### Importer une archive complète

1. Sur le même ordinateur ou sur un autre ordinateur équipé de Pilotis : **Paramètres → Sauvegardes & système → Importer une archive complète…**
2. Sélectionnez le fichier ZIP. Pilotis crée une sauvegarde de sécurité de la base actuelle, remplace la base et les fichiers gérés par le contenu de l’archive, puis **redémarre automatiquement** l’application.

Cette procédure permet de migrer entièrement Pilotis vers un autre PC ou de restaurer un état complet après un incident.

## 7. Export / import d’un projet isolé

- **Exporter un projet (JSON)** : fiche projet → menu ⋯ → « Exporter le projet (JSON) ». Choisissez le fichier `.json`.
- **Importer un projet** : page **Mes projets** → « Importer ». Le projet est recréé avec ses phases, tâches, sous-tâches, checklists, jalons, dépendances, notes, risques, transactions, sessions de temps, objectifs et les références de documents. Le JSON ne contient pas les copies binaires des fichiers gérés : pour migrer les documents vers un autre ordinateur, utilisez l’export/import ZIP complet (§ 6).
- L’import crée un nouveau projet ; il ne remplace pas un projet existant.

## 8. Déplacer le dossier de données

1. **Paramètres → Sauvegardes & système → Déplacer le dossier de données…**
2. Choisissez un nouveau dossier vide (par exemple `D:\PilotisData`).
3. Pilotis copie la base et les fichiers gérés vers ce dossier, met à jour `config.json` (`dataDir`), puis redémarre l’application.
4. L’ancien dossier n’est pas supprimé automatiquement : conservez-le jusqu’à avoir vérifié que tout fonctionne, puis supprimez-le manuellement si vous le souhaitez.

**Changer le dossier de sauvegarde** fonctionne de la même manière (`backupDir`) sans déplacer les données.

## 9. Réinitialiser ou charger la démonstration

- **Charger les données de démonstration** ajoute un jeu d’exemples préfixés « Démo — » (projets, tâches, temps, budgets, documents, notes, objectifs, risques, automatisations). Les données existantes ne sont pas supprimées ; créez une sauvegarde manuelle au préalable si vous souhaitez pouvoir revenir en arrière facilement.
- **Réinitialiser toutes les données** vide la base et les fichiers gérés après confirmation et après création d’une sauvegarde de sécurité `pilotis-avant-reinitialisation-….db`. À utiliser avec prudence.

## 10. Suppression élément par élément (corbeille)

- Supprimer un projet, une tâche, un document, une note, un risque, une transaction, un jalon, une phase, un objectif ou une automatisation ne l’efface pas immédiatement : l’élément va dans **Archives → Corbeille**.
- Vous pouvez le **Restaurer** à tout moment. Pour un document, la copie gérée reste dans `data\fichiers\documents` ; elle n’est effacée qu’à la purge définitive, et uniquement si aucun autre élément ne la référence.
- La **suppression définitive** d’un élément, ou le vidage complet de la corbeille, demande toujours une confirmation explicite. Une fois confirmée, elle est irréversible : assurez-vous d’avoir une sauvegarde récente.

## 11. Bonnes pratiques

1. Laissez la sauvegarde automatique activée (fréquence 24 h, conservation 10).
2. Créez une sauvegarde manuelle avant toute opération importante (restauration, réinitialisation, import).
3. Exportez régulièrement une archive ZIP complète vers un support externe.
4. Vérifiez l’intégrité de la base après un arrêt brutal de l’ordinateur.
5. En cas de problème au démarrage, consultez `%APPDATA%\Pilotis\pilotis-errors.log` et restaurez la sauvegarde la plus récente.
6. Ne copiez jamais `pilotis.db` pendant que Pilotis est ouvert : utilisez les boutons de sauvegarde/export de l’application pour obtenir un instantané cohérent.

## 12. Procédure de reprise après incident

1. Fermez Pilotis.
2. Copiez le dossier `%APPDATA%\Pilotis\data` vers un emplacement de secours (si possible).
3. Relancez Pilotis. S’il démarre, vérifiez l’intégrité et restaurez la dernière sauvegarde saine.
4. S’il ne démarre pas, renommez `%APPDATA%\Pilotis\data` en `data.ancien`, relancez Pilotis (une base neuve est créée), puis importez l’archive ZIP complète ou restaurez une sauvegarde `.db` dans le dossier de sauvegarde.
5. Les sauvegardes de sécurité et automatiques permettent de revenir à un état antérieur sans perte définitive.
