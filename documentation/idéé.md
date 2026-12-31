# Kpoda – Spécification technique

> SaaS de suivi et de rappel des factures, abonnements et échéances au Bénin, utilisable **sur WhatsApp et sur le web**.
> Démarrage avec SBEE (électricité) et SONEB (eau), puis tout autre service : abonnement TV, internet, loyer, scolarité…
>
> **Kpoda** · développé par **lk.corp solution**
> Version 2.2 – 02/12/2026 (palette décidée, connexion Google / email / WhatsApp, pipeline de développement)
>
> Documents associés : [pipeline.md](pipeline.md) · [charte-graphique.md](charte-graphique.md) · [securite.md](securite.md) · [donnees-et-ia.md](donnees-et-ia.md) · [back-office.md](back-office.md)

---

## Sommaire

1. Vision et fonctionnalités
2. Décisions prises
3. API découvertes (SBEE / SONEB)
4. Principes d'architecture
5. Stack technique
6. Structure du projet
7. Familles de services et couche fournisseurs
8. Modèle de données (Prisma)
9. Moteurs de suivi (cycle de vie des échéances)
10. Tâches et planification
11. WhatsApp : notifications et bot
12. Application web
13. Interface et charte graphique
14. Back-office : administration et service client
15. Données, analytics et IA
16. Tests et anti-régression
17. Déploiement et exploitation
18. Sécurité, données personnelles, cadre légal
19. Ajouter un nouveau fournisseur (procédure)
20. Feuille de route
21. Décisions ouvertes

---

## 1. Vision et fonctionnalités

### Problème
Les sites officiels de consultation (SBEE, SONEB…) n'envoient aucune alerte : il faut aller vérifier manuellement. Les abonnements (TV, internet) expirent sans prévenir, et les échéances sans plateforme (loyer, scolarité, tontine) ne sont suivies nulle part.

### Solution
Le client enregistre ses services **une seule fois**, sur WhatsApp ou sur le web, et reçoit automatiquement ses rappels sur WhatsApp. Il peut aussi demander l'état de ses factures **à tout moment**, d'un clic sur le web ou d'un bouton dans WhatsApp.

### Public visé
Tout le monde, **y compris les personnes peu à l'aise avec le numérique**. Chaque choix d'interface se juge à cette aune : peu de texte, gros boutons, icônes et couleurs qui ont un sens, aucun jargon.

### Deux interfaces à égalité
| | WhatsApp (bot) | Web (application) |
|---|---|---|
| Ajouter un service | ✅ conversation guidée par boutons | ✅ formulaire guidé |
| Voir ses factures / échéances | ✅ « Mes factures » | ✅ tableau de bord |
| Actualiser à la demande | ✅ bouton « Actualiser » | ✅ bouton « Actualiser » |
| Recevoir le résumé maintenant | ✅ | ✅ bouton « Recevoir sur WhatsApp » |
| Payer | ✅ lien vers la page de paiement | ✅ |
| Historique complet, statistiques | résumé + lien | ✅ |
| Destinataires, paramètres | ✅ | ✅ |

Un client inscrit par le web reçoit un message d'accueil WhatsApp qui lui présente le bot. Un client inscrit par WhatsApp peut ouvrir le web à tout moment grâce à un lien de connexion envoyé par le bot.

### Fonctionnalités MVP
- Inscription et connexion **sans mot de passe**, au choix : **Google**, **code reçu par email** ou **WhatsApp** (message prérempli envoyé au bot ; repli : code OTP WhatsApp). Le numéro WhatsApp est ensuite vérifié de la même manière, pour recevoir les rappels.
- **Services automatiques** : SBEE et SONEB, avec détection des nouvelles factures et des paiements.
- **Services manuels** : loyer, scolarité, tontine, abonnement sans API… Le client saisit un montant et une échéance (éventuellement récurrente), puis Kpoda rappelle et le client confirme « J'ai payé ».
- Plusieurs **destinataires** par compte (le mari, la femme, le gestionnaire), chacun avec son consentement.
- **Résumé mensuel** au jour et à l'heure choisis, plus un **résumé à la demande**.
  > **Mise en œuvre (2026-12-09)** : bouton « M'envoyer mon résumé » sur l'accueil : le point de toutes les factures (même contenu que le résumé du mois) part tout de suite **par email**, à l'adresse vérifiée du compte seulement, 3 fois par jour au plus, à toute heure (c'est la personne qui le demande). Les services vérifiés il y a plus d'une heure sont revérifiés avant l'envoi. Sans adresse vérifiée : lien « Ajouter mon adresse email ». Sur WhatsApp, « Mes factures » joue déjà ce rôle. Code : `sendSummaryEmailNow` (`src/core/notifications/on-demand.ts`).
- **Rappel d'échéance** : J-3 pour une facture, J-7 / J-3 / J-1 pour un abonnement.
- **Historique par service** : toutes les échéances vues, avec leurs dates d'apparition et de règlement.
- **Bot WhatsApp** avec menus à boutons pour toutes les actions principales.
- **Service client** : « Parler à un conseiller » depuis WhatsApp ou le web, avec réponse par un humain.
- **Mes données** : consentements, export, suppression du compte, en libre-service.
- **Back-office** : tableau de bord, utilisateurs, fournisseurs, envois, support, sécurité.
- **Collecte de données** structurée dès le premier jour (événements, retours, satisfaction).

### Fonctionnalités futures
- Fournisseurs supplémentaires par API (Canal+, opérateurs internet, SBEE prépayé…).
- Famille `PREPAID` (solde de compteur prépayé, alerte de solde bas).
- Notes vocales : compréhension des messages vocaux et lecture du résumé à voix haute.
- Langues locales (fon, yoruba…).
- Statistiques de consommation.
- Abonnement payant par Mobile Money (FedaPay / KkiaPay).
- Offre « gestionnaire immobilier » (nombreux compteurs, tableau multi-locataires).
- Canaux de secours : SMS, email.

---

## 2. Décisions prises

| # | Décision | Raison |
|---|---|---|
| D1 | **Next.js + TypeScript** (et non Python / FastAPI) | Un seul langage pour l'interface, le bot et le worker ; écosystème d'UI premium (shadcn/ui) ; compétences existantes |
| D2 | **Worker séparé** (même code, autre processus) avec **pg-boss** | Les tâches quotidiennes et le bot exigent un processus permanent ; pg-boss stocke ses files dans PostgreSQL, sans Redis |
| D3 | **Hébergement sur VPS en Docker** (pas Vercel) | Processus worker permanent, coûts maîtrisés |
| D4 | **WhatsApp et web à égalité**, avec un noyau commun | Le public peu numérique utilise WhatsApp ; le web sert pour l'historique et la gestion |
| D5 | **Vérification du numéro par message au bot** | Prouve le numéro, ouvre la fenêtre de 24 h (accueil gratuit), le client a la conversation dans WhatsApp |
| D6 | **Quatre familles de services** : `BILLS`, `SUBSCRIPTION`, `PREPAID`, `MANUAL` | Tous les services n'ont pas la forme « facture » (ex. Canal+ = date d'expiration) |
| D7 | **Mode `MANUAL` inclus dans le MVP** | Rend le produit utile au-delà de SBEE / SONEB, et tout service est utilisable même sans API |
| D8 | **Compte de service partagé** (`ServiceAccount`) + table de suivi (`Follow`) | Une seule synchronisation par compteur, quel que soit le nombre de personnes qui le suivent |
| D9 | **Ajouter un fournisseur = aucune migration de base** | Les champs spécifiques vont dans des colonnes JSON validées par Zod |
| D10 | Nom : **Kpoda**, développé par **lk.corp solution** | « Kpɔn » (regarde, en fon) + « Da » (dashboard). Logo à définir |
| D11 | **Sécurité dès la conception** : chiffrement applicatif des champs sensibles, comptes d'équipe séparés avec double authentification, journal d'audit en ajout seul, Cloudflare | Données personnelles sensibles (qui habite où, consommation) ; confiance des clients |
| D12 | **Collecte large mais encadrée** : plan de suivi typé, consentements par finalité, pseudonymisation, durées de conservation | Faire des données un actif utilisable (amélioration, IA, études) et légal |
| D13 | **Back-office et service client intégrés** : boîte de réception, passage bot ↔ humain, rôles | Le contexte client complet à côté de la conversation ; un seul webhook WhatsApp |
| D14 | **Palette : « Indigo & Sable » en mode clair, « Nuit & Or » en mode sombre**, mode sombre dès le MVP | Confiance et chaleur le jour, rendu haut de gamme le soir. Contrastes vérifiés : ≥ 4,5:1 pour tout texte, ≥ 3:1 pour les bordures de champs |
| D15 | **Connexion par Google, par code email (6 chiffres) ou par WhatsApp**, avec des **sessions maison** et la bibliothèque **Arctic** pour Google | Chacun choisit ce qu'il connaît, sans mot de passe. Sessions maison plutôt qu'une solution toute faite : un client inscrit par WhatsApp peut n'avoir aucun email, les jetons sont hachés en base, et la vérification par message au bot est de toute façon spécifique. Le numéro WhatsApp vérifié reste nécessaire pour les rappels |
| D16 | **Partage des services avec les proches** (2026-12-13) : services choisis pour chaque proche, puis lecture seule dans son propre compte, après son accord | Un proche n'a pas à recevoir toutes les factures. Lecture seule, sans « J'ai payé » : ce bouton règle la facture pour tous ceux qui suivent le compteur. Une seule liste pour les rappels et la lecture. Détail : [pipeline.md](pipeline.md), étape 9 bis |
| D18 | **Partage dans les deux sens** (2026-12-14) : qui partage avec moi apparaît dans mes proches, et je peux partager en retour d'un bouton ; jamais d'office | Accepter de voir les factures de quelqu'un ne veut pas dire lui montrer les siennes. Le lien se voit des deux côtés, les factures seulement avec l'accord de chacun. Détail : [pipeline.md](pipeline.md), étape 9 bis, partie 3 |
| D19 | **Calendrier des échéances** (2026-12-19) : le mois jour par jour, sur le site, dans le bot et dans l'agenda du téléphone ; dates sûres, prévues (échéances manuelles qui reviennent) et estimées (SBEE, SONEB, réabonnement, d'après les mois précédents) | Savoir quand payer d'un coup d'œil, et voir venir les semaines chargées. Une estimation est toujours dite (« ≈ », pointillés) et jamais mise dans l'agenda du téléphone, où elle resterait fausse quand la vraie facture arrive à un autre jour. Rien n'est enregistré : tout est recalculé à chaque lecture. Détail : [pipeline.md](pipeline.md), ajout du 2026-12-19 |
| D20 | **Page de présentation « la troupe »** (2026-12-19) : factures en personnages, démonstrations qu'on touche (dates à retenir, un mois avec les rappels, profils, énergie sur l'année) | Notre public lit peu et doute des applications : il faut qu'il voie en quelques secondes ce que Kpoda change, sans jargon. Choisie parmi trois maquettes, avec le mois de démonstration de la deuxième. Aucune vraie donnée ; ni promesse d'officialité, ni paiement dans Kpoda. Détail : [pipeline.md](pipeline.md), ajout du 2026-12-19 bis |
| D21 | **Catégories personnelles relues dans les services** (2026-12-23) : les catégories créées dans « Autre échéance » sont reproposées à leur auteur, sans table nouvelle | Retrouver ses propres habitudes en un geste, sans rien stocker de plus ni rien montrer à l'équipe. Une liste enregistrée à part (catégories gardées même sans service, renommage) attendra une vraie demande. Détail : section 7.5 et [pipeline.md](pipeline.md), ajout du 2026-12-23 quater |
| D17 | **Notifications dans l'application** (2026-12-13) : cloche, puis notifications sur le téléphone, en plus de l'email et de WhatsApp ; réveil par la base hébergée en attendant le worker | Être prévenu ne doit dépendre ni d'un seul canal ni d'un seul serveur. La cloche lit les événements des échéances au lieu de les recopier : toujours à jour, et un service retiré en disparaît. Entre personnes (partage, ajout, réponse du service client), la notification part de l'action elle-même ; un refus ou un départ reste dans la cloche. Texte discret sur l'écran verrouillé, car un téléphone se voit. Détail : [pipeline.md](pipeline.md), étape 9 quater |

---

## 3. API découvertes

Les deux fournisseurs sont servis par **le même serveur** (développé par l'ASSI), sans authentification ni blocage géographique (testé depuis Google Colab).

| | SONEB | SBEE (postpayé) |
|---|---|---|
| Base | `https://soneb-api.service-public.bj` | `https://soneb-api.service-public.bj` |
| Chemin | `/soneb/subscriber/bill` | `/sbee/postpaid/bill` |
| Méthode | GET | GET |
| Paramètre | `subscriber=<REF>` | `subscriber=<REF>` |
| Format réf. | 12 chiffres + 2 lettres (ex. `987654321098AB`) | 12 chiffres + 2 lettres (ex. `123456789012AB`) |
| Clés JSON | minuscules | MAJUSCULES |
| Types | nombres | texte |
| Statut | ✅ validé (facture réelle lue le 2026-12-04) | ✅ validé (facture réelle lue le 2026-12-04) |

### Réponse SONEB
```json
{"result":[{"piecab":"FE800000000001","refeab":"987654321098AB","periab":202610,
"montab":6354,"soldab":6354,"dtliab":20261218,"nomaab":"NOM PRENOM   ","codrab":"001"}]}
```

### Réponse SBEE
```json
{"result":[{"PIECAB":"FE900000000001","MONTAB":"15230","SOLDAB":"15230",
"REFEAB":"123456789012AB","PERIAB":"202610","DTLIAB":"20261207","NOMAAB":"NOM PRENOM"}]}
```

### Dictionnaire des champs (après passage en minuscules)
| Champ | Sens | Format | Champ normalisé |
|---|---|---|---|
| `piecab` | N° de facture (identifiant unique) | texte | `externalId` |
| `refeab` | Référence abonné | texte | `reference` |
| `periab` | Période facturée | AAAAMM | `periodStart` |
| `montab` | Montant initial | FCFA | `amount` |
| `soldab` | Reste à payer | FCFA | `balance` |
| `dtliab` | Date limite | AAAAMMJJ ; vide ou 0 tant que le fournisseur ne l'a pas fixée (facture gardée sans date) | `dueDate` |
| `nomaab` | Nom du titulaire | texte (à nettoyer) | `holderName` |
| `codrab` | Code interne (SONEB seulement) | texte | `raw` |

### Points à vérifier (résultats du 2026-12-04)
- [x] Réponse pour une **référence inexistante** : HTTP 200, `{"result":[],"error":{"code":"SUBSCRIBER_NOT_EXIST","message":"…"}}`, chez SBEE comme chez SONEB. Une **référence mal formée** (lettres seules, 13 ou 15 caractères, paramètre absent) : HTTP 400, `{"statusCode":400,"code":"INVALID_SUBSCRIBER","message":"Compte abonné invalide"}`. Les minuscules sont acceptées. « Aucune facture » se distingue donc bien de « référence invalide » (champ `error`).
- [x] Réponse quand **toutes les factures sont payées** : supposée `{"result":[]}` sans `error` ; traitée ainsi (fixture `vide.json`). À confirmer sur un compte à jour. Les factures soldées éventuellement renvoyées (`soldab` = 0) sont ignorées.
- [x] Pré-remplissage des pages officielles : **impossible**. Ce sont des applications d'une seule page qui ne lisent aucun paramètre d'adresse. Kpoda affiche la référence avec un bouton « Copier » à côté du lien.
- [ ] Comportement en cas de nombreuses requêtes : non testé volontairement (pour ne pas charger un service public). Kpoda espace ses requêtes (`PROVIDER_MIN_INTERVAL_MS`, 2 s par hôte) et traite un HTTP 429 comme une indisponibilité.
- [x] SBEE joignable depuis le Bénin (poste de développement), même serveur que SONEB. Temps de réponse observés : de 0,2 à 6 s.
- [x] SBEE et SONEB : une facture réelle de chaque lue et normalisée par `pnpm kpoda sync <CODE> <référence>`.

Traduction des réponses, dans `src/core/providers/_service-public-bj/index.ts` :

| Réponse | Résultat |
|---|---|
| 200, `result` sans `error` | factures non soldées (liste vide = rien à payer) |
| 200 + `error.code = SUBSCRIBER_NOT_EXIST` | `InvalidReferenceError` (à corriger par la personne) |
| 200 + `error.code = SUBSCRIBER_HAS_NO_BILLS`, `result` vide | **rien à payer** : les échéances ouvertes passent « réglées » (constaté sur SBEE le 2026-12-08 ; avant, lu à tort comme une réponse inattendue, donc « indisponible ») |
| 400 + `code = INVALID_SUBSCRIBER` | `InvalidReferenceError` |
| 429, 5xx, délai dépassé, erreur réseau | `ProviderUnavailableError` (nouvel essai, rien ne change) |
| tout le reste (HTML, champ manquant, montant illisible, facture d'une autre référence) | `ProviderFormatError` (rien ne change, alerte) |

Le nom du titulaire et la référence ne sont **jamais** gardés dans `Due.raw` (non chiffré).

---

## 4. Principes d'architecture

1. **Un noyau, trois portes d'entrée** : l'interface web, le bot WhatsApp et le planificateur appellent les **mêmes cas d'usage** (`refreshAccount`, `getSummary`, `sendSummary`, `addService`…). Seul le déclencheur change.
2. **Le noyau ne connaît aucun fournisseur par son nom.** Le comportement dépend de la **famille** (`BILLS`, `SUBSCRIPTION`…), jamais du fournisseur. Aucun `if (provider === "CANALPLUS")` hors du dossier `providers/` ; une règle ESLint l'impose.
3. **Fournisseurs interchangeables** : chaque fournisseur est un dossier qui respecte un contrat unique et renvoie des données **normalisées**.
4. **Canaux interchangeables** : WhatsApp aujourd'hui, SMS ou email demain, derrière la même interface.
5. **Historique immuable** : on ne supprime jamais une échéance, on enregistre des **événements**.
6. **Échec ≠ paiement** : si l'API ne répond pas, on ne conclut **jamais** qu'une facture est payée.
7. **Séparation synchronisation / notification** : la synchronisation produit des événements, et un service distinct décide quoi envoyer, à qui et quand.
8. **Respect des serveurs publics** : débit limité, cache, étalement des appels.
9. **Configuration par variables d'environnement**, sans secret dans le code.
10. **Tests sur des réponses réelles anonymisées**, et un test de contrat commun à tous les fournisseurs.

```
   Interface web           Bot WhatsApp            Planificateur
 (bouton « Actualiser »)  (« Mes factures »)      (cron quotidien)
          │                      │                       │
          └──────────────┬───────┴───────────────────────┘
                         ▼
              Cas d'usage  (src/core/use-cases)
   refreshAccount · getSummary · sendSummary · addService · markPaid
                         │
        ┌────────────────┼──────────────────┐
        ▼                ▼                  ▼
  Fournisseurs     Moteurs par famille   Canaux
  (SBEE, SONEB,    (bills, subscription, (WhatsApp, plus tard
   Canal+…)         prepaid, manual)      SMS / email)
                         │
              PostgreSQL  (données + files pg-boss)
```

---

## 5. Stack technique

| Couche | Choix | Raison |
|---|---|---|
| Langage | **TypeScript** | Un seul langage partout |
| Framework | **Next.js (App Router)** | Pages, Server Actions, routes API (webhook) |
| UI | **Tailwind CSS v4 + shadcn/ui** | Composants accessibles et premium, entièrement personnalisables |
| Police | **Plus Jakarta Sans** (titres) + **Inter** (texte), via `next/font` | Lisibles, chiffres tabulaires pour les montants |
| ORM / migrations | **Prisma** | Schéma typé, migrations versionnées |
| Base de données | **PostgreSQL 16** | Fiable, JSONB pour les champs propres aux fournisseurs |
| Files / planification | **pg-boss** | Tâches, cron, priorités, tâches uniques (`singletonKey`), nouvelles tentatives, sans Redis |
| Validation | **Zod** | Formulaires, variables d'environnement, champs JSON des fournisseurs |
| Authentification | **Sessions maison** + **Arctic** (OAuth Google) | Google, code par email ou WhatsApp, sans mot de passe (décision D15) |
| Emails | **Brevo** (ou Resend), derrière une interface `EmailChannel` | Codes de connexion ; interface en français, SMS possible plus tard |
| Téléphones | **libphonenumber-js** | Format E.164 ; numéros béninois à 10 chiffres (préfixe 01) |
| HTTP | `fetch` natif + `AbortSignal.timeout` | Suffisant |
| WhatsApp | **WhatsApp Business Cloud API (Meta)** | Officielle, messages interactifs, webhooks |
| Paiement (plus tard) | FedaPay / KkiaPay | Mobile Money MTN / Moov / Celtiis |
| Tests | **Vitest** | Rapide, compatible TypeScript |
| Erreurs | Sentry | Alertes en cas de bug |
| Conteneurs | Docker + Docker Compose (ou Coolify) | Déploiement reproductible |
| Proxy / HTTPS | Caddy | Certificats automatiques |
| Hébergement | VPS 2 vCPU / 4 Go | Suffisant pour plusieurs milliers d'utilisateurs |

> Une application mobile reste possible plus tard : le noyau (`src/core`) ne dépend pas de Next.js, et une API REST peut être exposée par-dessus.

---

## 6. Structure du projet

> ✅ **Initialisée le 02/12/2026** : Next.js 16.5, Tailwind 4, shadcn/ui (Base UI), Prisma **7.10.1** (stable ; l'étiquette npm `latest` pointe vers une 8.0 candidate), migration initiale appliquée. Démarrage : voir le [README](../README.md).
> Le schéma de référence est désormais **`prisma/schema.prisma`** ; la section 8 en reste la description commentée.
> Écarts avec le plan initial : le back-office est un vrai segment `src/app/admin/` (et non un groupe de routes) ; Prisma 7 se configure dans `prisma.config.ts` et génère son client dans `src/generated/prisma/`.

```
kpoda/
├── prisma.config.ts                  # Prisma 7 : URL de la base, migrations, seed
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   └── seed.ts                       # catalogue des fournisseurs, données de démo
├── src/
│   ├── app/                          # Next.js : UNIQUEMENT de l'affichage
│   │   ├── (public)/                 # page d'accueil, CGU, confidentialité
│   │   ├── (public)/p/[token]/       # page de paiement
│   │   ├── (auth)/connexion/
│   │   ├── (auth)/bienvenue/         # parcours d'inscription
│   │   ├── (app)/accueil/            # tableau de bord
│   │   ├── (app)/services/           # liste + ajout
│   │   ├── (app)/services/[id]/      # détail + historique
│   │   ├── (app)/destinataires/
│   │   ├── (app)/parametres/         # dont « Mes appareils » et « Mes données »
│   │   ├── (app)/aide/               # FAQ + « Nous contacter »
│   │   ├── admin/                    # back-office ; admin.<domaine> est redirigé ici par proxy.ts
│   │   │   ├── page.tsx (vue d'ensemble)  utilisateurs/  fournisseurs/  notifications/
│   │   │   ├── support/              # boîte de réception
│   │   │   ├── donnees/  securite/  reglages/  taches/
│   │   └── api/
│   │       ├── webhooks/whatsapp/route.ts   # vérifie, enregistre, met en file, répond 200
│   │       └── health/route.ts
│   ├── core/                         # ← domaine pur : AUCUN import de Next.js ni de WhatsApp
│   │   ├── providers/
│   │   │   ├── contract.ts           # defineProvider, types, erreurs
│   │   │   ├── registry.ts           # une ligne par fournisseur
│   │   │   ├── _service-public-bj/   # base commune SBEE / SONEB
│   │   │   ├── sbee/                 # index.ts, fixtures/, sbee.test.ts
│   │   │   ├── soneb/
│   │   │   └── manual/               # LOYER, SCOLARITE, AUTRE…
│   │   ├── engines/                  # un moteur par famille
│   │   │   ├── bills.ts              # diff factures distantes / locales → événements
│   │   │   ├── subscription.ts
│   │   │   ├── prepaid.ts
│   │   │   └── manual.ts
│   │   ├── use-cases/                # refreshAccount, getSummary, sendSummary, addService, markPaid…
│   │   ├── notifications/            # regroupement, heures silencieuses, choix des destinataires
│   │   ├── analytics/                # plan de suivi typé (events.ts), track(), pseudonymes
│   │   ├── consent/                  # finalités, versions, vérifications
│   │   ├── security/                 # permissions (RBAC), assertCanAccess…, limites de débit
│   │   ├── support/                  # tickets, passage bot ↔ humain
│   │   └── format/                   # FCFA, dates, textes FR (messages.fr.ts)
│   ├── channels/
│   │   └── whatsapp/                 # client, templates, interactive, signature, webhook-parser
│   ├── bot/
│   │   ├── router.ts                 # message entrant → intention → flow
│   │   ├── intents.ts                # identifiants de boutons + mots-clés
│   │   ├── session.ts                # machine à états (BotSession)
│   │   └── flows/                    # menu, mes-factures, ajouter-service, payer, parametres…
│   ├── jobs/
│   │   ├── boss.ts                   # instance pg-boss
│   │   ├── schedule.ts               # crons
│   │   └── handlers/                 # sync-account, send-summary, dispatch-events…
│   ├── server/                       # Server Actions + requêtes pour l'interface
│   ├── components/
│   │   ├── ui/                       # shadcn
│   │   └── kpoda/                    # carte service, badge statut, montant, barre de navigation…
│   └── lib/                          # db, auth, env (Zod), logger (masquage), phone,
│                                     # crypto/ (AES-GCM, HMAC, extension Prisma de chiffrement)
├── worker.ts                         # point d'entrée du conteneur worker
├── tests/
│   ├── core/                         # moteurs testés avec un FakeProvider
│   ├── providers/contract.test.ts    # test de contrat commun à tous les fournisseurs
│   └── bot/                          # scénarios de conversation
├── Dockerfile
├── docker-compose.yml
├── Caddyfile
├── .env.example
└── package.json
```

---

## 7. Familles de services et couche fournisseurs

### 7.1 Les quatre familles

| Famille | Exemples | Ce qu'on suit | Événements | Rappels |
|---|---|---|---|---|
| `BILLS` (postpayé) | SBEE, SONEB, internet facturé | Liste des factures impayées | appeared, partially_paid, settled, reopened | Nouvelle facture, J-3, réglée |
| `SUBSCRIPTION` | Canal+, box internet, forfaits | Formule et date d'expiration | expiring, expired, renewed | J-7, J-3, J-1, expiré |
| `PREPAID` (futur) | SBEE prépayé | Solde, recharges | low_balance, topped_up | Solde bas |
| `MANUAL` | Loyer, scolarité, tontine, service sans API | Montant + échéance saisis par le client | created, due_soon, overdue, settled | J-3, jour J, retard |

Un fournisseur appartient à une famille. **Ajouter un fournisseur ne touche jamais au noyau** ; ajouter une famille (rare) le touche.

Un fournisseur `MANUAL` peut évoluer : le jour où une API existe, on lui ajoute une fonction `fetch` et on change sa famille. Les comptes existants passent alors en automatique.

### 7.2 Le contrat d'un fournisseur

```ts
// src/core/providers/contract.ts
export type ProviderKind = "BILLS" | "SUBSCRIPTION" | "PREPAID" | "MANUAL";

export type ProviderField = {
  key: string;                 // "reference", "subscriberNumber"
  label: string;               // « Référence abonné »
  hint: string;                // « 12 chiffres + 2 lettres, case « Numéro d'abonné » de votre facture »
  help?: { text: string; caution?: string; image?: { src: string; width: number; height: number; alt: string } };
                               // « Où trouver ? » : facture d'EXEMPLE, valeur encadrée en rouge (public/aide)
  inputMaxLength?: number;     // saisie plus longue que la valeur finale (points SBEE, lien CanalBox)
  pattern?: RegExp;
  normalize?: (v: string) => string;
  botQuestion: string;         // question posée par le bot
};

export type NormalizedDue = {
  externalId: string;          // n° de facture, ou "renew-2027-01-15"
  type: "BILL" | "RENEWAL" | "TOPUP" | "MANUAL";
  title?: string;
  periodStart?: Date;
  periodEnd?: Date;
  amount?: number;             // XOF
  balance?: number;
  dueDate?: Date;
  data?: Record<string, unknown>;
  raw?: unknown;
};

export type FetchResult = {
  holderName?: string;
  state?: Record<string, unknown>;   // formule, date d'expiration, solde…
  dues: NormalizedDue[];             // pour BILLS : uniquement les NON SOLDÉES
};

export type ProviderDefinition = {
  code: string;                // "SBEE"
  label: string;               // « SBEE – Électricité »
  shortLabel: string;          // « SBEE »
  kind: ProviderKind;
  category: "electricity" | "water" | "tv" | "internet" | "housing" | "school" | "other";
  icon: string;                // emoji, utilisé aussi dans WhatsApp
  fields: ProviderField[];     // génèrent le formulaire web ET les questions du bot
  referenceKey: (ids: Record<string, string>) => string;
  fetch?: (ids: Record<string, string>, ctx: ProviderContext) => Promise<FetchResult>;
  display?: (account: AccountView) => { label: string; value: string }[];
  paymentLink?: (ids: Record<string, string>) => string;
  reminders?: { daysBefore: number[] };
  stateSchema?: ZodSchema;     // valide ServiceAccount.state
  dueDataSchema?: ZodSchema;   // valide Due.data
  version: string;             // enregistrée dans SyncRun
};

export class ProviderUnavailable extends Error {}     // panne, timeout : on ne touche à rien
export class ProviderFormatChanged extends Error {}   // réponse inattendue : alerte admin
export class InvalidReference extends Error {}        // référence inconnue
```

`ProviderContext` fournit au fournisseur un `fetch` déjà limité en débit, avec timeout et journalisation. Le fournisseur ne gère ni la base ni les files.

### 7.3 Base commune service-public.bj (SBEE / SONEB)

```ts
// src/core/providers/_service-public-bj/index.ts
export function servicePublicBJ(opts: {
  code: string; label: string; shortLabel: string; icon: string;
  category: "electricity" | "water"; path: string; paymentUrl: string;
}): ProviderDefinition {
  return {
    ...opts,
    kind: "BILLS",
    version: "1.0.0",
    fields: [{
      key: "reference",
      label: "Référence abonné",
      hint: "12 chiffres + 2 lettres, ex. 987654321098AB",
      help: opts.help,             // texte et facture d'exemple propres à chaque fournisseur
      pattern: /^\d{12}[A-Z]{2}$/,
      normalize: (v) => v.replace(/[\s.-]+/g, "").toUpperCase(),
      botQuestion: `Envoyez-moi votre référence ${opts.shortLabel} (12 chiffres + 2 lettres, ${opts.whereOnBill}) ${opts.icon}`,
    }],
    referenceKey: (ids) => ids.reference,
    paymentLink: () => opts.paymentUrl,

    async fetch(ids, ctx) {
      const url = `https://soneb-api.service-public.bj${opts.path}?subscriber=${encodeURIComponent(ids.reference)}`;
      const res = await ctx.http(url);                    // timeout, débit, erreurs réseau → ProviderUnavailable
      if (res.status >= 500) throw new ProviderUnavailable(`HTTP ${res.status}`);
      if (res.status !== 200) throw new ProviderFormatChanged(`HTTP ${res.status}`);

      const body = await res.json().catch(() => null);
      if (!body || !Array.isArray(body.result)) throw new ProviderFormatChanged("Réponse inattendue");

      const dues = body.result.map(normalizeItem).filter((d) => (d.balance ?? 0) > 0);
      return { holderName: dues[0]?.data?.holderName as string | undefined, dues };
    },
  };
}

function normalizeItem(item: Record<string, unknown>): NormalizedDue {
  const f = Object.fromEntries(Object.entries(item).map(([k, v]) => [k.toLowerCase(), v]));
  const per = String(f.periab ?? "");
  const lim = String(f.dtliab ?? "");
  if (!f.piecab || per.length !== 6) throw new ProviderFormatChanged("Champ manquant ou invalide");
  const periodStart = new Date(Date.UTC(+per.slice(0, 4), +per.slice(4, 6) - 1, 1));
  return {
    externalId: String(f.piecab).trim(),
    type: "BILL",
    periodStart,
    amount: Number(f.montab),
    balance: Number(f.soldab),
    dueDate: lim.length === 8 ? new Date(Date.UTC(+lim.slice(0, 4), +lim.slice(4, 6) - 1, +lim.slice(6, 8))) : undefined,
    data: { holderName: String(f.nomaab ?? "").trim() || undefined },
    raw: item,
  };
}
```

### 7.4 Registre

```ts
// src/core/providers/registry.ts
import { servicePublicBJ } from "./_service-public-bj";
import { manualProviders } from "./manual";

export const providers: ProviderDefinition[] = [
  servicePublicBJ({ code: "SBEE", label: "SBEE – Électricité", shortLabel: "SBEE", icon: "💡",
    category: "electricity", path: "/sbee/postpaid/bill",
    paymentUrl: "https://sbee.service-public.bj/sbee/info" }),
  servicePublicBJ({ code: "SONEB", label: "SONEB – Eau", shortLabel: "SONEB", icon: "💧",
    category: "water", path: "/soneb/subscriber/bill",
    paymentUrl: "https://soneb.service-public.bj/soneb/info" }),
  ...manualProviders,          // LOYER 🏠, SCOLARITE 🎒, TONTINE 🤝, AUTRE 📌
  // canalPlus,                // ← futur : une ligne
];

export const getProvider = (code: string) => {
  const p = providers.find((p) => p.code === code);
  if (!p) throw new Error(`Fournisseur inconnu : ${code}`);
  return p;
};
```

Au démarrage, le registre est **synchronisé avec la table `Provider`** (création des nouveaux codes en `BETA`). L'administrateur active, désactive ou réordonne les fournisseurs depuis l'admin, sans redéploiement.

### 7.5 Fournisseurs manuels

```ts
// src/core/providers/manual/index.ts
const manual = (code: string, label: string, icon: string, category: ProviderDefinition["category"], before: ProviderField[] = []) =>
  ({
    code, label, shortLabel: label, icon, category, kind: "MANUAL", version: "1.0.0",
    fields: [...before,
             { key: "name", label: "Nom", hint: "Vous le verrez dans votre liste et dans les rappels",
               botQuestion: "Comment voulez-vous appeler cette échéance ? (ex. Loyer maison)" }],
    referenceKey: () => crypto.randomUUID(),   // un compte manuel n'est jamais partagé automatiquement
  }) satisfies ProviderDefinition;

export const manualProviders = [
  manual("LOYER", "Loyer", "🏠", "housing"),
  manual("SCOLARITE", "Scolarité", "🎒", "school"),
  manual("TONTINE", "Tontine", "🤝", "other"),
  manual("ABONNEMENT", "Abonnement", "🔁", "subscription"), // télé, internet… sans API
  manual("AUTRE", "Autre échéance", "📌", "other", [CATEGORY]), // catégorie facultative, avec suggestions
];
```

**Un seul nom (2026-12-14).** Une échéance saisie à la main n'a qu'un nom, celui qu'on lit partout ; il se change dans « Réglages de ce service », et les échéances déjà créées suivent. Le second nom facultatif ne reste que pour SBEE, SONEB et CanalBox, où la référence ne dit rien.

**« Autre échéance » : une catégorie, puis un nom.** Exemple : « Location véhicule », puis « Toyota de Koffi ». La catégorie est facultative : une suggestion à toucher, ou un texte libre de 30 caractères. Elle remplace « Autre échéance » à l'écran, dans les filtres, les statistiques et le résumé. Elle est chiffrée avec les identifiants du compte. Le bot pose la même question, avec une liste et « Passer ».

**Vos catégories (2026-12-23).** Les catégories qu'une personne a créées sont gardées pour elle : sur « Ajouter un service », une tuile par catégorie sous « Vos catégories » (icône devinée d'après les mots, nombre de services suivis) ouvre le formulaire avec la catégorie déjà remplie ; et ses catégories passent en tête des suggestions, ici et dans « Réglages de ce service ». Rien de nouveau n'est enregistré : la liste est relue dans ses propres services « Autre échéance » (doublons réunis malgré majuscules et accents, 8 au plus, les plus utilisées d'abord). Le lien porte un numéro, jamais le texte. Côté équipe, rien ne change : ces services restent des « Autre échéance », catégorie chiffrée. Limite acceptée : retirer le dernier service d'une catégorie la fait disparaître. Une liste enregistrée à part ne viendra que si les utilisateurs la demandent (D21).

Le montant, la date et la récurrence (« le 5 de chaque mois ») sont stockés dans `ManualSchedule` (section 8). Le moteur `manual` génère chaque `Due` à son échéance.

### 7.6 Exemple futur : Canal+

```ts
export const canalPlus = defineProvider({
  code: "CANALPLUS", label: "Canal+", shortLabel: "Canal+", kind: "SUBSCRIPTION",
  category: "tv", icon: "📺", version: "1.0.0",
  fields: [{ key: "subscriberNumber", label: "Numéro d'abonné", hint: "Au dos de votre carte",
             pattern: /^\d{14}$/, botQuestion: "Envoyez-moi votre numéro d'abonné Canal+ 📺" }],
  referenceKey: (ids) => ids.subscriberNumber,
  async fetch(ids, ctx) { /* → { state: { formula, expiresAt }, dues: [{ type: "RENEWAL", … }] } */ },
  display: (a) => [
    { label: "Formule", value: String(a.state?.formula ?? "—") },
    { label: "Expire le", value: formatDate(a.state?.expiresAt) },
  ],
  reminders: { daysBefore: [7, 3, 1] },
});
```

> Si Canal+ n'expose pas d'API exploitable, on lance quand même le service en `MANUAL` : le client saisit sa formule et sa date d'expiration et reçoit les mêmes rappels.

### 7.7 Premier abonnement automatique : CanalBox (étape 7 bis, 2026-12-05)

CanalBox (internet par fibre) n'a pas d'API publique. Sa **page de réabonnement**, hébergée par la plateforme de paiement pawaPay (`https://canalbox.ppay.link/<code>`), contient toutes les informations dans une ligne de script `var globalData = {…}` : date de fin (`user.endDate`), état (`user.status` : Active / Inactive), formule (`user.previousOffer`, `offers`), prix d'un mois (`currentAmount.amount`), nom masqué (`user.name`).

- Code : `src/core/providers/canalbox/`. Le JSON est extrait puis **vérifié champ par champ** (Zod), jamais exécuté.
- Code inconnu : la page répond 200 avec `var errorType = "VERIFY_ERROR_WRONG_BOX_NO"` → « référence introuvable ».
- La page doit concerner le box demandé (`user.boxNumber` se termine par le code) ; la devise doit être le FCFA.
- La personne peut taper le code ou **coller le lien entier** ; la casse saisie est gardée pour l'adresse, la clé de compte l'ignore.
- **Données personnelles** : la page donne aussi le nom complet (`currentAmount.accountName`) : il n'est **jamais lu**. Le code donne accès à la page et au paiement : chiffré en base, jamais dans un message ni dans les journaux.
- Le bouton « Renouveler » mène directement à cette page (paiement Mobile Money déjà rempli).
- Fragilité : page non officielle, qui peut changer sans préavis. Un format inattendu ne modifie rien et alerte l'équipe (« fournisseur en panne »). Une lecture par jour et par box.

---

## 8. Modèle de données (Prisma)

Principes :
- **`ServiceAccount`** est le compteur ou l'abonnement **réel**, partagé entre tous ceux qui le suivent. **`Follow`** relie un utilisateur à un compte, avec son propre libellé. Le nom `Subscription` est évité pour ne pas le confondre avec la famille `SUBSCRIPTION`.
- **`Due`** (« échéance ») représente tout ce qui est à payer ou à renouveler : facture, réabonnement, loyer…
- Les particularités des fournisseurs vont dans `identifiers`, `state` et `data` (JSON), **validés par les schémas Zod du fournisseur** : ajouter un fournisseur ne demande aucune migration.
- `DueEvent.type` est un texte validé dans le code (pas un enum de la base) : un nouveau type d'événement ne demande pas de migration.
- **Champs chiffrés** (marqués `🔒`) : chiffrés par l'application (AES-256-GCM) via une extension du client Prisma. La recherche passe par une **empreinte HMAC** (`phoneHash`, `addressHash`, `referenceKey`). Détails : [securite.md](securite.md).
- Les tables **AuditLog** et **AnalyticsEvent** sont en **ajout seul** (aucun droit `UPDATE` / `DELETE` pour l'application).

```prisma
// ─────────────────────────── Utilisateurs et destinataires ───────────────────────────
model User {
  id              String    @id @default(cuid())
  phone           String                       // 🔒 E.164, ex. +2290197000000
  phoneHash       String    @unique            // HMAC du numéro, pour la recherche
  phoneVerifiedAt DateTime?
  displayName     String?
  commune         String?                      // liste fermée (analytics géographiques)
  householdType   String?                      // single, family, owner, manager
  acquisitionSource String?                    // utm, parrainage, « comment nous avez-vous connu »
  referralCode    String?   @unique
  referredById    String?
  status          String    @default("active") // active, suspended
  locale          String    @default("fr")
  timezone        String    @default("Africa/Porto-Novo")
  reminderDay     Int       @default(25)       // 1 à 28
  reminderHour    Int       @default(8)        // 6 à 21
  plan            String    @default("free")
  role            String    @default("user")   // user, tester (l'équipe a ses propres comptes : StaffUser)
  signupChannel   String    @default("web")    // web, whatsapp
  onboardedAt     DateTime?
  createdAt       DateTime  @default(now())
  deletedAt       DateTime?

  contacts        Contact[]
  follows         Follow[]
  preferences     NotificationPreference[]
  notifications   Notification[]
  sessions        Session[]
  consents        ConsentRecord[]
  tickets         SupportTicket[]
  feedbacks       Feedback[]
}

model Contact {                                // destinataires (le titulaire en fait partie : « Moi »)
  id          String        @id @default(cuid())
  userId      String
  user        User          @relation(fields: [userId], references: [id], onDelete: Cascade)
  channel     String        @default("whatsapp")   // whatsapp, sms, email
  address     String                               // 🔒 +229…, email…
  addressHash String                               // HMAC, pour la recherche et l'unicité
  label       String?                              // « Moi », « Mon épouse »
  status      ContactStatus @default(PENDING)
  consentAt   DateTime?
  createdAt   DateTime      @default(now())
  @@unique([userId, channel, addressHash])
}
enum ContactStatus { PENDING ACTIVE DECLINED STOPPED }

// ─────────────────────────── Catalogue des fournisseurs ───────────────────────────
model Provider {
  code       String         @id                // "SBEE", "SONEB", "LOYER", "CANALPLUS"
  kind       ProviderKind
  category   String
  label      String
  status     ProviderStatus @default(BETA)
  sortOrder  Int            @default(0)
  config     Json?                              // réglages modifiables sans déploiement
  accounts   ServiceAccount[]
}
enum ProviderKind   { BILLS SUBSCRIPTION PREPAID MANUAL }
enum ProviderStatus { ACTIVE BETA DISABLED }   // BETA : visible des testeurs et admins seulement

// ─────────────────────────── Comptes de service ───────────────────────────
model ServiceAccount {
  id             String        @id @default(cuid())
  providerCode   String
  provider       Provider      @relation(fields: [providerCode], references: [code])
  referenceKey   String                         // HMAC de la clé canonique calculée par le fournisseur
  identifiers    String                         // 🔒 JSON chiffré : { reference } / { subscriberNumber } / { name }
  holderName     String?                        // 🔒
  state          Json?                          // propre au fournisseur (formule, expiration, solde…)
  status         AccountStatus @default(ACTIVE)
  lastSyncedAt   DateTime?
  lastSyncStatus String?                        // ok, unavailable, format_error, invalid
  nextSyncAt     DateTime?
  unfollowedAt   DateTime?                      // plus personne ne le suit : effacé 30 jours après
  createdAt      DateTime      @default(now())

  dues           Due[]
  follows        Follow[]
  syncRuns       SyncRun[]
  schedule       ManualSchedule?
  @@unique([providerCode, referenceKey])
  @@index([status, nextSyncAt])
}
enum AccountStatus { ACTIVE PAUSED INVALID }

model Follow {                                  // qui suit quel compte
  id               String         @id @default(cuid())
  userId           String
  user             User           @relation(fields: [userId], references: [id], onDelete: Cascade)
  serviceAccountId String
  serviceAccount   ServiceAccount @relation(fields: [serviceAccountId], references: [id], onDelete: Cascade)
  label            String?                       // « Maison Calavi », « Chez maman »
  role             String         @default("owner")   // owner, viewer
  muted            Boolean        @default(false)
  createdAt        DateTime       @default(now())
  @@unique([userId, serviceAccountId])
}

model ManualSchedule {                          // récurrence d'une échéance manuelle
  id               String         @id @default(cuid())
  serviceAccountId String         @unique
  serviceAccount   ServiceAccount @relation(fields: [serviceAccountId], references: [id], onDelete: Cascade)
  amount           Int?
  frequency        String                        // once, monthly, quarterly, yearly
  dayOfMonth       Int?                          // 1 à 28
  nextDueDate      DateTime
  endsAt           DateTime?
}

// ─────────────────────────── Échéances et historique ───────────────────────────
model Due {
  id               String         @id @default(cuid())
  serviceAccountId String
  serviceAccount   ServiceAccount @relation(fields: [serviceAccountId], references: [id], onDelete: Cascade)
  externalId       String                        // n° facture / "renew-2027-01-15" / "manual-2026-12"
  type             DueType
  source           String         @default("api")   // api, manual
  title            String?
  periodStart      DateTime?
  periodEnd        DateTime?
  amount           Int?                          // XOF, sans décimales
  balance          Int?
  currency         String         @default("XOF")
  dueDate          DateTime?
  status           DueStatus      @default(OPEN)
  data             Json?
  raw              Json?
  firstSeenAt      DateTime       @default(now())
  lastSeenAt       DateTime       @default(now())
  settledAt        DateTime?
  settledBy        String?                       // api (détecté), user (déclaré « J'ai payé »)

  events           DueEvent[]
  @@unique([serviceAccountId, externalId])
  @@index([serviceAccountId, status])
  @@index([status, dueDate])
}
enum DueType   { BILL RENEWAL TOPUP MANUAL }
enum DueStatus { OPEN PARTIAL SETTLED EXPIRED CANCELLED }

model DueEvent {                                // journal immuable
  id          String    @id @default(cuid())
  dueId       String
  due         Due       @relation(fields: [dueId], references: [id], onDelete: Cascade)
  type        String                            // appeared, partially_paid, settled, reopened,
                                                // due_soon, overdue, expiring, expired, renewed…
  before      Json?
  after       Json?
  dedupeKey   String?   @unique                 // ex. "<dueId>:due_soon:3", évite les doublons de rappel
  occurredAt  DateTime  @default(now())
  notifiedAt  DateTime?
  @@index([notifiedAt])
}

model SyncRun {                                 // santé des API
  id               String          @id @default(cuid())
  serviceAccountId String?
  serviceAccount   ServiceAccount? @relation(fields: [serviceAccountId], references: [id], onDelete: Cascade)
  providerCode     String
  providerVersion  String
  trigger          String                       // schedule, user_web, user_whatsapp, admin
  startedAt        DateTime        @default(now())
  durationMs       Int?
  status           String                       // ok, unavailable, format_error, invalid
  duesCount        Int?
  error            String?
  @@index([providerCode, startedAt])
}

// ─────────────────────────── Notifications ───────────────────────────
model NotificationPreference {
  userId     String
  user       User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  eventType  String                             // monthly_summary, new_due, settled, due_soon, expiring
  enabled    Boolean @default(true)
  @@id([userId, eventType])
}

model Notification {
  id                String    @id @default(cuid())
  userId            String
  user              User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  contactId         String?
  eventType         String
  channel           String
  kind              String                      // template, freeform, interactive
  template          String?
  payload           Json?
  status            String    @default("queued")   // queued, sent, delivered, read, failed
  providerMessageId String?   @unique
  error             String?
  createdAt         DateTime  @default(now())
  sentAt            DateTime?
}

model PaymentLink {                             // /p/<token>
  token            String   @id                  // aléatoire, court
  serviceAccountId String
  dueId            String?
  createdAt        DateTime @default(now())
  expiresAt        DateTime
}

// ─────────────────────────── WhatsApp et authentification ───────────────────────────
model BotSession {                              // machine à états de la conversation
  phoneHash    String   @id
  mode         String   @default("bot")         // bot, human (conversation reprise par un conseiller)
  state        String                           // idle, add_service:choose_provider, add_service:field:reference…
  context      Json?
  windowEndsAt DateTime?                        // fin de la fenêtre de 24 h
  updatedAt    DateTime @updatedAt
  expiresAt    DateTime
}

model Message {                                 // toutes les conversations WhatsApp (bot ET humain)
  id           String    @id @default(cuid())
  waMessageId  String?   @unique                // idempotence du webhook
  userId       String?
  phoneHash    String?                          // vide pour un échange fait sur le site
  direction    String                           // in, out
  author       String                           // user, bot, staff
  staffId      String?
  ticketId     String?
  kind         String                           // text, interactive, button_reply, template, audio…
  body         String?                          // 🔒 contenu (supprimé après 12 mois)
  intent       String?                          // intention reconnue (conservée pour l'analytics)
  status       String?                          // sent, delivered, read, failed (messages sortants)
  createdAt    DateTime  @default(now())
  processedAt  DateTime?
  @@index([phoneHash, createdAt])
  @@index([ticketId])
}

model AuthToken {
  id         String    @id @default(cuid())
  kind       String                             // wa_verify, otp, magic_link, contact_invite
  phoneHash  String                             // empreinte HMAC du numéro
  codeHash   String
  expiresAt  DateTime
  attempts   Int       @default(0)
  usedAt     DateTime?
  @@index([phoneHash, kind])
}

model Session {
  id         String   @id @default(cuid())
  tokenHash  String   @unique                   // le jeton du cookie n'est jamais stocké en clair
  userId     String
  user       User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  device     String?                            // « Android · Chrome », pour « Mes appareils »
  ipHash     String?
  lastSeenAt DateTime @default(now())
  expiresAt  DateTime
  createdAt  DateTime @default(now())
}

// ─────────────────────────── Consentements et données ───────────────────────────
model ConsentRecord {                           // historique : qui a accepté quoi, quand, sur quelle version
  id         String   @id @default(cuid())
  userId     String
  user       User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  purpose    String                             // terms, privacy, analytics, model_training, marketing
  version    String                             // version du texte affiché
  granted    Boolean
  channel    String                             // web, whatsapp
  createdAt  DateTime @default(now())
  @@index([userId, purpose, createdAt])
}

model AnalyticsEvent {                          // ajout seul, partitionnée par mois
  id         String   @id @default(cuid())
  name       String                             // déclaré dans src/core/analytics/events.ts
  occurredAt DateTime @default(now())
  source     String                             // web, whatsapp, worker, admin
  subjectId  String?                            // pseudonyme (HMAC) ; null si l'utilisateur s'est opposé
  sessionId  String?
  properties Json
  context    Json?                              // version de l'app, appareil, commune
  @@index([name, occurredAt])
  @@index([subjectId, occurredAt])
}

model Feedback {                                // NPS, satisfaction, suggestions
  id         String   @id @default(cuid())
  userId     String?
  user       User?    @relation(fields: [userId], references: [id], onDelete: SetNull)
  type       String                             // nps, csat, suggestion
  score      Int?
  comment    String?
  context    Json?                              // ticketId, écran, campagne…
  createdAt  DateTime @default(now())
}

model DataRequest {                             // droits des personnes
  id          String    @id @default(cuid())
  userId      String
  type        String                            // export, deletion, rectification
  origin      String    @default("self")        // self : par la personne ; staff : enregistrée par l'équipe
  status      String    @default("pending")     // pending, done, rejected
  createdAt   DateTime  @default(now())
  completedAt DateTime?
  handledBy   String?                           // membre de l'équipe qui l'a traitée
}

// ─────────────────────────── Équipe, audit, support ───────────────────────────
model StaffUser {                               // comptes de l'équipe, séparés des clients
  id           String    @id @default(cuid())
  email        String    @unique
  name         String
  role         StaffRole
  mfaSecret    String?                          // 🔒 TOTP (ou passkeys dans une table dédiée)
  active       Boolean   @default(true)
  lastLoginAt  DateTime?
  createdAt    DateTime  @default(now())
  sessions     StaffSession[]
  tickets      SupportTicket[]
}
enum StaffRole { SUPER_ADMIN ADMIN SUPPORT ANALYST FINANCE }

model StaffSession {
  id         String    @id @default(cuid())
  tokenHash  String    @unique
  staffId    String
  staff      StaffUser @relation(fields: [staffId], references: [id], onDelete: Cascade)
  ipHash     String?
  expiresAt  DateTime                           // 8 h
  createdAt  DateTime  @default(now())
}

model AuditLog {                                // ajout seul (aucun UPDATE / DELETE)
  id         String   @id @default(cuid())
  actorType  String                             // staff, user, system
  actorId    String?
  action     String                             // user.view, user.reveal_phone, user.impersonate, data.export…
  targetType String?
  targetId   String?
  reason     String?                            // obligatoire pour les actions sensibles de l'équipe
  ipHash     String?
  metadata   Json?
  createdAt  DateTime @default(now())
  @@index([targetType, targetId])
  @@index([actorType, actorId, createdAt])
}

model SupportTicket {
  id              String     @id @default(cuid())
  userId          String?
  user            User?      @relation(fields: [userId], references: [id], onDelete: SetNull)
  channel         String                        // whatsapp, web, email
  status          String     @default("open")   // open, pending_user, resolved
  priority        String     @default("normal")
  category        String?                       // reference_not_found, bill_not_updated, false_settled, payment, bug…
  subject         String?
  assigneeId      String?
  assignee        StaffUser? @relation(fields: [assigneeId], references: [id])
  createdAt       DateTime   @default(now())
  firstResponseAt DateTime?
  resolvedAt      DateTime?
  csat            Int?                          // satisfaction : 5 (👍) ou 1 (👎)
  waitingSince    DateTime?  @default(now())    // le client attend depuis… ; vide quand l'équipe a répondu
  slaAlertedAt    DateTime?                     // équipe déjà prévenue de cette attente (support-sla)
  notes           TicketNote[]
  @@index([status, createdAt])
  @@index([userId, createdAt])
  @@index([assigneeId, status])
}

model TicketNote {                              // notes internes, invisibles du client
  id        String        @id @default(cuid())
  ticketId  String
  ticket    SupportTicket @relation(fields: [ticketId], references: [id], onDelete: Cascade)
  staffId   String
  noteText  String                              // 🔒 note interne
  createdAt DateTime      @default(now())
  @@index([ticketId, createdAt])
}

model CannedResponse {                          // réponses types
  id        String   @id @default(cuid())
  title     String
  body      String
  tags      String[]
  updatedAt DateTime @updatedAt
}

// ─────────────────────────── Système ───────────────────────────
model SystemSetting {                           // réglages et fonctions activables sans déploiement
  key        String   @id
  value      Json
  updatedBy  String?
  updatedAt  DateTime @updatedAt
}

model RateLimitBucket {
  key        String   @id                       // ex. "otp:phone:<hash>", "preview:user:<id>"
  count      Int
  resetAt    DateTime
}

model BlockedIdentity {
  id         String    @id @default(cuid())
  type       String                             // phone, ip
  valueHash  String
  reason     String
  until      DateTime?
  createdAt  DateTime  @default(now())
  @@unique([type, valueHash])
}
```

> **Évolution faite à l'étape 3 de la [pipeline](pipeline.md)** (connexion Google / email / WhatsApp, décision D15) — `prisma/schema.prisma` fait foi :
> - `User` : `phone` et `phoneHash` deviennent facultatifs tant que le numéro n'est pas vérifié ; ajout de `email` 🔒, `emailHash` (unique) et `emailVerifiedAt`. Une adresse ou un numéro n'est enregistré qu'une fois **prouvé**.
> - Nouveau modèle `AuthIdentity` : une ligne par méthode de connexion rattachée au compte (`google`, `email`, `whatsapp`), avec l'empreinte HMAC de l'identifiant (identifiant Google, email ou numéro) ; unique par couple (méthode, empreinte).
> - `AuthToken` : `phoneHash` devient `targetHash` + `channel` (`whatsapp`, `email`), avec `target` 🔒 (adresse ou numéro), `browserHash`, `device`, `userId` et `confirmedAt` pour la connexion par message WhatsApp.
> - `Session` : ajout de `method` (page « Mes appareils »).
> - `StaffUser.email` devient `workEmail`, et `TicketNote.body` / `CannedResponse.body` deviennent `text` : un champ chiffré est reconnu par son **nom seul**, qui ne doit exister dans aucun autre modèle (vérifié par un test).

### Historique partagé
Comme un `ServiceAccount` est partagé, un nouvel abonné à un compteur déjà suivi voit l'historique existant. Proposition : afficher au maximum les **6 derniers mois** antérieurs à son inscription (décision ouverte, section 21). Les comptes `MANUAL` ne sont jamais partagés automatiquement.

---

## 9. Moteurs de suivi (cycle de vie des échéances)

Chaque moteur est une **fonction pure** : `(état local, résultat distant, maintenant) → { mises à jour, événements }`. Il est testé sans base de données ni réseau.

### 9.1 `BILLS` (SBEE, SONEB…)

```
            apparaît dans l'API
                   │
                   ▼
              ┌─────────┐  solde diminue  ┌─────────┐
              │  OPEN   ├────────────────►│ PARTIAL │
              └────┬────┘                 └────┬────┘
                   │ disparaît de l'API        │ disparaît
                   │ (sync réussie)            │
                   ▼                           ▼
              ┌────────────────────────────────────┐
              │              SETTLED               │
              └─────────────────┬──────────────────┘
                                │ réapparaît
                                ▼
                         reopened → OPEN
```

```ts
// src/core/engines/bills.ts (logique simplifiée)
export function diffBills(local: DueRow[], remote: NormalizedDue[], now: Date): EngineResult {
  const remoteById = new Map(remote.map((d) => [d.externalId, d]));
  const localById = new Map(local.map((d) => [d.externalId, d]));
  const out = new EngineResult();

  for (const rd of remote) {
    const ld = localById.get(rd.externalId);
    if (!ld) { out.create(rd); out.event(rd.externalId, "appeared", null, rd.balance); continue; }
    if (ld.status === "SETTLED") {
      out.update(ld, { status: "OPEN", settledAt: null, settledBy: null });
      out.event(ld.externalId, "reopened", 0, rd.balance);
    } else if ((rd.balance ?? 0) < (ld.balance ?? 0)) {
      out.update(ld, { status: "PARTIAL" });
      out.event(ld.externalId, "partially_paid", ld.balance, rd.balance);
    }
    out.update(ld, { balance: rd.balance, lastSeenAt: now, raw: rd.raw });
  }

  for (const ld of local) {
    if ((ld.status === "OPEN" || ld.status === "PARTIAL") && !remoteById.has(ld.externalId)) {
      out.update(ld, { status: "SETTLED", balance: 0, settledAt: now, settledBy: "api" });
      out.event(ld.externalId, "settled", ld.balance, 0);
    }
  }
  return out;
}
```

« En retard » n'est **pas** un état stocké : il est calculé (`dueDate < aujourd'hui` et statut ≠ `SETTLED`).

### 9.2 `SUBSCRIPTION` (Canal+, box…)
- L'état du compte contient `expiresAt` (et `formula`, `speed`, `amount`, `active`).
- Une échéance `RENEWAL` d'identifiant `renew-<date d'expiration>` est ouverte pour chaque période.
- Si `expiresAt` avance → l'ancienne échéance passe en `SETTLED`, événement `renewed`, puis une nouvelle échéance est ouverte.
- Si aujourd'hui > `expiresAt` sans renouvellement → `EXPIRED`, événement `expired`.
- Les rappels `expiring` (J-7, J-3, J-1 et le jour J) sont produits par la tâche quotidienne, avec un `dedupeKey`. Jamais de rappel « en retard » : l'expiration a son propre message.
- La nouvelle période n'est pas annoncée comme une « nouvelle facture » : le message « renouvelé jusqu'au … » suffit.
- Formule changée avant paiement : le montant de l'échéance ouverte suit.

### 9.3 `MANUAL` (loyer, scolarité…)
- La tâche `generate-manual-dues` crée chaque jour les échéances arrivant dans les 7 jours, d'après `ManualSchedule`, puis avance `nextDueDate`.
- Rappels : `due_soon` (J-3), jour J, `overdue` (J+1, puis chaque semaine au maximum 3 fois).
- Le client confirme d'un bouton **« J'ai payé »** (web ou WhatsApp) → `SETTLED`, `settledBy: "user"`.

### 9.4 `PREPAID` (futur)
- L'état contient le solde ; un événement `low_balance` est produit sous un seuil choisi par le client.

### 9.5 Garde-fous contre les faux « réglée »
1. **Échec d'appel** → aucune modification (« échec ≠ paiement »).
2. **Disjoncteur par fournisseur** : si, lors d'un cycle, plus de **30 %** des comptes d'un fournisseur passent d'« au moins une facture » à « zéro facture », les notifications `settled` de ce fournisseur sont suspendues et l'administrateur est alerté.
   Seuils modifiables dans le back-office (Réglages). Après vérification d'une facture sur le site du fournisseur, l'équipe « réarme » le disjoncteur (motif obligatoire) et les messages repartent.
   *Information secondaire illisible* (date limite, période) : la facture est gardée sans elle et un avertissement est noté (`FetchResult.warnings`) ; alerte `format:CODE` au-delà de 20 % des vérifications en 1 heure. Un montant, un numéro ou une référence illisible reste une erreur : rien ne change en base.
3. **Formulation prudente** : « Facture **détectée comme réglée** ».
4. **Double confirmation** (option `PAID_DOUBLE_CHECK`, pas encore codée) : passer en `SETTLED` seulement après 2 synchronisations réussies consécutives sans la facture.
5. **« J'ai payé » sur une facture** : réglée tout de suite pour la personne ; si le fournisseur la montre encore 7 jours plus tard, elle est rouverte (le temps qu'il enregistre le paiement).

Code : `src/core/engines/` (moteurs purs), `src/core/use-cases/` (cas d'usage), `SyncRun.openBefore` pour le disjoncteur.

---

## 10. Tâches et planification (pg-boss)

| Tâche | Déclencheur | Rôle |
|---|---|---|
| `sync-account` | Cron quotidien 05:00–07:00 (étalé) **ou** à la demande (priorité haute) | Appel du fournisseur → moteur → événements |
| `generate-manual-dues` | Tous les jours à 04:00 | Crée les échéances manuelles à venir |
| `daily-reminders` | Tous les jours à 07:30 | Produit les événements `due_soon`, `expiring`, `overdue` (dédupliqués) |
| `dispatch-events` | Toutes les 15 min, de 08:00 à 20:00 | Regroupe les événements non notifiés par utilisateur et envoie un message |
| `send-summary` | Toutes les heures pour les utilisateurs dont c'est le jour et l'heure **ou** à la demande | Sync fraîche si nécessaire, puis résumé |
| `handle-inbound` | Chaque message WhatsApp entrant | Exécute le bot |
| `send-welcome` | Après vérification du numéro | Message d'accueil + menu |
| `provider-health` | Toutes les heures | Taux d'erreur par fournisseur, alerte au-delà de 20 % ; alerte aussi si le disjoncteur retient des messages « réglée » |
| `retention-purge` | Toutes les nuits | Applique les durées de conservation ([donnees-et-ia.md](donnees-et-ia.md), section 6) : jetons, sessions, contenu des messages > 12 mois, `SyncRun` > 6 mois… |
| `security-watch` | Toutes les 5 min | Pics de codes, d'échecs de connexion ou de signatures invalides → alerte |
| `support-sla` | Toutes les 15 min | Tickets sans réponse au-delà du délai → alerte à l'équipe support |
| `nps-survey` | Chaque trimestre, utilisateurs actifs depuis plus de 30 jours | Question NPS sur WhatsApp |

**Règles de politesse envers les API publiques :**
- Une tâche `sync-account` à la fois **par fournisseur** (file dédiée, `teamConcurrency: 1`) et au moins 2 s entre deux appels.
- `singletonKey: accountId` : jamais deux synchronisations simultanées du même compte.
- Timeout de 20 s, 2 nouvelles tentatives avec attente progressive (30 s, puis 2 min).
- Pas de nouvel appel si la dernière synchronisation réussie date de moins de 30 min : le résultat en base fait office de cache.
- À la demande : limité à 1 actualisation par compte toutes les 10 min.
- Capacité : environ 40 000 comptes par jour. Au-delà, synchroniser tous les 2 jours les comptes sans échéance ouverte.

**À la demande depuis le web** : la Server Action met `sync-account` en file avec une priorité haute, l'interface affiche « Vérification en cours… », puis se met à jour par un polling léger.

**Heures silencieuses** : aucun message entre 20:00 et 08:00 (heure du Bénin), sauf une réponse directe à un message du client.

> **Sans worker (étape 9 quater, 2026-12-13)** : la base hébergée réveille Kpoda toutes les 15 minutes (`/api/reveil`) et les mêmes tâches sont faites par le site, en moins d'une minute par passage. Environ 1 000 vérifications par jour et par fournisseur : au-delà, il faut le worker.

> **Mise en œuvre (étape 7, 2026-12-04)** : code dans `src/core/automation`, `src/core/notifications` et `src/jobs` ; lancement par `pnpm worker`.
> - **Une seule tâche d'envoi** : `dispatch-events` et `send-summary` sont réunis dans `dispatch-notifications`, lancée toutes les 15 min.
>   - Chaque personne reçoit ses messages à partir de l'**heure des messages** choisie dans ses réglages, et jusqu'à 20 h. Ce qui arrive après 20 h attend le lendemain, à son heure.
>   - Si la personne a choisi 20 h ou 21 h, elle a une seule heure d'envoi : celle-là. Les heures silencieuses ne s'appliquent donc qu'aux messages sans heure choisie (invitations : de 8 h à 20 h).
>   - Le **résumé du mois** part le jour choisi, dans le même message que les rappels du moment (regroupement). S'il n'a pas pu partir, il est rattrapé les 2 jours suivants, pas au-delà.
> - **« Une seule fois »** :
>   - la table `EventDelivery` (clé primaire événement + personne) garde une trace de chaque décision : envoyé, service coupé, type de message désactivé, aucun numéro, périmé, « J'ai payé » déclaré par la personne elle-même ;
>   - le résumé est dédupliqué par `Notification.dedupeKey` (`monthly_summary:<personne>:<AAAA-MM>`).
> - **Aucun message pour** :
>   - un événement antérieur au suivi (ce que la personne vient de voir en ajoutant le service) ;
>   - un « J'ai payé » déclaré par la personne ;
>   - un rappel vieux de plus de 3 jours (après une panne), ou portant sur une facture réglée entre-temps.
>
>   Les messages « réglée » sont retenus tant que le disjoncteur du fournisseur est déclenché (section 9.5).
> - **Synchronisation** : `plan-sync` tourne toutes les 15 min. Elle met en file `sync-account` pour chaque compte dont `nextSyncAt` est passé (24 h après une vérification réussie, 6 h après un échec), avec au plus une tâche en attente par compte et une synchronisation à la fois par fournisseur (groupe pg-boss).
> - **À l'ouverture de l'app** (décision du 2026-12-09) : la page s'affiche tout de suite avec l'état connu, puis les services vérifiés il y a plus d'une heure (ou en échec) sont revérifiés ; si quelque chose a changé, la page se réaffiche seule. Même chose sur WhatsApp en ouvrant « Mes factures ». Au plus une vérification par 10 min et par compte par ce biais (`openRefreshPerAccount`). Code : `refreshStaleAccounts` (`src/core/use-cases/services.ts`), `<OpenRefresh />` dans l'espace client.
> - **Invitations des destinataires** (`send-invitations`) : envoyées une seule fois, de 8 h à 20 h. Le bot traite les réponses [Accepter] / [Refuser] et le mot STOP.
> - **Surveillance** :
>   - `security-watch` (toutes les 5 min) et `provider-health` (chaque heure) écrivent les alertes dans le journal et dans l'audit (`security.alert`) ;
>   - une alerte part aussi sur WhatsApp au numéro `ADMIN_ALERT_PHONE`, au plus une par heure et par sujet.
> - **Schéma `analytics`** : des vues à jour en direct (étape 10), donc aucune tâche de nuit. `retention-purge` résume les événements de plus de 24 mois et efface les services que plus personne ne suit depuis 30 jours.
> - **Pas encore codé** :
>   - `handle-inbound` et `send-welcome` : étape 8 ;
>   - `nps-survey`.
> - **Avant l'étape 8**, les messages partent en texte libre. Avec la vraie API, Meta exige des modèles approuvés hors de la fenêtre de 24 h ; les textes de `src/core/notifications/compose.ts` servent de base aux modèles de la section 11.5.

---

## 11. WhatsApp : notifications et bot

### 11.1 Rappels sur le fonctionnement de Meta (à revérifier régulièrement)
- **Modèles (templates)** : obligatoires pour écrire en premier ; validés par Meta ; facturés au message selon la catégorie (Authentication, Utility, Marketing). Consulter la grille tarifaire Meta pour le Bénin.
- **Fenêtre de service de 24 h** : quand le client écrit, on peut lui répondre librement pendant 24 h. Ces réponses sont **gratuites**, et les modèles Utility envoyés dans cette fenêtre aussi.
- **Messages interactifs** : jusqu'à 3 boutons de réponse, ou une liste de 10 lignes au maximum. Ils sont au cœur de l'expérience pour les personnes peu numériques.
- **WhatsApp Flows** : formulaires dans WhatsApp (V2, pour l'ajout de service).

### 11.2 Vérification du numéro et message d'accueil

```
Web : inscription → numéro → bouton [✅ Vérifier sur WhatsApp]
         │  ouvre wa.me/<numéro Kpoda>?text=Code%20KP-4821
         ▼
Client : touche « Envoyer »
         ▼
Bot  : code reconnu → numéro vérifié → le web se met à jour
       « Bienvenue Jean 👋 Vous pouvez aussi tout faire ici :
         [📋 Mes factures] [➕ Ajouter un service] [❓ Aide] »
```

- Le numéro est prouvé, sans code à recopier.
- La fenêtre de 24 h s'ouvre, donc le message d'accueil est gratuit.
- Repli : code OTP envoyé par le modèle `code_verification` (Authentication).
- **Inscription directe par WhatsApp** : un premier message au bot crée le compte (le numéro est prouvé de fait), puis le bot guide l'ajout du premier service.
- **Connexion au web depuis WhatsApp** : le client écrit « site » ou touche [🌐 Ouvrir le site] et reçoit un lien de connexion à usage unique (15 min).
- **Connexion au web par WhatsApp** (bouton [Continuer avec WhatsApp]) : même principe que la vérification. Le site affiche un code `KP-xxxx` et ouvre WhatsApp avec le message prérempli ; dès que le bot le reçoit, la page se connecte toute seule. Gratuit (c'est le client qui écrit) et aucun code à recopier. Repli : code OTP par le modèle `code_verification`.

### 11.3 Destinataires supplémentaires
Le modèle `invitation_destinataire` (« Jean vous a ajouté pour recevoir les rappels de ses factures ») propose [Accepter] [Refuser]. Le clic enregistre le consentement (`Contact.status = ACTIVE`). « STOP » à tout moment → `STOPPED`.

- Seul le numéro invité peut répondre à son invitation.
- Un refus reste enregistré : la même personne ne peut pas réinviter ce numéro, même après l'avoir retiré.
- Un STOP vaut pour **tout le monde** : plus aucune invitation vers ce numéro.
- Au plus **2** proches par compte (décision du 2026-12-06 ; c'était 5) et 5 ajouts par jour.

**Services choisis (2026-12-13, étape 9 bis, partie 1).** Pour chaque proche : « Tous mes services » (ceux ajoutés plus tard compris) ou « Seulement ceux que je choisis ».
- Base : `Contact.allServices` et la table `ContactService` (ligne du proche, suivi). Même choix sur ses deux moyens, email et WhatsApp.
- Chaque proche a son propre message, avec ses seuls services ; s'il n'y a rien à en dire, il ne reçoit rien.
- Un service retiré du choix l'est aussi des messages en attente, des réessais et de [Voir le message].
- Service supprimé : il disparaît du choix. Un proche sans plus aucun service ne repasse jamais à « Tous ».
- La personne coupe un service (sourdine, cases du service) : ses proches ne le reçoivent plus non plus, comme avant.

**Lecture dans son compte (2026-12-13, étape 9 bis, partie 2).** Case « Il peut aussi les voir dans son compte Kpoda » (`Contact.appAccess`), fermée pour les proches déjà enregistrés.
- Reconnu par l'email ou le numéro **vérifié** de son compte. Il voit d'abord un prénom et un nombre de services, puis [Accepter] [Refuser] (`ServiceShare`).
- Accepté : un suivi `viewer` par service choisi, tenu à jour à chaque changement. Même liste que pour les rappels.
- Il peut voir les factures et l'historique, ouvrir le lien de paiement, régler ses propres alertes, quitter. Il ne peut pas cliquer sur « J'ai payé », modifier, supprimer, repartager, ni voir le nom du titulaire.
- Prévenu par son propre compte, plus par la liste des proches : jamais deux fois. Hors du total à payer et de la limite de 20 services.
- **« Chez vos proches » (2026-12-15)** : sous le total, une ligne par personne qui partage (prénom, nombre de factures, montant, état le plus urgent), trois au plus puis « et N autres personnes ». Le total reste le sien. Même règle sur le site (la ligne mène à « Partagés avec vous »), dans le bot « Mes factures » et dans l'email du résumé (`src/core/shared-digest.ts`).
- Retrait, service supprimé ou compte supprimé : l'accès disparaît aussitôt.

**Proches par email (2026-12-06).** Un proche a un email, un numéro WhatsApp, ou les deux (cases « Par email » / « Sur WhatsApp » ; une ligne `Contact` par moyen, reliées par `personId` ; il compte pour un seul proche).
- Pas de page accepter/refuser par email (décision de l'utilisateur) : le worker envoie d'abord un **premier email** qui dit qui l'a ajouté (« Awa vous a ajouté sur Kpoda »), puis le proche reçoit le **résumé des rappels** (« Rappel des factures de Awa »).
- Chaque message à un proche se termine par une **invitation à découvrir Kpoda** (« Vous aussi, suivez vos factures… » + lien) et par le moyen d'arrêter : « Répondez STOP » (WhatsApp) ou le lien **« Ne plus recevoir »** (email).
- Le lien ouvre `/arret/<jeton>` : une page avec un seul bouton (l'afficher ne désinscrit pas : les antivirus de messagerie ouvrent les liens). Les en-têtes `List-Unsubscribe` / `List-Unsubscribe-Post` donnent en plus le bouton « Se désabonner » de Gmail, Outlook… (POST `/api/arret/<jeton>`, un clic). Le jeton est l'id de la ligne signé par HMAC : rien n'est stocké.
- « Ne plus recevoir » vaut, comme STOP, pour **tout le monde** : plus aucun email de Kpoda à cette adresse, plus aucune réinvitation.

### 11.4 Le bot

**Menu principal** (liste interactive) :
```
📋 Mes factures et échéances
📅 Calendrier (le mois, jour par jour)
➕ Ajouter un service
💳 Payer
👥 Destinataires
⚙️ Paramètres (jour du rappel…)
🔐 Mes données (consentements, export, suppression)
🌐 Ouvrir le site
❓ Aide
🙋 Parler à un conseiller
```
(10 lignes : c'est le maximum d'une liste interactive WhatsApp. Depuis le 2026-12-19, « 📅 Calendrier » remplace « 🔄 Actualiser maintenant », qui reste un bouton de « Mes factures » et un mot-clé.)

**Exemple « Mes factures »** :
```
Client : (touche « Mes factures »)
Bot    : Voici vos échéances, Jean 👇
         💡 SBEE – Maison Calavi : 15 230 F · avant le 07/12
         💧 SONEB – Maison Calavi : 19 596 F · ⚠️ 2 en retard
         🏠 Loyer – Fidjrossè : 60 000 F · le 05/12
         ─────────
         Total : 94 826 FCFA
         [💳 Payer] [🔄 Actualiser] [📜 Détails]
```

**Exemple « Ajouter un service »** :
```
Bot    : Quel service voulez-vous ajouter ?   (liste : SBEE, SONEB, Loyer, Scolarité, Tontine, Autre…)
Client : SBEE
Bot    : Envoyez-moi votre référence SBEE (12 chiffres + 2 lettres, ligne « Référence » du cadre « Contrat » de votre facture) 💡
         [📷 Où la trouver ?]
Client : 3404 0148 2692 aa
Bot    : Ce compteur est-il au nom de H. KOUASSI ?   [✅ Oui] [❌ Non]
Client : Oui
Bot    : Comment l'appeler ? (ex. Maison Calavi)
Client : Maison
Bot    : C'est fait ✅ 1 facture en cours : 15 230 F, avant le 07/12.   [📋 Mes factures] [➕ Autre service]
```

Les questions viennent directement des `fields` du fournisseur : **un nouveau fournisseur apparaît dans le bot sans code supplémentaire.**

**Mise en œuvre (étape 8, partie 1, 2026-12-07)** : `src/core/bot` (noyau pur, testé dans `tests/core/bot.test.ts`), branché par `src/bot/inbound.ts` après les messages techniques (connexion, numéro, invitation, STOP).
- **Inscription par WhatsApp** (décision du 2026-12-07) : un numéro inconnu reçoit la présentation et [✅ J'accepte] [Non merci] ; le compte n'est créé qu'au clic (le numéro est prouvé : c'est lui qui écrit ; pays autorisés seulement). Conditions et confidentialité sont enregistrées avec le canal « whatsapp », l'IA reste refusée. Puis le prénom ([Passer] possible), puis le premier service.
- **Mots-clés** : actifs au repos et dans les choix ; quand le bot attend un texte libre (nom, référence, montant, date), le texte est une réponse, et seuls un bouton du menu ou « menu » / « annuler » interrompent.
- **Payer** : lien `/p/<jeton>` pour les services qui ont un site de paiement ; pour le loyer, la tontine… : « payez comme d'habitude, puis J'ai payé ».
- **Ouvrir le site** : lien `/connexion/lien/<id>.<secret>` (secret de 256 bits, seule son empreinte est stockée), à usage unique, 15 min, 5 par heure ; ouvrir la page ne connecte pas, il faut toucher « Se connecter ».
- **Mémoire** : `BotSession` garde l'étape et les réponses en cours (`draft`, chiffré : une référence peut s'y trouver) 30 min après le dernier message, et la fin de la fenêtre de 24 h.
- **Partie 2 (2026-12-08)** : le menu a ses 10 lignes (« J'ai payé » reste accessible par mot-clé et par les boutons après un paiement). Proches, Réglages et Mes données utilisent les mêmes cas d'usage que les pages du site (`src/core/bot/account-flows.ts`). Le téléchargement des données passe par un lien de connexion au site (un fichier ne s'envoie pas sur WhatsApp). La suppression du compte demande d'écrire *SUPPRIMER*, comme sur le site ; rien n'est gardé de la conversation ensuite.
- **Parler à un conseiller** (décision du 2026-12-07) : la question (10 à 1 000 caractères) ouvre un ticket chiffré (canal « whatsapp »), puis le bot se tait **48 h au plus** (`BotSession.mode = human`) ; chaque message reçu pendant ce temps prolonge la fenêtre de 24 h pour que le conseiller puisse répondre. 5 demandes / jour / compte.
- **Partie 3 (2026-12-08)** : le webhook enregistre chaque message (contenu chiffré), répond 200 tout de suite et le traite juste après (`after()` de Next.js). La tâche `handle-inbound` du worker reprend chaque minute ce qui serait resté sans traitement (au-delà d'1 heure : classé sans réponse). Un message n'est traité qu'une fois (ligne « réservée » avant traitement). Après traitement, le contenu des messages techniques (connexion, numéro, invitation, STOP) est effacé ; l'échange avec le bot reste (historique du conseiller), sauf pour un numéro sans compte (inscription refusée, compte supprimé).

**Fonctionnement technique :**
- Le webhook vérifie la signature `X-Hub-Signature-256`, enregistre le message dans `Message` (**idempotence** sur `waMessageId`), **répond 200 immédiatement**, puis le traite (repris par la tâche `handle-inbound` si besoin).
- Si `BotSession.mode = human` (conversation reprise par un conseiller), le bot se tait et le message va dans la boîte de réception du support ([back-office.md](back-office.md), section 4).
- Chaque message est **enregistré avec son intention** (pour le support et pour améliorer le bot), et son contenu est chiffré.
- `router.ts` : identifiant de bouton ou de ligne de liste → intention ; sinon mots-clés (« facture », « payer », « menu », « stop », « site »…) ; sinon, réponse d'aide + menu.
- `BotSession` mémorise l'étape en cours (ex. `add_service:field:reference`) et expire après 30 min d'inactivité.
- Statuts de livraison (envoyé, délivré, lu, échec) → mise à jour de `Notification.status`.
- Le bot n'affiche jamais une référence complète d'un tiers et applique les mêmes limites que le web.

### 11.5 Modèles à soumettre à Meta

> **Mise en œuvre (étape 8, partie 3, 2026-12-08)** : deux modèles seulement au lancement, textes exacts et procédure dans [whatsapp-meta.md](whatsapp-meta.md) (source : `src/core/notifications/templates.ts`).
> - `rappel_kpoda` (Utility) remplace les modèles par événement ci-dessous : une phrase courte sans montant ni nom (« une facture arrive bientôt à échéance »), et le bouton [Voir le message]. Le toucher ouvre la fenêtre de 24 h et le bot envoie le texte complet, vérifié pour ce seul destinataire. Un seul modèle à faire valider, aucune donnée personnelle dans le modèle, et le même texte riche que dans la fenêtre.
> - `invitation_destinataire` (Utility) : comme prévu, [Accepter] [Refuser].
> - Dans la fenêtre de 24 h (la personne a écrit au bot depuis moins d'un jour), le rappel part directement en texte libre.
> Le tableau ci-dessous reste la piste si Meta refusait le modèle générique.

| Événement | Modèle | Catégorie | Contenu |
|---|---|---|---|
| Vérification (repli) | `code_verification` | Authentication | Code OTP |
| Invitation destinataire | `invitation_destinataire` | Utility | Qui vous ajoute, [Accepter] [Refuser] |
| Résumé mensuel | `resume_pret` | Utility | « Votre point factures est prêt : {{total}} FCFA » [Voir le détail] |
| Nouvelle échéance | `nouvelle_facture` | Utility | Service, période, montant, date limite |
| Réglée | `facture_reglee` | Utility | Service, période, montant |
| Échéance proche | `echeance_proche` | Utility | Service, montant, date |
| Abonnement qui expire | `abonnement_expire_bientot` | Utility | Service, formule, date |

**Résumé en deux temps** : le modèle `resume_pret`, court et payant, contient un bouton [Voir le détail]. Quand le client le touche, la fenêtre de 24 h s'ouvre et le détail complet part en message libre, gratuit et sans limite de longueur des variables.

Propositions de textes :
```
resume_pret :
Bonjour {{1}} 👋 Votre point factures du {{2}} est prêt.
Total à payer : {{3}} FCFA.
[Voir le détail]

nouvelle_facture :
Bonjour {{1}}, nouvelle facture {{2}} : {{3}}, {{4}} FCFA, à régler avant le {{5}}.
[Payer] [Mes factures]

facture_reglee :
Bonne nouvelle {{1}} ✅ La facture {{2}} de {{3}} ({{4}} FCFA) est détectée comme réglée.

echeance_proche :
Rappel {{1}} : {{2}} de {{3}} FCFA arrive à échéance le {{4}}.
[Payer] [J'ai déjà payé]
```

### 11.6 Regroupement
Plusieurs événements pour un même utilisateur lors d'un passage de `dispatch-events` → **un seul message** regroupé.

**Choix par service (étape 7 bis, 2026-12-05).** En plus des types de messages des Réglages (valables pour tous les services), chaque service suivi a deux cases (`Follow.notifyNew`, `Follow.notifyReminders`, cochées par défaut) :

| Case | Événements | Montrée pour |
|---|---|---|
| « Nouvelle facture disponible » (« Annonce de la prochaine échéance » pour un service manuel) | `appeared`, `created` | Factures, services manuels |
| « Rappel avant la date » | `due_soon`, `due_today`, `overdue`, `reopened`, `expired` | Tous ; pour un abonnement : « Rappel avant la fin de l'abonnement » |

Un message part seulement si le type est activé dans les Réglages **et** la case du service cochée. « Réglée » et « renouvelé » ne dépendent que des Réglages. « Couper les rappels de ce service » (`Follow.muted`) coupe tout.

#### Canaux : email, WhatsApp, ou les deux (ajouté le 2026-12-06, précisé le même jour)
- Chaque personne choisit dans **Mon profil** (et à l'inscription, étape « Vous ») : ☑ Email ☑ WhatsApp (`User.notifyByEmail`, `User.notifyByWhatsapp`, cochés par défaut).
- Le message regroupé part sur **chaque canal coché, vérifié et disponible** : WhatsApp si numéro vérifié et WhatsApp actif ; email si adresse vérifiée. **Les deux cochés → le même rappel part des deux côtés** (une notification par canal ; le résumé du mois une fois par canal). Aucun canal utilisable → rien (`no_channel`), et l'accueil le signale.
- Même texte ; l'email reçoit un objet selon le type (« Rappel : une date limite approche », « Votre point factures du mois »…), le gras et les liens vers Kpoda.
- L'affichage (accueil, Réglages) et l'envoi suivent la même règle (`effectiveChannels` / `userChannelsFor`).
- **Ajouter ou changer son email** depuis les Réglages (`/parametres/email`) : un code de 6 chiffres est envoyé à la nouvelle adresse ; l'ancienne adresse ne permet plus de se connecter. Une adresse déjà utilisée par un autre compte est refusée.
- **Profil** : prénom (pour saluer, rempli par Google) et nom de famille (chiffré, `User.lastName`).
- Les proches (11.3) reçoivent par email et/ou sur WhatsApp, selon ce qui a été renseigné ; pendant la pause WhatsApp, par email seulement.
- **WhatsApp en pause** : `WHATSAPP_ENABLED=false` ferme la connexion, le numéro, les destinataires et les envois WhatsApp ; les rappels partent par email. Mode utilisé en attendant le branchement complet sur Meta (étape 8). Remettre `true` rouvre tout.

### 11.7 Lien de paiement
- `https://<domaine>/p/<token>` → page qui affiche la référence avec un bouton **Copier**, le montant et un bouton **Payer sur le site officiel**.
- Pré-remplissage du site officiel si possible (à tester).
- Le jeton est aléatoire et n'expose aucune donnée sensible.

---

## 12. Application web

### 12.1 Connexion et parcours d'inscription

**Écran de connexion** (le même pour s'inscrire et pour se reconnecter) :

```
┌────────────────────────────────┐
│             Kpoda              │
│   Suivez toutes vos factures   │
│                                │
│  [ G   Continuer avec Google  ]│
│  [ 💬 Continuer avec WhatsApp ]│
│  ──────────── ou ───────────── │
│  Votre email : [____________]  │
│  [   Recevoir un code   ]      │
└────────────────────────────────┘
```

| Méthode | Ce que fait la personne | Coût pour Kpoda |
|---|---|---|
| Google | Touche le bouton, choisit son compte | Gratuit |
| WhatsApp | Touche le bouton, puis « Envoyer » dans WhatsApp | Gratuit (c'est le client qui écrit) |
| Email | Saisit son email, recopie le code à 6 chiffres reçu | Très faible |
| Code WhatsApp (repli) | Recopie le code reçu dans WhatsApp | Payant (modèle Authentication de Meta) |

- Une même adresse email, qu'elle vienne de Google ou du code, ouvre **le même compte**.
- Un compte créé par WhatsApp peut ajouter un email (et inversement) dans Paramètres.
- Pourquoi un code ou un message à chaque nouvelle connexion par téléphone ou par email : c'est la seule preuve que la personne possède bien ce numéro ou cette adresse. Sans elle, n'importe qui pourrait saisir le numéro d'un autre et voir ses factures. Une fois connecté, l'appareil reste connecté 30 jours (glissants).

**Parcours d'inscription (3 étapes, une seule fois)** :
1. **Votre numéro WhatsApp** (déjà fait si la connexion s'est faite par WhatsApp) → [Vérifier sur WhatsApp] (repli : code OTP). C'est là que partiront les rappels. Un bouton « Plus tard » existe : un bandeau rappelle alors que les rappels WhatsApp sont désactivés.
2. **Votre premier service** : grandes tuiles (💡 SBEE, 💧 SONEB, 🏠 Loyer, 🎒 Scolarité, 📌 Autre…) → champs générés depuis le fournisseur, avec une photo d'aide → vérification immédiate → « Ce compteur est-il au nom de H. KOUASSI ? » → libellé.
3. **Vos rappels** : jour du mois (par défaut le 25), heure (par défaut 8 h) et types de notifications, avec des valeurs par défaut cochées. On peut ajouter un destinataire tout de suite, ou plus tard.
   En dessous, des questions **facultatives** : commune, type de foyer, « Comment nous avez-vous connu ? », et la case **non cochée** de consentement à l'amélioration des services par l'IA ([donnees-et-ia.md](donnees-et-ia.md), section 3).

→ Le message d'accueil WhatsApp part automatiquement.

### 12.2 Pages

| Page | Contenu |
|---|---|
| **Présentation** (`/`, groupe `(vitrine)`) | Page d'entrée publique, modèle « la troupe » : chaque facture est un petit personnage qui panique sans Kpoda et se calme avec. Dans l'ordre : haut de page avec « Sans Kpoda / Avec Kpoda », « Combien de dates gardez-vous dans la tête ? », un mois de démonstration (on choisit ses factures, on fait avancer le mois, les rappels arrivent sur le téléphone), « Vous êtes plutôt… » (6 profils), graphique Entreprises (électricité et eau sur l'année), comment ça marche, questions, appel final. Une seule action principale : « Commencer gratuitement ». Montants fictifs, toujours dits |
| **Accueil** | Total à payer (en très grand) et, dessous, « Chez vos proches » si on vous partage des services ; alertes de retard, une carte par service, prochaine échéance, bouton « Recevoir sur WhatsApp » |
| **Services** | Liste + bouton central « Ajouter ». Dès deux services : recherche (nom, type, catégorie, référence, prénom du proche) et un bouton par type présent, avec le nombre. Tout se passe dans la page : ce qu'on cherche n'est envoyé nulle part |
| **Service** (ex. SONEB – Maison Calavi) | État actuel (`display` du fournisseur), échéances en cours, **statistiques sur 12 mois** (total, moyenne, paiements à temps, plus haute / plus basse) avec [Voir toutes les statistiques], **historique**, [Actualiser] [Payer] |
| **Calendrier** (`/calendrier`) | Le mois en grille ou en liste, de 12 mois en arrière à 12 mois en avant. Bandeau : reste à payer à vous, déjà payé, semaine la plus chargée, retards des mois précédents. Filtre Tout / Les miens / Mes proches. Le jour touché montre ses échéances avec [Payer] ou [J'ai payé]. Dates estimées en pointillés (≈). Bouton « Ajouter à mon agenda » (fichier .ics des 12 prochains mois, dates sûres seulement, rappel la veille à 9 h). Accès depuis l'accueil |
| **Mes dépenses** (`/depenses`) | Filtres : un service ou tous, période (3, 6, 12 mois, année en cours). Dépenses de la période et reste à payer, moyenne par mois et tendance par rapport à la période d'avant, facture la plus haute / la plus basse, paiements à temps, graphique mois par mois (avec détail), répartition par service. Accès depuis l'accueil et depuis chaque service |
| **Échéance** | Montant, solde, période, dates, chronologie des événements, [J'ai payé] pour une échéance manuelle |
| **Notifications** (`/notifications`, cloche en haut à droite) | 30 derniers jours, par jour : une ligne par facture selon son état du jour, partages et réponses des proches, réponses du service client ; la pastille s'efface à l'ouverture |
| **Destinataires** | Ajouter (invitation WhatsApp), services reçus (tous, ou choisis), statut (en attente / actif / refusé), retirer |
| **Réglages** (`/parametres`) | Une liste de rubriques, avec l'état de chacune (« Par email, à 8 h ») : Mon profil, Rappels, Notifications, Mes proches, Apparence, Installer Kpoda, Sécurité, Mes données, Aide ; puis « Se déconnecter » |
| **Réglages → Mon profil** | Prénom, nom, commune, foyer ; email et numéro WhatsApp (ajouter, changer) |
| **Réglages → Rappels** | Où les recevoir (email, WhatsApp), jour du résumé, heure, types de messages |
| **Réglages → Notifications** | Sur cet appareil : activer, essayer, couper, détails sur l'écran verrouillé |
| **Réglages → Sécurité** | « Mes appareils » : sessions actives, déconnexion à distance |
| **Mes données** | Consentements par finalité, export de mes données, suppression du compte |
| **Aide** | En haut, l'état des fournisseurs (ceux qu'on suit d'abord, dernière vérification réussie) : fonctionne normalement, répond mal, vérifications en pause, plus vérifié automatiquement ; en cas de souci, quoi faire. Puis la FAQ, « Mes demandes », « Nous contacter » (ticket). Le même souci est dit sur la fiche du service |
| **Paiement** `/p/[token]` | Page publique minimale |
| **Back-office** (`admin.<domaine>`) | Voir section 14 et [back-office.md](back-office.md) |

**Navigation mobile** : barre du bas à 4 onglets (Accueil · Services · ➕ Ajouter · Compte). Sur ordinateur, une barre latérale.

### 12.3 Maquette du tableau de bord

```
┌──────────────────────────────────────────┐
│ Bonjour Jean 👋                          │
│ ┌──────────────────────────────────────┐ │
│ │ Total à payer                         │ │
│ │ 94 826 FCFA                           │ │
│ │ ⚠️ 2 factures en retard               │ │
│ │ [📲 Recevoir sur WhatsApp]            │ │
│ └──────────────────────────────────────┘ │
│ 💡 SBEE · Maison Calavi       15 230 F   │
│    Avant le 07/12        [Payer]         │
│ 💧 SONEB · Maison Calavi      19 596 F   │
│    🔴 2 en retard        [Payer]         │
│ 🏠 Loyer · Fidjrossè          60 000 F   │
│    🟠 Dans 3 jours   [J'ai payé]         │
│ Vérifié aujourd'hui à 06:12  [🔄]        │
├──────────────────────────────────────────┤
│  🏠 Accueil  📋 Services  ➕  👤 Compte   │
└──────────────────────────────────────────┘
```

### 12.4 Historique d'un service

```
💧 SONEB – Maison Calavi (987654321098AB)

En cours
  Octobre 2026    6 354 F   limite 18/12/2026
  Septembre 2026  6 354 F   limite 16/11/2026   🔴 en retard
  Mai 2026        6 888 F   limite 24/07/2026   🔴 en retard

Historique
  Août 2026       6 120 F   🟢 réglée (détectée le 03/10/2026)
  Juillet 2026    5 980 F   🟢 réglée (détectée le 28/08/2026)

Statistiques
  Moyenne sur 6 mois : 6 342 F/mois
  [graphique des montants par mois]
```

> L'historique commence au premier suivi du compteur : l'API ne renvoie que les factures non soldées.

### 12.5 Server Actions principales
`requestPhoneVerification`, `addService`, `previewService` (vérifie une référence sans l'enregistrer, limité à 10 par jour), `refreshAccount`, `sendSummaryNow`, `markDuePaid`, `updateFollow` (libellé, pause), `removeFollow`, `inviteContact`, `updatePreferences`, `updateProfile`, `updateConsents`, `requestDataExport`, `revokeSession`, `contactSupport`, `deleteAccount`.

Chaque action : validation Zod → contrôle d'autorisation → cas d'usage → `track()` de l'événement analytics.

Ce sont des appels directs aux cas d'usage de `src/core/use-cases`. Une API REST `/api/v1` pourra les exposer plus tard pour une application mobile.

---

## 13. Interface et charte graphique

Détails complets : **[charte-graphique.md](charte-graphique.md)**. Planche visuelle des trois palettes : https://claude.ai/artifact/Uttts7CrsDFtEFJMs1GLMt

Résumé :
- **Palette décidée (D14)** : mode clair **« Indigo & Sable »** (indigo `#4338CA`, fond sable `#FBF8F3`) ; mode sombre **« Nuit & Or »** (fond nuit `#0A1428`, cartes `#0F1E3D`, or `#E2B04A`). La proposition « Violet royal » est écartée.
- **Couleurs d'état fixes**, indépendantes de la marque : 🟢 réglée, 🟠 bientôt, 🔴 en retard. Elles sont **toujours accompagnées d'une icône et d'un mot**, jamais de la couleur seule.
- **Couleur par catégorie** : électricité ambre, eau bleu ciel, TV violet, internet sarcelle, logement ardoise, école rose.
- **Mobile d'abord**, texte de 16 px minimum, montants très grands, boutons d'au moins 48 px de haut, une action principale par écran.
- Vert WhatsApp, jaune MTN et bleu Moov sont évités comme couleurs de marque, pour ne pas confondre Kpoda avec ces marques.

---

## 14. Back-office : administration et service client

Détails complets : **[back-office.md](back-office.md)**.

- Servi sur **`admin.<domaine>`**, avec des **comptes d'équipe séparés** (`StaffUser`) et une double authentification obligatoire.
- **Rôles** : `SUPER_ADMIN`, `ADMIN`, `SUPPORT`, `ANALYST`, puis `FINANCE`. Numéros masqués par défaut ; **toute consultation est auditée**.
- **Modules** :
  - vue d'ensemble (utilisateurs, rappels envoyés → lus → réglés, coût WhatsApp, santé) ;
  - utilisateurs (fiche client, « voir comme le client » en lecture seule) ;
  - fournisseurs et disjoncteurs ;
  - notifications et modèles Meta ;
  - files de tâches ;
  - **service client** ;
  - données (Metabase, jeux de données) ;
  - sécurité (journal d'audit, équipe, alertes) ;
  - réglages.
- **Service client** :
  - « Parler à un conseiller » dans le bot ou sur le web → ticket ;
  - le bot passe la main à un humain (`BotSession.mode = human`) ;
  - boîte de réception avec le **contexte complet du client** à côté de la conversation, réponses types, notes internes, catégories ;
  - satisfaction mesurée à la clôture du ticket.

---

## 15. Données, analytics et IA

Détails complets : **[donnees-et-ia.md](donnees-et-ia.md)**.

- **Règle** : collecter largement, mais chaque donnée a une **finalité déclarée**, un **consentement adapté** et une **durée de conservation**. C'est ce qui rend la base utilisable pour l'IA et légale (APDP).
- **Consentements par finalité** (`ConsentRecord`, versionnés) :
  - service : CGU ;
  - amélioration du service : avec possibilité d'opposition ;
  - **entraînement de modèles** : opt-in explicite, non coché ;
  - communications commerciales : opt-in.
- **Données collectées** :
  - profil enrichi (commune, type de foyer, source d'acquisition) ;
  - historique complet des factures (séries de consommation) et réponses brutes des API ;
  - événements produit (web, bot, entonnoir des rappels) ;
  - conversations ;
  - support, NPS et satisfaction.
- **Plan de suivi typé** (`src/core/analytics/events.ts`) : seuls les événements déclarés et valides sont acceptés. Ils sont stockés dans `AnalyticsEvent` sous un **pseudonyme**.
- **Trois niveaux d'accès** : production (chiffrée) → schéma `analytics` (pseudonymisé, Metabase) → jeux d'entraînement (consentis, versionnés, avec une fiche).
- **IA, dans l'ordre** :
  1. facture inhabituelle ;
  2. prévision du prochain montant ;
  3. meilleur moment de rappel ;
  4. compréhension du texte libre dans le bot ;
  5. risque de retard ;
  6. langues locales et voix ;
  7. études agrégées.

---

## 16. Tests et anti-régression

| Protection | Comment |
|---|---|
| **Test de contrat commun** | `runProviderContract(provider, fixtures)` : chaque fournisseur passe la même batterie (format nominal, liste vide, référence invalide, erreur 500, champ manquant) |
| **Moteurs testés sans vrais fournisseurs** | `bills`, `subscription`, `manual` testés avec un `FakeProvider` : ajouter un fournisseur ne peut pas les casser |
| **Scénarios `BILLS`** | appeared, settled, API en erreur → aucun changement, partially_paid, reopened, disjoncteur |
| **Scénarios bot** | Conversations complètes rejouées (ajout de service, mes factures, STOP, message incompris) |
| **Isolation à l'exécution** | Une tâche par compte ; une panne Canal+ n'affecte pas SBEE / SONEB ; disjoncteur par fournisseur |
| **Statut BETA** | Un nouveau fournisseur n'est visible que des testeurs avant activation |
| **Règle ESLint** | Interdit d'importer un fournisseur concret hors du registre |
| **Version d'adaptateur** | Enregistrée dans `SyncRun` |
| **Test de contrat en production** | Une référence témoin par fournisseur est interrogée chaque jour ; si le format change, alerte immédiate |
| **Tests d'autorisation** | Pour chaque cas d'usage : « A ne peut ni lire ni modifier les données de B » ; matrice des rôles de l'équipe testée |
| **Plan de suivi** | Chaque événement `track()` est validé par son schéma ; un événement inconnu fait échouer les tests |
| **CI** | GitHub Actions : lint, typecheck, tests, `prisma migrate diff`, `npm audit`, gitleaks, Semgrep |

```ts
// tests/providers/contract.test.ts (extrait)
for (const p of providers.filter((p) => p.fetch)) {
  describe(`contrat ${p.code}`, () => {
    it("normalise la fixture nominale", async () => {
      const res = await p.fetch!(fixtureIds(p), fakeContext(fixture(p, "nominal")));
      for (const d of res.dues) {
        expect(d.externalId).toBeTruthy();
        expect(Number.isInteger(d.amount ?? 0)).toBe(true);
      }
    });
    it("liste vide → aucune échéance", async () => { /* … */ });
    it("HTTP 500 → ProviderUnavailable", async () => { /* … */ });
    it("format inattendu → ProviderFormatChanged", async () => { /* … */ });
  });
}
```

---

## 17. Déploiement et exploitation

### 17.1 docker-compose.yml (principe)

```yaml
services:
  web:      { build: ., command: node server.js,      env_file: .env, depends_on: [db], user: "node", read_only: true }
  worker:   { build: ., command: node dist/worker.js, env_file: .env, depends_on: [db], user: "node", read_only: true }
  db:       { image: postgres:16, volumes: [pgdata:/var/lib/postgresql/data], env_file: .env }   # aucun port publié
  metabase: { image: metabase/metabase, env_file: .env.metabase, depends_on: [db] }             # schéma analytics, lecture seule
  caddy:    { image: caddy:2, ports: ["80:80", "443:443"],
              volumes: [./Caddyfile:/etc/caddy/Caddyfile, caddy:/data] }
volumes: { pgdata: {}, caddy: {} }
```

- `web` et `worker` sont construits à partir de **la même image**. Les migrations (`prisma migrate deploy`) sont lancées au déploiement, avant le redémarrage.
- Caddy sert trois hôtes : `<domaine>` (application), `admin.<domaine>` (back-office, derrière Cloudflare Access) et `data.<domaine>` (Metabase, derrière Cloudflare Access).
- **Cloudflare** est placé devant le tout ; le serveur n'accepte que le trafic venant de Cloudflare (voir [securite.md](securite.md)).

### 17.2 .env.example

Le fichier `.env.example` du dépôt fait foi (commentaires et liste à jour) ; résumé :

```
DATABASE_URL=postgresql://kpoda:motdepasse@db:5432/kpoda
APP_URL=https://kpoda.bj
WA_PHONE_NUMBER_ID=
WA_BUSINESS_NUMBER=+229...
WA_TOKEN=
WA_WEBHOOK_VERIFY_TOKEN=
WA_APP_SECRET=
SENTRY_DSN=
ADMIN_ALERT_PHONE=+229...
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
BREVO_API_KEY=
EMAIL_FROM="Kpoda <no-reply@kpoda.bj>"
PAID_DOUBLE_CHECK=false
PROVIDER_MIN_INTERVAL_MS=2000
QUIET_HOURS=20-8

# Sécurité et données (une clé par usage, jamais réutilisée)
ENCRYPTION_KEY_V1=          # AES-256-GCM, champs chiffrés
BLIND_INDEX_KEY=            # HMAC, phoneHash / addressHash / referenceKey
ANALYTICS_PSEUDO_KEY=       # HMAC, pseudonymes analytics
OTP_PEPPER=
TURNSTILE_SITE_KEY=
TURNSTILE_SECRET_KEY=
ALLOWED_PHONE_COUNTRIES=229
ADMIN_HOST=admin.kpoda.bj
BACKUP_ENCRYPTION_KEY=
```

### 17.3 Exploitation
- **Sauvegardes** : `pg_dump` quotidien, chiffré, copié hors du serveur, conservé 30 jours ; restauration testée chaque mois.
- **Supervision** : `/api/health` surveillé (UptimeRobot ou équivalent) ; Sentry.
- **Alertes administrateur** (WhatsApp vers `ADMIN_ALERT_PHONE`) : fournisseur en panne, format changé, disjoncteur déclenché, taux d'échec d'envoi élevé, file pg-boss bloquée.
- **Mises à jour** : branche `main` protégée, CI obligatoire, déploiement par image Docker.
- **Journalisation** : logs JSON, numéros masqués (`+229 01 ** ** ** 81`).

---

## 18. Sécurité, données personnelles, cadre légal

Détails complets : **[securite.md](securite.md)** (sécurité) et **[donnees-et-ia.md](donnees-et-ia.md)** (données personnelles).

### Sécurité, en résumé
| Couche | Mesures clés |
|---|---|
| Réseau | Cloudflare (WAF, DDoS, IP masquée), pare-feu, base jamais exposée |
| Serveur | SSH par clé, mises à jour automatiques, conteneurs non root, sauvegardes chiffrées hors site |
| Application | **Autorisation vérifiée dans chaque cas d'usage** (pas seulement le middleware), Zod partout, CSP stricte, limites de débit, Turnstile, dépendances à jour sous 48 h |
| Authentification | Sans mot de passe : Google, code par email ou WhatsApp ; sessions hachées ; « Mes appareils » ; confirmation WhatsApp pour les actions sensibles ; équipe avec double authentification |
| Données | **Chiffrement applicatif** des numéros, références, noms de titulaires et conversations ; recherche par empreinte HMAC |
| Humain | Rôles minimaux, numéros masqués, accès justifiés, **journal d'audit en ajout seul** |
| WhatsApp | Signature vérifiée, idempotence, pays autorisés (anti-fraude aux envois), STOP respecté |
| Exploitation | Alertes, procédure d'incident, test d'intrusion avant le lancement |

### Cadre légal et confiance
- **Accord** : contacter l'**ASSI** (développeur des plateformes) et, si possible, SBEE / SONEB, pour présenter le service et demander un accès officiel.
- **APDP** : formalités (déclaration ou autorisation) pour **chaque finalité**, y compris l'analytics et l'entraînement de modèles ; politique de confidentialité et CGU publiées.
- **Transferts** : un hébergement hors du Bénin est un transfert de données, à faire valider (voir section 21).
- **Consentements** par finalité et versionnés ; chaque destinataire accepte explicitement ; « STOP » à tout moment.
- **Droits des personnes en libre-service** : export, correction, opposition, suppression (web et bot).
- **Conservation limitée** et purge automatique.
- **Non-énumération** : la vérification de références est limitée, car l'API publique révèle le nom du titulaire.
- **Transparence** : mention claire que Kpoda n'est pas un service officiel de la SBEE, de la SONEB ou des autres fournisseurs, et que les informations proviennent de leurs plateformes publiques. Pied de page : « Kpoda – développé par lk.corp solution ».
- ⚠️ **Avant le lancement, faire relire par un juriste** : formalités APDP, transferts, réutilisation des données pour l'IA, conditions WhatsApp Business sur l'usage des conversations.

---

## 19. Ajouter un nouveau fournisseur (procédure)

1. **Découvrir l'API** : F12 → Réseau → Fetch/XHR → relever l'URL, la méthode, les paramètres et la réponse. S'il n'y a pas d'API : fournisseur `MANUAL`, terminé.
2. **Choisir la famille** : `BILLS`, `SUBSCRIPTION`, `PREPAID` ou `MANUAL`.
3. **Créer le dossier** `src/core/providers/<code>/` :
   - `index.ts` : définition (`fields`, `fetch`, `display`, `paymentLink`, schémas Zod) ;
   - `fixtures/` : réponses réelles anonymisées (nominale, vide, erreur) ;
   - `<code>.test.ts` : tests propres au fournisseur, si besoin.
4. **Ajouter une ligne** dans `registry.ts`.
5. **Ajouter la photo d'aide** (`public/aide/<code>-reference.jpg`).
6. **Lancer les tests** : le test de contrat commun (`tests/providers/contract.test.ts`) s'applique automatiquement. Il exige pour un fournisseur automatique au moins une fixture avec factures, une vide, une `INVALID_REFERENCE` et une `PROVIDER_FORMAT`. Format d'une fixture : `{ description, source, reference, response: { status, body }, expect: { error } | { holderName?, dues } }`. Toujours des valeurs fictives : le dépôt est public.
7. **Essayer pour de vrai** : `pnpm kpoda sync <CODE> <référence>` (rien n'est écrit en base, le nom est masqué). Puis `pnpm db:seed` pour l'ajouter au catalogue.
8. **Déployer** : le fournisseur apparaît en `BETA` (visible des testeurs).
9. **Tester avec de vrais comptes**, puis le passer en `ACTIVE` depuis l'admin.

**Aucune migration de base, aucune modification du bot, du web ou des notifications.**

Pistes : Canal+, opérateurs internet, SBEE prépayé, autres services de service-public.bj.

---

## 20. Feuille de route

L'ordre de réalisation complet, étape par étape, avec le critère « **Fini quand** » de chacune, est dans **[pipeline.md](pipeline.md)**. Résumé :

| # | Étape | État au 03/12/2026 |
|---|---|---|
| 0 | Fondations (projet, base, CI) | **Terminée** : CI au vert, catalogue chargé, pull request fusionnée |
| 1 | Socle technique (chiffrement, formats, journaux, limites, audit) | **Terminée** (pull request `etape-1-socle`) : 53 tests, 7 garde-fous vérifiés sur la base en ligne |
| 2 | Design system (thème clair et sombre, composants Kpoda) | À faire |
| 3 | Authentification (Google, email, WhatsApp) | À faire |
| 4 | Fournisseurs (SBEE, SONEB, manuels) | À faire |
| 5 | Moteurs et cas d'usage | À faire |
| 6 | Application web | À faire |
| 7 | Automatisation (worker) | À faire |
| 8 | WhatsApp (bot complet) | À faire |
| 9 | Back-office et service client | À faire |
| 9 bis | Partage des services avec les proches | Code fait (2026-12-13) ; envois en attente du worker en ligne |
| 9 ter | Application installable (PWA) | Code fait (2026-12-13) ; essai sur de vrais téléphones et logo à faire |
| 9 quater | Notifications dans l'application | Cloche, réveil automatique, téléphone et notifications immédiates entre personnes : code fait (2026-12-14) ; réveil activé en ligne (2026-12-14), essai sur de vrais téléphones à faire |
| 10 | Données (consentements, analytics, Metabase) | Code fait (2026-12-14) ; Metabase à installer avec le serveur |
| 11 | Mise en production | À faire |
| 12 | Bêta puis lancement | À faire |

**En parallèle, dès maintenant** : nom de domaine, service d'envoi d'emails, projet Google Cloud, compte Meta Business et vérification de l'entreprise, numéro WhatsApp dédié, logo, juriste. Voir [pipeline.md](pipeline.md), section 3.

**Après le lancement** : Mobile Money, nouveaux fournisseurs, notes vocales et langues locales, IA. Voir [pipeline.md](pipeline.md), section 5.

---

## 21. Décisions ouvertes

| Sujet | Options | Recommandation actuelle |
|---|---|---|
| Logo | — | À définir maintenant que la palette est choisie (D14) ; une version provisoire suffit pour l'écran de consentement Google |
| Service d'envoi d'emails | Brevo / Resend | ✅ **Brevo**, choisi le 2026-12-03 (interface en français, SMS possible plus tard) |
| Numéro WhatsApp obligatoire à l'inscription ? | Obligatoire / « Plus tard » possible | « Plus tard » possible, avec un bandeau : sans numéro vérifié, pas de rappels |
| Historique partagé pour un nouvel abonné | Tout / 6 mois / rien | 6 mois |
| Double confirmation « réglée » | 1 ou 2 synchronisations | 1 + disjoncteur, ajustable |
| Fréquence de synchronisation | Quotidienne / 2 jours | Quotidienne au départ |
| Modèle économique | Gratuit limité + premium / tout payant | 2 services gratuits, payant au-delà |
| Hébergement | Europe / Afrique de l'Ouest / Bénin | Europe techniquement (aucun blocage géographique constaté), **mais c'est un transfert de données hors du Bénin** : à valider avec l'APDP ou un juriste avant la bêta |
| Nom de domaine | kpoda.bj / kpoda.app / … | À vérifier |
| Support client | Boîte de réception intégrée / Chatwoot | Intégrée (passage bot ↔ humain maîtrisé, contexte client, un seul webhook) |
| Analyse produit | Événements maison + Metabase / PostHog | Maison + Metabase au départ ; PostHog si le besoin grandit |
| Chiffrement applicatif | Numéros, références, noms, conversations / plus large | Ces quatre champs dès la phase 1 (difficile à ajouter après coup) |
| Usage des conversations WhatsApp pour l'IA | Oui avec consentement / non | Seulement avec consentement explicite et après vérification des conditions WhatsApp Business |

---

*Kpoda – développé par lk.corp solution.*
