# Politique de sécurité

## Versions prises en charge

| Version | Prise en charge des correctifs de sécurité |
|---|---|
| 1.3.x | Oui |
| Antérieures à 1.3 | Non |

## Signaler une vulnérabilité

Merci de **ne pas ouvrir d’issue publique** pour signaler une faille de sécurité.

1. Contactez le mainteneur du dépôt (**NXT-DEVOFF**) par le canal privé convenu avec lui. Si l’onglet **Security** du dépôt propose **Report a vulnerability**, utilisez ce formulaire : il transmet le rapport en privé.
2. Si aucun canal privé n’est disponible, ouvrez une issue intitulée « Vulnérabilité à signaler » **sans aucun détail technique**, pour demander un échange privé.
3. Dans le rapport privé, indiquez : la version de Pilotis concernée, la zone touchée (application, serveur de synchronisation, variante Worker, TeraBox), les étapes de reproduction et l’impact estimé.
4. N’ajoutez aucun secret réel (mot de passe, jeton, identifiant TeraBox) ni aucune donnée personnelle de vos projets. Utilisez un compte de test si possible.
5. Le mainteneur accuse réception dès que possible, puis vous informe de la correction ou de la décision prise.

## Périmètre

Sont concernés :

- l’application de bureau Electron (interface React, processus principal, moteur métier, base SQLite locale, sauvegardes, import/export d’archives) ;
- la synchronisation des comptes et des fichiers (client, serveur Node.js dans `server/`, variante Cloudflare Workers dans `worker/`) ;
- l’intégration TeraBox (connexion par code QR, stockage local des identifiants et jetons, envoi et téléchargement de fichiers) ;
- les scripts de build et de publication du dépôt.

Ne sont pas concernés : les vulnérabilités propres aux services tiers (TeraBox, Cloudflare, GitHub) sans impact sur Pilotis, les problèmes nécessitant un accès physique ou administrateur à l’ordinateur de l’utilisateur, et les signalements sans étapes de reproduction.

## Mesures de sécurité en place

- **Aucune télémétrie.** Les seuls échanges réseau sont ceux du serveur de synchronisation configuré et, si vous connectez TeraBox, ceux de l’API officielle TeraBox.
- **Mots de passe des comptes** hachés côté serveur (scrypt sur le serveur Node.js, PBKDF2-SHA256 sur la variante Worker) ; jetons de session hachés ; sessions de 30 jours.
- **Changement de mot de passe** : les autres sessions et appareils sont déconnectés.
- **Déconnexion et suppression de compte** : le cache local et les sauvegardes Pilotis de l’ordinateur sont supprimés ; la suppression de compte efface les données du serveur (sur le serveur hébergé, Cloudflare D1 peut conserver un historique de restauration jusqu’à 7 jours).
- **TeraBox** : identifiants d’application et jetons stockés uniquement sur l’ordinateur (`%APPDATA%\Pilotis\terabox.json`), secrets chiffrés par Windows (`safeStorage`), jamais synchronisés ni journalisés. L’accès est limité au dossier réservé à l’application dans TeraBox.
- **Dépôt** : aucun secret, jeton ou fichier `.env` n’est versionné ; `.gitignore` exclut `.env` et `.env.*` (sauf `.env.example`). L’intégration continue exécute la vérification des types, les tests et le build sur chaque poussée vers `main`, chaque pull request et à la demande.

## Bonnes pratiques pour les utilisateurs

- Choisissez un mot de passe unique d’au moins 8 caractères et conservez-le en lieu sûr : sur l’instance hébergée, aucun administrateur ne peut réinitialiser un mot de passe oublié.
- Sur un ordinateur partagé, déconnectez-vous en fin de session (**Paramètres → Compte & synchro → Se déconnecter**) : les données locales et les sauvegardes Pilotis sont supprimées de l’appareil.
- Vérifiez régulièrement la liste **Appareils connectés** et déconnectez tout appareil que vous ne reconnaissez pas, puis changez votre mot de passe.
- Ne saisissez jamais une archive ou un fichier d’une source non fiable ; les imports remplacent les données locales.
- Signalez immédiatement toute fuite suspectée d’identifiants TeraBox à TeraBox, puis utilisez **Supprimer la configuration** dans **Paramètres → TeraBox**.
