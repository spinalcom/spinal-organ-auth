# Spinal Organ Auth

Service d'authentification des applications SpinalCOM : comptes utilisateurs, applications,
plateformes (BOS), profils, jetons (session, OAuth, SAML, codes uniques). Il comprend une API
(`api/`) et une interface d'administration Vue 3 (`vue-client/`), servie par l'API.

```
 navigateur ──► portail ──► API BOS ──► Auth (ce dépôt) ──► hub (SpinalHub)
                                │                ▲
                                └────────────────┘  plateforme enregistrée (client ID + secret)
```

- **Sommaire** : [Installation](#installation) · [Premier démarrage](#premier-démarrage) ·
  [Production](#mise-en-production) · [Mise à jour](#mise-à-jour-dune-installation-existante) ·
  [Dépannage](#dépannage) · [Référence](#référence)

## Installation

### Prérequis

- Node.js 20 ou plus récent, `npm`, et `pm2` pour l'exploitation (`npm i -g pm2`).
- Un hub SpinalHub démarré, et un compte hub pour Auth (identifiant numérique + mot de passe).

### 1. Récupérer et installer

```bash
git clone https://github.com/spinalcom/spinal-organ-auth.git
cd spinal-organ-auth
npm run install            # installe api/ et vue-client/
```

### 2. Créer `api/.env`

```bash
cd api
npm run setup:env
```

La commande part de `api/.env.example` (la référence de toutes les variables), demande le hub, le
compte hub, le port, le protocole et le nom du cookie d'administration, et **génère
`TOKEN_SECRET`** s'il est vide. Elle garde les valeurs déjà présentes et n'affiche aucun secret.

Valeurs indispensables :

| Variable | Rôle |
|---|---|
| `SPINALHUB_IP`, `SPINALHUB_PORT` | adresse du hub (sans `http://`) |
| `SPINAL_USER_ID`, `SPINAL_PASSWORD` | compte hub utilisé par Auth |
| `TOKEN_SECRET` | signe les jetons et la session ; **stable** : le changer invalide toutes les sessions |
| `REQUESTS_PORT` | port de l'API et de l'interface |
| `SERVER_PROTOCOL`, `SSL_CERT_PATH`, `SSL_KEY_PATH` | HTTPS servi par Node (sinon derrière un proxy TLS) |
| `AUTH_COOKIE_NAME` | cookie de la session d'administration, **distinct de tout cookie de projet** (`auth_token`) |
| `CORS_ORIGINS` | vide si l'interface est servie par l'API (cas normal) |

### 3. Vérifier, compiler, démarrer

```bash
npm run check:env          # dans api/ : contrôle du .env sans démarrer
cd ..
npm run build              # compile l'API et l'interface
pm2 start api/index.js --name spinal-organ-auth-<REQUESTS_PORT>
pm2 save
```

`npm run start` (à la racine) compile puis démarre sans pm2. L'interface est servie par l'API, sur
le même port.

## Premier démarrage

1. **Mot de passe `authAdmin`** : à sa création, il est généré et écrit dans
   `api/.auth-admin-initial-password` (lisible par le seul propriétaire, ignoré par Git).
   Récupérez-le par un canal sûr, connectez-vous, changez-le : le fichier est alors supprimé.
2. **Créer la plateforme du BOS** : menu des plateformes, nouvelle plateforme. Auth affiche son
   *client ID* et, **une seule fois**, son *client secret*. Saisissez-les avec l'URL d'Auth dans
   l'administration du BOS (voir le README de `spinal-organ-api-bos-config`).
3. **Profils et utilisateurs** : à la création d'un utilisateur ou d'une application, Auth génère
   le mot de passe ou le secret et ne l'affiche qu'une fois.
4. **Autres administrateurs** : un utilisateur de type *Admin* gère Auth comme `authAdmin` et se
   connecte à cette interface ; il n'a accès à aucune plateforme, donc aucun profil à choisir.
   À sa première connexion, il remplace le mot de passe temporaire affiché à sa création.

## Mise en production

- [ ] HTTPS : `SERVER_PROTOCOL=https` avec certificat, ou proxy TLS devant Auth.
- [ ] `AUTH_COOKIE_SECURE=true` ; `AUTH_COOKIE_SAME_SITE=lax` (`none` seulement si l'interface et
      l'API sont sur des sites différents) ; `AUTH_COOKIE_DOMAIN` vide.
- [ ] `NODE_TLS_REJECT_UNAUTHORIZED=1`.
- [ ] `TOKEN_SECRET` aléatoire (≥ 32 octets), conservé dans un gestionnaire de secrets.
- [ ] Mot de passe `authAdmin` changé.
- [ ] Durées de vie des jetons (`*_TTL_MINUTES`) et des codes (`UNIQUE_CODE_*`) relues.

## Mise à jour d'une installation existante

```bash
git pull
npm run install
cd api && npm run check:env && cd ..
npm run build
pm2 restart spinal-organ-auth-<REQUESTS_PORT>
```

Étapes propres aux versions récentes :

| Depuis | À faire |
|---|---|
| Jetons `AuthPlatform` | Mettre à jour Auth et l'API BOS ensemble : les anciens jetons inverses permanents sont refusés. |
| BOS enregistré sans secret client enregistré | Plateforme existante → **Rotate client secret**, puis **Configure client secret** côté BOS. Ne pas créer de nouvelle plateforme. |
| Connecteur 2.5.30, jetons stockés en JSON | Rien à faire : les anciens jetons restent lisibles. Si le hub plante dès qu'Auth démarre, voir [Dépannage](#le-hub-redémarre-dès-quauth-se-connecte). |

## Dépannage

| Symptôme | Cause probable |
|---|---|
| Auth s'arrête au démarrage en nommant une variable | `api/.env` invalide : `npm run setup:env` (dans `api/`). `ENV_CHECK=warn` démarre quand même (urgence seulement). |
| Mot de passe `authAdmin` perdu | `npm run update:auth-admin-password` (dans `api/`) : le nouveau mot de passe s'affiche une fois. |
| Secret d'une application ou d'une plateforme perdu | **Rotate client secret** dans l'interface, ou `POST /applications/{id}/rotateSecret`, `POST /platforms/{id}/rotateSecret`. |
| Compte verrouillé | Attendre `ACCOUNT_LOCK_DURATION_MINUTES`, ou réinitialiser son mot de passe (`POST /users/{id}/resetPassword`). |
| Connexion SAML refusée | Voir [Serveurs de connexion SAML](#serveurs-de-connexion-saml) (signature de la réponse). |

### Le hub redémarre dès qu'Auth se connecte

Le hub plante (SIGSEGV dans `ModelWithAttr::write_ujs`) quand une liste de jetons d'Auth pointe
vers un objet qu'il n'a plus. Charger cette liste fait planter le hub ; la réparation la détache
sans la charger. Les jetons de la catégorie sont perdus : les utilisateurs se reconnectent.

```bash
cp <hub>/memory/dump.db <hub>/memory/dump.db.avant-reparation    # sauvegarde
cd api
npm run repair:token-list                                        # montre ce qui serait détaché
npm run repair:token-list -- --apply                             # détache la liste "User Token"
npm run repair:token-list -- --category "Application Token" --apply
```

Le hub n'écrit le changement sur disque qu'à sa sauvegarde suivante (minute 5 de chaque heure) :
ne le redémarrez pas avant, ou relancez la commande.

## Référence

### Secrets et durées de vie

| Variable | Défaut | Limite | Rôle |
|---|---|---|---|
| `TOKEN_SECRET` | généré par `setup:env` | ≥ 32 octets | signe les jetons et la session Express |
| `TOKEN_BOS_ADMIN` | vide | | jeton administrateur BOS optionnel |
| `BOS_ADMIN_TOKEN_TTL_MINUTES` | 1440 | aucune | identifiant d'une plateforme BOS ; ceux qui dépassent la politique sont révoqués au démarrage |
| `BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES` | 10 | 15 | après expiration, l'identifiant peut seulement être échangé contre un nouveau |
| `USER_TOKEN_TTL_MINUTES` | 1440 | 1440 | session utilisateur |
| `APPLICATION_TOKEN_TTL_MINUTES` | 1440 | 1440 | jeton d'application |
| `CODE_TOKEN_TTL_MINUTES` | 10 | 15 | session ouverte par un code unique |
| `PASSWORD_CHANGE_TOKEN_TTL_MINUTES` | 15 | 15 | session restreinte au changement de mot de passe |
| `REFRESH_TOKEN_TTL_MINUTES` | 10080 | 43200 | jeton de rafraîchissement OAuth |
| `AUTHORIZATION_CODE_TTL_MINUTES` | 5 | 10 | code d'autorisation OAuth |
| `UNIQUE_CODE_LENGTH` | 32 | 8 à 128 | longueur des codes de connexion |
| `UNIQUE_CODE_TTL_MINUTES` | 10 | 15 | validité d'un code avant échange |

Générer un secret : `openssl rand -base64 48`.

### Identifiants générés

Les mots de passe des utilisateurs et les identifiants des applications et plateformes sont générés
par l'API : n'envoyez pas `password`, `clientId` ni `clientSecret` à la création. La valeur en
clair n'est renvoyée que par la réponse de création (`Cache-Control: no-store`) et affichée une
fois par l'interface ; les listes et détails ne la renvoient jamais.

Les secrets clients sont stockés hachés (bcrypt). Les anciens secrets en clair restent acceptés et
sont hachés à leur prochaine utilisation réussie. `POST /users/{userId}/resetPassword` génère un
mot de passe temporaire et oblige l'utilisateur à le changer.

### Plateformes BOS

Une plateforme déjà enregistrée obtient un jeton d'accès court avec
`POST /platforms/renewPlatformToken` (`clientId`, `clientSecret`, en HTTPS), sans se
réenregistrer. Pour la synchronisation et la configuration de connexion, Auth signe pour le BOS un
jeton de 60 secondes limité à la plateforme et à l'opération ; le BOS le vérifie avec
`POST /platforms/verifyBosRequest`.

### Cookie et CORS

Gardez un nom de cookie propre à Auth (`auth_token`) pour que la session d'administration ne
rencontre jamais une session de projet. Laissez `AUTH_COOKIE_DOMAIN` vide quand Auth et son
interface partagent un hôte.

| Déploiement | `AUTH_COOKIE_SECURE` | `AUTH_COOKIE_SAME_SITE` | `CORS_ORIGINS` |
|---|---|---|---|
| Local HTTP, même origine | `false` | `lax` | vide |
| Production HTTPS, même origine ou même site | `true` | `lax` | vide, sauf origines différentes |
| Production HTTPS, interface et API sur des sites différents | `true` | `none` | origine(s) exacte(s) de l'interface |

Plusieurs origines : séparées par des virgules, sans `/` final, jamais de joker. `SameSite=none`
est refusé sans `AUTH_COOKIE_SECURE=true`. Derrière un proxy TLS, `SERVER_PROTOCOL` peut rester
`http` mais `AUTH_COOKIE_SECURE` doit valoir `true`.

### Protection contre les tentatives répétées

- `MAX_LOGIN_ATTEMPTS` (5) échecs consécutifs verrouillent le compte pendant
  `ACCOUNT_LOCK_DURATION_MINUTES` (15). Une connexion réussie ou une réinitialisation remet le
  compteur à zéro.
- `PLATFORM_SECRET_MAX_ATTEMPTS` (10) et `PLATFORM_SECRET_LOCK_DURATION_MINUTES` (15) font de même
  pour les secrets envoyés à `POST /platforms/renewPlatformToken`, par client ID et adresse IP
  (cinq fois plus par IP).

### Serveurs de connexion SAML

SAML utilise `@node-saml/passport-saml` 5. Chaque serveur de connexion SAML demande : l'émetteur
Auth (SP entity ID), l'URL de connexion de l'IdP, l'URL de retour, le certificat de l'IdP et son
entity ID (`Server Entity ID`, l'`Issuer` de ses réponses).

- `wantAuthnResponseSigned` (`true` par défaut) : l'IdP signe toute la réponse. Microsoft Entra ID
  et ADFS ne signent que l'assertion par défaut : activez « Sign SAML response and assertion »
  côté IdP, ou mettez cette option à `false`.
- `wantAssertionsSigned` (`true` par défaut) : l'IdP signe l'assertion.
- `audience` (par défaut l'émetteur) : l'`Audience` attendue dans l'assertion.

Chaque connexion envoie à l'IdP un `RelayState` à usage unique, valable 10 minutes : une réponse
ne peut pas être rejouée, et une connexion lancée par l'IdP lui-même est refusée. Ces connexions
en cours sont gardées en mémoire : un redémarrage pendant une connexion oblige à recommencer.

### Contrôle du `.env`

`api/index.js` vérifie `api/.env` avant de charger l'API et s'arrête en nommant chaque variable
manquante ou fausse (compte hub, `TOKEN_SECRET`, ports, durées, origines CORS, certificats en
HTTPS).

### Développement

```bash
npm run dev                # à la racine : API + interface Vite avec rechargement
```

L'interface Vite écoute sur le port `8081` et transmet les appels à `http://127.0.0.1:8066` ;
`VITE_API_TARGET` change cette cible si `REQUESTS_PORT` diffère.

### Commandes

| Commande | Où | Rôle |
|---|---|---|
| `npm run install` / `build` / `start` / `dev` | racine | installer, compiler, démarrer, développer (API + interface) |
| `npm run setup:env` / `check:env` | `api/` | créer ou vérifier `api/.env` |
| `npm run update:auth-admin-password` | `api/` | nouveau mot de passe `authAdmin`, affiché une fois |
| `npm run update:application-credentials` | `api/` | changer à la main le client ID ou le client secret d'une application (secret saisi masqué) |
| `npm run repair:token-list` | `api/` | détacher une liste de jetons qui fait planter le hub |
| `npm test` | `api/` | tests |
