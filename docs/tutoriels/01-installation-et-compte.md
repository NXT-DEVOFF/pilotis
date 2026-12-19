# Tutoriel 1 — Installer Pilotis et créer son compte

**Objectif** : installer Pilotis sur un ordinateur Windows, créer votre compte Pilotis, vérifier que tout fonctionne, puis savoir vous connecter sur un autre ordinateur.

**Durée estimée** : 10 minutes.

**Ce dont vous avez besoin** :
- un ordinateur sous Windows 10 ou Windows 11 (64 bits) ;
- une connexion Internet ;
- le fichier d’installation Pilotis 1.3.0, à télécharger depuis la page des releases GitHub du projet (section **Téléchargement** du README) : `Pilotis-Setup-1.3.0.exe` (installation classique) ou `Pilotis-Portable-1.3.0.exe` (utilisation sans installation).

> **Adresse du serveur.** Pilotis utilise le serveur de synchronisation hébergé `https://pilotis-cloud-7nynde.freebuff.site`. Cette adresse est déjà intégrée dans les installeurs : vous n’avez rien à configurer. N’utilisez pas d’adresse locale ou d’adresse d’exemple : elle ne permet pas de synchroniser vos données.

---

## Étape 1 — Installer Pilotis

### Avec l’installateur (`Pilotis-Setup-1.3.0.exe`)

1. Double-cliquez sur **`Pilotis-Setup-1.3.0.exe`**.
2. Windows peut demander l’autorisation de lancer l’application : cliquez sur **Oui**.
3. Choisissez le dossier d’installation, puis laissez l’assistant se terminer.
4. À la fin, Pilotis se lance automatiquement. Un raccourci **Pilotis** est créé sur le Bureau et dans le menu Démarrer.

### Avec la version portable (`Pilotis-Portable-1.3.0.exe`)

1. Double-cliquez sur **`Pilotis-Portable-1.3.0.exe`**.
2. Attendez quelques secondes (l’application se prépare dans un dossier temporaire), puis la fenêtre Pilotis s’ouvre. Aucune installation n’est nécessaire.

> **Mise à jour.** Pour passer à une version plus récente, installez simplement le nouvel installateur par-dessus l’ancien. Vos données ne sont pas supprimées : elles sont conservées dans votre compte et dans `%APPDATA%\Pilotis`.

---

## Étape 2 — Créer votre compte Pilotis

Au premier lancement, Pilotis affiche l’écran d’accueil avec deux onglets : **Se connecter** et **Créer un compte**.

1. Cliquez sur l’onglet **Créer un compte**.
2. Remplissez les champs :
   - **Nom (facultatif)** : votre prénom et votre nom, ou le nom de votre organisation. Ce nom s’affiche en bas de la barre latérale ;
   - **Adresse e-mail** : votre adresse e-mail (elle sert d’identifiant de connexion) ;
   - **Mot de passe** : au moins **8 caractères** ;
   - **Confirmer le mot de passe** : saisissez le même mot de passe une seconde fois.
3. Vérifiez l’adresse du serveur :
   - ouvrez le lien **Serveur de synchronisation** sous les champs de mot de passe ;
   - l’adresse affichée doit être `https://pilotis-cloud-7nynde.freebuff.site` ;
   - si le champ **Adresse du serveur Pilotis** est vide ou contient une autre valeur, remplacez-la par `https://pilotis-cloud-7nynde.freebuff.site` (sans espace).
4. Cliquez sur **Créer mon compte**.

Le compte est actif immédiatement : Pilotis ouvre votre espace de travail (le **Cockpit**). Vos données sont envoyées vers votre compte et synchronisées.

> **Important — mot de passe.** Sur le serveur hébergé, aucun administrateur ne peut réinitialiser un mot de passe oublié. Notez votre mot de passe en lieu sûr. Vous pourrez le changer à tout moment depuis **Paramètres → Compte & synchro → Changer le mot de passe**.

---

## Étape 3 — Découvrir Pilotis avec les données de démonstration

Votre espace de travail est vide au départ (aucun projet fictif). Pour découvrir le logiciel avec des exemples :

1. Ouvrez **Paramètres** (dernière rubrique de la barre latérale).
2. Ouvrez l’onglet **Sauvegardes & système**.
3. Dans la carte **Démonstration et remise à zéro**, cliquez sur **Charger les données de démonstration** puis confirmez.

Pilotis ajoute cinq projets préfixés « Démo — » (site web, application mobile, campagne, formation, identité visuelle) avec leurs tâches, temps, budgets et historique. Vos propres projets ne sont pas modifiés.

Pour supprimer ces exemples plus tard : mettez-les à la corbeille depuis **Mes projets**, ou utilisez **Réinitialiser toutes les données…** (voir le [tutoriel 4](04-sauvegardes-et-synchronisation.md)).

---

## Étape 4 — Se connecter sur un autre ordinateur

1. Installez Pilotis sur le second ordinateur (étape 1).
2. Sur l’écran d’accueil, restez sur l’onglet **Se connecter**.
3. Saisissez la même **adresse e-mail** et le même **mot de passe**.
4. Vérifiez que **Serveur de synchronisation** indique `https://pilotis-cloud-7nynde.freebuff.site`.
5. Cliquez sur **Se connecter**.

Vos projets, tâches, documents et réglages arrivent automatiquement. Ensuite, chaque modification faite sur un ordinateur est envoyée vers votre compte et arrive sur les autres (voir le [tutoriel 4](04-sauvegardes-et-synchronisation.md)).

> **Ordinateur partagé.** À la connexion, les données d’un autre compte présent sur l’ordinateur sont effacées. À la déconnexion, les données locales et les sauvegardes Pilotis de l’ordinateur sont supprimées : vos projets restent dans votre compte.

---

## Étape 5 — Se déconnecter proprement

1. Ouvrez **Paramètres → Compte & synchro**.
2. Cliquez sur **Se déconnecter** puis confirmez.

Pilotis efface de cet ordinateur la base locale, les fichiers gérés et les sauvegardes Pilotis. Vos données restent dans votre compte : reconnectez-vous pour les retrouver.

---

## Vérification finale

- [ ] Pilotis s’ouvre et affiche le **Cockpit**.
- [ ] En bas de la barre latérale, votre nom et l’état **Synchronisé** (avec la version `1.3.0`) sont visibles.
- [ ] **Paramètres → Compte & synchro** affiche votre adresse e-mail et le serveur `https://pilotis-cloud-7nynde.freebuff.site`.
- [ ] Les données de démonstration (facultatives) sont visibles dans **Mes projets** et le Cockpit.

## En cas de problème

- **« Impossible de joindre le serveur de synchronisation »** : vérifiez votre connexion Internet, puis l’adresse du serveur (étape 2, point 3). Voir le [tutoriel 7](07-depannage-et-faq.md).
- **« Le mot de passe doit contenir au moins 8 caractères »** : choisissez un mot de passe plus long.
- **« Les deux mots de passe ne correspondent pas »** : saisissez deux fois exactement le même mot de passe.

---

[Tutoriels Pilotis](README.md) · [Suivant : Créer son premier projet et ses tâches →](02-premier-projet-et-taches.md)
