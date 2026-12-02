# Kpoda

> Suivi et rappel des factures (électricité, eau, loyer…), sur le web et sur WhatsApp.
> **Kpoda** = « Kpɔn » (regarde, en fon) + « Da » (dashboard). Développé par **lk.corp solution**.

État : **structure initialisée**, aucune fonctionnalité codée pour l'instant.

## Documentation

| Document | Contenu |
|---|---|
| [HISTORIQUE.md](HISTORIQUE.md) | **Journal de toutes les modifications** (quoi, pourquoi, erreurs, solutions, date, commits) |
| [documentation/idéé.md](documentation/idéé.md) | Spécification de référence (architecture, modèle de données, bot, web, feuille de route) |
| [documentation/charte-graphique.md](documentation/charte-graphique.md) | Couleurs, typographie, principes d'interface |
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
pnpm db:dev                   # PostgreSQL local (prisma dev), dans un terminal séparé
pnpm db:generate              # génère le client Prisma (src/generated/prisma)
pnpm db:migrate               # applique les migrations
pnpm dev                      # http://localhost:3000
```

### Base de données locale (`prisma dev`)
- `prisma dev` lance un PostgreSQL **embarqué (PGlite)**, sans installation. Il ne gère **qu'une connexion à la fois** : suffisant pour l'application, limité pour le worker pg-boss.
- Si une commande Prisma semble bloquée, vérifier que `CHECKPOINT_DISABLE=1` est bien dans `.env` (la vérification de mise à jour en ligne peut bloquer).
- Pour le worker (phase 3), prévoir un vrai PostgreSQL : installeur Windows officiel, ou Docker.

## Scripts

| Script | Rôle |
|---|---|
| `pnpm dev` / `build` / `start` | Application Next.js |
| `pnpm lint` · `pnpm typecheck` · `pnpm test` | Qualité |
| `pnpm worker` | Worker (tâches planifiées, files) |
| `pnpm db:dev` | Base PostgreSQL locale |
| `pnpm db:migrate` · `db:deploy` · `db:generate` · `db:seed` · `db:studio` | Prisma |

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
