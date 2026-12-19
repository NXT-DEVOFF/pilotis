# Tutoriel 4 — Sauvegardes et synchronisation multi-appareils

**Objectif** : comprendre comment vos données sont synchronisées entre vos ordinateurs, gérer vos appareils connectés, créer et restaurer des sauvegardes, et déplacer vos données avec une archive complète.

**Durée estimée** : 20 minutes.

**Prérequis** : avoir un compte Pilotis connecté (voir le [tutoriel 1](01-installation-et-compte.md)).

---

## Étape 1 — Comprendre la synchronisation

Chaque appareil garde une copie locale de vos données pour fonctionner **hors ligne**. La synchronisation envoie vos modifications vers votre compte Pilotis sur le serveur de synchronisation (`https://pilotis-cloud-7nynde.freebuff.site`), puis les récupère sur vos autres appareils.

Points importants :

- la synchronisation est **automatique** après chaque modification, au retour sur la fenêtre et toutes les 2 minutes ;
- en cas de modification simultanée sur deux appareils, la **plus récente** est conservée ;
- les données synchronisées comprennent projets, phases, tâches, dépendances, jalons, objectifs, temps, transactions, budgets, justificatifs, documents, notes, risques, modèles, automatisations, notifications, historique et préférences ;
- les fichiers de plus de **100 Mo** ne sont pas synchronisés ;
- à la **déconnexion**, la copie locale et les sauvegardes Pilotis de l’appareil sont supprimées ; vos données restent dans votre compte.

---

## Étape 2 — Vérifier l’état de la synchronisation

1. Ouvrez **Paramètres → Compte & synchro**.
2. Consultez la carte **Synchronisation du compte** :
   - **État** : Synchronisé, Synchronisation…, Hors ligne ou Erreur de synchronisation ;
   - **Dernière synchronisation** : date et heure du dernier échange réussi ;
   - **Serveur** : `https://pilotis-cloud-7nynde.freebuff.site`.
3. Pour forcer un échange immédiat, cliquez sur **Synchroniser maintenant**.

L’état de synchronisation apparaît aussi en permanence en bas de la barre latérale, à côté de votre nom.

> **Hors ligne.** Vous pouvez continuer à travailler sans Internet. Pilotis affiche **Hors ligne** et envoie automatiquement les modifications dès que le serveur répond.

---

## Étape 3 — Synchroniser sur plusieurs ordinateurs

1. Installez Pilotis sur le deuxième ordinateur.
2. Sur l’écran d’accueil, onglet **Se connecter**, saisissez la même adresse e-mail et le même mot de passe.
3. Vérifiez que le champ **Serveur de synchronisation** indique `https://pilotis-cloud-7nynde.freebuff.site`.
4. Cliquez sur **Se connecter** : vos projets arrivent depuis votre compte.
5. Faites une modification sur un ordinateur (par exemple, créez une tâche), puis vérifiez sur l’autre qu’elle apparaît après quelques secondes ou avec **Synchroniser maintenant**.

---

## Étape 4 — Gérer les appareils connectés

1. Ouvrez **Paramètres → Compte & synchro**.
2. La carte **Appareils connectés** liste les ordinateurs connectés à votre compte, avec leur dernière activité. Votre ordinateur actuel porte la mention **Cet appareil**.
3. Pour déconnecter un autre ordinateur, cliquez sur **Déconnecter** en face de son nom, puis confirmez. Cet appareil devra se reconnecter avec votre e-mail et votre mot de passe.
4. Le bouton **Déconnecter les autres appareils** déconnecte tous les autres ordinateurs tout en gardant le vôtre connecté.
5. Le bouton **Actualiser** recharge la liste.

> **Sécurité.** Si vous ne reconnaissez pas un appareil, déconnectez-le puis changez votre mot de passe.

---

## Étape 5 — Changer votre mot de passe

1. Dans **Paramètres → Compte & synchro**, carte **Sécurité du compte**, cliquez sur **Changer le mot de passe**.
2. Saisissez votre mot de passe actuel, puis le nouveau mot de passe (8 caractères minimum) et sa confirmation.
3. Validez.

Le mot de passe est modifié. Vos autres appareils devront se reconnecter avec le nouveau mot de passe. En cas d’oubli, aucun administrateur du serveur hébergé ne peut réinitialiser le mot de passe : gardez-le en lieu sûr.

---

## Étape 6 — Créer et gérer les sauvegardes

1. Ouvrez **Paramètres → Sauvegardes & système**.
2. Carte **Sauvegardes automatiques** :
   - activez ou désactivez **Sauvegarde automatique** ;
   - réglez **Fréquence (heures)** et **Sauvegardes automatiques conservées**, puis cliquez sur **Enregistrer** ;
   - cliquez sur **Créer une sauvegarde maintenant** pour une sauvegarde immédiate.
3. Carte **Emplacements et stockage** : consultez les dossiers de données et de sauvegarde. Les boutons permettent d’**Ouvrir le dossier de données**, d’**Ouvrir le dossier de sauvegarde**, de **Changer le dossier de sauvegarde** ou de **Déplacer le dossier de données…** (l’application redémarre après le déplacement).
4. Carte **Sauvegardes disponibles** : chaque sauvegarde peut être restaurée ou supprimée. Une sauvegarde de sécurité est toujours créée automatiquement avant une restauration.

Les sauvegardes sont stockées par défaut dans `%APPDATA%\Pilotis\backups`. Les sauvegardes de sécurité créées avant une opération sensible ne sont jamais supprimées automatiquement.

---

## Étape 7 — Restaurer une sauvegarde

1. Dans **Paramètres → Sauvegardes & système**, carte **Sauvegardes disponibles**, cliquez sur **Restaurer** sur la ligne de la sauvegarde choisie.
2. Confirmez : le contenu actuel est remplacé par celui de la sauvegarde.
3. Pilotis crée d’abord une sauvegarde de sécurité, restaure les données, puis relance la synchronisation si vous êtes connecté.
4. Vérifiez vos projets dans **Mes projets**.

---

## Étape 8 — Vérifier l’intégrité et déplacer toutes les données

Dans **Paramètres → Sauvegardes & système**, carte **Intégrité et archive complète** :

- **Vérifier l’intégrité** : contrôle la base SQLite, les clés étrangères et la cohérence des projets. Le résultat s’affiche sous les boutons.
- **Exporter tout (ZIP)** : crée une archive ZIP complète (base de données et fichiers gérés) pour sauvegarder ou changer d’ordinateur.
- **Importer une archive complète…** : remplace toutes les données locales par l’archive choisie, puis redémarre Pilotis. L’import n’est possible que **hors connexion** (déconnectez-vous d’abord) ; une sauvegarde de sécurité est créée automatiquement. Après l’import, connectez-vous ou créez un compte pour envoyer ces données dans votre compte.

---

## Étape 9 — Données de démonstration et remise à zéro

Toujours dans **Paramètres → Sauvegardes & système**, carte **Démonstration et remise à zéro** :

- **Charger les données de démonstration** : ajoute cinq projets préfixés « Démo — » pour découvrir le logiciel, sans modifier vos projets.
- **Réinitialiser toutes les données…** : supprime projets, tâches, phases, jalons, objectifs, temps, transactions, documents, notes et risques. Une sauvegarde de sécurité est créée avant l’opération. **Si vous êtes connecté, ces suppressions sont aussi envoyées à votre compte et à vos autres appareils.**

---

## Vérification finale

- [ ] **Paramètres → Compte & synchro** indique l’état **Synchronisé** et le serveur `https://pilotis-cloud-7nynde.freebuff.site`.
- [ ] Une modification faite sur un appareil arrive sur le second appareil connecté.
- [ ] Une sauvegarde manuelle apparaît dans **Sauvegardes disponibles**.
- [ ] La vérification d’intégrité affiche **Base intègre : aucune anomalie détectée.**
- [ ] Vous savez où se trouvent le dossier de données et le dossier de sauvegarde.

---

[← Précédent : Utiliser le Cockpit et suivre son activité](03-cockpit-et-suivi-quotidien.md) · [Tutoriels Pilotis](README.md) · [Suivant : Interface simplifiée, options avancées et personnalisation →](05-interface-simplifiee-et-personnalisation.md)
