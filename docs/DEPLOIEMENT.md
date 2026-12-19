# Pilotis — Héberger le serveur de synchronisation

Pilotis crée les comptes et synchronise les données via un **serveur Pilotis**. L’installeur fourni par l’équipe Pilotis utilise par défaut le serveur hébergé **Pilotis Cloud** sur Cloudflare Workers (D1 + R2, § 4) : aucune installation n’est nécessaire pour créer un compte et retrouver ses projets **depuis n’importe où** sur Internet en **HTTPS**.

Ce guide explique aussi comment héberger votre propre serveur, notamment avec le serveur Node.js autonome `server.mjs` :

1. [VPS avec Docker Compose et HTTPS automatique](#1-vps-avec-docker-compose-recommandé) — la méthode la plus simple pour un hébergement personnel ;
2. [VPS sans Docker (Node.js + systemd + Caddy)](#2-vps-sans-docker-nodejs--systemd--caddy) ;
3. [Plateforme Docker avec volume persistant](#3-plateforme-docker-avec-volume-persistant) ;
4. [Serveur hébergé sans machine à gérer (Cloudflare Workers + D1 + R2)](#4-serveur-hébergé-sans-machine-à-gérer-cloudflare-workers--d1--r2) ;
5. [Vérifier, sauvegarder, mettre à jour, dépanner](#5-vérifier-sauvegarder-mettre-à-jour-dépanner).

Le serveur Node.js s’occupe des comptes (mots de passe hachés en scrypt, jetons de session hachés), de la synchronisation des données et du stockage des fichiers. Tout son état tient dans le dossier `PILOTIS_SERVER_DATA` (`pilotis-cloud.db`, `files/`, `backups/`). La variante hébergée (§ 4) remplit les mêmes fonctions avec une base Cloudflare D1 et un stockage R2, et hache les mots de passe en PBKDF2-SHA256.

> **Où trouver les fichiers ?**  
> - Le dossier **`deploy/`** contient le nécessaire : `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `Caddyfile` et `pilotis-sync.service`.  
> - `server.mjs` : dans le projet, `dist-server/server.mjs` (généré par `npm run build:server`) ; dans l’application installée, `resources\server\server.mjs` ; dans le dossier `release\win-unpacked\resources\server\server.mjs` après compilation. Le dossier `deploy/` est aussi livré dans `resources\deploy\` de l’application installée.

---

## 1. VPS avec Docker Compose (recommandé)

### Ce qu’il faut
- Un VPS Linux (Ubuntu 22.04/24.04 ou Debian 12) avec **Docker** et le plugin **Docker Compose** ;
- Un **nom de domaine** ou sous-domaine (par exemple `sync.mondomaine.fr`) dont l’enregistrement **A** pointe vers l’adresse IP du VPS ;
- Les ports **80** et **443** ouverts sur le pare-feu du VPS (Caddy obtient le certificat HTTPS automatiquement sur ces ports).

### Fichiers à copier sur le VPS
Copiez le dossier `deploy/` complet dans votre dossier personnel sur le VPS (par exemple `~/pilotis/deploy`), puis ajoutez `server.mjs` dedans :

| Fichier | Destination sur le VPS |
| --- | --- |
| `deploy/` (Dockerfile, `.dockerignore`, `docker-compose.yml`, `Caddyfile`, `pilotis-sync.service`) | `~/pilotis/deploy/` |
| `server.mjs` (copie de `dist-server/server.mjs`) | `~/pilotis/deploy/server.mjs` |

Exemple depuis votre ordinateur (remplacez `utilisateur` et `IP_DU_VPS`) — le dossier personnel de l’utilisateur SSH est inscriptible sans droits administrateur :

```bash
scp -r deploy utilisateur@IP_DU_VPS:~/pilotis/
scp dist-server/server.mjs utilisateur@IP_DU_VPS:~/pilotis/deploy/server.mjs
```

### Démarrer
Connecté en SSH au VPS, dans `~/pilotis/deploy` :

```bash
echo "DOMAIN=sync.mondomaine.fr" > .env
sudo docker compose up -d --build
```

C’est tout : Caddy demande le certificat HTTPS, le serveur démarre et les données sont conservées dans le volume `pilotis-data` (survit aux mises à jour et aux redémarrages).

### Dans Pilotis
1. Sur l’écran d’accueil, ouvrez **Serveur de synchronisation**.
2. Saisissez `https://sync.mondomaine.fr`.
3. Choisissez **Créer un compte** (ou **Se connecter** sur un autre ordinateur).

Pour que cette adresse soit proposée par défaut aux futurs utilisateurs de l’installeur :
`PILOTIS_BUILD_SYNC_URL=https://sync.mondomaine.fr npm run dist`.

---

## 2. VPS sans Docker (Node.js + systemd + Caddy)

### Installer Node.js 22 et Caddy
Exemple sur **Ubuntu 22.04/24.04** (le paquet `caddy` est dans les dépôts Ubuntu) :

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs caddy
node --version   # doit afficher v22.x ou plus
```

Sur Debian ou une autre distribution, installez Node.js 22 et Caddy selon leur documentation officielle (Caddy : https://caddyserver.com/docs/install).

### Installer le serveur
```bash
sudo useradd --system --home /var/lib/pilotis --shell /usr/sbin/nologin pilotis
sudo mkdir -p /opt/pilotis /var/lib/pilotis
sudo cp server.mjs /opt/pilotis/server.mjs
sudo chown pilotis:pilotis /var/lib/pilotis
```

Copiez `deploy/pilotis-sync.service` dans `/etc/systemd/system/pilotis-sync.service`, puis :

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now pilotis-sync
sudo systemctl status pilotis-sync
```

Le service écoute sur `127.0.0.1:8787` uniquement (pas d’exposition directe sur Internet) et écrit dans `/var/lib/pilotis`.

### Publier en HTTPS avec Caddy
Ajoutez dans `/etc/caddy/Caddyfile` (ou reprenez `deploy/Caddyfile` en remplaçant `{$DOMAIN}` par votre domaine) :

```caddyfile
sync.mondomaine.fr {
	encode zstd gzip
	reverse_proxy 127.0.0.1:8787
}
```

Puis :

```bash
sudo systemctl reload caddy
```

Vérifiez avec `https://sync.mondomaine.fr/api/health` : la réponse doit contenir `"ok":true`.

---

## 3. Plateforme Docker avec volume persistant

N’importe quelle plateforme qui construit une image Docker, monte un **volume persistant** et fournit une URL HTTPS convient (Railway, Render, Fly.io, un hébergeur Docker managé, etc. — les offres gratuites et payantes évoluent : vérifiez les conditions et le coût du volume persistant).

À configurer :

| Réglage | Valeur |
| --- | --- |
| Dockerfile | `deploy/Dockerfile` (avec `deploy/.dockerignore` et `server.mjs` à côté) |
| Volume persistant | monté sur `/data` |
| Variables d’environnement | `PILOTIS_SERVER_DATA=/data` (déjà dans l’image), `PILOTIS_SERVER_BACKUP_HOURS=24` |
| Port interne | `8787` (ou `PORT` fourni par la plateforme) |
| Santé | `GET /api/health` |

L’avantage d’une plateforme est le certificat HTTPS automatique ; l’inconvénient est que le volume persistant est généralement payant. **Sans volume persistant, les comptes et les données sont perdus à chaque redéploiement.**

---

## 4. Serveur hébergé sans machine à gérer (Cloudflare Workers + D1 + R2)

Pour ne gérer aucun serveur, le même service peut tourner sur **Cloudflare Workers** : le code se trouve dans `worker/index.ts`, les comptes et les données synchronisées dans une base **D1** (liaison `DB`) et les fichiers dans un stockage **R2** (liaison `FILES`). Le Worker expose exactement la même API HTTP que `server.mjs` (santé, comptes, appareils, synchronisation, fichiers) : l’application ne voit aucune différence.

Différences à connaître :

- **Mots de passe** : hachés en PBKDF2-SHA256 avec 100 000 itérations (le maximum autorisé par Cloudflare Workers), au lieu de scrypt sur le serveur Node.js ;
- **Taille d’une ligne de données** : 1,8 Mo maximum (limite D1 de 2 Mo par ligne), corps de requête 16 Mo (au lieu de 32 Mo), fichier 100 Mo maximum. Côté application, une ligne de plus de 1,8 Mo ou un fichier de plus de 100 Mo est ignoré avec un avertissement, sans bloquer le reste de la synchronisation ;
- **Pas de ligne de commande d’administration ni de récupération de mot de passe oublié** sur cette variante hébergée : le mot de passe se change uniquement depuis un compte connecté. Le serveur Node (§ 1 à § 3) propose `reset-password` ;
- **Suppression et historique D1** : la suppression d’un compte efface immédiatement ses lignes, ses sessions et ses fichiers R2. Cloudflare D1 conserve toutefois un historique de restauration (Time Travel, 7 jours sur l’offre gratuite) qui peut encore contenir les données supprimées jusqu’à son expiration ; le serveur Node, lui, purge aussi ses sauvegardes automatiques ;
- **Quotas de l’offre gratuite** (évolutifs, à vérifier) : environ 200 Mo de base, 2 Go de fichiers, 200 000 écritures de lignes D1 et 50 000 écritures R2 par mois. Pour un usage familial ou une petite équipe, ils suffisent largement ; au-delà, passez à une offre payante ou à un VPS (§ 1 ou § 2).

### Construire et déployer
```bash
npm run build:worker
```
Cette commande génère `sites/pilotis-cloud/worker.js` (bundle autonome) et `sites/pilotis-cloud/manifest.json` (manifeste de déploiement). Le dossier peut être déployé sur Freebuff Sites (aperçu puis production) ou sur tout compte Cloudflare Workers avec les liaisons D1 `DB` et R2 `FILES`. `worker/site.json` rappelle l’identifiant du site hébergé et les adresses d’aperçu et de production.

L’instance hébergée par l’équipe Pilotis est publiée à l’adresse **`https://pilotis-cloud-7nynde.freebuff.site`**. L’adresse d’aperçu (`https://pilotis-cloud-7nynde-preview.freebuff.site`) sert aux tests et reste hors ligne une fois les tests terminés. Les installeurs Pilotis compilés pour cette instance utilisent la production par défaut : `PILOTIS_BUILD_SYNC_URL=https://pilotis-cloud-7nynde.freebuff.site npm run dist`.

### Vérifier
```bash
curl https://votre-adresse/api/health
# {"ok":true,"service":"pilotis-cloud","version":1,"time":"..."}
```

### Utiliser l’adresse dans Pilotis
- Pour un appareil : ouvrez **Serveur de synchronisation** sur l’écran d’accueil et saisissez l’adresse ;
- Pour tous les futurs utilisateurs de l’installeur : compilez avec `PILOTIS_BUILD_SYNC_URL=https://votre-adresse npm run dist`.

---

## 5. Vérifier, sauvegarder, mettre à jour, dépanner

### Vérifier
```bash
curl https://sync.mondomaine.fr/api/health
# {"ok":true,"service":"pilotis-cloud","version":1,"time":"..."}
```

### Sauvegardes
- **Base automatique** : par défaut, le serveur enregistre une sauvegarde cohérente de sa base dans `PILOTIS_SERVER_DATA/backups/` toutes les 24 h et conserve les 7 dernières (`PILOTIS_SERVER_BACKUP_HOURS=6` pour toutes les 6 h, `0` pour désactiver). Cette sauvegarde contient les comptes et les données synchronisées, **pas** les fichiers déposés (`files/`).
- **Sauvegarde complète** : copiez tout le dossier `PILOTIS_SERVER_DATA` (base + `files/` + `backups/`). Avec Docker Compose :

```bash
# depuis /opt/pilotis/deploy
sudo docker compose cp pilotis-sync:/data ./sauvegarde-pilotis
```

- **Restauration** : arrêtez le service, remplacez `pilotis-cloud.db` (et `files/` si besoin) par ceux de la sauvegarde, puis redémarrez. Les données locales de chaque ordinateur restent une copie de secours tant que l’application n’est pas déconnectée.

### Mettre à jour le serveur
- **Docker Compose** : remplacez `deploy/server.mjs` par la nouvelle version, puis `sudo docker compose up -d --build` depuis `~/pilotis/deploy`. Les données du volume ne sont pas touchées.
- **systemd** : remplacez `/opt/pilotis/server.mjs`, puis `sudo systemctl restart pilotis-sync`.

### Administrer les comptes (mot de passe oublié)
Le fichier `server.mjs` inclut des commandes d’administration qui ne démarrent pas le serveur et agissent directement sur `pilotis-cloud.db` (le serveur peut rester allumé) :

| Commande | Rôle |
| --- | --- |
| `list-accounts` | Liste les comptes enregistrés (nom, date de création, sessions actives, appareils enregistrés, nombre d’éléments). |
| `reset-password <e-mail>` | Définit un nouveau mot de passe pour ce compte (8 caractères minimum) et déconnecte tous ses appareils. |
| `--help` | Affiche l’aide et les exemples. |

**Docker Compose** (dans `~/pilotis/deploy`, service démarré) :

```bash
sudo docker compose exec pilotis-sync node /app/server.mjs list-accounts
sudo docker compose exec pilotis-sync node /app/server.mjs reset-password alice@exemple.fr
```

Le nouveau mot de passe est demandé deux fois sans s’afficher. Sans terminal interactif :

```bash
echo 'nouveau-mot-de-passe' | sudo docker compose exec -T pilotis-sync node /app/server.mjs reset-password alice@exemple.fr
```

**systemd (VPS sans Docker)** :

```bash
sudo -u pilotis env PILOTIS_SERVER_DATA=/var/lib/pilotis node /opt/pilotis/server.mjs list-accounts
sudo -u pilotis env PILOTIS_SERVER_DATA=/var/lib/pilotis node /opt/pilotis/server.mjs reset-password alice@exemple.fr
```

**Test local (Windows PowerShell)** :

```powershell
$env:PILOTIS_SERVER_DATA = ".\server-data"
node .\dist-server\server.mjs list-accounts
node .\dist-server\server.mjs reset-password alice@exemple.fr
```

La réinitialisation révoque toutes les sessions du compte : chaque appareil devra se reconnecter avec le nouveau mot de passe. Les projets, fichiers et autres données du compte ne sont pas modifiés. Si l’adresse e-mail du compte est oubliée, `list-accounts` permet de la retrouver.

### Dépannage

| Symptôme | Piste |
| --- | --- |
| Le certificat HTTPS n’est pas délivré | Le domaine doit pointer vers l’IP du VPS et les ports 80/443 doivent être ouverts (pare-feu et pare-feu du fournisseur). |
| `502 Bad Gateway` derrière Caddy | Le conteneur `pilotis-sync` n’est pas démarré : `sudo docker compose logs pilotis-sync`. |
| « Impossible de joindre le serveur de synchronisation » dans Pilotis | Testez `/api/health` dans un navigateur ; vérifiez l’adresse saisie (https, sans slash final) et le pare-feu. |
| « Contenu trop volumineux » | Un fichier dépasse 100 Mo (limite par fichier prévue par Pilotis). |
| Comptes perdus après un redémarrage | Le volume persistant n’est pas monté sur `/data` (plateforme sans disque). |
| Mot de passe oublié | Réinitialisez-le avec la commande `reset-password` (voir « Administrer les comptes » ci-dessus). |
| Trop de tentatives (429) | La limitation est par adresse e-mail : 40 essais par tranche de 10 minutes. Patientez ou redémarrez le serveur. |

### Sécurité — à respecter
- **HTTPS obligatoire** en dehors d’un test local : mots de passe et jetons circulent dans les requêtes.
- N’exposez jamais le port `8787` directement sur Internet : passez par Caddy (ou équivalent) et laissez le port `80`/`443` ouverts.
- Gardez le VPS à jour, utilisez un accès SSH par clé et sauvegardez régulièrement le dossier de données hors du serveur.
- Les données ne sont pas chiffrées au repos sur le serveur : choisissez un hébergeur de confiance et protégez le disque.
