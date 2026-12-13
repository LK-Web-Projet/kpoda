# Kpoda

> Suivi et rappel des factures (électricité, eau, loyer…), sur le web et sur WhatsApp.
> **Kpoda** = « Kpɔn » (regarde, en fon) + « Da » (dashboard). Développé par **lk.corp solution**.

État : **étape 0 (fondations) en cours** : structure initialisée, palette appliquée, aucune fonctionnalité codée pour l'instant. Voir [documentation/pipeline.md](documentation/pipeline.md).

## Documentation

| Document | Contenu |
|---|---|
| [HISTORIQUE.md](HISTORIQUE.md) | **Journal de toutes les modifications** (quoi, pourquoi, erreurs, solutions, date, commits) |
| [documentation/pipeline.md](documentation/pipeline.md) | **Ordre de développement**, étape par étape, de la fondation au lancement |
| [documentation/idéé.md](documentation/idéé.md) | Spécification de référence (architecture, modèle de données, bot, web, décisions) |
| [documentation/charte-graphique.md](documentation/charte-graphique.md) | Couleurs (clair : Indigo & Sable ; sombre : Nuit & Or), typographie, principes d'interface |
| [documentation/securite.md](documentation/securite.md) | Sécurité |
| [documentation/donnees-et-ia.md](documentation/donnees-et-ia.md) | Données, consentements, analytics, IA |
| [documentation/back-office.md](documentation/back-office.md) | Administration et service client |

## Stack

Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · shadcn/ui (Base UI) · Prisma 7.10 (stable) · PostgreSQL · pg-boss · Zod 4 · Vitest

> ⚠️ Prisma : l'étiquette `latest` sur npm pointe vers une **version candidate 8.0.0-rc**. Les versions sont fixées à **7.10.1** dans `package.json` ; ne pas lancer `npm i prisma@latest`.

## Démarrer en local

Prérequis : Node.js 24, pnpm 10. Docker n'est **pas** nécessaire.

```bash
pnpm install
cp .env.example .env          # puis compléter
pnpm db:dev                   # seulement pour la base locale (prisma dev), dans un terminal séparé
pnpm db:generate              # génère le client Prisma (src/generated/prisma)
pnpm secrets:init             # génère les clés de chiffrement manquantes dans .env
pnpm db:migrate               # applique les migrations
pnpm db:seed                  # catalogue des fournisseurs (SBEE, SONEB, loyer…)
pnpm lancer                   # tout en une commande : http://localhost:3000
```

### Une seule commande : `pnpm lancer`
Au quotidien, `pnpm lancer` suffit. Dans le même terminal, chaque ligne préfixée par son programme :
1. vérifie `.env` (sans jamais afficher les valeurs) ;
2. démarre la base locale (`prisma dev`) si `DATABASE_URL` pointe vers `localhost` ;
3. applique les migrations en attente (`prisma migrate deploy`) ;
4. lance ensemble **[site]** (`next dev`), **[worker]** (relancé à chaque modification) et **[tunnel]** (ngrok, seulement si `APP_URL` est une adresse `https` publique).

`Ctrl+C` arrête tout. Options : `--sans-worker`, `--sans-tunnel`, `--sans-migration` (ex. `pnpm lancer --sans-worker`).
Avec la base locale, le worker n'est pas lancé (elle n'accepte qu'une connexion à la fois).

### Base de données : en ligne ou locale
Deux possibilités, au choix dans `DATABASE_URL` (voir `.env.example`) :
- **Prisma Postgres (en ligne)** : accepte plusieurs connexions, donc convient aussi au worker. **Données de test uniquement** : aucune donnée réelle de client tant que l'hébergement n'est pas validé (APDP).
- **`prisma dev` (locale)** : décrite ci-dessous.

### Base de données locale (`prisma dev`)
- `prisma dev` lance un PostgreSQL **embarqué (PGlite)**, sans installation. Il ne gère **qu'une connexion à la fois** : suffisant pour l'application, limité pour le worker pg-boss.
- Si une commande Prisma semble bloquée, vérifier que `CHECKPOINT_DISABLE=1` est bien dans `.env` (la vérification de mise à jour en ligne peut bloquer).
- Pour le worker, utiliser la base en ligne (ou un PostgreSQL complet installé localement).

## Contribuer
Branches, messages de commit et vérifications avant une pull request : [CONTRIBUTING.md](CONTRIBUTING.md). La CI (GitHub Actions) vérifie lint, types, tests, build, dépendances vulnérables, secrets (gitleaks) et sécurité du code (Semgrep).

## Scripts

| Script | Rôle |
|---|---|
| `pnpm lancer` | **Tout en une commande** : base locale si besoin, migrations, site, worker, tunnel |
| `pnpm dev` / `build` / `start` | Application Next.js seule |
| `pnpm lint` · `pnpm typecheck` · `pnpm test` | Qualité |
| `pnpm worker` · `pnpm worker:start` | Worker pg-boss : synchronisations, rappels WhatsApp, résumé du mois, invitations, reprise des messages WhatsApp non traités, purge, surveillance (`worker` se relance à chaque modification) |
| `pnpm reveil activer <adresse>` · `couper` · `etat` | Sans worker : la base hébergée (Supabase) réveille le site toutes les 15 minutes pour faire le même travail. **Les rappels partent pour de vrai** |
| `pnpm db:dev` | Base PostgreSQL locale |
| `pnpm db:migrate` · `db:deploy` · `db:generate` · `db:seed` · `db:studio` | Prisma |
| `pnpm secrets:init` | Génère les clés manquantes dans `.env` (ne remplace jamais une clé existante) |
| `pnpm db:check-security` | Vérifie les garde-fous sur la base (chiffrement, contraintes, audit en ajout seul, limites) ; à lancer après chaque `db:deploy` sur un nouvel environnement |

## Structure

```
prisma/                 schéma, migrations, seed
src/
  app/                  Next.js : (public) (auth) (app) admin/ api/
  core/                 domaine pur, sans Next.js : providers, engines, use-cases,
                        notifications, analytics, consent, security, support, format
  channels/whatsapp/    client WhatsApp Cloud API
  bot/                  routeur, intentions, sessions, flows
  jobs/                 pg-boss : planification et tâches
  server/               Server Actions et requêtes pour l'interface
  components/           ui/ (shadcn) · kpoda/ (composants maison)
  lib/                  db, env, crypto, utilitaires
  generated/prisma/     client Prisma généré (non versionné)
tests/                  core, providers, bot, fixtures
worker.ts               point d'entrée du worker
design/                 source des maquettes (planche des palettes)
documentation/          spécifications
```

Détail et règles d'architecture : [documentation/idéé.md](documentation/idéé.md), sections 4 et 6.

---

*Kpoda – développé par lk.corp solution.*
