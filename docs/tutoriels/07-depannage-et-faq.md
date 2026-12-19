# Tutoriel 7 — Dépannage et questions fréquentes

**Objectif** : trouver rapidement la solution aux problèmes courants de connexion, de synchronisation, de sauvegarde, d’affichage ou d’intégration TeraBox.

---

## Connexion et compte

### Je ne peux pas joindre le serveur de synchronisation

1. Vérifiez votre connexion Internet (ouvrez une page web dans votre navigateur).
2. Sur l’écran de connexion, dépliez **Serveur de synchronisation** et vérifiez que le champ **Adresse du serveur Pilotis** contient exactement `https://pilotis-cloud-7nynde.freebuff.site`, sans espace ni caractère supplémentaire.
3. Ne saisissez jamais une adresse locale ou une adresse d’exemple : elle ne peut pas fonctionner pour un usage normal.
4. Cliquez de nouveau sur **Se connecter** ou **Créer mon compte**.

### « Trop de tentatives. Réessayez dans quelques minutes. »

Le serveur limite temporairement les tentatives de connexion. Attendez quelques minutes, puis réessayez avec le bon mot de passe.

### J’ai oublié mon mot de passe

Sur l’instance hébergée, aucun administrateur ne peut réinitialiser un mot de passe oublié. Si vous êtes encore connecté sur un ordinateur, changez-le dans **Paramètres → Compte & synchro → Changer le mot de passe** et notez-le. Sinon, créez un nouveau compte avec une autre adresse e-mail : les données de l’ancien compte restent inaccessibles.

### Le message « Les deux mots de passe ne correspondent pas » s’affiche

Saisissez deux fois le même mot de passe. Le mot de passe doit contenir au moins 8 caractères.

### Mes données locales ont disparu après une connexion

À la connexion, les données d’un autre compte présent sur l’ordinateur sont effacées (elles restent dans cet autre compte). Si vous vous connectez à un nouveau compte, les données locales existantes lui sont envoyées. En cas de doute, utilisez **Se déconnecter** avant de changer de compte.

---

## Synchronisation

### Où voir l’état de la synchronisation ?

En bas de la barre latérale (à côté de votre nom) et dans **Paramètres → Compte & synchro** : **Synchronisé**, **Synchronisation…**, **Hors ligne** ou **Erreur de synchronisation**.

### Ma modification n’arrive pas sur l’autre ordinateur

1. Vérifiez qu’Internet fonctionne sur les deux appareils.
2. Sur les deux appareils, cliquez sur **Paramètres → Compte & synchro → Synchroniser maintenant**.
3. Vérifiez que les deux appareils sont connectés au même compte (même adresse e-mail) et au même serveur `https://pilotis-cloud-7nynde.freebuff.site`.
4. La synchronisation se lance aussi automatiquement au retour sur la fenêtre et toutes les 2 minutes.

### Une tâche modifiée sur deux appareils en même temps

En cas de conflit, la version enregistrée **la plus récente** est conservée. Évitez de modifier la même fiche sur deux appareils au même instant.

### Un fichier n’est pas synchronisé

Les fichiers de plus de **100 Mo** ne sont pas synchronisés entre appareils. Ils restent disponibles localement. Pour partager un gros fichier, utilisez l’intégration TeraBox (voir le [tutoriel 6](06-terabox.md)) ou une archive ZIP.

### Que se passe-t-il hors ligne ?

Vous pouvez continuer à travailler. Pilotis affiche **Hors ligne** et envoie les modifications dès que le serveur répond.

### Un appareil inconnu apparaît dans « Appareils connectés »

Ouvrez **Paramètres → Compte & synchro**, cliquez sur **Déconnecter** en face de cet appareil (ou **Déconnecter les autres appareils**), puis changez votre mot de passe.

---

## Interface et affichage

### Il me manque des rubriques dans la barre latérale (Planning, Calendrier, Kanban, Gantt, Temps…)

Par défaut, Pilotis affiche l’**interface simplifiée** : Cockpit, Mes projets, Tâches, Planning, Paramètres. Cliquez sur **Options avancées** en bas de la barre latérale pour afficher les 20 rubriques. Voir le [tutoriel 5](05-interface-simplifiee-et-personnalisation.md).

### Le Cockpit n’affiche que 5 widgets

Activez **Options avancées** : le Cockpit affiche alors 11 widgets. Vous pouvez aussi ajouter les widgets masqués avec le bouton **Personnaliser**.

### Le Cockpit indique « Aucun widget à afficher »

Tous les widgets de la disposition actuelle sont masqués. Cliquez sur **Personnaliser** pour en réafficher, ou sur **Options avancées** pour revenir à la disposition complète.

### Je ne trouve plus le bouton plein écran

Le bouton n’existe plus dans la barre supérieure : utilisez `F11` (ou le menu de la fenêtre Windows) pour passer en plein écran, et `F11` de nouveau pour en sortir.

### La barre latérale est réduite en icônes

Cliquez sur le bouton en bas de la barre latérale pour la déplier, ou appuyez sur `Ctrl+/` pour revoir les raccourcis.

### Je n’affiche pas les options avancées sur mon autre ordinateur

Le mode complet est un réglage **local**, mémorisé sur chaque ordinateur : activez **Options avancées** sur chacun d’eux.

### Je ne reçois pas les notifications Windows

Activez **Options avancées** si besoin, ouvrez **Paramètres → Notifications** (onglet avancé), vérifiez que l’option **Notifications Windows** est activée, puis autorisez Pilotis dans **Windows → Paramètres → Système → Notifications**.

---

## Données, sauvegardes et mises à jour

### Comment récupérer une erreur ou une suppression accidentelle ?

Utilisez **Paramètres → Sauvegardes & système → Sauvegardes disponibles → Restaurer** sur la sauvegarde la plus récente. Une sauvegarde de sécurité est créée avant chaque restauration. Pour les projets ou les tâches mis à la corbeille, ouvrez **Options avancées → Archives** et cliquez sur **Restaurer** sur l’élément concerné.

### Où sont stockées mes données sur l’ordinateur ?

Par défaut dans `%APPDATA%\Pilotis` : la base de données et les fichiers gérés dans le dossier de données, les sauvegardes dans `backups`, la configuration dans `config.json` et les jetons TeraBox dans `terabox.json`. Les emplacements exacts sont affichés dans **Paramètres → Sauvegardes & système**.

### Comment déplacer Pilotis sur un autre ordinateur ?

Option 1 : connectez-vous simplement avec votre compte sur le nouvel ordinateur, vos données arrivent par la synchronisation. Option 2 : sur l’ancien ordinateur, **Paramètres → Sauvegardes & système → Exporter tout (ZIP)** ; sur le nouvel ordinateur, hors connexion, **Importer une archive complète…**.

### J’ai importé une archive mais mes données ne sont pas dans mon compte

L’import remplace uniquement les données locales et nécessite d’être déconnecté. Après l’import, connectez-vous (ou créez un compte) pour envoyer ces données dans votre compte et éviter qu’elles soient remplacées à la connexion suivante.

### Comment supprimer les projets de démonstration ?

Mettez chaque projet « Démo — » à la corbeille depuis **Mes projets**, ou utilisez **Paramètres → Sauvegardes & système → Réinitialiser toutes les données…**. Attention : si vous êtes connecté, la suppression est aussi envoyée à votre compte et à vos autres appareils. Une sauvegarde de sécurité est créée avant l’opération.

### La vérification d’intégrité signale des anomalies

Lisez les messages affichés sous le bouton **Vérifier l’intégrité** puis restaurez la sauvegarde la plus récente saine. En cas de doute, exportez d’abord une archive complète (**Exporter tout (ZIP)**) avant toute manipulation.

### Mes données sont-elles conservées lors d’une mise à jour ?

Oui. Une mise à jour (installateur plus récent par-dessus l’ancien) conserve vos données locales et votre compte. Faites tout de même une sauvegarde avant une mise à jour importante.

---

## TeraBox

### Le bouton « Connecter mon compte TeraBox » ne fonctionne pas

Vérifiez que les trois identifiants d’application (`client_id`, `client_secret`, `private_secret`) sont enregistrés dans **Paramètres → TeraBox**. Ils s’obtiennent auprès de TeraBox via `https://www.terabox.com/integrations` (voir le [tutoriel 6](06-terabox.md)).

### Le code QR a expiré ou l’autorisation est terminée

Relancez **Connecter mon compte TeraBox** pour obtenir un nouveau code QR. L’autorisation dure 30 jours et se renouvelle automatiquement tant que vous utilisez Pilotis.

### Je ne vois pas mes dossiers TeraBox habituels

C’est normal : Pilotis accède uniquement au dossier réservé à l’application (`/From: Other Applications/Pilotis` par défaut). Ouvrez l’application ou le site TeraBox pour le reste de votre compte.

### Un fichier dépasse 4 Go

L’envoi est refusé : découpez le fichier ou utilisez un autre moyen de transfert.

---

## Sécurité et confidentialité

- **Aucune télémétrie** : Pilotis n’envoie de données qu’à votre serveur de synchronisation (`https://pilotis-cloud-7nynde.freebuff.site`) et, si vous l’activez, à l’API TeraBox.
- **Mot de passe** : il est stocké sous forme hachée côté serveur ; Pilotis n’en conserve pas le texte en clair.
- **Identifiants TeraBox** : stockés localement, chiffrés, jamais synchronisés.
- **Ordinateur partagé** : déconnectez-vous à la fin de votre session (**Paramètres → Compte & synchro → Se déconnecter**) ; les données locales et sauvegardes Pilotis sont supprimées de l’appareil.
- **Documents** : les fichiers importés dans Pilotis sont copiés dans le dossier de données géré ; l’original n’est jamais modifié.

---

## Pour aller plus loin

- [Manuel d’utilisation](../MANUEL_UTILISATION.md) : détail de chaque écran et de chaque règle de calcul.
- [Documentation technique](../DOCUMENTATION_TECHNIQUE.md) : architecture, sécurité, API.
- [Guide de synchronisation](../SYNCHRONISATION.md) · [Sauvegarde et restauration](../SAUVEGARDE_RESTAURATION.md) · [Déploiement](../DEPLOIEMENT.md).

---

[← Précédent : Connecter TeraBox et gérer ses fichiers](06-terabox.md) · [Tutoriels Pilotis](README.md)
