# Kpoda – Données, analytics et IA

> Kpoda · développé par **lk.corp solution**
> Version 1.0 – 02/12/2026 · Complète [idéé.md](idéé.md) (section 15)

---

## 1. L'ambition

Kpoda doit aussi devenir une **source de données de qualité** :
1. **Améliorer le service** : savoir ce qui marche, ce qui bloque, quand rappeler, qui risque de partir.
2. **Créer de nouvelles fonctions** : facture anormale, prévision du prochain montant, meilleur moment de rappel, bot qui comprend le texte libre (puis les langues locales).
3. **Entraîner des modèles**, et plus tard produire des **études agrégées** (tendances de consommation, saisonnalité, comportements de paiement).

## 2. La règle qui rend cette ambition durable

> **Collecter large, mais chaque donnée a une finalité déclarée, un consentement adapté et une durée de conservation.**

Le Bénin encadre strictement les données personnelles (Code du numérique, livre V, contrôlé par l'**APDP**) :
- finalités déterminées et déclarées ;
- information des personnes ;
- consentement ;
- proportionnalité ;
- durée de conservation limitée ;
- droits d'accès, de rectification, d'opposition et de suppression ;
- encadrement des transferts hors du Bénin.

Une base « tout collectée sans cadre » est **inutilisable** (on ne peut ni la vendre, ni la montrer, ni s'en servir pour entraîner un modèle) et **dangereuse** (sanctions, perte de confiance). Une base collectée proprement est un **actif**.

> ⚠️ **À valider avec un juriste avant le lancement** : formalités APDP (déclaration ou autorisation), hébergement hors du Bénin (transfert), réutilisation des données pour l'entraînement, conditions WhatsApp Business sur l'usage du contenu des conversations.

---

## 3. Consentements par finalité

| Finalité | Exemples | Base | Par défaut |
|---|---|---|---|
| **Service** | Suivre les factures, envoyer les rappels | Contrat (CGU acceptées) | Oui (obligatoire pour utiliser Kpoda) |
| **Amélioration du service** | Statistiques d'usage pseudonymisées, tests A/B, qualité des rappels | Intérêt légitime + information | Oui, avec **opposition possible** |
| **Recherche et entraînement de modèles** | Jeux de données pseudonymisés pour des modèles internes | **Consentement explicite** | **Non** (case non cochée, révocable) |
| **Études agrégées / partenaires** | Tendances par commune, jamais individuelles | Anonymisation stricte | Uniquement des agrégats anonymes |
| **Communications commerciales** | Nouveautés, offres | Consentement explicite | Non |

- Chaque choix est enregistré dans `ConsentRecord` (finalité, version du texte, accordé ou non, canal, date). On sait toujours **qui a accepté quoi, quand, et sur quelle version**.
- Les consentements se gèrent dans **Paramètres → Mes données** (web) ou par le bot (« Mes données »).
- Retirer un consentement exclut la personne des **prochains** jeux de données. Les jeux déjà produits sont datés et versionnés.

**Formulation proposée (inscription, étape 3)** :
> ☐ J'accepte que mes données, rendues anonymes, aident Kpoda à créer de nouveaux services (par exemple prévoir mes prochaines factures). *Modifiable à tout moment.*

---

## 4. Catalogue des données collectées

### 4.1 Compte et profil
| Donnée | Usage | Obligatoire |
|---|---|---|
| Numéro WhatsApp | Connexion, envois | Oui |
| Nom d'affichage | Personnalisation | Non |
| Langue | Messages | Oui (défaut fr) |
| **Commune / arrondissement** (choix dans une liste) | Analyses géographiques, nouveaux services locaux | Non, mais demandé |
| Type de foyer (seul, famille, propriétaire, gestionnaire) | Segmentation, offres | Non |
| Canal d'inscription (web / WhatsApp) | Acquisition | Auto |
| **Source d'acquisition** (UTM, code de parrainage, « Comment nous avez-vous connu ? ») | Marketing | Auto + question facultative |
| Appareil (mobile / ordinateur, système, navigateur) | Compatibilité | Auto |

### 4.2 Services et factures (le cœur de la valeur)
- Fournisseurs, comptes suivis, libellés (« Maison », « Boutique »…), nombre de personnes qui suivent un même compte.
- **Historique complet des échéances** : montants, périodes, dates limites, date d'apparition, date de règlement détectée, règlements partiels. C'est une **série temporelle de consommation** par compteur.
- **Réponses brutes des API** (`raw`) : la source exacte, conservée pour retraiter les données si on améliore la normalisation.
- Santé des fournisseurs (temps de réponse, erreurs, changements de format).

### 4.3 Comportement (événements produit)
- Web : pages vues, clics sur les actions clés, parcours d'inscription (où les gens abandonnent).
- Bot : intention reconnue, bouton touché, message non compris, abandon d'un parcours.
- Rappels : envoyé → délivré → **lu** (statuts Meta) → clic sur « Payer » → **règlement détecté**, avec le délai entre chaque étape.
- Paiement : délai entre l'apparition d'une facture et son règlement, retards.

### 4.4 Communication et support
- **Conversations WhatsApp** (entrantes et sortantes, bot et humain) : chiffrées en base, utiles au support et à l'amélioration du bot.
- Tickets de support : catégorie, délais, résolution, satisfaction.
- **Retours** : NPS trimestriel via WhatsApp (« De 0 à 10… »), satisfaction après un ticket, suggestions.

### 4.5 Ce qu'on ne collecte PAS
- Géolocalisation GPS (la commune suffit).
- Contacts du téléphone, photos, micro (sauf notes vocales envoyées volontairement au bot, plus tard).
- Données de paiement Mobile Money (gérées par FedaPay / KkiaPay ; on ne garde que le statut et la référence de transaction).

---

## 5. Architecture des données

```
 Web · Bot · Worker
        │  track("bill.settled", {...})   ← plan de suivi typé (Zod)
        ▼
 ┌──────────────────────┐    en direct       ┌───────────────────────────┐
 │ PostgreSQL (prod)    │ ─────────────────► │ Schéma "analytics"        │
 │ • tables métier      │  vues SQL          │ • données pseudonymisées  │
 │ • AnalyticsEvent     │  pseudonymisées    │ • agrégats quotidiens     │
 └──────────────────────┘                    └─────────────┬─────────────┘
                                                           │
                         ┌─────────────────────────────────┼───────────────────────┐
                         ▼                                 ▼                       ▼
                 Metabase (tableaux de          Export Parquet versionné      Modèles
                 bord admin, analystes)         (stockage objet chiffré)      (Python / notebooks)
```

**En place (étape 10)** : le schéma `analytics` contient des **vues**, pas des copies. Aucune tâche de nuit, et un compte supprimé en disparaît tout de suite.

| Vue | Contenu |
|---|---|
| `events`, `events_daily` | Événements sous pseudonyme ; totaux par jour (archive comprise) |
| `activity` | Jours où une personne a utilisé Kpoda, pour la rétention |
| `accounts` | Étapes d'inscription, commune, type de foyer, réglages |
| `reminded_bills` | Factures rappelées : premier message, règlement, date limite |
| `messages_daily`, `provider_daily` | Messages par canal ; vérifications par fournisseur |
| `consents`, `data_requests` | Choix de chaque finalité ; demandes de droits |
| `site_visits` | Visites de la vitrine : page, provenance (réseau ou nom du site), appareil, pays, empreinte du visiteur qui change chaque jour. Rubrique « Visites » du back-office |
| `app_installs` | Comptes avec l'application installée, sans identifiant : jour de la première et de la dernière ouverture depuis l'icône, appareil |

- Schéma fermé à tous les rôles sauf l'application. `pnpm metabase activer` crée un rôle qui lit **seulement** ces vues et affiche son mot de passe une seule fois ; `pnpm metabase couper` le retire.
- `scripts/check-security.ts` vérifie que le schéma est fermé et qu'aucune colonne nominative n'y entre.
- Une migration qui change une colonne lue par une vue doit supprimer puis recréer cette vue.

### 5.1 Plan de suivi (*tracking plan*) typé
Tous les événements sont **déclarés dans le code**, avec un schéma. On ne peut pas envoyer un événement inconnu ou mal formé, ce qui garantit des données propres pour l'entraînement.

```ts
// src/core/analytics/events.ts
export const events = {
  "user.signed_up":        z.object({ channel: z.enum(["web", "whatsapp"]), source: z.string().optional() }),
  "service.added":         z.object({ provider: z.string(), kind: z.string(), via: z.enum(["web", "whatsapp"]) }),
  "due.appeared":          z.object({ provider: z.string(), amount: z.number().int(), daysToDue: z.number().int().nullable() }),
  "due.settled":           z.object({ provider: z.string(), amount: z.number().int(), daysLate: z.number().int(), by: z.enum(["api", "user"]) }),
  "reminder.sent":         z.object({ type: z.string(), channel: z.enum(["whatsapp", "email"]).optional(), template: z.string().optional() }),
  "reminder.read":         z.object({ type: z.string(), minutesToRead: z.number().int() }),
  "pay_link.clicked":      z.object({ provider: z.string(), from: z.enum(["web", "whatsapp"]) }),
  "bot.intent":            z.object({ intent: z.string(), via: z.enum(["button", "keyword", "fallback"]) }),
  "bot.not_understood":    z.object({ length: z.number().int() }),
  "support.ticket_closed": z.object({ category: z.string(), minutesToResolve: z.number().int(), csat: z.number().int().optional() }),
  // …
} as const;

export function track<N extends keyof typeof events>(name: N, props: z.infer<(typeof events)[N]>, ctx: TrackContext) { /* … */ }
```

- Stockage : table `AnalyticsEvent`, **en ajout seul**, partitionnée par mois.
- Chaque événement porte un `subjectId` **pseudonyme** (HMAC de l'identifiant utilisateur avec une clé propre à l'analytics), jamais le numéro ni le nom.
- Un événement d'utilisateur ayant refusé l'amélioration du service est enregistré **sans** `subjectId` : il compte dans les totaux, mais n'est pas rattaché à une personne. Si elle refuse plus tard, ses événements passés sont détachés aussi.

### 5.2 Pseudonymisation et anonymisation
| Niveau | Contenu | Accessible à |
|---|---|---|
| **Production** | Données complètes, champs sensibles chiffrés | Application ; équipe via l'admin (audité) |
| **Analytics** (pseudonymisé) | Pas de numéro, de nom ni de référence ; identifiants remplacés par des pseudonymes stables ; commune au lieu d'adresse | Analystes (Metabase) |
| **Jeux d'entraînement** | Comme analytics, **uniquement les utilisateurs ayant consenti**, dates éventuellement décalées, valeurs rares regroupées | Équipe données, sur demande tracée |
| **Agrégats publiables** | Statistiques par commune ou période, groupes d'au moins **10 foyers** | Partenaires, communication |

### 5.3 Jeux de données versionnés
Chaque export d'entraînement a une **fiche** (`dataset card`) : date, requête et filtres, version des consentements pris en compte, nombre de lignes, colonnes, objectif. Il est stocké chiffré dans un stockage objet, et sa création est inscrite dans le journal d'audit.

### 5.4 Outils
| Besoin | Outil | Pourquoi |
|---|---|---|
| Tableaux de bord internes | **Metabase** (auto-hébergé), branché sur le schéma `analytics` en lecture seule | Gratuit, simple, puissant |
| Analyse produit (entonnoirs, rétention) | Requêtes Metabase au départ ; **PostHog** auto-hébergé si le besoin grandit | Éviter un outil de plus au MVP |
| Science des données / modèles | Python (pandas, scikit-learn, statsmodels) sur les exports Parquet | Standard |
| Plus tard | dbt pour les transformations, entrepôt dédié (DuckDB / ClickHouse) | Quand le volume le justifie |

---

## 6. Durées de conservation

| Donnée | Durée | Ensuite |
|---|---|---|
| Codes de vérification, jetons | 24 h | Supprimés |
| Sessions expirées | 90 jours | Supprimées |
| Logs applicatifs | 30 jours | Supprimés |
| Conversations WhatsApp | 12 mois | Contenu supprimé, métadonnées gardées (intention, date) |
| Tickets de support | 24 mois | Anonymisés |
| Événements analytics bruts | 24 mois | Agrégés par jour (`analytics.event_archive`) puis supprimés |
| Visites de la vitrine (`SiteVisit`) | 24 mois | Supprimées |
| Service que plus personne ne suit | 30 jours | Référence, titulaire et intitulés effacés ; montants gardés sans lien avec une personne |
| Factures et historique | Durée de vie du compte | À la suppression du compte : anonymisés (rattachés à un pseudonyme sans lien avec la personne) |
| Journal d'audit | 5 ans | Archivé |
| Jeux d'entraînement | Selon leur fiche | Supprimés à expiration |

La tâche `retention-purge` applique ces règles chaque nuit. **Suppression de compte** : effacement immédiat du numéro, du nom, des références et des conversations ; les factures restent sous forme anonyme pour les statistiques. Les intitulés saisis (loyer, scolarité…), le numéro de facture et la réponse brute du fournisseur sont effacés aussi, sauf si une autre personne suit encore le service.

**Droits des personnes**, accessibles en libre-service (web et bot) :
- **exporter mes données** (fichier JSON / CSV, envoyé par lien temporaire) ;
- **corriger** ;
- **m'opposer** (retirer un consentement) ;
- **supprimer mon compte**.

---

## 7. Feuille de route IA (du plus simple au plus ambitieux)

| # | Fonction | Données | Technique | Valeur |
|---|---|---|---|---|
| 1 | **Facture inhabituelle** (« +45 % par rapport à votre moyenne ») | Historique par compteur | Statistiques simples (écart à la moyenne mobile) | Forte et immédiate : fuite d'eau, erreur de facturation |
| 2 | **Prévision du prochain montant** | Séries par compteur + saisonnalité | Modèles de séries temporelles | Aide au budget |
| 3 | **Meilleur moment pour rappeler** | Statuts lu / clic / règlement | Analyse puis modèle de classement | Plus de factures payées à temps |
| 4 | **Compréhension du texte libre dans le bot** | Messages non compris + intentions corrigées | Classifieur d'intentions, puis LLM | Moins de blocages |
| 5 | **Risque de retard / de départ** | Comportement + historique | Classification | Rappels ciblés, rétention |
| 6 | **Langues locales et voix** (fon, yoruba…) | Notes vocales consenties + transcriptions | Reconnaissance vocale, traduction | Accessibilité pour les non-lettrés |
| 7 | **Études agrégées** | Agrégats anonymes | Tableaux de bord, rapports | Nouvelles sources de revenus (B2B) |

> Si un LLM externe est utilisé (ex. pour le bot), on n'envoie que des textes **pseudonymisés** (numéros, noms et références retirés) et on vérifie les conditions de traitement des données du fournisseur.

---

## 8. Ce que ça change dans le code dès le départ

1. `track()` est appelé dans les cas d'usage dès la phase 1, et pas « plus tard » : les données qu'on n'a pas collectées ne se rattrapent pas.
2. Les tables `ConsentRecord`, `AnalyticsEvent`, `Message` et `Feedback` sont présentes dès la première migration.
3. L'inscription demande (facultativement) la commune, le type de foyer et la source.
4. La page **Paramètres → Mes données** existe dès la bêta.
5. Le schéma `analytics` et Metabase arrivent en phase 5 (avant la bêta), pour mesurer la bêta.
