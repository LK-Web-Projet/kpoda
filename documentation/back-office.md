# Kpoda – Back-office : administration et service client

> Kpoda · développé par **lk.corp solution**
> Version 1.0 – 02/12/2026 · Complète [idéé.md](idéé.md) (section 14)

---

## 1. Principes

- **Même code, autre porte** : le back-office fait partie de l'application Next.js (`src/app/(admin)/`), mais il est servi uniquement sur **`admin.<domaine>`** et protégé par Cloudflare Access + double authentification (voir [securite.md](securite.md)).
- **Comptes d'équipe séparés** des comptes clients (`StaffUser`).
- **Moindre privilège** : chaque rôle ne voit que ce dont il a besoin. Les numéros sont **masqués par défaut** ; les afficher en entier est une action justifiée et tracée.
- **Tout est audité** : chaque consultation de profil, affichage de donnée sensible, modification ou export laisse une trace dans `AuditLog`.
- **Les mêmes cas d'usage que l'application** : l'admin n'écrit jamais directement en base ; il appelle `src/core/use-cases`, avec l'acteur `staff`.

---

## 2. Rôles

| Rôle | Pour qui | Peut |
|---|---|---|
| `SUPER_ADMIN` | Fondateurs | Tout, y compris gérer l'équipe, les secrets fonctionnels, les exports de données |
| `ADMIN` | Exploitation | Fournisseurs, files, notifications, réglages, utilisateurs (sans export massif) |
| `SUPPORT` | Service client | Boîte de réception, fiche client (numéro masqué par défaut), actions de dépannage limitées |
| `ANALYST` | Données | Tableaux de bord et schéma `analytics` (pseudonymisé), **jamais** de donnée nominative |
| `FINANCE` (plus tard) | Facturation | Abonnements, paiements, factures Kpoda |

Matrice détaillée des permissions : `src/core/security/permissions.ts`, testée automatiquement.

---

## 3. Les modules

### 3.1 Vue d'ensemble (tableau de bord)
> **En place** : « À regarder » (ce qui demande une action, avec un lien), clients, factures, rappels, santé, demandes d'aide.
> **Pas encore** : rétention par cohorte, note de qualité WhatsApp, business.

- **Utilisateurs** : total, nouveaux (web / WhatsApp), actifs sur 1, 7 et 30 jours, rétention par cohorte.
- **Services** : comptes suivis par fournisseur, échéances ouvertes, montant total suivi, règlements détectés ce mois-ci.
- **Rappels** : envoyés → délivrés → lus → clics « Payer » → réglés, avec les taux de conversion.
- **WhatsApp** : messages par catégorie, **coût estimé** du mois, note de qualité du numéro.
- **Santé** : statut de chaque fournisseur, file pg-boss, erreurs.
- **Support** : tickets ouverts, délai de première réponse, satisfaction.
- **Business** (plus tard) : abonnés payants, revenu mensuel, conversion gratuit → payant.

### 3.2 Utilisateurs
- Recherche par numéro (via son empreinte HMAC), nom ou identifiant.
- **Tous les clients** (2027-01-02) : liste complète, 50 comptes par page, les plus récents d'abord, affichée en liste ou en cartes (`?vue=cartes`, aussi pour les autres filtres).
  - Réservée au `SUPER_ADMIN` (`users.list`) : c'est un fichier client. Les autres rôles gardent la recherche.
  - Numéro et adresse masqués comme ailleurs ; chaque page consultée est journalisée (`user.search`, `list: "all"`).
- **Référence d'un service** (2027-01-02) : pour aider un client dont la vérification SBEE, SONEB ou CanalBox ne passe pas.
  - Sur la fiche, chaque service vérifié chez le fournisseur montre sa référence **masquée** (4 derniers caractères : `••••••••••12AB`).
  - « Afficher la référence en entier » : permission `users.reveal` (`SUPER_ADMIN`, `ADMIN`, `SUPPORT`), motif obligatoire, même plafond horaire que le numéro, trace `user.reveal_reference` (fournisseur noté, jamais la référence). La valeur est renvoyée une fois et n'est pas gardée dans la page.
  - Référence refusée par le fournisseur : la fiche le dit et conseille de comparer avec la facture ou la box. « Vérifier maintenant chez … » relance la vérification (`users.assist`).
- **Fiche client** :
  - profil et consentements ;
  - services suivis et état des synchronisations ;
  - destinataires, les services qu'ils reçoivent (tous, ou combien) et leur réponse au partage (accepté, refusé, quitté) ;
  - partages reçus d'autres clients ; un service reçu est marqué « lecture seule, partagé par … » ;
  - notifications envoyées et leurs statuts ;
  - conversation WhatsApp ;
  - tickets ;
  - sessions actives ;
  - droits sur ses données : demandes à traiter et déjà traitées.
- **« Voir comme le client »** : affichage en **lecture seule** de son tableau de bord. Un motif est obligatoire, la vue est limitée à 30 min et inscrite au journal d'audit.
- Actions :
  - renvoyer la vérification, forcer une synchronisation, déconnecter toutes les sessions ;
  - suspendre ou réactiver ;
  - traiter une demande d'export ou de suppression ;
  - débloquer un numéro ;
  - **passer en membre testeur** ou **repasser en client** (`users.tester`, `SUPER_ADMIN` et `ADMIN`).
- **Membres testeurs** (2026-12-29) :
  - un membre testeur voit aussi les fournisseurs en essai (`BETA`) ; rien d'autre ne change pour lui ;
  - la personne s'inscrit, écrit « Je veux tester » depuis la page Aide, puis l'équipe la passe en membre testeur depuis sa fiche : personne ne se déclare testeur tout seul ;
  - la date du **premier** passage (`testerSince`) est gardée : repassé en client, il apparaît comme « ancien membre testeur depuis le … », et la retrouve s'il revient ;
  - filtres de la page Clients : « Membres testeurs » et « Anciens membres testeurs » (200 au plus, numéros masqués, consultation journalisée comme une recherche) ;
  - chaque changement est journalisé (`user.tester_add`, `user.tester_remove`), avec une note facultative ;
  - côté client, une carte en haut des Réglages dit « Membre testeur depuis … » (ou « Ancien membre testeur »), avec un lien vers le formulaire de l'Aide.

### 3.3 Fournisseurs et synchronisations
> **En place** (`src/core/ops/providers.ts`). Arrêter un fournisseur ou réarmer son disjoncteur demande un motif.
> « Arrêté » : plus d'ajout ni de vérification automatique ; les clients gardent leurs factures connues.
> Essai d'une référence : 10 par heure et par membre, rien n'est enregistré chez un client, la référence n'est pas journalisée.

- **Catalogue** : statut `ACTIVE` / `BETA` / `DISABLED`, ordre d'affichage, réglages (`config`).
- **Santé par fournisseur** : taux de succès, temps de réponse, dernières erreurs, changements de format détectés.
- **Disjoncteurs** : état, motif du déclenchement, bouton « réarmer » (avec motif).
- **Journal des synchronisations** (`SyncRun`), filtrable.
- **Tester une référence** (contrôlé et audité) pour diagnostiquer une plainte.

### 3.4 Notifications et WhatsApp
> **En place** : historique, filtres, coût estimé (prix saisi dans Réglages), textes des modèles, renvoi d'un échec de moins de 24 h.
> **Pas encore** : annonces, statut de validation et note de qualité lus chez Meta.

- Historique des envois, filtres par statut (échec, non lu…).
- **Modèles Meta** : liste, statut de validation, textes.
- Note de qualité du numéro, limite d'envoi actuelle, coût par catégorie.
- **Annonces** : envoi d'un message à un segment (ex. bêta-testeurs). Réservé aux `SUPER_ADMIN`, uniquement aux personnes ayant consenti aux communications, avec un aperçu et une estimation du coût avant l'envoi.

### 3.5 Tâches et files
> **En place** (`src/core/ops/jobs.ts`). Le worker est dit « En marche » s'il a terminé une tâche depuis moins de 5 minutes.
> Sans worker, le réveil automatique fait le même travail (pipeline, étape 9 quater) : la page l'indique, et « Lancer » fait partir la tâche au prochain passage.
> Les horaires viennent de `job-catalog.ts`, seule source pour le worker et pour l'affichage.

- Files pg-boss : en attente, en cours, en échec ; détail d'une erreur ; relancer ou annuler.
- Tâches planifiées : prochaine exécution, durée et résultat des dernières.

### 3.6 Service client → section 4

### 3.7 Données et analytics
> **En place** : page « Données » avec les demandes à traiter, les rappels (rappelées → réglées → réglées à temps), les débuts, les messages, la rétention par mois ou par semaine, la santé des fournisseurs et les consentements. Elle lit le schéma `analytics`.
> **Demandes de droits** : la personne fait tout elle-même dans Réglages → Mes données. Si elle ne peut pas, l'équipe enregistre la demande sur la fiche client (en disant comment l'identité a été vérifiée), puis la traite :
> - données : un lien valable 3 jours part à l'adresse vérifiée du compte ; l'équipe ne voit jamais le fichier ;
> - correction : terminée avec un motif ;
> - suppression : mot SUPPRIMER à recopier ; la personne est prévenue par email.
>
> Chaque étape est inscrite au journal d'audit. Délai affiché : 30 jours (à confirmer avec le juriste).
> **Pas encore** : Metabase (avec le serveur, étape 11), jeux de données d'entraînement.

- Tableaux de bord **Metabase** intégrés (schéma `analytics`, pseudonymisé).
- Statistiques de consentement (part des utilisateurs ayant accepté l'entraînement, par exemple).
- **Jeux de données** : création d'un export d'entraînement (`SUPER_ADMIN`), avec sa fiche, et liste des exports existants.
- Demandes de droits (export, suppression) : file de traitement et délais.

### 3.8 Sécurité
- **Journal d'audit** consultable (qui, quoi, quand, sur qui, pourquoi).
- Équipe : comptes, rôles, double authentification, dernières connexions.
- Alertes : pics de codes, échecs de signature du webhook, blocages.
- Identités bloquées (numéros, IP).

### 3.9 Contenus et réglages
- Réponses types du support, articles d'aide (FAQ affichée sur le web et dans le bot).
- **Réglages système** (`SystemSetting`, `src/core/ops/settings.ts`), pris en compte en 30 secondes :
  - pause des rappels, pause des vérifications, fermeture des inscriptions (motif obligatoire pour arrêter) ;
  - message affiché aux clients ;
  - seuils du disjoncteur, prix d'un modèle WhatsApp ;
  - **invitation à installer l'application** (2027-01-02, `install.campaign`) : « Lancer » ou « Arrêter », réservé au `SUPER_ADMIN` (`announcements.send`), journalisé (`setting.update`). Jamais modifiable par le formulaire générique des réglages.
    - Après un lancement, chaque appareil où Kpoda n'est pas installée voit une fenêtre **une fois**, à la prochaine ouverture : bouton « Installer » (Android, ordinateur : fenêtre du navigateur) ou étapes en images (iPhone, captures `public/aide/installer`).
    - « Plus tard » la ferme jusqu'au prochain lancement. L'encart de l'accueil est aussi repoussé de 30 jours.
    - La mémoire « déjà vue » est sur l'appareil (stockage du navigateur, une date), rien en base.
- Pas des réglages : les heures silencieuses (chaque client choisit les siennes) et l'activation de WhatsApp (variable `WHATSAPP_ENABLED` du serveur).

---

## 4. Service client

### 4.1 Canaux
| Canal | Comment |
|---|---|
| **WhatsApp** (principal) | Le client écrit « aide », « conseiller », ou touche **[🙋 Parler à un conseiller]** dans le menu du bot |
| **Web** | Page **Aide** : FAQ + formulaire « Nous contacter » (le ticket est rattaché au compte) |
| **Email** | Réponses de l'équipe envoyées par email quand WhatsApp n'est pas possible. Réception sur `support@<domaine>` : **pas encore faite** (demande un nom de domaine) |

### 4.2 Passage du bot à un humain
```
Client : (touche « Parler à un conseiller »)
Bot    : Je vous mets en relation avec un conseiller 🙋
         Décrivez votre problème en un message.
         (Réponse en général sous 24 h ouvrées.)
         → création du ticket, bot en pause (48 h au plus), email à l'équipe
Agent  : répond depuis la boîte de réception de l'admin
         → message envoyé par l'API WhatsApp (dans la fenêtre de 24 h)
Agent  : [Résoudre]
Bot    : Votre demande est résolue ? [👍 Oui] [👎 Non]   → satisfaction enregistrée
         → le bot reprend la main
```
- Tant que la conversation est en mode `HUMAN`, le bot **se tait** (sauf « menu » ou « stop »).
- Si la fenêtre de 24 h est fermée quand l'agent répond, l'envoi passe par un modèle Utility (`reponse_support`) qui la rouvre.
- Si ni le texte libre ni le modèle ne passent, la réponse part à l'adresse email vérifiée ; sinon elle attend sur la page Aide. Elle y est visible dans tous les cas.
- Si tous les envois échouent, le message est marqué « non envoyé » et la demande reste à traiter.
- Les messages écrits pendant la pause sont ajoutés à la demande ouverte, et l'équipe est prévenue par email (1 par heure au plus).

### 4.3 Boîte de réception (dans l'admin)
- Liste des conversations : **ouvertes / en attente du client / résolues**, avec priorité et ancienneté.
- **Attribution** : répondre à une demande sans responsable l'attribue ; sinon, à la main. Pas de tour de rôle automatique pour l'instant.
- **Alerte** : 4 h sans réponse → email à l'équipe, une seule fois par attente, entre 8 h et 20 h (`support-sla`, tâche du worker).
- **Panneau de contexte** à côté de la conversation : services du client, dernières synchronisations et erreurs, échéances, notifications récentes. Ainsi, 80 % des problèmes se comprennent sans poser de question.
- **Réponses types** (`CannedResponse`), insérables d'un clic : « Où trouver ma référence », « Pourquoi ma facture n'est pas à jour »…
- **Notes internes**, invisibles pour le client et chiffrées en base ; supprimées avec le compte.
- **Catégories** : référence introuvable, facture non mise à jour, faux « réglée », paiement, bug, suggestion, données personnelles, autre.
- **Indicateurs** : délai de première réponse, délai de résolution, satisfaction, volume par catégorie. Ils alimentent l'amélioration du produit : une catégorie qui grimpe signale un problème à corriger.

### 4.4 Libre-service (moins de tickets)
- **Aide** dans le bot et sur le web : les 10 questions les plus fréquentes, avec photos (où trouver la référence SBEE ou SONEB).
- Messages d'erreur qui disent **quoi faire** : « Nous n'arrivons pas à joindre la SBEE en ce moment. Nous réessayons automatiquement, rien à faire de votre côté. »
- Page de **statut** des fournisseurs (« SBEE : vérifications normales »).

### 4.5 Construire ou utiliser un outil existant ?
| Option | Pour | Contre |
|---|---|---|
| **Boîte de réception intégrée** (recommandé) | Passage bot ↔ humain maîtrisé, contexte client complet, un seul webhook WhatsApp | À développer (environ 1 à 2 semaines pour une version simple) |
| Chatwoot (open source, auto-hébergé) | Riche immédiatement | Un seul webhook par numéro WhatsApp, donc une intégration délicate avec notre bot ; contexte client limité ; un service de plus |

---

## 5. Modèle de données propre au back-office

Voir le schéma complet dans [idéé.md](idéé.md), section 8 :
- `StaffUser`, `StaffSession` ;
- `AuditLog` ;
- `SupportTicket`, `TicketNote`, `CannedResponse` ;
- `Message` (conversations) ;
- `Feedback` ;
- `SystemSetting`, `BlockedIdentity`.

---

## 6. Ordre de réalisation

| Phase | Contenu |
|---|---|
| Phase 3 (automatisation) | Santé des fournisseurs, files, disjoncteurs : indispensables pour exploiter |
| Phase 4 (web) | Comptes de l'équipe + double authentification, fiche client, journal d'audit |
| Phase 5 (avant la bêta) | Boîte de réception + passage bot ↔ humain, réponses types, FAQ, Metabase |
| Phase 6 (croissance) | Annonces, jeux de données, rôle `FINANCE`, page de statut publique |
