# Kpoda – Sécurité

> Kpoda · développé par **lk.corp solution**
> Version 1.0 – 02/12/2026 · Complète la section 18 de [idéé.md](idéé.md)

---

## 1. Ce qu'on protège, et contre quoi

### Ce qui a de la valeur
| Actif | Pourquoi c'est sensible |
|---|---|
| Numéros de téléphone | Identifient une personne, servent à se connecter |
| Références de compteur + nom du titulaire | Révèlent qui habite où |
| Historique des factures | Révèle le niveau de consommation, les habitudes, l'occupation d'un logement |
| Conversations WhatsApp et tickets de support | Contenu libre, parfois très personnel |
| Données d'analyse et jeux de données | Valeur commerciale, et risque élevé s'ils fuient |
| Jeton WhatsApp Cloud API | Permet d'envoyer des messages au nom de Kpoda (coût, réputation) |
| Comptes d'administration | Accès à tout |

### Les menaces réalistes
| Menace | Exemple |
|---|---|
| Vol de compte | Abus de code OTP, échange de carte SIM, vol de session |
| Énumération | Tester des milliers de références pour récolter des noms de titulaires |
| Fraude aux envois (*toll fraud*) | Déclencher des milliers d'envois de codes pour faire exploser la facture Meta |
| Accès à la donnée d'un autre (IDOR) | Changer un identifiant dans une URL ou une Server Action |
| Abus interne | Un agent de support qui consulte des comptes sans raison |
| Compromission du serveur | Faille de dépendance, port de base de données exposé, mot de passe SSH |
| Fuite par effet de bord | Numéros complets dans les logs, sauvegardes non chiffrées, export oublié |
| Webhook falsifié | Faux messages « entrants » envoyés à notre route |
| Panne ou blocage | Déni de service, bannissement du numéro WhatsApp pour spam |

---

## 2. Infrastructure

- **Cloudflare devant le serveur** : il masque l'IP réelle, absorbe les attaques par déni de service, fournit un pare-feu applicatif (WAF) et des règles de limitation de débit. Seul Cloudflare peut joindre le serveur sur les ports 80 et 443.
- **VPS durci** :
  - connexion SSH par clé uniquement, root désactivé, port SSH filtré (ou accès via Tailscale) ;
  - `ufw` : tout fermé sauf 80/443 (venant de Cloudflare) et SSH ;
  - `fail2ban` et mises à jour de sécurité automatiques (`unattended-upgrades`) ;
  - disque chiffré si l'hébergeur le permet.
- **Docker** :
  - conteneurs lancés avec un utilisateur non root et système de fichiers en lecture seule quand c'est possible ;
  - **PostgreSQL jamais exposé** hors du réseau Docker interne ;
  - images de base mises à jour chaque mois et scannées (Trivy).
- **Base réservée à l'application** : protection par ligne activée sur toutes les tables et aucun droit pour les rôles de l'API automatique d'un hébergeur de base (migration `20261213200000_tables_reservees_a_application`, contrôlée par `pnpm db:check-security`). Cette API reste désactivée.
- **Secrets** : uniquement dans des variables d'environnement (fichier `.env` en `chmod 600`, ou Docker secrets ; Infisical ou SOPS plus tard). Ils ne vont jamais dans Git, les logs, Sentry ou le client. Chaque secret a son propre usage (clé de chiffrement ≠ clé HMAC ≠ secret de session).
- **Sauvegardes** :
  - `pg_dump` quotidien **chiffré** (restic ou age) et copié hors du serveur (stockage objet d'un autre fournisseur) ;
  - conservation de 30 jours ;
  - **restauration testée chaque mois**.

---

## 3. Application

### 3.1 Règles de code non négociables
1. **L'autorisation se vérifie dans chaque cas d'usage**, jamais seulement dans le middleware Next.js. Exemple : `assertCanAccessAccount(actor, accountId)` au début de chaque fonction qui touche un compte. Le middleware est une commodité, pas une barrière : des failles de contournement ont déjà touché Next.js.
2. **Toute entrée est validée par Zod** : formulaires, Server Actions, webhook, messages du bot, paramètres d'URL.
3. **Pas de SQL brut non paramétré** : Prisma uniquement ; `$queryRawUnsafe` interdit par une règle ESLint.
4. **Identifiants non devinables** (cuid) partout, et jetons aléatoires (≥ 128 bits) pour les liens publics (`/p/<token>`, liens magiques).
5. **Pas de `dangerouslySetInnerHTML`**, sauf contenu d'aide écrit par l'équipe et assaini.
6. **Next.js, React et les dépendances à jour** : les correctifs de sécurité sont appliqués sous 48 h (des failles critiques ont visé les React Server Components).
7. Les Server Actions renvoient des **objets minimaux** : jamais un enregistrement Prisma complet au client.

**Services partagés avec un proche (2026-12-13).** Contrôle côté serveur, pas seulement à l'écran :
- par défaut, une action exige le **titulaire** (`requireFollow`) ; seules les lectures acceptent un proche (`requireReadableFollow`) ;
- un partage n'est proposé qu'à un compte dont l'email ou le numéro est **vérifié**, et rien d'autre qu'un prénom et un nombre n'est montré avant son accord (numéro réattribué par l'opérateur) ;
- partage en retour : seulement avec une personne dont on a **accepté** le partage ; elle doit accepter à son tour, et ni son email, ni son numéro, ni son identifiant ne sont montrés ou exportés ;
- le nom du titulaire du compteur n'est jamais montré au proche, ni mis dans son export ;
- en base, une contrainte refuse un suivi en lecture seule sans partage ; la fin du partage efface ces suivis en cascade.

### 3.2 En-têtes HTTP (configurés dans Next.js et Caddy)
- `Content-Security-Policy` stricte avec nonce ; `frame-ancestors 'none'`.
- `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
- `Permissions-Policy` : caméra, micro et géolocalisation désactivés.
- À prévoir dans la CSP pour l'application installable : `manifest-src 'self'`, `worker-src 'self'`, un nonce pour `InstallScript` (comme `ThemeScript`), et le style intégré de `/hors-ligne.html`.

**Application installable (2026-12-13).** Le service worker (`public/sw.js`) ne garde qu'une page publique, « Pas de connexion » : jamais une facture ni une page du compte (un test le vérifie). Il n'est ni enregistré ni servi sur l'hôte du back-office.

### 3.3 Limitation de débit et anti-abus
| Action | Limite (départ, ajustable) |
|---|---|
| Demande de vérification ou de code par numéro | 3 / heure, 10 / jour |
| Demande de code par adresse email | 3 / heure, 10 / jour |
| Demande de code par IP | 10 / heure |
| Saisie de code | 5 essais, puis code invalidé ; 30 saisies / heure / IP |
| Codes faux (tous codes confondus) | 10 / heure par adresse ou numéro, 20 / heure par IP, puis **blocage 1 heure** (`BlockedIdentity`) |
| Démarrage d'une connexion WhatsApp / Google | 10 / heure / IP · 20 / heure / IP |
| Vérification de référence (aperçu du titulaire) | 30 / jour / utilisateur |
| Actualisation manuelle d'un compte | 1 / 10 min |
| Actualisation à l'ouverture de l'app (comptes vérifiés il y a plus d'1 h) | 1 / 10 min / compte, rechargements compris |
| Messages entrants au bot | 30 / min / numéro, puis réponse « doucement 🙂 » |
| Lien « Ouvrir le site » envoyé par le bot | 5 / heure / compte (usage unique, 15 min) |
| « Parler à un conseiller » (WhatsApp et site) | 5 / jour / compte |
| « M'envoyer mon résumé » (email, adresse vérifiée du compte seulement) | 3 / jour / compte |
| Modèles WhatsApp (hors fenêtre de 24 h, payants) | 20 / jour / compte, proches compris ; pays autorisés vérifiés aussi à l'envoi |
| Appels aux Server Actions | 60 / min / session |

- Implémentation : table `RateLimitBucket` dans PostgreSQL, plus les règles Cloudflare en première ligne.
- **Cloudflare Turnstile** (captcha invisible) sur les formulaires de demande de code (email et numéro).
- **Pays autorisés** pour l'envoi de codes : `+229` au départ, élargi au cas par cas. C'est la parade principale contre la fraude aux envois.
- Table `BlockedIdentity` : numéros et IP bloqués (avec motif et date de fin).

### 3.4 Chaîne d'intégration (CI)
- `npm audit` / Dependabot / Socket sur les dépendances.
- **gitleaks** pour détecter un secret commité par erreur.
- **Semgrep** ou CodeQL (analyse statique).
- Les tests d'autorisation font partie de la suite : « l'utilisateur A ne peut ni lire ni modifier le compte de B », pour chaque cas d'usage.

---

## 4. Authentification

### 4.1 Utilisateurs
- Pas de mot de passe. Trois façons de prouver son identité : **Google** (OAuth 2.0 avec PKCE, état vérifié, adresse email vérifiée par Google exigée), **code à 6 chiffres par email** (10 minutes, 5 essais, haché avec `OTP_PEPPER`, usage unique) ou **WhatsApp** (message prérempli envoyé au bot ; repli : code OTP). Puis une session.
- Une adresse email n'est rattachée automatiquement à un compte existant que si elle est **vérifiée** (par Google ou par code) : pas de prise de contrôle par une adresse non prouvée.
- **Session** : cookie `HttpOnly`, `Secure`, `SameSite=Lax`, identifiant aléatoire stocké **haché** en base ; durée de 30 jours glissants ; identifiant renouvelé à la connexion.
- **Page « Mes appareils »** : liste des sessions actives, déconnexion à distance.
- **Connexion par WhatsApp** (mise en œuvre : `src/core/auth/whatsapp-login.ts`) : le site crée une demande liée à un secret gardé en cookie par **ce** navigateur ; le message prérempli contient un code de 8 caractères. À réception, le bot demande « Vous connectez-vous depuis *Chrome · Android* ? [Oui, c'est moi] [Non] » : seul le numéro qui a envoyé le code peut répondre, et seul le navigateur détenteur du secret ouvre la session, une seule fois. Cette confirmation déjoue l'hameçonnage où un tiers ferait envoyer **son** code par la victime.
- **Webhook WhatsApp** : signature `X-Hub-Signature-256` vérifiée sur le corps brut avant toute lecture ; messages traités une seule fois (`Message.waMessageId` unique).
- **Cookies** : préfixe `__Host-` en production (aucun sous-domaine ne peut les poser) ; demandes en cours (code, WhatsApp, OAuth) dans des cookies HttpOnly de 10 minutes ; page de retour après connexion limitée aux chemins internes (pas de redirection ouverte) ; messages d'erreur passés dans l'adresse sous forme de **codes connus** uniquement.
- `proxy.ts` ne lit pas la base : il redirige vers `/connexion` sans cookie et prolonge le cookie. La session est **revérifiée** par la mise en page de l'espace client, chaque page et chaque action (`src/server/auth/session.ts`).
- **Confirmation renforcée** pour les actions sensibles (changer de numéro, ajouter un destinataire, supprimer le compte, exporter ses données) : confirmation demandée sur WhatsApp (« Confirmez-vous… ? [Oui] [Non] »).
- **Codes** : 6 chiffres, stockés hachés (HMAC + poivre), valables 10 min, à usage unique.
- **Échange de carte SIM** : à chaque connexion depuis un nouvel appareil, un message WhatsApp prévient le titulaire et les autres destinataires du compte. Les notifications de sécurité de Meta (changement d'identité d'un numéro), si elles sont activées, déclenchent une nouvelle vérification avant toute action sensible.

### 4.2 Équipe (administration, support)
- **Comptes séparés** des comptes clients (`StaffUser`), avec un email professionnel.
- **Double authentification obligatoire** : clé d'accès (*passkey*) ou application TOTP. Jamais de SMS.
- L'administration est servie sur **`admin.<domaine>`**, protégée en plus par Cloudflare Access (liste d'emails autorisés) ou une liste d'IP.
- Sessions de l'équipe : 8 h, sans « se souvenir de moi ».
- **Rôles et moindre privilège** : voir [back-office.md](back-office.md).
- Départ d'un membre de l'équipe : désactivation immédiate et rotation des secrets auxquels il avait accès.

**Mise en œuvre (étape 9, partie 1 ; `src/core/staff/`)** :
- Connexion en trois temps : adresse professionnelle → code à 6 chiffres par email (10 min, 5 essais, usage unique ; adresse inconnue ou désactivée : même réponse, aucun email, jeton leurre) → code de l'application TOTP (RFC 6238, SHA-1, 30 s, ±1 pas).
- Première connexion : la clé TOTP est générée côté serveur, gardée chiffrée dans la preuve en cours (`AuthToken.target`) et n'est enregistrée (`StaffUser.mfaSecret`, chiffré) qu'après un premier code juste.
- **Anti-rejeu** : `StaffUser.mfaLastStep` ; un code déjà accepté ne rouvre jamais une session (mise à jour atomique).
- Échecs : essais par preuve, plafond de 5 échecs TOTP par heure et par membre, puis blocage temporaire de l'adresse ; tout est journalisé (`security.otp_failed`, `security.blocked`).
- Cookies de l'équipe distincts (`kpoda-staff*`), `HttpOnly`, `SameSite=Strict`, `__Host-` en production ; session de 8 h, durée absolue.
- En production, `/admin` n'existe que sur l'hôte `ADMIN_HOST` (404 ailleurs) ; le cookie client (`__Host-`) n'y est jamais envoyé.
- Désactiver un membre ou réinitialiser sa double authentification ferme toutes ses sessions ; motif obligatoire, journalisé. Il reste toujours au moins un super-administrateur actif.
- Premier super-administrateur et secours (téléphone perdu du seul super-administrateur) : console du serveur uniquement (`pnpm kpoda equipe-ajout`, `equipe-2fa-reset`), journalisé `staff.console`.
- Clés d'accès (*passkeys*) : prévues plus tard, en complément du TOTP.

---

## 5. Protection des données

### 5.1 Chiffrement applicatif des champs sensibles
En plus du chiffrement du disque et de TLS, les champs les plus sensibles sont **chiffrés par l'application** (AES-256-GCM) avant d'entrer en base. Une fuite de la base seule ne révèle donc rien.

| Champ | Stockage | Recherche |
|---|---|---|
| `User.phone` | chiffré | `phoneHash` = HMAC-SHA256(numéro, clé dédiée), unique |
| `Contact.address` | chiffré | `addressHash` |
| `ServiceAccount.identifiers` | chiffré | `referenceKey` = HMAC de la référence normalisée, unique avec `providerCode` |
| `ServiceAccount.holderName` | chiffré | — |
| `Message.body` (conversations, réponses du service client) | chiffré | — |
| `TicketNote.noteText` (notes internes du service client) | chiffré | — |
| `PushDevice.pushEndpoint`, `PushDevice.pushAuth` (appareil abonné aux notifications) | chiffré | `endpointHash` |
| `PushKey.vapidSecret` (clé qui signe les notifications) | chiffré | — |

- Le chiffrement et le déchiffrement sont faits dans une **extension du client Prisma** (`src/lib/crypto/prisma-encryption.ts`) : le reste du code manipule des valeurs en clair, sans y penser.
- Les clés de chiffrement sont versionnées (`ENCRYPTION_KEY_V1`, `ENCRYPTION_KEY_V2`… ; format stocké `enc:v1:…`) pour permettre une **rotation** sans tout casser : la plus haute version chiffre, toutes déchiffrent. Le nom du champ est lié au chiffré (donnée associée de GCM) : un chiffré recopié dans un autre champ ne se déchiffre pas.
- **Garde-fous** (étape 1, vérifiables par `pnpm db:check-security`) :
  - un filtre `where` sur un champ chiffré est refusé par l'extension (il faut chercher par l'empreinte) ;
  - une écriture imbriquée contenant un champ sensible en clair est refusée (le chiffrer avec `sealValue()`) ;
  - **la base elle-même refuse toute valeur en clair** dans ces colonnes (contraintes `CHECK … ~ '^enc:v[0-9]+:'`), même si l'extension était contournée.
- Conséquence voulue : les outils d'analyse (Metabase) ne voient jamais ces champs en clair (voir [donnees-et-ia.md](donnees-et-ia.md)).

### 5.2 Journaux
- Logs JSON structurés **sans données personnelles** : numéros masqués (`+229 01 ** ** ** 81`), aucune référence complète, aucun contenu de message.
- Sentry : `sendDefaultPii: false` et filtre `beforeSend` qui retire numéros, références et corps de requêtes.
- Conservation des logs applicatifs : 30 jours.

### 5.3 Journal d'audit
Table `AuditLog` **en ajout seul** : un déclencheur SQL refuse toute modification, suppression ou vidage (`UPDATE`, `DELETE`, `TRUNCATE`), quel que soit l'utilisateur ; en production, l'utilisateur PostgreSQL de l'application n'aura en plus aucun droit `UPDATE` ni `DELETE` sur cette table. Les actions autorisées et leurs règles (motif obligatoire pour les actions sensibles de l'équipe) sont déclarées dans `src/core/security/audit.ts`. Y sont enregistrés :
- toute action de l'équipe (consultation d'un profil, affichage d'un numéro complet, « voir comme l'utilisateur », modification, export, suppression) ;
- les actions sensibles des utilisateurs (connexion, changement de numéro, ajout de destinataire, suppression, consentements) ;
- les événements de sécurité (blocages, dépassements de limites, échecs de signature du webhook).

---

## 6. WhatsApp

- **Réveil automatique** (`/api/reveil`) : secret aléatoire de 256 bits, gardé dans le coffre de la base et changé à chaque activation ; Kpoda n'en connaît que l'empreinte, comparée à temps constant. Sans le bon secret : 404. Un appel en double ne fait rien de plus (verrou).
- **Notifications du téléphone** : message chiffré pour l'appareil (le service du navigateur ne peut pas le lire) et signé par Kpoda. Les adresses d'envoi ne sont acceptées que chez Google, Mozilla, Apple et Microsoft, pour que personne ne fasse appeler une autre adresse par le serveur. L'appareil est lié à sa connexion : la couper, même à distance, coupe ses notifications. Texte discret par défaut, car l'écran verrouillé peut être lu par quelqu'un d'autre.
- **Signature du webhook** `X-Hub-Signature-256` vérifiée avec `WA_APP_SECRET`, en comparaison à temps constant, **avant toute lecture du contenu**. Si la signature est invalide : 401 et entrée dans le journal d'audit.
- **Idempotence** sur l'identifiant du message (Meta peut renvoyer un message plusieurs fois) ; un message enregistré n'est traité qu'une fois (ligne réservée avant traitement), même si le worker le reprend.
- **Contenu des messages** chiffré (`Message.body`) ; celui des messages techniques (codes de connexion, numéro, invitation, STOP) est effacé une fois traité ; rien n'est gardé pour un numéro sans compte.
- **[Voir le message]** (modèle hors fenêtre) : le texte complet n'est envoyé qu'au destinataire **actuel** de la notification (numéro vérifié du compte, ou proche encore actif) ; sinon « message plus disponible », sans dire pourquoi.
- **Accusés de lecture** : seuls l'identifiant, le statut, la date et le code d'erreur sont lus ; un statut ne recule jamais.
- **Jeton d'accès** : jeton d'« utilisateur système » Meta avec les permissions minimales, stocké comme secret, et rotation planifiée.
- Le bot **ne révèle jamais** les données d'un autre compte et ne confirme jamais l'existence d'une référence à un inconnu.
- **STOP** respecté immédiatement : le contact passe en `STOPPED`.
- Surveillance de la **note de qualité** du numéro et des limites d'envoi, pour éviter le bannissement.

---

## 7. Surveillance et réponse aux incidents

### Alertes automatiques (WhatsApp à l'administrateur et email)
- Pic de demandes de code (fraude aux envois).
- Pic d'échecs de connexion ou de signatures de webhook invalides.
- Taux d'erreurs 5xx élevé, file pg-boss bloquée.
- Connexion d'un compte de l'équipe depuis un nouveau pays.
- Export de données lancé.

### Procédure d'incident (résumé)
1. **Contenir** : couper l'accès concerné (rotation du secret, blocage, mode maintenance).
2. **Évaluer** : quelles données, combien de personnes, depuis quand (le journal d'audit sert ici).
3. **Notifier** : l'**APDP** et les personnes concernées si des données personnelles sont touchées, dans les délais prévus par la loi (délais exacts à confirmer avec un juriste).
4. **Corriger** et écrire un retour d'expérience.

### Avant l'ouverture au public
- [ ] Test d'intrusion (externe, ou au minimum OWASP ZAP + revue manuelle).
- [ ] Fichier `/.well-known/security.txt` avec une adresse de signalement.
- [ ] Restauration complète d'une sauvegarde testée.
- [ ] Rotation de tous les secrets utilisés en développement.
- [ ] Revue des rôles de l'équipe.

---

## 8. Récapitulatif par couche

| Couche | Mesures clés |
|---|---|
| Réseau | Cloudflare (WAF, DDoS, IP masquée), pare-feu, base non exposée |
| Serveur | SSH par clé, mises à jour automatiques, conteneurs non root, disque chiffré |
| Application | Autorisation dans chaque cas d'usage, Zod, CSP, limites de débit, Turnstile |
| Authentification | Sans mot de passe, sessions hachées, confirmation renforcée, double authentification pour l'équipe |
| Données | Chiffrement applicatif des champs sensibles, index aveugles, sauvegardes chiffrées |
| Humain | Rôles minimaux, accès justifiés et audités, journal en ajout seul |
| WhatsApp | Signature vérifiée, idempotence, pays autorisés, STOP respecté |
| Exploitation | Alertes, procédure d'incident, test d'intrusion avant lancement |
