# Pilotis — Compte et synchronisation

Pilotis rattache désormais vos données à un **compte utilisateur** (adresse e-mail + mot de passe) et les synchronise entre tous vos ordinateurs via un **serveur Pilotis Cloud** fourni avec l’application.

## 1. Utilisation dans le logiciel

### Créer un compte
1. Au premier lancement, l’écran d’accueil propose **Se connecter** et **Créer un compte**.
2. Choisissez **Créer un compte**, saisissez votre nom (facultatif), votre adresse e-mail et un mot de passe d’au moins 8 caractères.
3. Les données déjà présentes sur cet ordinateur (projets, tâches, documents, budgets, réglages…) sont envoyées dans le nouveau compte.
4. Le compte est actif immédiatement : le bandeau du bas de la barre latérale indique l’état de synchronisation.

### Retrouver ses données sur un autre ordinateur
1. Installez Pilotis sur le second ordinateur.
2. Sur l’écran d’accueil, choisissez **Se connecter** et saisissez les mêmes identifiants.
3. Les données du compte sont chargées automatiquement (projets, tâches, phases, jalons, temps, transactions, documents et justificatifs, notes, risques, modèles, automatisations, notifications, historique, préférences).
4. Si l’ordinateur contenait les données d’un autre compte, elles sont effacées et remplacées par celles du compte connecté.

### Se déconnecter
Dans **Paramètres → Compte & synchro**, cliquez sur **Se déconnecter**. Les données locales de cet ordinateur (base, fichiers gérés et sauvegardes locales créées par Pilotis) sont supprimées ; elles restent dans le compte et reviennent à la prochaine connexion.

### Appareils connectés
Dans **Paramètres → Compte & synchro**, la section **Appareils connectés** liste les ordinateurs actuellement connectés au compte (nom de l’ordinateur et système, dernière activité, mention « Cet appareil » pour celui utilisé).
- **Déconnecter** (sur la ligne d’un autre appareil) : sa session est révoquée ; l’appareil devra se reconnecter avec votre adresse e-mail et votre mot de passe à sa prochaine synchronisation. Vos données restent dans le compte.
- **Déconnecter les autres appareils** : révoque toutes les autres sessions du compte sauf celle de l’appareil courant.
- La liste est actualisée à l’ouverture de la page, avec le bouton **Actualiser**, après **Synchroniser maintenant** et après un changement de mot de passe. Hors ligne, elle affiche un message d’indisponibilité.

### Changer de mot de passe ou supprimer son compte
Dans **Paramètres → Compte & synchro**, section **Sécurité du compte** :
- **Changer le mot de passe** : saisissez le mot de passe actuel puis le nouveau (8 caractères minimum). Les autres appareils connectés à ce compte sont déconnectés et devront se reconnecter avec le nouveau mot de passe ; l’appareil courant reste connecté.
- **Supprimer mon compte** : après confirmation et saisie du mot de passe, le compte, ses projets, ses fichiers et toutes ses données synchronisées sont définitivement supprimés du serveur et de cet ordinateur (y compris les sauvegardes locales Pilotis). Sur le serveur Node.js auto-hébergé, les sauvegardes automatiques de la base sont aussi purgées ; sur le serveur hébergé, Cloudflare D1 peut conserver un historique de restauration jusqu’à 7 jours (voir [docs/DEPLOIEMENT.md](DEPLOIEMENT.md), § 4). Les autres appareils connectés perdent l’accès au compte à leur prochaine synchronisation ; leur copie locale est effacée à la déconnexion (ou lors de la connexion à un autre compte). Cette action est irréversible ; l’adresse e-mail redevient libre pour un nouveau compte.

### Fonctionnement de la synchronisation
- **Automatique** : après chaque modification (environ 1 seconde après la fin de la saisie), au démarrage, au retour sur la fenêtre (au plus une fois toutes les 15 secondes) et toutes les 2 minutes. Ces délais limitent le nombre de requêtes pour rester dans le quota du serveur hébergé ; le bouton **Synchroniser maintenant** force une synchronisation immédiate.
- **Hors ligne** : si le serveur est injoignable, le logiciel continue de fonctionner avec sa copie locale ; les modifications partent dès que le serveur répond à nouveau et l’état affiche « Hors ligne ».
- **Conflits** : en cas de modification du même élément sur deux appareils, la modification la plus récente (`updated_at`) est conservée. Les créations simultanées ne se marchent pas dessus : chaque appareil réserve sa propre plage d’identifiants.
- **Fichiers** : les documents et justificatifs gérés sont envoyés et téléchargés automatiquement (limite : 100 Mo par fichier).
- **Suppression** : chaque élément supprimé ou restauré est propagé aux autres appareils.
- **Périmètre** : seules les données du compte connecté sont accessibles ; aucun partage entre comptes n’est prévu.

## 2. Héberger le serveur de synchronisation

**Serveur hébergé Pilotis Cloud** : l’installeur Pilotis utilise par défaut le serveur hébergé `https://pilotis-cloud-7nynde.freebuff.site` (Cloudflare Workers + D1 + R2, décrit dans [docs/DEPLOIEMENT.md](DEPLOIEMENT.md), § 4). Aucune installation n’est nécessaire : créez votre compte et vos données suivent sur tous vos ordinateurs. Vous pouvez saisir une autre adresse dans **Serveur de synchronisation** sur l’écran d’accueil. Les sections suivantes décrivent le serveur autonome Node.js, utile pour un hébergement personnel ou pour administrer les comptes.

Le serveur se trouve dans le dossier `server/` du projet. C’est un fichier Node.js autonome, sans dépendance npm à installer, avec sa propre base SQLite. Pour un hébergement pas à pas sur un VPS (Docker Compose + HTTPS automatique, ou Node.js + systemd + Caddy), suivez **[docs/DEPLOIEMENT.md](DEPLOIEMENT.md)**.

### Démarrage local (test ou réseau local)
Prérequis : Node.js 22 ou plus récent.

```bash
npm run server
```

Cette commande compile le serveur (`dist-server/server.mjs`) puis l’écoute sur `http://127.0.0.1:8787` avec les données dans `./server-data`.

Variables d’environnement :

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `PORT` | `8787` | Port d’écoute |
| `HOST` | `127.0.0.1` | Interface réseau (`0.0.0.0` pour accepter les connexions extérieures) |
| `PILOTIS_SERVER_DATA` | `./server-data` | Dossier contenant `pilotis-cloud.db`, `files/` et `backups/` |
| `PILOTIS_SERVER_BACKUP_HOURS` | `24` | Intervalle des sauvegardes automatiques de la base (7 conservées ; `0` pour désactiver) |

Pour un accès depuis d’autres appareils du réseau local : `HOST=0.0.0.0 npm run server`, puis renseignez `http://IP-DU-SERVEUR:8787` dans le champ **Serveur de synchronisation** de l’écran de connexion.

### Accès depuis partout (Internet)
1. Copiez `dist-server/server.mjs` (généré par `npm run build:server`, également livré dans le dossier d’installation sous `resources/server/server.mjs`) sur un serveur ou un VPS disposant de Node.js 22+.
2. Lancez-le avec `HOST=0.0.0.0`, `PORT=8787` et `PILOTIS_SERVER_DATA=/chemin/vers/les-donnees` (ou un service systemd / gestionnaire de processus pour le redémarrer automatiquement).
3. Placez-le derrière HTTPS (Caddy, Nginx, etc.) : un certificat valide est fortement recommandé pour protéger les mots de passe et les jetons de session.
4. Dans Pilotis, ouvrez **Serveur de synchronisation** sur l’écran d’accueil et saisissez l’adresse publique, par exemple `https://sync.mondomaine.fr`.
5. Pour définir une adresse par défaut : définissez `PILOTIS_SYNC_URL=https://sync.mondomaine.fr` au lancement de l’application, ou compilez l’installeur avec `PILOTIS_BUILD_SYNC_URL=https://sync.mondomaine.fr npm run dist` (l’adresse est alors intégrée à l’application ; `PILOTIS_SYNC_URL` reste prioritaire à l’exécution).

### Administrer les comptes (mot de passe oublié)
Le serveur autonome `server.mjs` propose des commandes d’administration qui ne démarrent pas le serveur :
- `node server.mjs list-accounts` : liste les comptes, les sessions actives, les appareils enregistrés et le nombre d’éléments ;
- `node server.mjs reset-password <e-mail>` : définit un nouveau mot de passe (8 caractères minimum) et déconnecte tous les appareils du compte ;
- `node server.mjs --help` : affiche l’aide et les exemples.

Le dossier de données est indiqué par `PILOTIS_SERVER_DATA`. Exemples pour Docker Compose, systemd et un test local : [docs/DEPLOIEMENT.md](DEPLOIEMENT.md), section 5.

### Sauvegarde du serveur
Tout le compte (données + fichiers) est stocké dans `PILOTIS_SERVER_DATA` :
- `pilotis-cloud.db` : comptes, sessions, lignes synchronisées ;
- `files/<identifiant-du-compte>/` : documents et justificatifs ;
- `backups/pilotis-cloud-*.db` : sauvegardes automatiques de la base (toutes les 24 h, 7 conservées, `PILOTIS_SERVER_BACKUP_HOURS` pour changer ; elles ne contiennent pas `files/`).

Pour une sauvegarde complète, copiez tout le dossier (base + `files/`, serveur arrêté ou non) vers un autre emplacement. Les sauvegardes locales automatiques de l’application (`Paramètres → Sauvegardes & système`) restent disponibles en complément.

## 3. Sécurité

- Mots de passe hachés avec **scrypt** (sel aléatoire de 16 octets, clé de 64 octets) ; comparaison en temps constant. Sur le serveur hébergé (Cloudflare Workers), ils sont hachés en **PBKDF2-SHA256** (100 000 itérations, sel de 16 octets) ; le reste du fonctionnement est identique.
- Jetons de session aléatoires de 256 bits, stockés hachés (SHA-256) côté serveur, valables 30 jours ; côté application, le jeton est chiffré par le système (DPAPI Windows) quand c’est possible.
- Toutes les routes `/api/sync`, `/api/files` et `/api/auth/me` exigent une session valide ; chaque requête est limitée au compte associé au jeton.
- **Appareils connectés** (`GET /api/auth/sessions`, `POST /api/auth/sessions/revoke`) : un compte ne voit et ne révoque que ses propres sessions ; l’appareil courant reste connecté avec « Déconnecter les autres appareils ». Les noms d’appareils sont fournis par le client et nettoyés (80 caractères maximum).
- **Changement de mot de passe** (`POST /api/auth/password`) : vérifie le mot de passe actuel, révoque toutes les autres sessions du compte et conserve la session courante.
- **Réinitialisation par l’administrateur** (`reset-password`) : remplace le hachage scrypt dans la base du serveur et révoque toutes les sessions du compte.
- **Suppression de compte** (`POST /api/auth/delete`) : exige le mot de passe, supprime le compte, ses sessions, ses appareils, ses lignes synchronisées, ses fichiers sur le serveur et, sur le serveur Node.js, purge ses données des sauvegardes automatiques de la base (sur le serveur hébergé, l’historique D1 peut les conserver jusqu’à 7 jours).
- Chemins de fichiers contrôlés (pas de `..`, dossiers `documents/` et `justificatifs/` uniquement).
- Limitation des tentatives de connexion et d’inscription par adresse e-mail (compatible avec un reverse proxy).
- Aucune télémétrie. Les seuls échanges réseau sont ceux du serveur configuré pour le compte. Si vous connectez TeraBox dans **Paramètres → TeraBox** (intégration facultative et indépendante de la synchronisation), Pilotis échange aussi avec les serveurs TeraBox via l’API officielle Open Platform ; les identifiants et jetons TeraBox restent stockés sur l’ordinateur et ne sont jamais envoyés au serveur Pilotis.

## 4. Limites connues

- **Serveur hébergé** : l’installeur Pilotis pointe par défaut vers `https://pilotis-cloud-7nynde.freebuff.site` (variante Cloudflare Workers, [docs/DEPLOIEMENT.md](DEPLOIEMENT.md) § 4). Sur ce serveur hébergé, il n’existe pas de réinitialisation administrateur d’un mot de passe oublié et les quotas de l’offre gratuite de l’hébergeur s’appliquent (environ 200 Mo de base, 2 Go de fichiers, 200 000 requêtes par mois et 20 000 par jour, communs à tous les utilisateurs de l’instance). Un appareil connecté au repos consomme environ 720 requêtes par jour (une toutes les 2 minutes), soit environ 22 000 à 35 000 par mois avec les modifications et les retours sur la fenêtre : l’offre gratuite convient donc à environ 6 à 8 appareils au total. Si le quota est atteint, la synchronisation affiche « Trop de requêtes vers le serveur de synchronisation (limite ou quota atteint) » et reprend automatiquement plus tard. Pour administrer vous-même les comptes ou choisir votre hébergement, utilisez le serveur Node.js (sections précédentes) ou saisissez votre propre adresse dans **Serveur de synchronisation**.
- **Mot de passe oublié** : aucune récupération automatique par e-mail n’est prévue. Sur le serveur hébergé, le mot de passe se change uniquement depuis un compte connecté (**Paramètres → Compte & synchro**). Sur votre propre serveur Node.js, l’administrateur peut le réinitialiser avec la commande `reset-password` (section 5 de [docs/DEPLOIEMENT.md](DEPLOIEMENT.md)) ; tous les appareils du compte sont alors déconnectés et doivent se reconnecter avec le nouveau mot de passe.
- **Import / restauration** : l’import d’une archive locale est refusé pendant qu’un compte est connecté (déconnectez-vous, importez, puis créez un compte pour envoyer les données). La restauration d’une sauvegarde locale relance une synchronisation complète où le compte fait foi pour les éléments plus récents.
- **Éléments trop volumineux** : les fichiers de plus de 100 Mo et les lignes de données de plus de 1,8 Mo ne sont pas synchronisés (un avertissement est affiché dans Compte & synchro) ; la synchronisation continue pour le reste.
- **TeraBox** : la connexion TeraBox (**Paramètres → TeraBox**) est propre à chaque ordinateur et n’est pas synchronisée entre appareils. Elle nécessite des identifiants d’application délivrés par TeraBox après approbation d’une demande d’intégration, et l’API officielle ne donne accès qu’au dossier réservé à l’application dans le compte TeraBox (voir `MANUEL_UTILISATION.md`, section 15).

## 5. Dépannage

| Symptôme | Piste |
| --- | --- |
| « Impossible de joindre le serveur de synchronisation » | Vérifiez l’adresse du serveur, le réseau, le pare-feu et que le serveur est démarré. |
| « Votre session a expiré » | Reconnectez-vous : vos données locales sont conservées et resynchronisées. |
| « Adresse e-mail ou mot de passe incorrect » | Vérifiez la casse de l’adresse (le mot de passe est sensible à la casse). |
| Les modifications n’arrivent pas sur l’autre appareil | Vérifiez que les deux appareils utilisent la même adresse de serveur et le même compte, puis cliquez sur **Synchroniser maintenant**. |
| Fichier manquant sur un appareil | Le fichier doit être présent sur au moins un appareil synchronisé (limite 100 Mo) ; relancez la synchronisation. |
| Mot de passe oublié | Sur le serveur hébergé, aucune réinitialisation n’est possible : le mot de passe se change depuis un compte connecté. Sur votre propre serveur Node.js, l’administrateur le réinitialise avec la commande `reset-password` (voir `docs/DEPLOIEMENT.md`, section 5). |
| Un appareil n’apparaît pas dans « Appareils connectés » | Il n’a pas encore de session active (connectez-vous dessus puis cliquez sur **Actualiser**). |
