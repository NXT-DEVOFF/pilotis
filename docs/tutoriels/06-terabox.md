# Tutoriel 6 — Connecter TeraBox et gérer ses fichiers

**Objectif** : configurer l’intégration TeraBox dans Pilotis, connecter votre compte TeraBox par code QR, envoyer et récupérer des fichiers.

**Durée estimée** : 20 minutes (hors délai de réponse de TeraBox).

**Prérequis** :
- être connecté à Pilotis (voir le [tutoriel 1](01-installation-et-compte.md)) ;
- disposer d’un compte TeraBox et de l’application mobile TeraBox (pour scanner le code QR) ;
- avoir obtenu des identifiants d’application TeraBox (étape 1).

---

## À lire avant de commencer

L’intégration utilise l’**API officielle TeraBox**, réservée aux applications partenaires. Deux conséquences :

1. **Identifiants d’application obligatoires** : vous devez demander l’accès à TeraBox et obtenir trois valeurs (`client_id`, `client_secret`, `private_secret`). Sans elles, le bouton de connexion ne peut pas fonctionner.
2. **Dossier dédié uniquement** : pour protéger vos données, Pilotis accède seulement au dossier réservé à l’application dans TeraBox (par défaut `/From: Other Applications/Pilotis`). Les autres dossiers de votre compte TeraBox ne sont ni listés ni modifiés par Pilotis. Vous pouvez toujours ouvrir l’application ou le site TeraBox pour retrouver ces fichiers.

---

## Étape 1 — Demander l’accès à l’API TeraBox

1. Ouvrez la page des intégrations TeraBox : `https://www.terabox.com/integrations`.
2. Cliquez sur **Contact us** et demandez l’accès à l’API pour votre usage (partenaire ou usage personnel).
3. Indiquez le motif (accès à l’API TeraBox pour une utilisation dans un logiciel de gestion de projets sur Windows) et vos coordonnées.
4. TeraBox vous fournit les trois identifiants d’application : **`client_id`**, **`client_secret`** et **`private_secret`**.

Exemple de message à envoyer :

> Bonjour,
>
> Je souhaite obtenir l’accès à l’API TeraBox pour intégrer l’envoi et la récupération de fichiers dans mon logiciel de gestion de projets Pilotis (Windows). L’usage est personnel/professionnel, limité à mon propre compte TeraBox et au dossier réservé à l’application.
>
> Merci de me communiquer les identifiants d’application (`client_id`, `client_secret`, `private_secret`) et les conditions d’utilisation.
>
> Cordialement,
> [Votre nom, votre e-mail, votre compte TeraBox]

> **Confidentialité.** Gardez ces identifiants secrets. Ne les partagez pas et ne les publiez pas.

---

## Étape 2 — Saisir les identifiants dans Pilotis

1. Ouvrez **Paramètres → TeraBox**.
2. Dans la carte **TeraBox — connexion et fichiers de l’application**, le formulaire des identifiants s’affiche directement. S’il est masqué, cliquez sur **Modifier les identifiants**. Le bouton **Ouvrir la page d’intégration TeraBox** ouvre `https://www.terabox.com/integrations` dans votre navigateur.
3. Renseignez les trois champs :
   - **`client_id`** ;
   - **`client_secret`** ;
   - **`private_secret`**.
4. Cliquez sur **Enregistrer les identifiants**.

Les identifiants sont enregistrés **uniquement sur cet ordinateur** (fichier `terabox.json`, secrets chiffrés par Windows) : ils ne sont jamais synchronisés ni envoyés au serveur Pilotis. Enregistrer de nouveaux identifiants déconnecte le compte TeraBox actuel. Le message « Identifiants d’application enregistrés (client_id : …) » confirme l’enregistrement.

---

## Étape 3 — Connecter votre compte TeraBox par code QR

1. Dans la carte **TeraBox — connexion et fichiers de l’application** (pastille **Non connecté** ou **À configurer**), cliquez sur **Connecter mon compte TeraBox**.
2. Une fenêtre **Connecter TeraBox** s’ouvre avec un code QR.
3. Sur votre téléphone, ouvrez l’application **TeraBox**, scannez le code QR, puis validez l’autorisation.
4. Laissez la fenêtre ouverte : Pilotis passe à l’état **Connecté** dès que TeraBox confirme. Le code QR est valable quelques minutes ; s’il expire, cliquez sur **Annuler** puis relancez la connexion.

Une fois connecté, la carte affiche les informations du compte : **Compte TeraBox**, **Identifiant TeraBox**, **Autorisation valable jusqu’au** et **Espace utilisé** (quota), avec les boutons **Actualiser le compte**, **Déconnecter TeraBox** et **Supprimer la configuration**.

> **Durée.** L’autorisation est accordée pour **30 jours** et se renouvelle automatiquement tant que vous utilisez Pilotis. Si elle expire ou est révoquée, reconnectez-vous avec un nouveau code QR.

---

## Étape 4 — Vérifier le dossier réservé à l’application

1. Dans la carte **TeraBox — connexion et fichiers de l’application**, vérifiez le champ **Dossier TeraBox réservé à l’application**. Par défaut : `/From: Other Applications/Pilotis`.
2. Si TeraBox indique un autre dossier pour votre application, saisissez-le exactement, puis cliquez sur **Enregistrer le dossier**.
3. Pilotis refuse tout chemin situé en dehors de ce dossier.

---

## Étape 5 — Envoyer, consulter et récupérer des fichiers

La carte **Fichiers TeraBox** s’affiche quand le compte est connecté.

- **Parcourir** : cliquez sur un dossier pour l’ouvrir ; **Dossier parent** remonte d’un niveau ; **Rafraîchir** recharge la liste.
- **Envoyer un fichier** : cliquez sur **Envoyer un fichier…**, choisissez un fichier sur l’ordinateur (taille maximale **4 Go** par fichier). Le bouton affiche **Envoi en cours…** pendant l’envoi ; le fichier apparaît ensuite dans la liste. Un fichier identique déjà présent n’est pas renvoyé.
- **Télécharger** : sur la ligne d’un fichier, cliquez sur **Télécharger**, puis choisissez le dossier de destination sur l’ordinateur. Le fichier n’est jamais exécuté automatiquement.
- **Supprimer** : cliquez sur l’icône corbeille sur la ligne du fichier, puis confirmez. Le fichier est supprimé du dossier TeraBox.

> **4 Go maximum.** Un fichier plus volumineux est refusé avant l’envoi. Pour un projet très lourd, découpez-le ou utilisez une autre solution.

---

## Étape 6 — Déconnecter ou supprimer la configuration

Dans **Paramètres → TeraBox**, carte **TeraBox — connexion et fichiers de l’application** :

- **Déconnecter TeraBox** : oublie l’autorisation du compte sur cet ordinateur. Vos fichiers TeraBox ne sont pas supprimés. Vous pourrez reconnecter le compte avec un nouveau code QR.
- **Supprimer la configuration** : efface de cet ordinateur les identifiants d’application, les jetons et le dossier enregistré. Aucun fichier n’est supprimé dans votre compte TeraBox.

À noter :

- **Se déconnecter de Pilotis** ou **supprimer votre compte Pilotis** retire l’autorisation TeraBox de cet ordinateur : les jetons sont effacés, mais les identifiants d’application et le dossier restent enregistrés localement (il faudra rescanner le code QR après reconnexion). Pour tout effacer, utilisez **Supprimer la configuration**.
- Les identifiants et les jetons sont stockés localement dans `%APPDATA%\Pilotis\terabox.json` (secrets chiffrés par Windows).

---

## Étape 7 — Résoudre les problèmes courants

| Message ou symptôme | Cause probable | Solution |
|---|---|---|
| Identifiants refusés à l’enregistrement | Valeur incomplète ou erronée | Recopiez `client_id`, `client_secret` et `private_secret` exactement tels que fournis par TeraBox, sans espace. |
| Le code QR a expiré | Délai dépassé | Cliquez sur **Annuler** puis relancez **Connecter mon compte TeraBox**. |
| Autorisation expirée | Plus de 30 jours sans renouvellement | Reconnectez le compte par code QR. |
| Accès refusé (dossier) | Chemin hors du dossier de l’application | Utilisez uniquement le dossier affiché dans **Fichiers TeraBox** ; vérifiez le champ **Dossier TeraBox réservé à l’application**. |
| Envoi impossible | Fichier de plus de 4 Go ou compte non approuvé pour l’API | Réduisez la taille du fichier ; vérifiez que TeraBox a bien approuvé votre accès à l’API. |
| Bouton de connexion sans effet | Identifiants d’application absents | Enregistrez d’abord les trois identifiants (étape 2). |

---

## Vérification finale

- [ ] Les identifiants d’application sont enregistrés localement (message « Identifiants d’application enregistrés »).
- [ ] La pastille **Connecté** apparaît, avec le compte autorisé et la date de fin d’autorisation.
- [ ] La carte **Fichiers TeraBox** liste le contenu du dossier de l’application.
- [ ] Un fichier d’essai envoyé depuis Pilotis est visible dans la liste, puis récupérable avec **Télécharger**.
- [ ] Après **Déconnecter TeraBox**, les fichiers restent intacts dans TeraBox.

---

[← Précédent : Interface simplifiée, options avancées et personnalisation](05-interface-simplifiee-et-personnalisation.md) · [Tutoriels Pilotis](README.md) · [Suivant : Dépannage et questions fréquentes →](07-depannage-et-faq.md)
