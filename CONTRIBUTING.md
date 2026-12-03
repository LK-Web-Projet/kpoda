# Contribuer à Kpoda

> Kpoda · développé par **lk.corp solution**
> Ordre de travail : [documentation/pipeline.md](documentation/pipeline.md) · Journal : [HISTORIQUE.md](HISTORIQUE.md)

## Branches

- `main` est protégée : on n'y pousse jamais directement, tout passe par une **pull request** avec la CI au vert.
- Une branche par étape ou par sujet :
  - `etape-<n>-<sujet>` pour une étape de la pipeline (`etape-3-auth`) ;
  - `fix/<sujet>`, `docs/<sujet>`, `chore/<sujet>` pour le reste.

## Messages de commit

Format : `type(portée facultative): description courte, en français, à l'impératif présent ou au nom`.

| Type | Usage |
|---|---|
| `feat` | Nouvelle fonctionnalité |
| `fix` | Correction de bug |
| `docs` | Documentation seule (y compris `HISTORIQUE.md`) |
| `style` | Apparence, thème, CSS (sans changement de comportement) |
| `refactor` | Réorganisation du code sans changement de comportement |
| `test` | Ajout ou correction de tests |
| `chore` | Outillage, configuration, dépendances |
| `ci` | Intégration continue |
| `security` | Correctif ou renforcement de sécurité |

Exemples : `feat(auth): connexion par code email`, `fix(sbee): référence avec espaces`, `ci: ajout de gitleaks`.

## Avant d'ouvrir une pull request

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Puis :
1. ajouter l'entrée dans `HISTORIQUE.md` (quoi, pourquoi, erreurs rencontrées, solutions, date) ;
2. remplir le modèle de pull request ;
3. après la fusion, inscrire le hash du commit dans l'entrée de `HISTORIQUE.md`.

## Règles de code (rappel)

- Le noyau `src/core` ne dépend **jamais** de Next.js.
- **L'autorisation est vérifiée dans chaque cas d'usage**, pas seulement dans `proxy.ts`.
- Toute entrée extérieure (formulaire, webhook, API d'un fournisseur) passe par **Zod**.
- Aucun secret ni aucune donnée personnelle réelle dans le code, les tests, les fixtures ou les journaux.
- Interface : mode clair **et** sombre, écran de 360 px, couleur toujours accompagnée d'une icône et d'un mot ([charte graphique](documentation/charte-graphique.md)).
- Prisma reste en **7.10.1** tant que la version 8 n'est pas stable et validée.
