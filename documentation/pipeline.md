# Kpoda – Pipeline de développement

> Kpoda · développé par **lk.corp solution**
> Version 1.0 – 02/12/2026
>
> L'ordre de réalisation, du premier commit au lancement. On avance **une étape à la fois**.
> Une étape est terminée quand son critère « **Fini quand** » est atteint, que les tests passent et que l'entrée correspondante est écrite dans [HISTORIQUE.md](../HISTORIQUE.md).
> Seule exception : la **piste administrative** (section 3), à mener en parallèle dès maintenant, car certains délais ne dépendent pas de nous.

---

## 1. Vue d'ensemble

| # | Étape | Résultat | Dépend de |
|---|---|---|---|
| 0 | **Fondations** | Projet, base de données, intégration continue | — |
| 1 | **Socle technique** | Chiffrement, formats, journaux, limites de débit, audit | 0 |
| 2 | **Design system** | Thème clair et sombre, composants Kpoda, mises en page | 0 |
| 3 | **Authentification** | Google, email, WhatsApp ; sessions ; « Mes appareils » | 1, 2 |
| 4 | **Fournisseurs** | SBEE, SONEB, services manuels | 1 |
| 5 | **Moteurs et cas d'usage** | Échéances, résumé, ajout de service, « J'ai payé » | 4 |
| 6 | **Application web** | Tous les parcours client sur le web | 3, 5 |
| 7 | **Automatisation** | Worker : synchronisation quotidienne, rappels | 5 |
| 8 | **WhatsApp** | Bot au même niveau que le web, rappels envoyés | 6, 7, vérification Meta |
| 9 | **Back-office** | Administration, service client | 8 |
| 9 bis | **Partage avec les proches** | Services choisis pour chaque proche, puis lecture dans son propre compte | 7, 8, 9 ; worker en ligne pour les envois |
| 9 ter | **Application installable** | Kpoda s'installe depuis le navigateur (PWA) | 6 |
| 9 quater | **Notifications dans l'application** | Cloche, réveil automatique sans worker, notifications sur le téléphone, notifications immédiates entre personnes | 7, 9 ter |
| 10 | **Données** | Consentements, analytics, Metabase, droits des personnes | 6, 8 |
| 11 | **Mise en production** | Serveur durci, sauvegardes, supervision, test d'intrusion | toutes |
| 12 | **Bêta puis lancement** | Premiers utilisateurs réels | 11 |

**Pourquoi cet ordre ?**
- On commence par ce dont **tout le reste dépend** : fondations, sécurité, design. On termine par ce qui **dépend de tout** : la production et le lancement.
- Le **cœur métier** (étapes 4 et 5) ne dépend ni de Next.js ni de WhatsApp : il se teste seul, sans interface.
- Le **web passe avant le bot WhatsApp complet** : il se teste sans l'accord de Meta, et le bot réutilisera exactement les mêmes cas d'usage. Pendant ce temps, la vérification Meta suit son cours (piste administrative).
- La **connexion par WhatsApp** arrive dès l'étape 3, grâce au **numéro de test** que Meta fournit sans attendre la vérification de l'entreprise.

---

## 2. Les étapes en détail

### Étape 0 – Fondations
- [x] Next.js 16, Tailwind CSS 4, shadcn/ui, Prisma 7.10.1, pg-boss, Zod, Vitest
- [x] Schéma Prisma complet + première migration
- [x] Dépôt GitHub `LK-Web-Projet/kpoda`
- [x] Palette décidée et appliquée aux variables de thème (clair : Indigo & Sable ; sombre : Nuit & Indigo depuis le 09/12/2026, auparavant Nuit & Or)
- [x] **Base de données multi-connexions** : base en ligne **Prisma Postgres** (migration `init` appliquée, catalogue chargé), en plus de `prisma dev` en local. Données de test uniquement
- [x] **Intégration continue (GitHub Actions)** écrite (`.github/workflows/ci.yml`) : lint, typecheck, tests, build, `pnpm audit`, gitleaks (recherche de secrets), Semgrep (analyse de sécurité du code). **Vue au vert sur GitHub le 2026-12-03** (4 vérifications sur 4)
- [x] Règles ESLint de sécurité (`eslint-plugin-security`)
- [ ] Protection de la branche `main` : passage obligatoire par une pull request avec CI verte (réglage GitHub, par un administrateur de l'organisation)
- [x] Conventions : [CONTRIBUTING.md](../CONTRIBUTING.md) (branches, messages de commit), modèle de pull request
- [x] Seed du catalogue : SBEE, SONEB, loyer, scolarité, tontine, autre (en `BETA`)
- [ ] Exclure le dossier du projet de l'analyse en temps réel de Windows Defender (compilations nettement plus rapides)

**Fini quand** : une pull request de test passe la CI au vert, et `pnpm db:seed` remplit le catalogue.

### Étape 1 – Socle technique
`src/lib/` · `src/core/security/` · `src/core/format/`
- [x] Clés validées au premier usage (32 octets, une par usage, toutes différentes) ; `pnpm secrets:init` génère les manquantes
- [x] `crypto` : chiffrement AES-256-GCM versionné, empreintes HMAC (index aveugles), extension Prisma qui chiffre et déchiffre automatiquement, **contraintes en base** qui refusent toute valeur en clair
- [x] `format` : montants (`94 826 FCFA`), dates familières (« avant le 07/12 », « dans 3 jours »), numéros (E.164, numéros béninois à 10 chiffres, anciens numéros à 8 chiffres complétés par 01)
- [x] Journal applicatif avec masquage automatique (numéros, emails, références, codes, secrets)
- [x] Limites de débit (compteur atomique en base), identités bloquées, journal d'audit en ajout seul (déclencheur SQL)
- [x] Erreurs métier typées, avec un message simple pour l'utilisateur
- [x] Tests unitaires de tout ce qui précède (53 tests), plus `pnpm db:check-security` sur la vraie base

**Fini quand** : un numéro enregistré est illisible dans la base, mais retrouvable par son empreinte ; tous les tests passent. ✅ **Atteint le 2026-12-03** (`pnpm db:check-security` : 7 garde-fous sur 7).

### Étape 2 – Design system
`src/components/` · `src/app/globals.css`
- [x] Bascule clair / sombre : suit le réglage du téléphone, et le choix de l'utilisateur est mémorisé
- [x] Composants shadcn/ui de base : bouton, champ, carte, dialogue, panneau, notification, onglets…
- [x] Composants Kpoda : `StatusBadge`, `Amount`, `TotalCard`, `ServiceCard`, `ProviderTile`, `FieldWithHelp`, `SyncStamp`, `BottomNav`
- [x] Trois mises en page : pages publiques, connexion, application (avec la barre du bas)
- [x] Page de démonstration des composants, visible en développement seulement (`/design`)
- [x] Validation visuelle : clair et sombre, à 360 px de large — faite le 2026-12-23 sur toutes les pages de l'application, pas seulement `/design` (voir HISTORIQUE)

**Fini quand** : chaque composant est validé dans les deux modes, sur un petit écran de téléphone (360 px de large).

### Étape 3 – Authentification
`src/app/(auth)/` · `src/core/auth/` · `src/proxy.ts` — conception détaillée : [idéé.md](idéé.md), décision D15 et section 12.1
- [x] Écran de connexion à trois boutons : **[Continuer avec Google]**, **[Continuer avec WhatsApp]**, **[Recevoir un code par email]**
- [x] Google (OAuth 2.0 avec PKCE, bibliothèque Arctic) — à activer : clés `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`
- [x] Email : code à 6 chiffres, valable 10 minutes, 5 essais au maximum — envoi par **Brevo** (choisi le 2026-12-03) ; à activer : `BREVO_API_KEY`
- [x] WhatsApp : message prérempli envoyé au bot, avec confirmation « Oui, c'est moi » ; en repli, code reçu par WhatsApp — testé avec le simulateur `/simulateur-whatsapp`
- [ ] WhatsApp : branchement sur le numéro de test Meta (via un tunnel Cloudflare) — en attente des clés `WA_*`
- [x] Rattachement : une même adresse email (Google ou code) ouvre le même compte
- [x] Sessions maison : jeton haché en base, cookie sécurisé, 30 jours glissants, page « Mes appareils », déconnexion à distance
- [x] `proxy.ts` : protège l'espace client et l'administration ; l'autorisation reste vérifiée dans chaque cas d'usage
- [x] Turnstile, limites de débit, blocage temporaire après des échecs répétés — à activer : clés `TURNSTILE_*`
- [x] Acceptation des conditions et de la politique de confidentialité à l'inscription (`ConsentRecord`)
- [x] Migration du schéma : email, identités de connexion (`AuthIdentity`), numéro facultatif tant qu'il n'est pas vérifié

**Fini quand** : les trois méthodes ouvrent un compte ; Google et le code email aboutissent au même compte pour la même adresse ; les tests d'attaque (code réutilisé, code expiré, force brute, session volée puis révoquée) échouent tous.

### Étape 4 – Fournisseurs
`src/core/providers/`
- [x] Tests restants sur les API : SBEE depuis l'extérieur, comportement avec une référence invalide (SBEE et SONEB), préremplissage des pages officielles (résultats : [idéé.md §3](idéé.md#3-api-découvertes))
- [x] Contrat `defineProvider`, registre, base commune service-public.bj
- [x] SBEE, SONEB, fournisseurs manuels (loyer, scolarité, tontine, autre)
- [x] Réponses réelles enregistrées et anonymisées (fixtures), test de contrat commun à tous les fournisseurs
- [x] Commande de diagnostic : `pnpm kpoda sync SONEB <référence>` (et `pnpm kpoda providers`)
- [x] Factures réelles SBEE et SONEB affichées par la commande, normalisées

**Fini quand** : la commande affiche les factures réelles, normalisées ; ajouter un fournisseur ne demande qu'un fichier et aucune migration.

> ✅ Terminée le 2026-12-04 : une facture réelle SBEE et une SONEB lues et normalisées ; référence inconnue ou refusée reconnue chez les deux.

### Étape 5 – Moteurs et cas d'usage
`src/core/engines/` · `src/core/use-cases/` · `src/core/analytics/`
- [x] Moteurs `BILLS` et `MANUAL` (`SUBSCRIPTION` préparé), rappels dédupliqués
- [x] Garde-fous : « un échec n'est jamais un paiement », disjoncteur par fournisseur
- [x] Cas d'usage, chacun avec son contrôle d'autorisation et son événement `track()` : ajouter un service, vérifier sans enregistrer, actualiser, résumé, historique, « J'ai payé », renommer / sourdine, ne plus suivre, afficher le titulaire (bouton « œil »), destinataires
- [x] Plan de suivi analytics typé (schémas stricts)
- [x] Stockage PostgreSQL des cas d'usage et assemblage serveur (`serviceDeps()`)
- [x] Fournisseur manuel « Abonnement » 🔁

**Fini quand** : des scénarios complets (nouvelle facture → réglée → facture suivante ; service manuel récurrent) passent en tests, sans aucune interface.

> ✅ Terminée le 2026-12-04 (tests/core/use-cases.test.ts, tests/core/engines.test.ts). Migration `20261204120000_moteurs_cas_usage` à appliquer : `pnpm db:deploy`.

### Étape 6 – Application web
`src/app/(app)/` · `src/app/(public)/` · `src/server/`
- [x] Parcours d'inscription en 3 étapes
- [x] Accueil, services, ajout d'un service, détail et historique, échéance
- [x] Destinataires, paramètres, « Mes données » (consentements, export, suppression), aide
- [x] Pages publiques : accueil, conditions, confidentialité ; page de paiement `/p/[token]`

**Fini quand** : une personne peu à l'aise avec le numérique ajoute seule sa facture SBEE en moins de 3 minutes.

> 🟡 Code terminé le 2026-12-04 (243 tests, build réussi). Reste le test réel du critère de fin avec une personne peu à l'aise avec le numérique. Migration `20261204180000_application_web` à appliquer (`pnpm db:deploy`), puis `pnpm kpoda activer tous` pour rendre les fournisseurs visibles.

**Ajout du 2026-12-14 – Retrouver et nommer ses services**
`src/core/service-filter.ts` · `src/components/kpoda/services/service-browser.tsx` · `src/core/providers/manual/index.ts`
- [x] Page Services : filtres par type et recherche, sans rechargement, services partagés compris ; rien de tout cela avec un seul service
- [x] Échéance saisie à la main : un seul nom, et les échéances déjà créées le suivent quand on le change
- [x] « Autre échéance » : catégorie facultative (suggestions ou texte libre), sur le site et dans le bot, modifiable ensuite

**Ajout du 2026-12-29 – Membres testeurs (back-office)**
`src/core/staff/customers.ts` · `src/app/admin/(espace)/utilisateurs/page.tsx` · `src/app/admin/(espace)/utilisateurs/[id]/page.tsx`
- [x] Fiche client : « Passer en membre testeur » / « Repasser en client » (`users.tester`, exploitation seulement), note facultative, journalisé
- [x] Date du premier passage gardée : « ancien membre testeur depuis le … »
- [x] Page Clients : filtres « Membres testeurs » et « Anciens membres testeurs » ; pastille dans les résultats de recherche
- [x] Migration `20261229120000_membres_testeurs` appliquée à la base hébergée (2026-12-29)
- [x] Côté client : carte « Membre testeur depuis … » en haut des Réglages, avec un lien pour écrire à l'équipe (2026-12-30)
- [ ] Avantage des membres testeurs le jour où l'offre payante existe (à décider)

**Ajout du 2026-12-23 quater – Vos catégories**
`src/core/use-cases/custom-categories.ts` · `src/components/kpoda/services/custom-category-tile.tsx` · `src/app/(app)/services/ajouter/page.tsx`
- [x] « Ajouter un service » : « Vos catégories » en tuiles ; une tuile ouvre le formulaire avec la catégorie remplie
- [x] Ses catégories en tête des suggestions, à l'ajout et dans « Réglages de ce service »
- [ ] Bot : proposer aussi ses catégories dans « Ajouter » (plus tard)

**Ajout du 2026-12-23 ter – État des fournisseurs, complet**
`src/server/services/health.ts` · `src/app/(app)/aide/page.tsx` · `src/app/(app)/services/[id]/page.tsx`
- [x] Page Aide : l'état passe en haut ; un fournisseur arrêté par l'équipe reste affiché à qui le suit ; la pause générale des vérifications se voit ; dernière vérification réussie ; quoi faire en cas de souci
- [x] Fiche d'un service : le même message quand son fournisseur répond mal, est en pause ou arrêté

**Ajout du 2026-12-23 – Les personnages dans l'application**
`src/components/kpoda/troupe.tsx` · `src/components/kpoda/mascot.tsx`
- [x] Inscription : la troupe sur la connexion et les conditions, un personnage par étape
- [x] Pages vides avec personnages et une action : accueil, Services, Notifications, Calendrier, Mes dépenses, Proches
- [x] Réussites : « Tout est prêt ! », total tout réglé, service ajouté sans facture en cours

**Ajout du 2026-12-19 bis – Nouvelle page de présentation**
`src/app/(vitrine)/` · `src/components/kpoda/landing/` · `src/components/kpoda/public-footer.tsx`
- [x] Modèle « la troupe » : personnages (SBEE, SONEB, Loyer, CanalBox, Scolarité, Tontine), « Sans / Avec Kpoda », compteur de dates, profils, graphique Entreprises, comment ça marche, questions, appel final
- [x] Le mois de démonstration (calendrier + téléphone qui reçoit les rappels, « Lancer le mois ») repris de la maquette B
- [x] Animations coupées si le téléphone demande moins de mouvement ; montants fictifs dits partout
- [ ] Avis de quelques vrais utilisateurs (compréhension en moins de 10 secondes)

**Ajout du 2026-12-19 – Calendrier des échéances**
`src/core/calendar.ts` · `src/core/use-cases/calendar.ts` · `src/app/(app)/calendrier/` · `src/core/bot/calendar.ts` · `src/core/calendar-ics.ts`
- [x] Page « Calendrier » : mois en grille ou en liste, bandeau du mois (reste à payer, payé, semaine la plus chargée), filtre Tout / Les miens / Mes proches, détail du jour avec [Payer] ou [J'ai payé] ; accès depuis l'accueil
- [x] Dates prévues (échéances manuelles qui reviennent, pas encore créées) et estimées (SBEE, SONEB : jour et montant habituels, 3 mois au plus ; abonnement : fin connue puis un réabonnement par mois)
- [x] Bot : « 📅 Calendrier » dans le menu (à la place de « Actualiser »), mois d'avant et d'après en boutons
- [x] « Ajouter à mon agenda » : fichier .ics des 12 prochains mois, dates sûres seulement, rappel la veille
- [ ] Essai sur de vrais téléphones (ouverture du fichier .ics sur iPhone et Android)

**Ajout du 2026-12-15 – « Chez vos proches » sous le total**
`src/core/shared-digest.ts` · `src/components/kpoda/total-card.tsx`
- [x] Carte du total de l'accueil : une ligne par personne qui vous partage ses services (nombre, montant, état), trois au plus ; la toucher mène à « Partagés avec vous » ; le total reste le vôtre
- [x] La même chose dans le bot (« Mes factures », sous le total) et dans l'email du résumé

### Étape 7 – Automatisation
`worker.ts` · `src/jobs/`
- [x] pg-boss : synchronisation quotidienne, échéances manuelles, rappels (avec heures silencieuses), regroupement, résumé mensuel
- [x] Purge selon les durées de conservation, surveillance de sécurité

**Fini quand** : sur 7 jours simulés, chaque échéance déclenche le bon rappel, une seule fois.

> ✅ Critère vérifié le 2026-12-04 par `tests/core/notifications.test.ts` : 7 jours simulés au quart d'heure, avec deux personnes qui suivent le même compteur à des heures différentes, un proche et un loyer. Chaque tâche passe deux fois par quart d'heure, sans aucun doublon. Migration `20261204210000_automatisation` à appliquer (`pnpm db:deploy`), puis lancer `pnpm worker`, qui demande une base acceptant plusieurs connexions (Prisma Postgres en ligne).

### Étape 7 bis – Abonnements (CanalBox) et messages choisis par service
`src/core/providers/canalbox/` · `src/core/engines/subscription.ts` · `src/core/notifications/`
- [x] Fournisseur CanalBox (famille `SUBSCRIPTION`) : lecture de la page de réabonnement, date de fin, formule, connexion active ou coupée
- [x] Rappels d'abonnement : J-7, J-3, J-1, le jour J, puis « coupé » et « renouvelé jusqu'au … » ; jamais « en retard » ni « nouvelle facture »
- [x] Deux cases sur chaque service : « Nouvelle facture disponible » et « Rappel avant la date »

**Fini quand** : un abonnement simulé reçoit chaque rappel avant sa date de fin, une seule fois, puis « coupé » ou « renouvelé » ; une case décochée coupe ses messages et eux seuls.

> ✅ Critère vérifié le 2026-12-05 par `tests/core/notifications.test.ts` (abonnement CanalBox simulé du 21/12 au 09/01) et `tests/providers/contract.test.ts` (pages CanalBox enregistrées, données fictives). Migration `20261205120000_alertes_par_service` à appliquer (`pnpm db:deploy`), puis `pnpm db:seed` pour créer le fournisseur CanalBox (en BETA) et `pnpm kpoda activer CANALBOX` pour le montrer à tous.

### En attendant l'étape 8 – Rappels par email, WhatsApp en pause
`src/core/notifications/` · `src/channels/email/` · `src/lib/whatsapp-pause.ts`
- [x] Rappels par email pour qui n'est pas joignable sur WhatsApp (même texte, objet clair, réessais)
- [x] `WHATSAPP_ENABLED=false` : connexion, numéro et destinataires WhatsApp affichés « temporairement indisponibles », rappels par email
- [x] `pnpm kpoda email-test <adresse>` : rappel d'exemple envoyé par le même chemin que le worker

> ✅ Vérifié le 2026-12-06 par `tests/core/notifications.test.ts` (bloc « rappels par email ») : 293 tests passent. Pour l'activer : `WHATSAPP_ENABLED=false` dans `.env`, puis relancer `pnpm dev` et `pnpm worker`.

### Profil et canaux de réception
`src/core/profile/` · `src/core/auth/email-verify.ts` · `src/components/kpoda/channel-choices.tsx`
- [x] Mon profil : prénom, nom (chiffré), commune, foyer
- [x] « Recevoir mes rappels par » ☑ Email ☑ WhatsApp ; les deux cochés → le même rappel des deux côtés
- [x] Ajouter ou changer son email (code de 6 chiffres envoyé à la nouvelle adresse)
- [x] Inscription : nouvelle étape 1 « Vous » (prénom, nom, canaux)
- [x] Au plus 2 proches par compte
- [x] Proches par email et/ou WhatsApp : premier email (qui l'a ajouté), résumé + invitation à découvrir Kpoda, lien « Ne plus recevoir » (page `/arret/<jeton>` et désinscription en un clic de la messagerie)

> ✅ Vérifié le 2026-12-06 : 310 tests passent, typecheck et lint OK. Migration `20261206120000_profil_et_canaux` à appliquer (`pnpm db:deploy`).

### Étape 8 – WhatsApp
`src/channels/whatsapp/` · `src/core/bot/` · `src/bot/` · `src/app/api/webhooks/whatsapp/`

Découpée en trois parties (décision du 2026-12-07) :

**Partie 1 – Le bot** (testable dans le simulateur, sans Meta)
- [x] Inscription par WhatsApp : présentation, [J'accepte] (conditions et confidentialité), prénom, puis premier service ; pays autorisés seulement
- [x] Menu (liste interactive), mes factures, actualiser, ajouter un service (questions venues des `fields` du fournisseur, aperçu avec nom masqué, échéances manuelles : montant, date, fréquence), payer (lien `/p/…`), « J'ai payé »
- [x] « Ouvrir le site » : lien de connexion à usage unique, 15 min (`/connexion/lien/<jeton>`, bouton « Se connecter »)
- [x] Mémoire de la conversation 30 min (`BotSession`, réponses en cours chiffrées) ; mots-clés ; bot muet si un conseiller a repris la conversation
- [x] Client Cloud API : listes interactives ; simulateur : listes

**Partie 2 – Le reste du menu** (2026-12-08)
- [x] Proches (ajout par email ou WhatsApp, retrait), Réglages (jour et heure du résumé, canaux, types de messages), Mes données (consentements, export via un lien vers le site, suppression en écrivant SUPPRIMER)
- [x] « Parler à un conseiller » : demande enregistrée (chiffrée, canal WhatsApp), bot muet 48 h au plus (la fenêtre de 24 h reste ouverte pour la réponse) ; la réponse elle-même viendra du back-office (étape 9)

**Partie 3 – Branchement sur Meta** (2026-12-08)
- [x] Webhook : message enregistré (contenu chiffré, idempotent), réponse 200 immédiate, traitement juste après (`after()`), reprise par le worker (`handle-inbound`, chaque minute) ; accusés de livraison et de lecture → `Notification.status` et indicateur « rappel lu »
- [x] Client Cloud API : identifiant de chaque message envoyé, modèles hors fenêtre de 24 h (`rappel_kpoda` + bouton [Voir le message], `invitation_destinataire`)
- [x] Anti-fraude aux envois : pays autorisés vérifiés aussi à l'envoi, 20 modèles / jour / compte
- [ ] Modèles soumis à Meta et validés ([whatsapp-meta.md](whatsapp-meta.md))
- [ ] Bascule du numéro de test vers le numéro définitif ([whatsapp-meta.md](whatsapp-meta.md), section 4)

**Fini quand** : tout ce qui se fait sur le web se fait aussi dans WhatsApp (liste de parité entièrement cochée).

### Étape 9 – Back-office et service client
`src/app/admin/`, noyau `src/core/staff/`

**Partie 1 – Équipe, connexion, journal** (2026-12-09)
- [x] Comptes d'équipe séparés (`StaffUser`) : code par email professionnel (réponse identique pour une adresse inconnue), puis double authentification **obligatoire** par application (TOTP, anti-rejeu), jamais par SMS
- [x] Sessions de 8 h sans prolongation, cookies `SameSite=Strict` ; back-office servi seulement sur `ADMIN_HOST` en production
- [x] Rôles et permissions (matrice testée) ; menu filtré par rôle, chaque page et action revérifie
- [x] Gestion de l'équipe (ajout, rôle, accès, réinitialisation de la double authentification ; motif obligatoire ; toujours un super-administrateur actif) ; premier membre par la console (`pnpm kpoda equipe-ajout`)
- [x] Journal d'audit consultable (filtres, pages, prénoms des membres)
- [x] QR code d'inscription à la double authentification, dessiné par le serveur (2026-12-13) ; clé à saisir en secours

**Partie 2 – Fiche client** (2026-12-11)
- [x] Recherche par numéro, adresse email (empreintes), référence de compteur ou d'abonné, prénom, identifiant ; recherche journalisée sans son contenu
- [x] Fiche : profil, consentements, services et dernières vérifications, destinataires, rappels envoyés, conversation WhatsApp, tickets, sessions, blocages ; numéro et adresses masqués ; chaque ouverture journalisée
- [x] Afficher le numéro ou l'adresse en entier : motif obligatoire, journalisé, 30 par heure et par membre au plus
- [x] Dépannage : vérification forcée (cas d'usage, déclencheur « équipe »), déconnexion partout, suspension / réactivation, levée de blocage (motif obligatoire)
- [ ] « Voir comme le client » (lecture seule, 30 min, motif)

**Partie 3 – Service client** (2026-12-12)
`src/core/support/`, `src/server/support/`, `src/app/admin/(espace)/support/`
- [x] Boîte de réception : demandes à traiter, en attente du client, résolues ; priorité, ancienneté, filtres, indicateurs (délais, satisfaction, volume par catégorie)
- [x] Demande : conversation lisible, contexte du client, réponse, catégorie, priorité, attribution, notes internes chiffrées ; chaque action est dans le journal d'audit, sans le contenu
- [x] Passage bot ↔ humain : une réponse met le bot en pause (48 h au plus), « menu » le rappelle, « Résoudre » lui rend la main et demande 👍 / 👎
- [x] Réponse sur le canal du client : WhatsApp, sinon modèle `reponse_support`, sinon email vérifié, sinon page Aide ; si un canal échoue, le suivant est essayé
- [x] Page Aide : « Mes demandes » (réponses, suite de la conversation, satisfaction)
- [x] Réponses types (modèles de départ ajoutés en un clic)
- [x] Équipe prévenue par email : client en attente (1 par heure au plus), puis alerte à 4 h sans réponse (`support-sla`, de 8 h à 20 h)
- [x] Migration `20261212120000_service_client` appliquée à la base hébergée (2026-12-13)
- [ ] Modèle `reponse_support` validé par Meta ([whatsapp-meta.md](whatsapp-meta.md), section 4)
- [ ] Emails reçus à une adresse de support et rattachés à une demande

**Partie 4 – Exploitation** (2026-12-13)
`src/core/ops/`, `src/server/ops/`
- [x] Vue d'ensemble : « À regarder » d'abord, puis clients, factures, rappels et santé
- [x] Fournisseurs : santé sur 24 h, journal des vérifications, statut et ordre, essai d'une référence, réarmement du disjoncteur (motif obligatoire)
- [x] Rappels envoyés : filtres, envois par canal, coût WhatsApp estimé, renvoi d'un échec de moins de 24 h
- [x] Tâches : état du worker, dernière et prochaine exécution ; lancer, relancer, annuler
- [x] Réglages sans redéploiement : pauses, fermeture des inscriptions, message aux clients, seuils du disjoncteur
- [x] Alerte quand des messages « réglée » sont retenus
- [ ] Worker hébergé (il ne tourne pas sur Vercel) : sans lui, ni vérification automatique ni rappel ; prévu sur un VPS (2026-12-13)
- [ ] Annonces à un groupe de clients ; validation et note de qualité WhatsApp lues chez Meta

**Fini quand** : un conseiller reprend une conversation WhatsApp puis la rend au bot, et chaque action apparaît dans le journal d'audit.

### Étape 9 bis – Partage des services avec les proches
Décidée le 2026-12-13 (décision D16 de [idéé.md](idéé.md)). À réaliser dans cet ordre.

**Préalable – Worker en ligne**
- [ ] Worker hébergé sur le VPS (en cours côté lk.corp) : il envoie le premier email aux proches et tous les rappels. Le code des parties 1 et 2 peut avancer avant, mais leurs messages ne partiront en ligne qu'avec lui.

**Partie 1 – Choisir les services que reçoit chaque proche** (2026-12-13)
`src/core/use-cases/contacts.ts` · `src/core/notifications/dispatch.ts` · `src/components/kpoda/service-choice.tsx`
- [x] Pour chaque proche : « Tous mes services » ou « Seulement ceux que je choisis » ; un seul choix, valable pour l'email et WhatsApp
- [x] « Tous » : un service ajouté plus tard est inclus automatiquement ; avec le choix, il ne l'est pas
- [x] Proches déjà enregistrés : « Tous », rien ne change pour eux
- [x] Les rappels d'un proche ne contiennent que ses services ; rien à dire sur eux → aucun message
- [x] Choix modifiable à tout moment, sur le site (page Proches) et dans le bot ; il vaut aussi pour les messages pas encore partis
- [x] Migration `20261213120000_services_par_proche` appliquée à la base hébergée (2026-12-13)

**Partie 2 – Le proche voit les services partagés dans son compte** (2026-12-13)
`src/core/use-cases/sharing.ts` · `src/components/kpoda/services/share-offers.tsx` · `src/server/actions/sharing.ts`
- [x] Reconnaissance par l'email ou le numéro WhatsApp **vérifié** à la connexion
- [x] Écran « Awa partage 2 services avec vous » : [Accepter] [Refuser] ; rien n'est visible avant l'accord (un numéro peut avoir été réattribué par l'opérateur)
- [x] Même liste de services pour les rappels et pour la lecture ; pour les proches déjà enregistrés, l'accès reste fermé tant que le titulaire ne l'ouvre pas
- [x] Rôle « lecture seule » vérifié dans **chaque** cas d'usage, pas seulement à l'écran :
  - peut : voir les factures et l'historique, ouvrir le lien de paiement, régler ses propres alertes, quitter le partage ;
  - ne peut pas : « J'ai payé », modifier ou supprimer le service, le repartager, voir le nom complet du titulaire
- [x] Jamais deux fois le même rappel : un proche connecté est prévenu par son compte, plus par la liste des proches
- [x] Services reçus marqués « Partagé par Awa », hors de la limite de 20 services
- [x] Le proche suit déjà ce compteur, ou l'ajoute lui-même ensuite : il garde son propre suivi complet, sans doublon
- [x] Fin du partage : retrait par le titulaire, service supprimé ou compte supprimé → le proche perd l'accès aussitôt
- [x] Même chose dans le bot WhatsApp ; partages visibles dans la fiche client du back-office ; partage, accord et retrait dans le journal d'audit
- [x] Migration `20261213180000_partage_services` appliquée à la base hébergée (2026-12-13)

**Partie 3 – Partager dans les deux sens** (2026-12-14)
`listReceivedPeople` (`src/core/use-cases/sharing.ts`) · `shareBack` (`src/core/use-cases/contacts.ts`) · `src/components/kpoda/services/received-share.tsx`
- [x] Partage accepté : la personne apparaît aussi dans la page Proches de celui qui reçoit ; avant l'accord, seulement la proposition
- [x] Voir les services de quelqu'un ne lui montre **jamais** les siens : rien n'est partagé en retour d'office
- [x] « Partager aussi mes services avec Awa » : proposé juste après « Accepter », puis dans Proches ; ni email ni numéro à saisir, et ils ne sont jamais montrés (ni dans l'export)
- [x] L'autre le voit dans son compte et dans la cloche, et accepte ou non ; aucun email ni WhatsApp ne part pour cette proposition (notification sur ses appareils depuis le 2026-12-14, étape 9 quater, partie 4)
- [x] Une seule fiche par personne, avec « Vous partagez » et « Partage avec vous » ; chacun arrête son côté sans couper l'autre
- [x] Même chose dans le bot WhatsApp
- [x] Pas de migration : un proche connu par son compte est une ligne `Contact` de type `account`

Au plus **2 proches** par compte avec qui partager ; ceux qui partagent avec vous ne comptent pas.

**Fini quand** : un proche qui a 2 services choisis sur 3 ne reçoit que ces 2-là, une seule fois ; connecté avec son email ou son numéro, il les voit en lecture après son accord ; toute action interdite est refusée par le serveur ; après le retrait, il ne voit plus rien.

### Étape 9 ter – Application installable (PWA)
Demandée le 2026-12-13. `src/app/manifest.ts` · `src/lib/install.ts` · `src/components/kpoda/install-app.tsx` · `public/sw.js`
- [x] Manifeste, icônes (192, 512, versions à découper pour Android, iPhone), raccourcis
- [x] « Installer » sur l'accueil et dans Réglages ; étapes expliquées sur iPhone et dans les autres navigateurs
- [x] Sans réseau : page « Pas de connexion » ; aucune facture gardée sur l'appareil
- [ ] Icône définitive, avec le logo
- [ ] Essai sur un vrai Android et un vrai iPhone, une fois le site en HTTPS
- Notifications sur le téléphone : étape 9 quater, partie 3

**Fini quand** : une personne installe Kpoda depuis Chrome sur son téléphone, l'ouvre depuis son icône et reste connectée.

### Étape 9 quater – Notifications dans l'application
Décidée le 2026-12-13 (décision D17 de [idéé.md](idéé.md)). À réaliser dans cet ordre.

**Partie 1 – La cloche** (2026-12-13)
`src/core/use-cases/inbox.ts` · `src/app/(app)/notifications/page.tsx` · `src/components/kpoda/notification-bell.tsx`
- [x] Cloche en haut à droite, sur toutes les pages, avec le nombre de nouvelles ; pour tout le monde, sans autorisation à donner
- [x] Nouvelle facture, date limite proche, retard, paiement, abonnement, partages avec les proches ; un clic ouvre la facture
- [x] Une facture = une seule ligne, toujours d'après son état du jour ; réglée, ses rappels disparaissent
- [x] Mêmes choix que les messages : types cochés dans Réglages, cases et sourdine de chaque service
- [x] Rappels du jour préparés aussi à l'ouverture de l'application (une fois par heure au plus) : la cloche n'attend pas le worker
- [x] Migration `20261213220000_cloche` appliquée à la base hébergée (2026-12-13)

**Partie 2 – Réveil automatique sans worker** (2026-12-13)
`src/core/automation/alarm.ts` · `src/app/api/reveil/route.ts` · `scripts/reveil.ts`
- [x] La base hébergée (`pg_cron` et `pg_net`) appelle Kpoda toutes les 15 minutes, par une adresse protégée par un secret gardé dans le coffre de la base (rien à ajouter chez l'hébergeur du site)
- [x] Mêmes tâches que le worker (`src/jobs/handlers`) : vérification des factures, échéances manuelles, rappels, envois, surveillance, purge
- [x] Un seul passage à la fois ; une tâche manquée ou en échec est rattrapée au passage suivant ; jamais deux envois
- [x] Passages de moins d'une minute : les vérifications qui ne tiennent pas attendent le passage suivant
- [x] Le worker tourne : le réveil ne fait rien, sans rien couper à la main ; le worker s'arrête : le réveil reprend
- [x] Visible dans le back-office (« Tâches » et tableau de bord), avec « Lancer » au prochain réveil
- [x] Migration `20261213230000_reveil` appliquée à la base hébergée (2026-12-13)
- [x] Activé en ligne le 2026-12-14 : `pnpm reveil activer https://adresse-du-site` (la même que `APP_URL`) ; à relancer si l'adresse change

**Partie 3 – Notifications sur le téléphone** (web push, 2026-12-13)
`src/core/push` · `src/lib/push` · `src/components/kpoda/push-notices.tsx` · `public/sw.js`
- [x] Reçues même quand Kpoda est fermé ; activées ou coupées dans Réglages, appareil par appareil, avec « M'envoyer un essai »
- [x] En plus de l'email et de WhatsApp, pas à leur place ; mêmes choix, et rien la nuit
- [x] Texte discret sur l'écran verrouillé ; détaillé seulement pour qui le choisit dans Réglages
- [x] Autorisation proposée après le premier service ajouté, jamais à la connexion ; la fenêtre du navigateur ne s'ouvre qu'après « Oui »
- [x] iPhone : possible seulement si Kpoda est installé sur l'écran d'accueil ; les étapes d'installation sont montrées d'abord
- [x] Se déconnecter, ici ou depuis « Mes appareils », coupe les notifications de l'appareil ; une autre personne qui s'y connecte ne reçoit rien à la place de la première
- [x] Clés de signature créées toutes seules et gardées chiffrées en base : rien à ajouter chez l'hébergeur
- [x] Migration `20261214000000_notifications_telephone` appliquée à la base hébergée (2026-12-13)
- [ ] Essai sur de vrais téléphones (Android, iPhone installé), une fois le site en ligne

**Partie 4 – Notifications immédiates entre personnes** (2026-12-14)
`src/core/notifications/alerts.ts` · `src/server/notifications/announce.ts` · `src/core/use-cases/inbox.ts`

| Action | Cloche | Sur l'appareil |
|---|---|---|
| Partage proposé (ou proposé en retour), accès ouvert plus tard | oui, « À répondre » | oui |
| Partage accepté, rappels acceptés sur WhatsApp | oui | oui |
| Ajout comme proche, sans partage à accepter | oui | oui |
| Réponse du service client | oui | oui, même la nuit |
| Partage refusé ou quitté ; rappels refusés ; STOP ou « Ne plus recevoir » | oui | non : l'annoncer en grand mettrait le proche mal à l'aise |

- [x] Partent de l'action elle-même, sur le site comme dans le bot : ni worker ni réveil nécessaires ; une panne d'envoi ne bloque jamais l'action
- [x] Rien de 20 h à 8 h, sauf une réponse du service client ; le reste attend dans la cloche
- [x] Aucun prénom sur l'écran verrouillé, sauf choix dans Réglages ; deux par jour au plus entre deux personnes pour les ajouts et partages
- [x] Cloche à jour sans recharger : à l'arrivée d'une notification, et au retour dans Kpoda après une minute
- [x] Deux notifications de même sujet s'affichent bien deux fois (la seconde remplaçait la première en silence) ; un refus passager du service d'envoi a droit à un second essai, appareil par appareil
- [x] Migration `20261214180000_reponses_proches` appliquée à la base hébergée (2026-12-14)
- [ ] Essai sur de vrais appareils, une fois cette version en ligne

**Fini quand** : une facture qui arrive à échéance apparaît dans la cloche et sur le téléphone, application fermée, sans worker, une seule fois.

### Étape 10 – Données
`src/core/ops/insights.ts` · `src/core/staff/data-requests.ts` · `src/app/admin/(espace)/donnees` · `scripts/metabase.ts` (2026-12-14)
- [x] Consentements par finalité, événements pseudonymisés, schéma `analytics` (vues à jour en direct, sans nom, numéro, adresse ni référence)
- [x] Tableaux de bord dans le back-office (« Données ») : les rappels font-ils payer, débuts, messages, retour des personnes, santé des fournisseurs, consentements
- [x] Demandes d'accès, de correction et de suppression traitées de bout en bout : par la personne dans Réglages, ou par l'équipe depuis la fiche client, avec délai et trace dans le journal
- [x] Un service que plus personne ne suit est effacé 30 jours après ; les événements de plus de 24 mois sont résumés puis supprimés
- [x] Accès en lecture seule prêt pour Metabase : `pnpm metabase activer`
- [x] Migration `20261214150000_donnees` appliquée à la base hébergée (2026-12-14)
- [ ] Metabase lui-même : à installer avec le serveur (étape 11). Facultatif, les tableaux de bord du back-office suffisent pour démarrer
- [ ] Délai de réponse de 30 jours aux demandes : à confirmer avec le juriste

**Fini quand** : les premiers tableaux de bord sont lisibles, et une demande de suppression est exécutée et tracée.

### Étape 10 bis – Visites de la vitrine
`src/core/analytics/site-visit.ts` · `src/core/ops/site-traffic.ts` · `src/app/api/visite` · `src/components/kpoda/visit-beacon.tsx` · `src/app/admin/(espace)/visites` (2027-01-01)
- [x] Mesure faite par Kpoda, sans service extérieur ni cookie : page, provenance (étiquette `?utm_source=`, réseau ou nom du site), appareil, pays, empreinte du visiteur qui change chaque jour ; ni IP ni navigateur gardés
- [x] Écartés : robots, autres sites, pages à jeton, clients connectés, navigateurs « ne pas me suivre », plus de 120 visites par heure d'une même adresse
- [x] Rubrique « Visites » du back-office (permission `analytics.read`) : en ce moment, aujourd'hui, visiteurs et évolution, inscriptions et part des visiteurs, barres par jour, semaine ou mois, provenance, appareil, pays, pages, campagnes, « comment ils ont connu Kpoda »
- [x] Vue `analytics.site_visits` (Metabase) ; visites supprimées au bout de 24 mois (`retention-purge`) ; politique de confidentialité complétée
- [x] Application installée : notée à chaque ouverture depuis l'icône (`src/components/kpoda/app-open.tsx`, colonnes `User.appInstalledAt`, `appOpenedAt`, `appPlatform`) ; fiche client, liste « Application installée » dans Clients, bloc dans « Visites », vue `analytics.app_installs` ; exportée avec « Mes données », effacée à la suppression du compte
- [x] Migrations `20270101120000_visites_vitrine` et `20270101130000_application_installee` appliquées à la base hébergée (2027-01-01)

**Fini quand** : une visite de la vitrine en production apparaît dans « Visites ».

### Étape 11 – Mise en production
- [ ] Serveur durci, Cloudflare, Docker, Caddy, HTTPS (application, administration, données)
- [ ] Sauvegardes chiffrées hors site, **restauration testée**, Sentry, supervision
- [ ] Test d'intrusion, `security.txt`, rotation des secrets
- [ ] Conditions et politique de confidentialité validées par le juriste ; formalités APDP

**Fini quand** : une restauration complète a réussi, et le test d'intrusion ne relève aucune faille critique.

### Étape 12 – Bêta puis lancement
- [ ] Bêta fermée : 10 à 20 personnes pendant un mois, mesure de la satisfaction (NPS)
- [ ] Corrections, puis lancement public

**Fini quand** : les testeurs reçoivent leurs rappels sans erreur pendant un mois complet, et la satisfaction est jugée suffisante pour ouvrir.

---

## 3. Piste administrative (en parallèle, dès maintenant)

| Action | Pourquoi la lancer tôt | Nécessaire à l'étape |
|---|---|---|
| **Nom de domaine** | L'email, Google et Meta en ont besoin | 3 |
| **Service d'envoi d'emails** (Brevo ou Resend) + SPF, DKIM, DMARC sur le domaine | Sans ces réglages, les codes arrivent dans les spams | 3 |
| **Projet Google Cloud** + écran de consentement OAuth | Google demande un nom, un logo et l'adresse de la politique de confidentialité | 3 |
| **Compte Meta Business + vérification de lk.corp solution** | Délai de plusieurs jours à plusieurs semaines | 8 (le numéro de test suffit avant) |
| **Numéro WhatsApp dédié** | Ne doit pas être utilisé dans l'application WhatsApp ordinaire | 8 |
| **Logo** (même provisoire) | Photo de profil WhatsApp, écran Google | 3 |
| **Photos d'aide** : une facture SBEE et une facture SONEB anonymisées | Composant `FieldWithHelp` | 6 |
| **Premier échange avec un juriste** (APDP, hébergement hors du Bénin, réutilisation des données pour l'IA) | Peut modifier l'hébergement ou les consentements | 11, idéalement avant 6 |
| **Prise de contact avec l'ASSI** (éditeur des API SBEE / SONEB) | Prévenir plutôt que surprendre ; éventuel accès officiel | 11 |

---

## 4. Le rituel de chaque étape

1. Une branche par étape (`etape-3-auth`, par exemple).
2. Code et tests ensemble, jamais l'un sans l'autre.
3. Vérifications : `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
4. Entrée dans **HISTORIQUE.md** : quoi, pourquoi, erreurs rencontrées, solutions, date.
5. Commit et pull request (sur demande), CI verte.
6. Validation du résultat, puis seulement l'étape suivante.

---

## 5. Après le lancement

- Abonnement payé par Mobile Money (FedaPay / KkiaPay)
- Nouveaux fournisseurs (Canal+, internet…) et famille `SUBSCRIPTION` automatique, puis `PREPAID`
- Notes vocales et langues locales
- Statistiques de consommation : ✅ première version le 09/12/2026 (page « Mes dépenses » + récap par service) ; à venir : comparaison avec des foyers semblables, export
- IA : facture inhabituelle, prévision du prochain montant, meilleur moment de rappel, compréhension du texte libre dans le bot
- Jeux de données versionnés (consentis) et leurs fiches
- Annonces segmentées, page de statut publique, rôle `FINANCE`
- Offre « gestionnaire immobilier »
- Canal SMS de secours, rappels par email

---

*Kpoda – développé par lk.corp solution.*
