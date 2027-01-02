# Kpoda – Historique des modifications

> **Référence unique** pour suivre toutes les modifications de l'application : code, configuration, documentation, design, commits.
> Chaque entrée dit **quoi**, **pourquoi**, **les erreurs rencontrées**, **la solution retenue** et **la date**.
>
> Kpoda · développé par **lk.corp solution**

---

## Comment tenir ce fichier

- **Une entrée par modification significative**, ajoutée **en haut** de la section « Journal » (la plus récente d'abord).
- **Date au format AAAA-MM-JJ**, heure du Bénin (UTC+1) quand elle est utile.
- **Commits** : chaque commit est inscrit dans l'entrée qu'il concerne (hash court + message). Un commit sans entrée dans ce fichier est un oubli à corriger.
- **Erreurs** : toujours noter le message exact (ou son code), la cause trouvée et la solution. C'est ce qui fait gagner du temps la fois suivante.
- Les décisions de produit et d'architecture restent détaillées dans [documentation/idéé.md](documentation/idéé.md) ; ici on note **qu'elles ont changé, quand et pourquoi**.

### Modèle d'entrée

```markdown
### AAAA-MM-JJ · Titre court
**Type** : Fonctionnalité | Correction | Configuration | Documentation | Design | Sécurité | Données | Dépendances
**Commit** : `abc1234` – message du commit (ou « non commité »)

**Quoi** : ce qui a changé (fichiers principaux).
**Pourquoi** : la raison, le besoin ou la décision.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| … | … | … |

**Reste à faire / points d'attention** : …
```

---

## Journal

### 2027-01-02 · Installer Kpoda : fin d'inscription, invitation lancée depuis le back-office, guide iPhone en images
**Type** : Fonctionnalité · Design
**Commit** : `ddaf402` – add: Installer Kpoda : fin d'inscription, invitation lancée du back-office, guide iPhone en images

**Quoi** :
- **Fin de l'inscription** : après « Terminer », nouvelle page `/bienvenue/installer`, « Gardez Kpoda sous la main ». Elle montre selon l'appareil :
  - Android et ordinateur : le bouton « Installer Kpoda » ;
  - iPhone : les étapes en images ;
  - déjà installée : « Continuer ».
  - « Plus tard, aller à l'accueil » est toujours là.
- **Invitation lancée depuis le back-office** : Réglages → « Inviter à installer l'application », boutons Lancer / Relancer / Arrêter, réservés au super-administrateur.
  - Après un lancement, une fenêtre s'ouvre à la prochaine ouverture, une seule fois par appareil où Kpoda n'est pas installée.
  - On peut passer (« Plus tard » / « Non merci, continuer ») et continuer.
  - La fenêtre s'ouvre en haut, sur le titre, et non sur le bouton du bas.
- **Guide iPhone en images** : captures d'un vrai iPhone (Safari, iOS 26), l'endroit à toucher encadré en rouge (`public/aide/installer/iphone-1` à `5`) :
  - barre du bas → ≡ → Partager → En voir plus → Sur l'écran d'accueil → Ajouter → icône ;
  - note pour les iPhone plus anciens (Partager directement en bas) ;
  - avertissement si la page n'est pas ouverte dans Safari.
- **Accueil** : l'encart d'installation (et la question des notifications) passe en haut, juste sous le bonjour. Sur iPhone, un bouton « Voir en images » ouvre le guide.
- **Réglages client → Application** : le guide en images remplace les 3 lignes de texte.
- Les anciennes étapes iPhone (« Touchez Partager, dans la barre du navigateur ») ne correspondaient plus à Safari sur iOS 26, où Partager est dans le menu ≡. Elles sont corrigées.
- Code :
  - `src/components/kpoda/install-app.tsx` (`IosGuide`, `InstallAnnouncement`, `InstallWelcome`) ;
  - `src/lib/install.ts` (`shouldAnnounce`, `isIosSafari`, `IOS_GUIDE`) ;
  - `src/core/ops/settings.ts` (réglage `install.campaign` marqué interne, `setInstallCampaign`) ;
  - action `installCampaignAction` ;
  - `src/app/(app)/layout.tsx` ;
  - redirection de fin d'inscription (`src/server/actions/account.ts`).
- Doc : `documentation/back-office.md` (3.9).

**Pourquoi** : demande du fondateur. Il veut proposer l'installation dès la première inscription, avec des explications en images sur iPhone, et relancer tous les clients depuis le back-office, sans les déranger à chaque ouverture.

**Choix** :
- La mémoire « déjà vue » est une date dans le stockage du navigateur de l'appareil, et rien en base. L'installation se fait par appareil, et l'invitation ne revient qu'après un nouveau lancement.
- Fenêtre seulement là où l'installation est possible tout de suite : Android / ordinateur avec Chrome ou Edge, et iPhone.
- Lancer touche tous les clients, donc même permission que les annonces (`announcements.send`, super-administrateur). Le formulaire générique des réglages refuse cette clé.
- Images : seulement des morceaux d'écran, sans prénom, email, heure, batterie ni notifications. Les métadonnées des photos sont retirées à la conversion en WebP.

**Vérifié** :
- Nouveaux tests :
  - une seule fois par appareil, relance ;
  - Safari ou autre navigateur sur iPhone ;
  - captures présentes, avec texte de remplacement ;
  - lancement réservé et journalisé, refus par `updateSetting`.
- Types et lint sans erreur ; tests complets : 649 sur 649.
- Base jetable, client fictif, dans Chrome :
  - fin d'inscription en iPhone 390 px (6 étapes, 5 images, clair et sombre, sans débordement) ;
  - pas de fenêtre en double juste après l'inscription ;
  - lancement depuis le back-office ;
  - fenêtre iPhone qui s'ouvre en haut ; « Plus tard » la ferme ; rien au rechargement ;
  - fenêtre Android avec « Installer Kpoda ».

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `Image to composite must have same dimensions or smaller` (sharp) | Le redimensionnement passait avant le cadre rouge | Cadre posé d'abord, puis redimensionnement |
| En imitation iPhone, la fenêtre montrait le bouton Android | Chrome, même déguisé, propose lui-même l'installation | Proposition de Chrome bloquée pendant la partie iPhone de l'essai |
| Fenêtre iPhone ouverte tout en bas | Le seul bouton (« Plus tard ») prenait la main à l'ouverture | La main va au titre (`initialFocus`) |
| `db.consent` indéfini (script d'essai) | Le modèle s'appelle `ConsentRecord` | Script corrigé |
| `react/no-unescaped-entities` dans Réglages | Apostrophe dans « Qui l'a installée » | `&apos;` |
| Port 3123 occupé après l'arrêt | `next dev` lancé par moi, resté orphelin | Ligne de commande vérifiée, puis arrêté |

**Reste à faire / points d'attention** :
- Pas essayé sur un vrai iPhone ni un vrai Android : à faire après déploiement, et lancer l'invitation une fois pour voir.
- Pas de capture de l'écran « Ajouter » (étape 5) : le texte suffit, une capture pourra s'ajouter.
- Les captures montrent `kpoda.vercel.app` : à refaire au passage à kpoda.bj.

### 2027-01-02 · Fiche client : référence du service, pour aider quand la vérification ne passe pas
**Type** : Fonctionnalité · Sécurité
**Commit** : `8b73e49` – add: Fiche client : référence du service masquée, affichable avec un motif

**Quoi** :
- Fiche client du back-office, pour chaque service SBEE, SONEB ou CanalBox :
  - la référence s'affiche masquée (4 derniers caractères) ;
  - « Afficher la référence en entier (motif obligatoire) » la montre une fois, comme le numéro.
- Si le fournisseur a refusé la référence, un message conseille de la comparer avec la facture ou la box du client. Le bouton « Vérifier maintenant chez … » (déjà là) relance la vérification après correction.
- Code :
  - cœur (`src/core/staff/customers.ts`) : `maskReference`, `revealServiceReference`, champ `references` de la fiche ;
  - action serveur `revealReferenceAction` ;
  - stockage : lecture des identifiants dans la fiche (`src/lib/stores/customers-admin.ts`) ;
  - journal : nouvelle action `user.reveal_reference`, libellé « Référence de service affichée ».
- Correction au passage : sur téléphone, le bouton « Vérifier maintenant chez SBEE – Électricité » dépassait de la carte. Il passe maintenant à la ligne.
- Doc : `documentation/back-office.md` (3.2).

**Pourquoi** : le fondateur veut pouvoir aider un client dont la vérification ne passe pas, en voyant sa référence et en relançant la vérification.

**Choix de sécurité** :
- Même règle que pour le numéro : permission `users.reveal` (super-administrateur, administrateur, service client), motif obligatoire, plafond horaire commun.
- La trace au journal note le fournisseur et le motif, jamais la référence.
- La fiche ne reçoit que la version masquée. La référence complète n'est jamais dans la page tant qu'on ne l'a pas demandée.
- On ne peut pas afficher la référence d'un service qui appartient à un autre client.
- Aucune migration.

**Vérifié** :
- Nouveau test : masquage, référence absente de la fiche, motif exigé, trace sans la référence, refus pour l'analyste, service d'un autre client introuvable.
- Types et lint sans erreur ; tests complets : 645 sur 645.
- Base jetable, faux service SBEE avec une référence fictive marquée « refusée », dans Chrome en 1280 px clair et 390 px sombre :
  - référence masquée et message d'aide visibles ;
  - après le motif, la référence s'affiche ;
  - la référence complète n'était pas dans la page avant ;
  - 2 lignes `user.reveal_reference` au journal, avec le motif.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Première capture sans la référence affichée | Serveur local encore en compilation, réponse arrivée après la capture | Le script attend la réponse avant de capturer |
| Port 3123 encore occupé après l'arrêt du serveur d'essai | Processus `next dev` lancé par moi, resté orphelin | Ligne de commande vérifiée, puis arrêté |

**Reste à faire / points d'attention** : corriger la référence à la place du client n'est pas prévu. Le client la corrige lui-même (supprimer le service puis le rajouter), guidé par l'équipe.

### 2027-01-02 · Tous les clients, en liste ou en cartes (super-administrateur)
**Type** : Fonctionnalité · Sécurité
**Commit** : `a11bbc8` – add: Tous les clients, en liste ou en cartes (super-administrateur)

**Quoi** :
- Page Clients du back-office : nouveau filtre « Tous les clients ». Il montre tous les comptes non supprimés, 50 par page, les plus récents d'abord, avec « Précédente / Suivante ».
- Choix « Liste / Cartes » au-dessus des résultats (`?vue=cartes`). Il vaut aussi pour la recherche et les autres filtres, et il est gardé d'un filtre ou d'une page à l'autre.
- Cartes : initiale, prénom, date d'inscription, pastilles (actif, suspendu, membre testeur, application), numéro et adresse masqués, nombre de services.
- Nouvelle permission `users.list`, réservée au `SUPER_ADMIN` (`src/core/security/permissions.ts`).
- Nouveau cas d'usage `listAllCustomers` (`src/core/staff/customers.ts`).
- Stockage : `pageOfIds` et `countCustomers` (`src/lib/stores/customers-admin.ts`).
- Fichiers touchés : `src/app/admin/(espace)/utilisateurs/page.tsx`, tests `customers-admin` et `staff`, `documentation/back-office.md` (3.2).

**Pourquoi** : demande du fondateur, qui veut voir la liste de tous ses clients sans chercher un par un. Les adresses email restent à moitié masquées, comme ailleurs.

**Choix de sécurité** :
- La liste complète est un fichier client. Elle est donc réservée au super-administrateur. Administrateur et service client gardent la recherche.
- Le bouton n'apparaît pas pour eux. S'ils tapent `?filtre=tous`, ils retombent sur la recherche, et le cas d'usage refuse de toute façon (ForbiddenError).
- Numéro et adresse masqués par `maskPhone` / `maskEmail`. Voir en entier passe toujours par la fiche, avec un motif.
- Chaque page consultée est inscrite au journal (`user.search`, `list: "all"`, numéro de page, nombre de résultats).
- Aucune migration : la base ne change pas.

**Vérifié** :
- Types, lint, tests complets : 644 sur 644, dont un nouveau test pour la liste complète (pages, masquage, journal, refus pour ADMIN / SUPPORT / ANALYST).
- Base jetable, 66 comptes fictifs, dans Chrome :
  - liste et cartes en 1280 px ;
  - page 2 en sombre ;
  - cartes et liste en 390 px, en clair et en sombre ;
  - recherche affichée en cartes.
  - Aucun débordement, aucune adresse complète visible, 3 lignes au journal pour 3 pages vues.
- Avec un compte ADMIN : ni bouton ni liste, seulement la recherche.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Remplacements par script refusés (« absent ») | Fichiers en fins de ligne Windows (CRLF) | Passé par l'outil d'édition |
| Test : `expected 'user_052'` | Identifiant attendu écrit sans les zéros devant, dans le test | Test corrigé (`padStart`) ; le code était bon |
| Script Chrome : `ready is not defined` puis `shot is not defined` | Script d'essai recopié sans ces deux lignes | Lignes rajoutées |

**Reste à faire / points d'attention** : au-delà de quelques milliers de comptes, prévoir un tri ou un filtre (commune, date d'inscription) plutôt que de tourner les pages.

### 2027-01-01 · Visites du site et application installée, dans le back-office
**Type** : Fonctionnalité · Données
**Commit** : `1cc1772` – add: Visites du site et application installée dans le back-office

**Quoi** :
- **Visites de la vitrine**, mesurées par Kpoda lui-même, sans service extérieur ni cookie :
  - règles : `src/core/analytics/site-visit.ts` (pages mesurées, robots, appareil, provenance, pays) ;
  - réception : route `src/app/api/visite/route.ts` ;
  - envoi : `src/components/kpoda/visit-beacon.tsx`, placé dans les mises en page vitrine, connexion et pages publiques ;
  - stockage : table `SiteVisit` et vue `analytics.site_visits` ;
  - empreinte du visiteur qui change chaque jour (`visitorOfDay`, clé analytics), ni IP ni navigateur gardés.
- **Rubrique « Visites »** (`src/app/admin/(espace)/visites`, calculs `src/core/ops/site-traffic.ts`, graphique `src/components/kpoda/admin/traffic-charts.tsx`). Elle montre :
  - les visiteurs en ce moment et aujourd'hui, ceux de la période et leur évolution ;
  - les inscriptions sur le site et la part des visiteurs qui s'inscrivent ;
  - des barres par jour, semaine ou mois, avec un tableau ;
  - la provenance, l'appareil, le pays, les pages, les campagnes (`?utm_campaign=`) et les autres sites ;
  - « comment ils ont connu Kpoda » ;
  - une aide pour étiqueter les liens.
- **Application installée** :
  - chaque ouverture depuis l'icône est notée (`src/components/kpoda/app-open.tsx`, action `appOpenedAction`, colonnes `User.appInstalledAt`, `appOpenedAt` et `appPlatform`, vue `analytics.app_installs`) ;
  - elle apparaît sur la fiche client, dans la liste « Application installée » de Clients (masquée et journalisée comme la recherche) et dans un bloc de « Visites » ;
  - elle est exportée avec « Mes données » et effacée à la suppression du compte.
- Visites supprimées au bout de 24 mois (`retention-purge`). Limite : 120 visites par heure et par adresse.
- Politique de confidentialité complétée ; `documentation/donnees-et-ia.md` et `documentation/pipeline.md` (étape 10 bis) mis à jour.

**Pourquoi** : l'utilisateur veut savoir s'il a du monde sur sa page de présentation, sans outil extérieur, et qui a installé l'application.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Démarrage de la base jetable bloqué (commande jamais terminée) | `pg_ctl start` garde la sortie ouverte quand elle passe dans un tube | Base créée à part avec `psql` ; le serveur, lui, tournait |
| `tests/core/data-requests.test.ts` : « missing the following properties: appInstalledAt, appPlatform » | Faux stockage du test incomplet après l'ajout des champs | Champs ajoutés au faux stockage |
| Lint : apostrophe non échappée dans « Voir qui l'a installée » | Règle `react/no-unescaped-entities` | `&apos;` |
| Dans Chrome sans navigateur visible, aucune visite comptée au premier essai prévu | Son nom contient « HeadlessChrome », écarté comme robot (voulu) | Nom d'un navigateur ordinaire imposé pendant l'essai |

**Vérifications** :
- types et lint sans erreur ;
- 643 tests sur 643, dont 2 nouveaux fichiers ou blocs : tri des visites, calculs, droits, liste des applications installées ;
- migrations sur une base PostgreSQL 18 jetable, sans écart avec le schéma ;
- 310 fausses visites : chiffres cohérents sur 7 jours, 30 jours, 3 mois et 12 mois ;
- route `/api/visite` : seule la vraie visite est gardée. Écartés : autre site, demande d'un autre site, robot, page à jeton, client connecté, message illisible ;
- dans Chrome : arrivée par `?utm_source=Facebook&utm_campaign=essai-vitrine`, puis clic vers la connexion → deux visites (« facebook », puis « direct » sans nouvelle provenance) ;
- rubrique en clair, en sombre et à 390 px, sans débordement, avec l'infobulle d'une barre.

Base hébergée (port 5432) :
- `20270101120000_visites_vitrine` appliquée : état avant, seule celle-ci manquait ; après, à jour ; `pnpm db:check-security` : 13 sur 13 ;
- `20270101130000_application_installee` appliquée ensuite : état avant, seule celle-ci manquait ; après, à jour ; `pnpm db:check-security` : tous les garde-fous en place.

Non vérifié : une vraie ouverture depuis l'icône sur un téléphone (la détection du mode application est testée, pas l'appareil).

**Reste à faire / points d'attention** :
- Les visites ne comptent qu'à partir du déploiement de ce code.
- Les comptes qui ont déjà installé l'application ne sont notés qu'à leur prochaine ouverture depuis l'icône.
- Politique de confidentialité complétée sans changer sa version : à relire avec le juriste.
- Avertissement du serveur de développement « uncached data » sur les pages du back-office : il vient de la vérification de session du modèle commun (`src/server/staff/session.ts`, via `AdminLayout`), déjà là avant.

### 2027-01-01 · Barre iPhone : la bulle de verre suit le doigt d'un onglet à l'autre
**Type** : Fonctionnalité (design)
**Commit** : `b7082b7` – add: Barre iPhone : la bulle de verre suit le doigt d'un onglet à l'autre (poussé sur develop le 2027-01-01)

**Quoi** : la maquette validée sur iPhone par l'utilisateur (entrée suivante) passe dans l'application.
- `src/components/kpoda/glass-tabs.tsx` (nouveau) : les 4 onglets de la barre iPhone. Doigt posé : la bulle grossit et déborde ; elle suit le doigt (ressort, étirement selon la vitesse), l'icône dessous grossit (loupe) ; au relâcher, elle se pose sur l'onglet et la page s'ouvre (`router.push`). Le clic qui suit est annulé pour ne pas ouvrir la page deux fois (Next `Link` ne navigue pas si le clic est annulé). Animation hors de React : aucun rendu pendant le geste. Défilement bloqué pendant le geste (`touchmove` non passif). Petit « tic » au changement d'onglet (astuce iOS 18, pas garantie).
- `src/lib/glass-spring.ts` (nouveau) : ressort par petits pas fixes, élastique au bord, onglet sous le doigt ; testé dans `tests/lib/glass-spring.test.ts`.
- `src/components/kpoda/app-nav.tsx` : la barre iPhone utilise `GlassTabs` (l'ancienne pastille, qui ne bougeait qu'après le toucher, est retirée). Android et ordinateur : inchangés.
- `src/app/globals.css` : classes `glass-row` (rangée masquée sous la bulle) et `glass-bubble`, couleurs `--glass-lens` / `--glass-lens-rim` en clair et en sombre, fond plein si « Réduire la transparence ». Contraste de la loupe calculé : au moins 10,4:1 en clair, 6,1:1 en sombre.
- Page `/design` (développement seulement) : démo de la barre sur fond coloré (`glass-tabs-demo.tsx`), ses liens restent sur la page.

**Accessibilité** : ce sont toujours de vrais liens (clavier, lecteur d'écran) ; au clavier, l'anneau de focus reste visible sous la bulle ; « Réduire les animations » : la bulle va droit au but.

**Pourquoi** : demande de l'utilisateur, une barre « plus liquide » comme iOS ; maquette essayée et validée sur son iPhone.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Test « bulle au bord » en échec | Très loin du bord, la bulle dépasse d'exactement 18 px, la limite prévue ; le test exigeait moins de 18 | Test corrigé (au plus 18 px) |
| Machine très lente (page `/design` compilée en 2,9 min, lint 7 min) | Charge de l'ordinateur | Vérifications relancées et attendues jusqu'au bout |
| Sessions coupées trois fois pendant les contrôles | Fin de session côté outil | Fichiers revérifiés (aucun vidé), serveur de dev bien arrêté (port 3123 libre), contrôles relancés |

**Vérifications** : types et lint sans erreur ; suite complète 628 sur 628 (dont les tests du ressort) ; vraie barre sur `/design` dans Chrome à la taille d'un iPhone, doigt simulé, clair et sombre : bulle sous le doigt au pixel près, posée sur « Proches » au relâcher, page changée ; clavier (Entrée sur « Réglages ») ; Chrome ralenti 6 fois : bulle sous le doigt, jamais hors de la barre.

**Reste à faire** : essai sur un vrai iPhone une fois en ligne ; cloche qui bouge à l'arrivée d'une notification (idée gardée en mémoire).

### 2027-01-01 · Maquette : barre iPhone qui glisse au doigt (Liquid Glass)
**Type** : Design (maquette, l'application n'est pas modifiée)
**Commit** : `b7082b7` (avec l'intégration ci-dessus)

**Quoi** : `design/ios-barre-glisse/index.html`, page d'essai à ouvrir sur iPhone. On pose le doigt sur la barre : la bulle de verre grossit et déborde de la barre, suit le doigt d'une icône à l'autre avec un effet ressort et s'étire selon la vitesse ; l'icône dessous grossit (loupe) ; au relâcher, elle se pose sur l'onglet le plus proche et l'écran change. Panneau « Réglages de l'essai » : barre qui glisse ou barre actuelle, loupe, petite vibration, mode sombre.

**Comment** : du code web ordinaire, sans rien installer. Pointer Events pour suivre le doigt ; ressort calculé à la main à chaque image ; la loupe est une 2e rangée d'icônes, agrandie et visible seulement dans la bulle ; un masque cache la rangée du dessous sous la bulle. Vibration : `navigator.vibrate` sur Android ; sur iPhone, essai d'un « tic » par un interrupteur caché (iOS 18 et plus, non documenté par Apple, donc pas garanti).

**Accessibilité** : onglets toujours utilisables au clavier et au simple toucher ; « Réduire les animations » coupe le ressort ; « Réduire la transparence » remet un fond plein.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Bulle presque invisible pendant l'appui | Verre de la bulle aussi clair que celui de la barre | Verre plus opaque, bord et ombre ; ombre hors du découpage de la loupe |
| Fichier de la maquette rempli de zéros | Session coupée pendant l'écriture | Fichier réécrit en entier |
| Test clavier « faux échec » | La touche Entrée simulée n'envoyait pas de caractère | Test corrigé : Entrée ouvre bien l'onglet |
| Sur iPhone (signalé par l'utilisateur) : la bulle ne suit pas le doigt, file au bout de la barre ou disparaît | Ressort calculé en un seul pas par image : quand le téléphone saute des images (32 ms), le calcul devient instable et la position part à l'infini (simulé : −2,5 × 10⁸ px après 40 images) ; Chrome sur ordinateur a des images régulières, d'où un test vert | Calcul par petits pas fixes de 1/240 s, bulle bornée à la barre, garde contre les valeurs impossibles, défilement bloqué pendant le geste (`touchmove` non passif). Retesté avec Chrome ralenti 8 fois : 0 px d'écart avec le doigt, posée au centre du bon onglet, jamais hors de la barre |

**Vérifications** : Chrome à la taille d'un iPhone, doigt simulé, en clair et en sombre : la bulle suit, se pose sur l'onglet lâché, l'écran change, rien ne dépasse ; clavier et barre actuelle fonctionnent.

**Reste à faire** : essai par l'utilisateur sur un vrai iPhone (sensation, vibration), puis intégration dans `src/components/kpoda/app-nav.tsx` (étape 2).

### 2027-01-01 · CanalBox : « Où trouver mon numéro de box ? » avec une image
**Type** : Fonctionnalité
**Commit** : `39160b2` – add: CanalBox : « Où trouver mon numéro de box ? » avec une image (poussé sur develop le 2027-01-01)

**Quoi** :
- Image `public/aide/canalbox-reference.webp` (1200 × 1156, 36 Ko), **dessinée par nous** : l'arrière d'une box générique (sans marque), l'étiquette à deux codes-barres avec le 2e encadré en rouge ; en agrandi, « N : ~~ZTEG~~ AB12CD34 » ; en bas, « ou canalbox.ppay.link/AB12CD34 ». Numéro fictif.
- Fournisseur CanalBox (`src/core/providers/canalbox/index.ts`) : le champ s'appelle « Numéro de box » (au lieu de « Code de réabonnement ») ; indication, aide, question du bot et message « introuvable » disent où le lire : au dos de la box, les 8 caractères après « ZTEG », ou à la fin du lien de paiement. Exemple `AB12CD34`.
- Lien d'aide « Voir sur la box » (`seeLabel`, nouveau dans le contrat) ; légende de l'image rendue générale (« Exemple, données fictives »).
- Page Aide : question CanalBox ajoutée ; les questions « Où trouver » ne montrent que les fournisseurs que la personne peut ajouter (CanalBox en essai : membres testeurs), comme l'état des fournisseurs.
- Page démo `/design` : champ CanalBox ajouté.
- Test : `tests/core/where-to-find.test.ts` (texte, image, lien, numéro recopié).

**Pourquoi** : l'utilisateur a fourni le visuel de CanalBox (RDC) qui montre où lire le numéro de série. On ne le reprend pas tel quel (logo, téléphone et site de CanalBox RDC, numéro peut-être réel, droits de l'image) : on redessine la même explication. Ce visuel confirme que le code du lien `canalbox.ppay.link/…` est le numéro de la box (la page répond « WRONG_BOX_NO »).

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Cadre rouge du lien posé sur le « / » | Décalage du contour trop grand | Marge à gauche, décalage réduit |
| Nouveau serveur de dev refusé (« Another next dev server is already running ») | Un serveur de dev lancé pour la vérification du 2026-12-31 n'avait pas été arrêté (processus enfant) | Vérifié (lancé par moi le 31/12 à 22 h 52), réutilisé pour la capture puis arrêté |
| 3 tests échoués (alertes, cloche, pause WhatsApp), sans lien avec CanalBox | Délais dépassés : la suite tournait en même temps que le serveur de dev et Chrome | Relancés seuls : 25 sur 25 ; suite complète relancée à vide : 622 sur 622 |

**Vérifications** : types et lint sans erreur ; tests ciblés 86 sur 86 ; suite complète 622 sur 622. Fenêtre CanalBox regardée dans Chrome à 360 px, clair et sombre (sur `/design`) : image chargée, pas de débordement, Échap ferme et rend la main au lien.

**Reste à faire** : vérifier sur une vraie box CanalBox du Bénin que l'étiquette est la même (préfixe « ZTEG », 2e code-barres).

### 2026-12-31 · « Où trouver ma référence ? » : factures d'exemple encadrées en rouge
**Type** : Fonctionnalité · Correction
**Commit** : `a6104dd` – add: « Où trouver ma référence ? » : factures d'exemple encadrées en rouge (poussé sur develop le 2027-01-01)

**Quoi** :
- Images `public/aide/sbee-reference.webp` et `public/aide/soneb-reference.webp` (1200 px de large, environ 87 Ko) : la facture d'exemple entière, la référence encadrée en rouge, puis la même zone agrandie en dessous. Faites à partir de deux factures SPÉCIMEN fournies par l'utilisateur (sociétés « (EXEMPLE) », données fictives, sans logo) ; SONEB : la case du tableau et le coupon de droite.
- Formulaire d'ajout de service : sous le champ, « Vous ne savez pas où trouver votre référence abonné ? Voir sur une facture » ouvre une fenêtre (image, explication, « Ne la confondez pas avec… », « Agrandir l'image », « J'ai compris ») sans quitter le formulaire. Sans JavaScript, le lien mène à la même aide dans la page Aide (`/aide#reference-sbee`). Composants `src/components/kpoda/where-to-find.tsx` et `where-to-find-help.ts` ; `FieldWithHelp` les utilise à la place de l'ancien bloc dépliable.
- Page Aide : « Où trouver ma référence SBEE ? » et « … SONEB ? » avec l'image (remplace la question commune).
- Contrat fournisseur (`src/core/providers/contract.ts`) : `helpImage` remplacé par `help` (texte, mise en garde, image avec ses dimensions) ; nouveau `inputMaxLength`. Textes propres à chaque fournisseur (`sbee`, `soneb`, `canalbox`), indication et question du bot comprises.
- Réponse type du service client « Où trouver ma référence » réécrite (SBEE et SONEB).
- Tests : `tests/core/where-to-find.test.ts` ; `tests/providers/contract.test.ts` vérifie pour chaque fournisseur que l'image existe et a les dimensions déclarées.
- Documentation : `documentation/idéé.md` (contrat des champs, exemple du bot).

**Pourquoi** : les images d'aide étaient prévues mais jamais ajoutées (`public/aide` vide) ; la personne qui ne trouve pas sa référence abandonne l'ajout du service. Demande de l'utilisateur : montrer la référence encadrée en rouge, en fenêtre plutôt qu'en changeant de page. CanalBox suivra (image à fournir ; fait le 2027-01-01, voir plus haut).

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| L'aide affichait une image cassée pour SBEE et SONEB | Chemins `/aide/*-reference.jpg` déclarés, fichiers absents | Images ajoutées ; le contrat de test vérifie leur présence |
| L'aide CanalBox parlait de « Référence abonné, 12 chiffres puis 2 lettres » | Texte unique codé dans le formulaire pour tous les fournisseurs automatiques | Texte porté par chaque fournisseur |
| Une référence SBEE recopiée avec ses points (19 caractères) était coupée à 14 | Le champ utilisait `maxLength` (longueur APRÈS nettoyage) | `inputMaxLength` : 24 (SBEE, SONEB) |
| Le lien CanalBox entier ne pouvait pas être collé (champ limité à 12) | Même cause | `inputMaxLength` : 120 |
| Indication « en haut de votre facture » fausse | Sur la SBEE, la référence est dans le cadre Contrat ; sur la SONEB, case « Numéro d'abonné » | Indications et question du bot par fournisseur |
| Cadre rouge coupant le début du numéro SONEB, puis masquant la ligne voisine | Le numéro déborde à gauche de sa colonne ; épaisseur du trait ajoutée à l'extérieur | Cadre élargi ; trait dessiné à l'intérieur (`box-sizing`) |
| Chrome sans capture au 2e essai | Chemin de sortie relatif, résolu par Chrome dans son propre dossier | Chemin absolu ; Chrome arrêté dès la capture écrite |
| Image pas encore affichée dans la fenêtre à la capture | Chargement différé de l'image + optimisation à la première demande en dev | `loading="eager"` dans la fenêtre (l'image n'est montée qu'à l'ouverture) |

**Vérifications** : types sans erreur (code de sortie de `tsc` lu) ; lint sans erreur ; 621 tests sur 621 avant les dernières retouches (texte SBEE, chargement de l'image), puis tests ciblés. Fenêtre regardée dans Chrome à 360 px, clair et sombre, sur `/design` : s'ouvre sans changer de page, image chargée, pas de débordement, se ferme avec Échap et rend la main au lien. Non vérifié : la page Aide connectée dans un navigateur.

**Reste à faire** : image CanalBox (capture du lien de réabonnement à fournir) ; fenêtre d'installation selon l'appareil (gardée pour plus tard).

### 2026-12-30 · Membre testeur affiché au client dans ses Réglages
**Type** : Fonctionnalité
**Commit** : `4f89ad4` – add: Membre testeur affiché au client dans ses Réglages (poussé sur develop ; corrige aussi l'erreur de types de `85d30c2`)

**Quoi** :
- Page Réglages (`src/app/(app)/parametres/page.tsx`) : carte en haut, « Membre testeur depuis décembre 2026 », un merci, ce que ça change (fournisseurs en essai) et un lien « Un souci, une idée ? Écrivez-nous » vers le formulaire de l'Aide. Ancien membre testeur : « Ancien membre testeur depuis … », un merci, sans lien.
- Profil (`src/core/profile/index.ts`, `src/lib/stores/profile.ts`, stockage en mémoire) : `role` et `testerSince` lus, jamais modifiables par la personne ; `memberTester()`.
- Test : `tests/core/profile.test.ts` (client, membre testeur, ancien ; « Mon profil » n'accepte pas ces champs).
- Correction du commit `85d30c2` : `tests/core/data-requests.test.ts` complète son faux client (`role`, `testerSince`).

**Pourquoi** : 


**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `TS2322` dans `tests/core/data-requests.test.ts` : `role`, `testerSince` manquants dans `CustomerHitRow` | Champs ajoutés le 2026-12-29 ; la vérification des types de ce jour-là a été lue comme réussie d'après le code de sortie d'un `tsc … \| head`, qui est celui de `head`. Le commit `85d30c2` poussé contient l'erreur (tests seulement, l'application n'est pas touchée) | Faux client complété ; vérification des types relancée avec son vrai code de sortie |

**Vérifications** : types sans erreur (code de sortie de `tsc` lu) ; lint sans erreur ; 609 tests sur 609. Non vérifié : l'affichage de la carte dans un navigateur.

**Reste à faire** : avantage des membres testeurs quand l'offre payante existera.

### 2026-12-29 · Membres testeurs : bouton et filtres dans le back-office
**Type** : Fonctionnalité · Données
**Commit** : `85d30c2` – add: Membres testeurs : bouton et filtres dans le back-office

**Quoi** :
- Fiche client (`src/app/admin/(espace)/utilisateurs/[id]/page.tsx`) : section « Membre testeur » avec « Passer en membre testeur » / « Repasser en client » et une note facultative ; pastille « Membre testeur » ou « Ancien membre testeur » (remplace « Testeur »).
- Page Clients (`src/app/admin/(espace)/utilisateurs/page.tsx`) : filtres « Rechercher », « Membres testeurs », « Anciens membres testeurs » ; pastille et date dans les résultats.
- Cœur (`src/core/staff/customers.ts`) : `setCustomerTester`, `listTesterMembers`, `testerOf` ; permission `users.tester` (super-administrateur et administrateur) ; actions de journal `user.tester_add` et `user.tester_remove`.
- Base : colonne `User.testerSince` (migration `20261229120000_membres_testeurs`), date du premier passage, gardée quand la personne redevient cliente.
- Documentation : `documentation/back-office.md` (3.2), `documentation/pipeline.md`.

**Pourquoi** : préparer la bêta (20 testeurs). Le statut testeur existait déjà (il ouvre les fournisseurs en essai), mais aucun bouton ne permettait de le donner. Nom choisi par l'utilisateur : « membre testeur ». Personne ne se déclare testeur seul : la personne écrit « Je veux tester » depuis la page Aide, l'équipe la passe en membre testeur. Repasser en client ne touche ni au compte, ni aux services, ni aux rappels.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `Invalid request code` en lançant `python` | Le `python` de Windows est un raccourci vers le Store | Modifications faites avec l'outil d'édition et Node |
| Remplacement de texte « absent » dans `permissions.ts` | Fins de ligne Windows (CRLF) dans les fichiers | Outil d'édition, qui les respecte |
| `prisma migrate status` sans réponse pendant 20 min sur la base hébergée | `DATABASE_URL` sur le port 6543 (mode transaction), déjà noté le 2026-12-13 | Commandes arrêtées (rien n'avait été appliqué, vérifié ensuite) ; migration relancée avec le port 5432 (mode session), adresse modifiée dans le programme sans être affichée |

**Vérifications** : types : une erreur dans `tests/core/data-requests.test.ts` est passée inaperçue (voir l'entrée du 2026-12-30) ; lint sans erreur ; 608 tests sur 608 (dont 2 nouveaux : droits, date gardée, journal, listes masquées et triées) ; migrations sur une base PostgreSQL 18 jetable, sans écart avec le schéma ; rattrapage des testeurs déjà marqués essayé sur des lignes fictives. Base hébergée : migration appliquée le 2026-12-29 (état avant : seule celle-ci manquait ; après : à jour) ; `pnpm db:check-security` : 13 garde-fous sur 13. Non vérifié : l'affichage des deux pages dans un navigateur.

**Reste à faire** : ~~afficher « Membre testeur » au client dans ses Réglages~~ (fait le 2026-12-30) ; choisir l'avantage des membres testeurs quand l'offre payante existera.

### 2026-12-24 · Faille « high » sur mysql2 bloquant la vérification des dépendances
**Type** : Sécurité · Dépendances
**Commit** : `d4ab79f` – Faille « high » sur mysql2 bloquant la vérification des dépendances

**Quoi** : `pnpm-workspace.yaml` impose `mysql2: ^3.25.0` aux dépendances indirectes (installé : 3.27.0) ; `pnpm-lock.yaml` mis à jour.

**Pourquoi** : la vérification de la demande de fusion (`pnpm audit --prod --audit-level high`) échouait sur GHSA-f763-mv98-7rv9 (injection SQL quand le serveur MySQL est en mode NO_BACKSLASH_ESCAPES), corrigée dans mysql2 3.25.0. Le paquet `prisma` 7.10.1 fige mysql2 à 3.24.4. On reste sur Prisma 7.10.1, donc on impose la version corrigée, comme déjà pour `effect`. Kpoda n'utilise pas MySQL : seul Prisma Studio en dépend, le risque réel était nul.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `1 vulnerabilities found · Severity: 1 high` (mysql2 <=3.24.6, chemin `@prisma/client > prisma > mysql2`) | Version figée par prisma 7.10.1 | Remplacement imposé dans `overrides` de `pnpm-workspace.yaml` |

**Vérifications** : `pnpm audit --prod --audit-level high` : aucune faille ; `prisma generate` et `prisma validate` sans erreur ; 606 tests sur 606.

**Reste à faire** : retirer ce remplacement quand Prisma embarquera mysql2 >= 3.25.0.

### 2026-12-23 · Vos catégories : les catégories créées sont reproposées
**Type** : Fonctionnalité
**Commit** : `8966fcd` – add: Vos catégories : les catégories créées sont reproposées

**Quoi** :
- `src/core/use-cases/custom-categories.ts` (nouveau) : relit les catégories des services « Autre échéance » de la personne (pas ceux qu'on lui partage), réunit les doublons (majuscules, accents, espaces), garde les 8 plus utilisées, devine une icône d'après les mots (véhicule, assurance, crédit, santé, impôts, cotisation, gardiennage) ; `mergeSuggestions` les met en tête des suggestions.
- `src/components/kpoda/services/custom-category-tile.tsx` (nouveau) : tuile et icône.
- « Ajouter un service » : section « Vos catégories » ; une tuile ouvre `?f=AUTRE&c=<numéro>` avec la catégorie remplie et son titre. Numéro inconnu : on retombe sur « Autre échéance », vide.
- `add-service-form.tsx` : valeurs de départ (`initialValues`).
- « Réglages de ce service » : ses catégories en tête des suggestions.
- `tests/core/use-cases.test.ts` : deux tests (doublons, ordre, limite, services partagés ignorés).
- `documentation/idéé.md` (section 7.5, décision D21) et `documentation/pipeline.md`.

**Pourquoi** : demande du 2026-12-23 : une catégorie créée doit être gardée pour son auteur et reproposée à l'ajout. Option A retenue « en attendant » : rien de plus en base, la liste est relue dans ses propres services. L'équipe continue de voir des « Autre échéance », catégorie chiffrée. Le lien porte un numéro et non le texte, pour qu'aucune catégorie n'aille dans les journaux du serveur ni dans l'historique du navigateur.

**Problèmes rencontrés** : aucun notable.

**Vérifications** : typage 0, ESLint 0, construction 0, 606 tests sur 606. Chrome à 360 px, base d'essai : compte vide sans tuile ; une tuile « Location véhicule · 1 service suivi » ; le formulaire ouvert avec la catégorie remplie ; après un deuxième ajout, « 2 services suivis » ; numéro inconnu sans erreur ; clair et sombre ; aucune erreur dans le journal du serveur.

**Reste à faire** : retirer le dernier service d'une catégorie la fait disparaître (limite de l'option A). Le bot ne propose pas encore ces catégories.

### 2026-12-23 · État des fournisseurs : ce qui manquait dans l'Aide
**Type** : Fonctionnalité
**Commit** : non commité

**Quoi** : l'état des fournisseurs existait déjà en bas de la page Aide (vérifié). Complété :
- `src/core/ops/providers.ts` : `customerProviderState` (arrêté > pause générale > santé sur 24 h) et `isProviderTrouble`.
- `src/server/services/health.ts` : remplace `providerHealth` par `providerStatusLines` (fournisseurs proposés + ceux qu'on suit encore, même arrêtés ; dernière vérification réussie) et `providerStateOf` (pour une fiche).
- Page Aide : le bloc passe **en haut** ; nouveaux états « Vérifications en pause » et « Plus vérifié automatiquement » ; « Vous le suivez · Dernière vérification réussie aujourd'hui à 14:05 » ; en cas de souci sur un fournisseur suivi, un encadré dit quoi faire (payer quand même avant la date limite, « Actualiser », site officiel).
- Fiche d'un service : le même message quand son fournisseur répond mal, est en pause ou arrêté (le message « le site ne répond pas » de la dernière vérification reste).
- `tests/core/ops.test.ts` : ordre des états.

**Pourquoi** : trois trous. Un fournisseur arrêté par l'équipe disparaissait de l'Aide alors qu'on le suivait encore ; la pause générale des vérifications laissait afficher « Fonctionne normalement » ; et le bloc était en bas, sans dire quoi faire, alors qu'on vient sur l'Aide justement quand quelque chose ne va pas.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `SyntaxError: Invalid or unexpected token` dans mon script d'édition | Un retour à la ligne mis par `sed` au milieu d'une chaîne JavaScript | Script corrigé ; rien n'avait été modifié entre-temps |

**Vérifications** : typage 0, ESLint 0, construction 0, 604 tests sur 604. Chrome à 360 px, base d'essai, trois situations simulées : SBEE qui répond mal (8 vérifications sur 10 sans réponse), pause générale, SBEE arrêtée ; Aide et fiche du service, en clair et en sombre ; un compte sans service ne voit pas la SBEE arrêtée.

**Reste à faire** : tant que le worker n'est pas hébergé, seules les vérifications déclenchées par les clients (« Actualiser », ouverture de l'application, ajout d'un service) nourrissent cet état ; sans elles, il affiche « Pas encore vérifié aujourd'hui ».

### 2026-12-23 · Inspection de toute l'application à 360 px, en clair et en sombre
**Type** : Design
**Commit** : non commité

**Quoi** : chaque page vue sur un écran de 360 px (petit Android), en mode clair puis sombre : 35 pages, 70 passages, sur la base d'essai. Pour chacune, un script dans Chrome mesure : débordement sur le côté, contraste texte / fond (calculé), texte de moins de 14 px, texte coupé, taille des boutons et liens (44 px), nom lu par le lecteur d'écran, contour visible au clavier (30 appuis sur Tab), bouton caché sous la barre du bas. Puis les captures sont regardées à l'œil.

**Résultat** : aucune page ne déborde, rien n'est caché sous la barre du bas, les champs ont tous un nom. Corrigé :
- Boutons secondaires de 40 à 44 px (`size="sm"` et `icon-sm` dans `ui/button.tsx`) : « Payer », « J'ai payé », « Copier », « Actualiser », « Se connecter »… ; questions qui s'ouvrent (`summary`) de 40 à 44 px ; logo et liens du pied de page agrandis pour le doigt.
- Bouton « Ne plus suivre ce service » et « Supprimer mon compte » en mode sombre : contraste 4,45 (il faut 4,5) ; fond rouge plus léger.
- « Envoyer à quelqu'un pour qu'il paie » sortait de son cadre à 360 px : le texte passe à la ligne.
- Mes dépenses : la ligne « 7 factures, dont … encore à payer » se coupait en trois colonnes ; noms des services coupés par « … » dans « Par service » ; étiquettes des mois en 12 px (14 px jusqu'à 6 mois).
- Calendrier : jours de la semaine en 14 px ; une case chargée (8 échéances) empilait ses icônes : une icône puis « +7 » sur téléphone.
- Carte du total : « Pour information : pas compté dans votre total » en 14 px. Page de présentation : lettres des mois du graphique en 14 px.

**Laissé tel quel (choix)** : « +7 » du calendrier et pastille de la cloche en 12 px (compteurs, la case lue à voix haute donne tout) ; barres du graphique de la présentation de 22 px de large (espacées, au-dessus du minimum de 24 px avec l'écart).

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Alertes « sans nom » sur des listes et une date | Champs dans un bloc « détails » fermé : invisibles pour tout le monde | Le script les ignore ; vérifié ouverts |
| Alertes de petites cibles sur les noms des services | Toute la carte est cliquable (lien étendu) | Le script ignore ces liens |
| « Déborde » sur la première question de la présentation | La croix tournée de 45° dépasse sa boîte de 5 px, sans rien cacher | Rien à corriger |
| « Contour absent » sur le champ de date | Mesure trompée ; la capture montre le contour | Rien à corriger |
| Pages d'erreur (React #441) sur 4 pages au 2ᵉ passage | La base d'essai a décroché (3ᵉ fois) | Base relancée, ces pages refaites : rien à signaler |

**Vérifications** : typage 0, ESLint 0, construction 0, 603 tests sur 603. 2ᵉ inspection après corrections : plus aucune alerte en dehors des choix ci-dessus. Le logo de la présentation agrandi en dernier (une classe) n'a pas été revu dans Chrome.

### 2026-12-23 · Les personnages de la présentation entrent dans l'application
**Type** : Design
**Commit** : non commité

**Quoi** : les personnages de la page de présentation (SBEE, SONEB, Loyer, CanalBox, Scolarité, Tontine) apparaissent là où l'on a besoin d'être rassuré ou guidé.
- `src/components/kpoda/mascot.tsx` : déplacé depuis `landing/` (partagé), nouvelle humeur « repos » (yeux fermés, rien à signaler).
- `src/components/kpoda/troupe.tsx` (nouveau) : `Troupe` (rangée de personnages), `MascotNote` (page vide : personnages, titre, phrase, action), `mascotFor` (personnage d'un service).
- Inscription : la troupe sur « Connexion » et « Bienvenue sur Kpoda » ; un personnage par étape (`onboarding-steps.tsx`).
- Pages vides : accueil sans service, Services, Notifications (personnage au repos), Calendrier, Mes dépenses, Proches.
- Réussites : « Tout est prêt ! » après l'inscription (avec la troupe) ; carte du total quand tout est réglé (seulement si l'on suit au moins un service) ; ajout d'un service SBEE ou SONEB sans facture en cours.
- Textes revus au passage (titres courts, une action claire) ; les emojis 👋 et 👍 de ces endroits sont remplacés par les personnages.

**Pourquoi** : la page de présentation et l'application semblaient deux produits différents. Retrouver les mêmes personnages rassure un public qui doute des applications, et une page vide dit maintenant quoi faire.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Trop de personnages sur l'accueil d'un nouveau compte (10) | L'ampoule de la carte du total s'ajoutait à la page vide et au message de bienvenue | La carte du total ne montre son personnage que si l'on suit des services (`cheer`) |
| « Minified React error #441 » et pages vides pendant l'essai Chrome | La base d'essai a décroché (« Connection terminated unexpectedly »), comme le 2026-12-19 | Base relancée ; essai refait sans erreur |

**Vérifications** : typage 0, ESLint 0, construction 0, 603 tests sur 603. Chrome (390 px, clair et sombre, 320 px) : connexion, conditions, les 3 étapes, accueil vide, accueil tout réglé, message de bienvenue, Services, Notifications, Calendrier, Mes dépenses, Proches ; aucun débordement.

### 2026-12-19 · Nouvelle page de présentation « la troupe »
**Type** : Design
**Commit** : non commité

**Quoi** : la page d'entrée publique (`/`) est refaite sur le modèle C choisi parmi trois maquettes, avec le mois de démonstration du modèle B.
- `src/app/(vitrine)/layout.tsx` et `page.tsx` : nouveau groupe de routes, en-tête indigo (Kpoda., Pour qui ?, Entreprises, Comment ça marche, Questions, Se connecter). L'ancienne `src/app/(public)/page.tsx` est supprimée ; les autres pages publiques ne changent pas.
- `src/components/kpoda/landing/` :
  - `mascot.tsx` : six personnages (SBEE, SONEB, Loyer, CanalBox, Scolarité, Tontine), visage calme ou paniqué ;
  - `hero.tsx` : « Sans Kpoda / Avec Kpoda » (bascule seule après 2,6 s si on n'a pas touché) ;
  - `dates-counter.tsx` : « Combien de dates gardez-vous dans la tête ? » ;
  - `month-demo.tsx` : décembre en grille, on choisit ses factures, « Lancer le mois » ou la réglette, les rappels arrivent sur un téléphone avec [J'ai payé] ;
  - `profiles.tsx` : « Vous êtes plutôt… », six profils ;
  - `energy-year.tsx` : électricité et eau sur l'année (barres empilées, un seul axe, montants fictifs) ;
  - `sections.tsx` : comment ça marche, questions, appel final.
- `src/components/kpoda/public-footer.tsx` : pied commun, repris par `(public)/layout.tsx`.
- `src/app/globals.css` : animations `tremble`, `hop`, `arrive` (coupées si le téléphone demande moins de mouvement).
- Textes corrigés par rapport aux maquettes : la tontine ne dit plus « du dimanche » (fréquences possibles : une fois, mois, trimestre, année) ; la question « Mon proche doit-il créer un compte ? » dit ce qui est vrai (rappels sans compte, factures avec un compte gratuit et le partage accepté) ; « pas un service officiel SBEE / SONEB » et « gratuit » restent.

**Pourquoi** : 

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| ESLint `react-hooks/set-state-in-effect` dans `month-demo.tsx` | « Lancer le mois » s'arrêtait par un `setState` appelé directement dans un effet | Un minuteur d'un jour relancé à chaque jour ; l'arrêt le 31 se fait dans son rappel |
| ESLint `security/detect-unsafe-regex` dans `energy-year.tsx` | Expression régulière maison pour les espaces des milliers | `toLocaleString("fr-FR")` |
| Étiquettes sombres sur le téléphone clair, en mode sombre | Les couleurs d'état de la charte changent avec le thème, pas le faux téléphone | Couleurs fixes claires pour le téléphone et les étiquettes du haut de page |

**Vérifications** : typage 0, ESLint 0, construction 0 (`/` en prérendu partiel), 603 tests sur 603. Couleurs du téléphone corrigées après la construction (classes seulement) : typage et ESLint relancés, 0. Chrome : titre qui bascule après 2,6 s, aucun débordement à 390 et 320 px, 1280 px et mode sombre regardés, « Lancer le mois » va jusqu'au 31 et s'arrête, [J'ai payé] baisse le total, profils et graphique réagissent, 0 animation avec « moins de mouvement », avis « compte supprimé » toujours affiché, pied des pages légales inchangé.

**Reste à faire / points d'attention** : faire essayer la page à quelques vrais utilisateurs ; le bouton « Continuer avec WhatsApp » n'apparaît que si WhatsApp n'est pas en pause.

### 2026-12-19 · Calendrier des échéances (site, bot, agenda du téléphone)
**Type** : Fonctionnalité
**Commit** : non commité

**Quoi**
- Page « Calendrier » (`/calendrier`), ouverte depuis l'accueil : le mois en grille ou en liste, de 12 mois en arrière à 12 mois en avant. Chaque jour prend la couleur de son état le plus urgent, avec l'icône de chaque échéance. Toucher un jour montre ses échéances, avec [Payer] ou [J'ai payé]. Filtre Tout / Les miens / Mes proches.
- Bandeau du mois, vos services seulement : reste à payer, déjà payé, semaine la plus chargée, retards des mois précédents.
- Trois sortes de dates : réelles ; prévues (loyer, scolarité… qui reviennent, créés seulement 7 jours avant) ; estimées (SBEE, SONEB : jour et montant habituels des mois précédents, 3 mois au plus ; abonnement : fin connue puis un réabonnement par mois). Les estimées sont marquées « ≈ » et en pointillés. Rien n'est enregistré : tout est recalculé à chaque lecture (`src/core/calendar.ts`, `src/core/use-cases/calendar.ts`).
- Bot : « 📅 Calendrier » dans le menu, à la place de « 🔄 Actualiser » (qui reste un bouton de « Mes factures » et un mot-clé ; la liste est limitée à 10 lignes). Boutons pour le mois d'avant et d'après ; les échéances réglées sont seulement comptées (`src/core/bot/calendar.ts`).
- « Ajouter à mon agenda » : fichier .ics des 12 prochains mois, dates sûres seulement, rappel la veille à 9 h, sans référence ni nom de titulaire. POST depuis le site seulement, comme l'export de « Mes données » (`src/core/calendar-ics.ts`, `src/app/(app)/calendrier/agenda/route.ts`).
- Analytics : `calendar.viewed` (écart en mois) et `calendar.exported` (nombre de dates) ; aucune donnée personnelle.

**Pourquoi** : demande du porteur du projet, maquette validée le 2026-12-19. Voir d'un coup d'œil quand payer, et voir venir les semaines chargées.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `Type '"/calendrier"' does not satisfy the constraint 'AppRoutes'` | Types des routes générés au build | `next typegen` |
| ESLint `react-hooks/static-components` sur l'icône des cases | Composant choisi par un appel de fonction pendant l'affichage | Composant `CategoryGlyph` dans category-icon.tsx |
| Sur ordinateur, les icônes d'un jour s'empilaient | Rangée d'icônes à la largeur de son contenu | Rangée sur toute la largeur de la case |
| En sombre, la semaine la plus chargée se voyait mal | Couleur « bientôt » sombre en mode sombre | Ambre fixe sur le bandeau indigo |
| Totaux de la liste plus hauts que le bandeau | Les services des proches y étaient comptés | Totaux « à vous » seulement, comme partout |

**Vérifications** : 603 tests réussis (dont `tests/core/calendar.test.ts` et le calendrier du bot), types, ESLint et build sans erreur. Essai dans Chrome avec une vraie base d'essai : mois, jour touché, liste, filtres, mois suivant, mois hors plage, fichier d'agenda (200, text/calendar) ; 320, 390 et 1280 pixels, clair et sombre. Pas encore essayé : ouverture du fichier .ics sur un vrai iPhone et un vrai Android, et le bot sur un vrai téléphone.

---

### 2026-12-15 · « Chez vos proches » sous le total
**Type** : Fonctionnalité
**Commit** : `7cc5c2f` – add: Accueil – résumé « Chez vos proches »

**Quoi**
- Accueil, carte « Total à payer » : quand des proches vous partagent leurs services, une partie « Chez vos proches » s'ajoute dessous. Une ligne par personne : prénom, nombre de factures, montant, et l'état le plus urgent (couleur, icône et mot). Trois personnes au plus, puis « et N autres personnes ». Toucher une ligne descend à « Partagés avec vous ».
- Le total reste le vôtre : les factures des proches n'y sont jamais ajoutées, et c'est écrit (« pas compté dans votre total »).
- Même résumé dans le bot (« Mes factures », sous le total, seulement si on suit aussi ses propres services) et dans l'email du résumé.
- Règle unique : `src/core/shared-digest.ts` (ordre : en retard, bientôt, à payer, à jour ; puis le plus gros montant). Affichage : `src/components/kpoda/total-card.tsx`, `src/core/bot/conversation.ts`, `src/core/notifications/summary-report.ts`, `src/channels/email/summary.ts`.

**Pourquoi** : demande du porteur du projet, proposition validée le 2026-12-15. Les services partagés étaient tout en bas de l'accueil : on ne voyait pas d'un coup d'œil si un proche avait une facture en retard.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| En 320 pixels, « FCFA » passait seul à la ligne sous le montant d'un proche | Espace ordinaire avant « FCFA » | Espace insécable |

**Vérifications** : 592 tests réussis, types et build sans erreur. Essai dans Chrome avec une vraie base d'essai : ligne « Nadia · 2 factures · 40 000 FCFA » sous le total de Yao, total inchangé, le toucher descend à « Partagés avec vous » ; rien chez Nadia, qui ne reçoit aucun partage ; 320, 390 et 1280 pixels, clair et sombre. Le bot et l'email sont couverts par les tests automatiques.

---

### 2026-12-14 · Services : filtres, recherche et catégories
**Type** : Fonctionnalité · Correction
**Commit** : `7bd26e3` – add: Services – filtres, recherche et catégories

**Quoi**
- Page Services : un bouton par type présent (Loyer, SONEB, Abonnement, catégories personnelles…) avec le nombre, et une recherche par nom, type, catégorie, référence ou prénom du proche. Accents et majuscules sans importance. Les services partagés sont compris. Avec un seul service, rien de tout cela ne s'affiche. Code : `src/core/service-filter.ts`, `src/components/kpoda/services/service-browser.tsx`.
- Échéances saisies à la main : un seul nom à l'ajout. Le champ « Donnez-lui un nom » ne reste que pour SBEE, SONEB et CanalBox.
- « Autre échéance » : catégorie facultative (8 suggestions ou texte libre), puis le nom. Modifiable dans « Réglages de ce service ». Le bot pose la même question, avec une liste et « Passer ».
- Les services existants gardent leur nom. Aucune migration : la catégorie est rangée, chiffrée, avec les identifiants du compte.

**Pourquoi** : demande du porteur du projet. Les deux noms faisaient répétition et on ne savait pas lequel serait affiché ; avec plusieurs services, la liste devenait longue à parcourir.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Un service renommé gardait l'ancien nom dans le titre de ses échéances | Titre écrit une fois pour toutes à la création | Titre recalculé à l'affichage avec le nom actuel (`dueTitle`) |
| Exemple affiché deux fois sous « Nom » (« Ex. Toyota de Koffi. Ex. Toyota de Koffi ») | L'aide et l'exemple disaient la même chose | L'aide dit maintenant où le nom sera visible |
| Bot : une catégorie trop longue n'était refusée qu'après la question suivante | Champs vérifiés tous ensemble, à la fin | Chaque réponse est vérifiée aussitôt |

**Vérifications** : 588 tests réussis, types et build sans erreur. Essai dans Chrome avec une vraie base d'essai : filtres, recherche, services partagés, ajout, changement de nom et de catégorie, en 320, 390 et 1280 pixels, clair et sombre. Le bot est couvert par les tests automatiques, pas encore essayé sur un vrai téléphone.

---

### 2026-12-14 · Réveil automatique activé en ligne
**Type** : Configuration
**Commit** : `65c9f1f` – update documentation

**Quoi** : `pnpm reveil activer https://kpoda.vercel.app`, sur la base hébergée. La base appelle le site toutes les 15 minutes ; le site vérifie les factures et envoie les rappels.
**Pourquoi** : sans worker ni réveil, aucun rappel ne partait. 27 nouvelles attendaient depuis le 2026-12-12.
**Résultat** : premier passage à 15 h 34 UTC, toutes les tâches réussies ; 27 nouvelles traitées, 4 messages envoyés, aucun échec.
**Points d'attention** : l'adresse doit rester celle de `APP_URL` ; si le site change d'adresse, relancer la commande avec la nouvelle. Arrêt immédiat : `pnpm reveil couper`. Suivi : `pnpm reveil etat`, ou back-office, « Tâches ».

---

### 2026-12-14 · Notifications immédiates entre personnes
**Type** : Fonctionnalité · Correction
**Commit** : `dd7d6da` – add: Notifications immédiates entre personnes

**Quoi** : un partage proposé ou accepté, un ajout comme proche et une réponse du service client préviennent tout de suite la personne sur ses appareils, sans attendre le worker ni le réveil. La cloche montre en plus les réponses du service client, les ajouts comme proche et les réponses aux rappels (accepté, refusé, STOP, « Ne plus recevoir »).
- Noyau : `src/core/notifications/alerts.ts` (qui prévenir, quand, avec quels mots) ; les cas d'usage annoncent par `ServiceDeps.announce`, donc le site et le bot ont le même comportement. Envoi après la réponse : `src/server/notifications/announce.ts` (`after()` de Next.js).
- Refus, départ, STOP : cloche seulement. Rien de 20 h à 8 h, sauf une réponse du service client. Aucun prénom sur l'écran verrouillé sans le choix fait dans Réglages.
- Plafond `personAlertPerPairDay` : deux par jour entre deux personnes pour les ajouts et les partages.
- Cloche : se met à jour à l'arrivée d'une notification, et au retour dans Kpoda après une minute.
- Migration `20261214180000_reponses_proches` (`Contact.answeredAt`, date de la réponse du proche) : une colonne ajoutée, appliquée à la base hébergée, garde-fous 13 sur 13.

**Pourquoi** : seules les factures pouvaient déclencher une notification, et seulement quand le réveil tourne. Le réveil n'étant pas encore activé en ligne, rien ne partait, sauf l'essai de Réglages.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| La notification arrive, mais sans fenêtre, ni son, ni vibration | Deux notifications de même marque (`tag`) : le navigateur remplace la première en silence. C'est le cas de « M'envoyer un essai » touché deux fois | `renotify: true` et vibration dans `public/sw.js` |
| Un appareil manqué n'était jamais réessayé quand un autre avait reçu le message | L'envoi compte comme réussi dès le premier appareil atteint | Second essai après une seconde, par appareil, pour un refus passager (`src/lib/push/transport.ts`) |
| Build : `encountered URL data usePathname() in a Client Component outside of <Suspense>` | La cloche est dans le cadre commun, préparé avant de connaître la page | Adresse lue au moment de l'événement (`window.location`) |
| Migration : `P1001`, base injoignable | Coupure passagère du réseau | Relancée, appliquée au second essai |

**Vérifié** : 576 tests, types, lint, build ; essai complet sur une base PostgreSQL jetable ; parcours à deux comptes dans Chrome (envois captés, rien n'est sorti), en clair, en sombre et à 320, 390 et 1280 px.

**Reste à faire / points d'attention**
- Mettre cette version en ligne, puis essayer sur de vrais appareils.
- Un téléphone ou un PC peut masquer une notification (« Ne pas déranger », économie de batterie, navigateur fermé sur PC, iPhone sans Kpoda sur l'écran d'accueil) : la cloche reste le filet de sécurité.

---

### 2026-12-14 · Proches : partager dans les deux sens
**Type** : Fonctionnalité · Correction
**Commit** : `79f16b6` – add: Proches – partage dans les deux sens

**Quoi** : quand une personne partage ses services avec moi et que j'accepte, elle apparaît aussi dans ma page Proches. Un bouton « Partager aussi mes services avec Awa » lui propose les miens, sans saisir d'adresse ; je choisis lesquels, elle accepte ou non. Sur le site et dans le bot WhatsApp.
- Noyau : `listReceivedPeople`, `shareBack`, `shareBackBlock` ; nouveau type de proche `account` (connu par son compte). Pas de migration.
- Écrans : page Proches (une fiche par personne : « Vous partagez », « Partage avec vous »), proposition juste après « Accepter », aide et politique de confidentialité.
- Suppression d'un compte : les partages en retour qui le désignent chez les autres sont effacés aussi.

**Pourquoi** : le lien ne se voyait que d'un côté. Les factures, elles, ne se partagent jamais d'office : accepter de voir celles de quelqu'un ne veut pas dire lui montrer les siennes (décision D18).

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Double clic sur « Partager » (ou « Ajouter » un proche) : erreur technique de la base (`PrismaClientKnownRequestError`) | Deux demandes au même instant ; la base refuse la deuxième, sans message prévu | `DuplicateContactError` : « déjà dans vos proches » |
| Les liens en forme de bouton « contour » n'avaient pas de bordure en mode clair, sur tout le site | `buttonVariants` gardait deux couleurs de bordure opposées quand il servait sans le composant `Button` | Conflit réglé dans `src/components/ui/button.tsx`, pour tous les liens |
| Le message de réussite disparaissait avec la carte acceptée | Il vivait dans la carte | Retour sur la page Proches avec un message en haut |

**Vérifié** : tests, types, lint, build ; aller-retour complet entre deux comptes dans Chrome (390, 320 et 1280 px, clair et sombre) et sur une vraie base PostgreSQL jetable. Bot vérifié par les tests, pas sur un vrai WhatsApp.

---

### 2026-12-14 · Étape 10 : les données
**Type** : Fonctionnalité · Données · Sécurité · Correction
**Commit** : `928f176` – add: Étape 10 : Gestions les données

**Quoi**
- **Schéma `analytics`** (migration `20261214150000_donnees`, appliquée à la base hébergée le 2026-12-14) : vues sans nom, numéro, adresse ni référence, fermées à tous les rôles sauf l'application.
- **Back-office → Données** : les rappels font-ils payer, les débuts, les messages, le retour des personnes, la santé des fournisseurs, les consentements.
- **Demandes de droits** : recevoir, corriger ou supprimer ses données. L'équipe les enregistre et les traite depuis la fiche client ; délai affiché, trace dans le journal d'audit, rappel dans « À regarder ». Le fichier part par un lien valable 3 jours (`/mes-donnees/…`), que l'équipe ne voit pas.
- **Metabase** : `pnpm metabase activer|couper` crée ou retire un accès en lecture seule au schéma `analytics`.
- **Purge** : événements de plus de 24 mois résumés puis supprimés ; services que plus personne ne suit effacés après 30 jours.
- `scripts/check-security.ts` : 2 garde-fous de plus. Politique de confidentialité complétée.

**Pourquoi** : mesurer si Kpoda aide vraiment à payer à temps, et répondre aux droits des personnes avant les premiers utilisateurs. Les tableaux de bord sont dans le back-office plutôt que dans Metabase, qui demande un serveur : il viendra à l'étape 11.
**Choix** : des vues en direct plutôt que des copies de nuit. Rien à planifier, et un compte supprimé en sort aussitôt.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Les inscriptions par le site n'étaient jamais comptées | `user.signed_up` n'était envoyé que par le bot | Envoyé aussi à la création d'un compte par le site, une seule fois |
| Après la suppression d'un compte, l'intitulé des échéances manuelles restait en base | Seuls le service et le profil étaient anonymisés | Intitulé, numéro de facture et réponse brute effacés aussi |
| Un service retiré gardait sa référence pour toujours | Rien ne repérait un service sans abonné | `ServiceAccount.unfollowedAt`, effacé 30 jours après |
| Refuser la mesure d'usage laissait les anciens événements rattachés à la personne | Le refus ne valait que pour la suite | Les événements passés sont détachés aussi |
| Une demande terminée disparaissait de la fiche sans confirmation | Le message vivait dans la ligne retirée | Liste « Déjà traitées » sur la fiche, visible aussi après la suppression |

**Vérifié** : 555 tests, types, lint et build ; 13 garde-fous sur la base hébergée ; dans Chrome, sur une base jetable : tableaux de bord (ordinateur, téléphone, clair, sombre), demande enregistrée, doublon refusé, lien envoyé et fichier téléchargé, faux lien refusé, compte supprimé et tracé.
**Reste à faire** : Metabase avec le serveur (non essayé) ; délai de 30 jours à confirmer avec le juriste.

---

### 2026-12-14 · Réglages : une rubrique par sujet
**Type** : Design · Fonctionnalité · Correction
**Commit** : `569ffcd` – add: Réglages : une rubrique par sujet

**Quoi** : la longue page Réglages devient une liste de rubriques, chacune sur sa page (cadre commun : `src/components/kpoda/settings-page.tsx`).
- **Mon compte** : Mon profil (identité, email, numéro WhatsApp).
- **Mes messages** : Rappels (où, jour, heure, types de messages), Notifications (sur cet appareil), Mes proches.
- **Application** : Apparence, Installer Kpoda.
- **Sécurité et données** : Sécurité (« Mes appareils »), Mes données.
- **Besoin d'aide** : Aide. Puis « Se déconnecter ».
- Chaque ligne dit où on en est : « Par email, à 8 h », « 2 appareils connectés », et en orange « Vous ne recevez aucun rappel pour le moment ».
- Liens de l'accueil, de la cloche, des emails et de l'aide : ils mènent à la bonne rubrique. L'ancienne adresse `/parametres/appareils` mène à Sécurité.

**Pourquoi** : tout était sur une seule page, difficile à parcourir. Même présentation que la maquette iPhone, sur tous les appareils.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Email décoché pendant la pause de WhatsApp : « Choix enregistrés », sans prévenir qu'aucun rappel ne partira | La vérification regardait les cases cochées, pas les moyens vraiment disponibles | Même règle que l'envoi (`effectiveChannels`) |

**Vérifié** : vraie application dans Chrome : chaque rubrique en 390 px, la liste en 320 px et sur grand écran, en clair et en sombre ; formulaires, thème et déconnexion d'un autre appareil.

---

### 2026-12-14 · iPhone : barre du bas en verre
**Type** : Design · Fonctionnalité
**Commit** : `480f220` – add!liquide glass stype pour iphone  iPhone : barre du bas en verre

**Quoi** : sur iPhone, la barre du bas flotte au-dessus du trait d'accueil et laisse passer les couleurs floutées.
- Quatre onglets (icône + mot) dans une capsule, « + » seul dans un rond de 56 px à droite (nom « Ajouter un service » pour les lecteurs d'écran). Une pastille glisse vers l'onglet touché (`src/components/kpoda/app-nav.tsx`).
- En-tête sans trait, cloche dans un rond de verre (`src/app/(app)/layout.tsx`, `notification-bell-link.tsx`).
- Couleurs et reflets : jetons `--glass…` dans `src/app/globals.css`, en clair et en sombre.
- Détection en CSS seulement, variante `ios:` (`@supports (-webkit-touch-callout: none)`) : pas de JavaScript, pas de clignotement. Android, ordinateur et écrans larges : inchangés.
- `viewport-fit=cover` sur l'espace client seulement : l'iPhone donne alors la place de son trait d'accueil.
- « Augmenter le contraste » ou « Réduire la transparence » : fond plein à la place du verre, si le navigateur transmet ce réglage.

**Pourquoi** : barre trop basse sur iPhone, et interface plus cohérente avec iOS. Deux propositions montrées avant d'appliquer (`design/ios-barre/index.html`) ; la n° 1 a été choisie, sans le mot « Ajouter ».

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Premières captures sans verre, avec un fond plein | Le PC est réglé sur « moins de transparence » : c'est le mode de secours | Réglage normal demandé à Chrome pour le test |
| Verre de la cloche sans effet si l'en-tête est lui-même flouté | Un flou dans un flou ne voit pas ce qu'il y a derrière | Flou de l'en-tête placé sur un fond séparé |

**Vérifié** : vraie application, dans Chrome, condition iOS simulée : 390 et 320 px de large, clair et sombre, changement d'onglet, grand écran, Android.
**Reste à faire / points d'attention** : à essayer sur un vrai iPhone (dans Safari, puis installée). Safari ne permet pas de déformer l'image derrière le verre comme les applications d'Apple.

---

### 2026-12-13 · CI : correction du contrôle Semgrep
**Type** : Correction · Sécurité
**Commit** : `480f220` (avec la barre en verre)

**Quoi** : dans `tests/lib/push-transport.test.ts`, le déchiffrement de contrôle précise maintenant la longueur du sceau (`authTagLength: 16`).
**Pourquoi** : le contrôle Semgrep échouait sur la pull request et sur `main` ; les trois autres contrôles étaient au vert.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Job « Analyse de sécurité du code (Semgrep) » en échec, étape « Analyse », code 1 | Règle `gcm-no-tag-length` : `createDecipheriv` en mode GCM sans longueur de sceau, dans un **test**. Le code de l'application (`src/lib/crypto/aead.ts`) la précise déjà | Paramètre ajouté |

**Reste à faire / points d'attention** : cause trouvée en lisant les règles publiques, le détail du journal de la CI n'étant pas accessible. Semgrep n'a pas été lancé en local : c'est la prochaine CI qui confirme.

---

### 2026-12-13 · Étape 9 quater, partie 3 : les notifications sur le téléphone
**Type** : Fonctionnalité · Données · Sécurité · Dépendances · Documentation
**Commit** : `12e14ff` – add:add: Étape 9 quater, partie 3 : les notifications sur le téléphone. (documentation dans `601e0b3`)

**Quoi** : Kpoda prévient sur le téléphone ou l'ordinateur, même fermé, en plus de l'email et de WhatsApp.
- Accueil, une fois un service ajouté : « Voulez-vous être prévenu avant la date limite ? » [Oui] [Plus tard, 30 jours]. La fenêtre du navigateur ne s'ouvre qu'après « Oui ». Une seule invitation à la fois (prévenir, puis installer).
- Réglages, « Notifications sur cet appareil » : activer, « M'envoyer un essai », couper, et choisir d'afficher le service, le montant et la date. Étapes montrées si c'est bloqué, ou sur iPhone non installé.
- Envoi : troisième canal de la tâche existante (`src/core/notifications/dispatch.ts`), avec les mêmes choix, les mêmes heures et les mêmes réessais. Règles dans `src/core/push`, affichage dans `public/sw.js`.
- Back-office : nombre de notifications du téléphone envoyées, canal « Téléphone » dans les filtres et sur la fiche client.
- Aide, politique de confidentialité et export des données complétés.

**Pourquoi** : être prévenu à temps sans ouvrir Kpoda ni ses emails (décision D17).

**Choix retenus** :
- Texte discret par défaut (« 1 facture à regarder. ») : l'écran verrouillé peut être lu par quelqu'un d'autre.
- Un appareil est lié à sa connexion : se déconnecter, même à distance, coupe ses notifications. Si la même personne se reconnecte, elles reprennent ; si c'est une autre, elles s'arrêtent.
- Clés de signature créées au premier usage et gardées chiffrées en base : le site, le worker et le réveil ont les mêmes, sans rien ajouter chez l'hébergeur.
- Bibliothèque `web-push` pour le chiffrement et la signature ; l'envoi passe par `fetch`, avec un délai court. `pnpm audit` : aucune faille connue.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Première activation sans fin, sans explication | Sur un navigateur neuf, l'inscription chez le service de Google peut traîner | « Activation… » affiché, puis « L'activation prend trop de temps » après 45 s ; un nouvel essai suffit |
| L'essai disait « ne reçoit plus », mais l'écran restait sur « Activées » | La page n'était pas relue après un essai refusé | Elle l'est : « Activer » est proposé à nouveau |

**Vérifié** : 536 tests (dont 24 nouveaux ; le message est déchiffré et sa signature contrôlée comme le ferait un navigateur), types, lint, build de production ; migration sur une base jetable, sans écart avec le schéma. Dans Chrome, avec un vrai envoi par le service de Google : activation, essai, rappel reçu page fermée, coupure, refus, changement de personne, déconnexion. Non vérifié : un vrai téléphone, et le toucher d'une notification (impossible à simuler).
**Migration** : `20261214000000_notifications_telephone` (deux tables et une colonne ajoutées), appliquée à la base hébergée le 2026-12-13 ; garde-fous relus ensuite, tous au vert.
**Reste à faire** : activer le réveil après le déploiement (sans lui ni worker, aucun rappel ne part) ; essayer sur un Android et sur un iPhone.

### 2026-12-13 · Étape 9 quater, partie 2 : le réveil automatique sans worker
**Type** : Fonctionnalité · Données · Sécurité · Documentation
**Commit** : `396f3c8` – add:Étape 9 quater, partie 2 : le réveil automatique sans worker

**Quoi** : toutes les 15 minutes, la base hébergée appelle Kpoda, qui fait le travail du worker : vérifier les factures, créer les échéances manuelles, préparer et envoyer les rappels, surveiller, effacer les données anciennes.
- Décision et ordre des tâches : `src/core/automation/alarm.ts`. Ce sont celles du worker, sans copie (`src/jobs/handlers`).
- Adresse protégée : `src/app/api/reveil/route.ts`. Elle répond tout de suite et travaille ensuite.
- Commande : `pnpm reveil activer <adresse>`, `couper`, `etat` (`scripts/reveil.ts`).
- Back-office : « Réveil automatique » à la place de « Worker arrêté », résultat et erreur de chaque tâche, « Lancer » au prochain passage.

**Pourquoi** : le worker demande un serveur permanent, pas encore en place. Sans lui, aucun rappel ne partait et les factures n'étaient vérifiées qu'à l'ouverture de l'application.

**Choix retenus** :
- Le secret est tiré au hasard par la commande et gardé dans le coffre de la base ; Kpoda n'en garde que l'empreinte. Aucune clé à ajouter chez l'hébergeur du site.
- Le worker garde la priorité : s'il tourne, le réveil ne fait rien ; s'il s'arrête, le réveil reprend. Rien à couper à la main.
- Une tâche est due d'après son dernier succès : un passage manqué ou un échec est rattrapé tout seul.
- Les liens des messages viennent de `APP_URL` : si ce n'est pas l'adresse appelée, rien ne part.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| L'hébergeur du site arrête un travail trop long | Durée limitée par appel | Passages de moins d'une minute ; les vérifications restantes attendent le suivant |
| Les tâches planifiées de l'hébergeur ne passent qu'une fois par jour | Limite de l'offre gratuite | L'horaire est donné par la base (`pg_cron`) |
| En production, aucun rappel par email ne pouvait partir quand WhatsApp était en pause sans ses clés (`WhatsApp Cloud API non configurée en production.`) | L'envoi WhatsApp était préparé d'abord, et son refus arrêtait toute la tâche, worker compris | WhatsApp en pause refuse seulement au moment d'écrire (`src/channels/whatsapp/client.ts`) ; trouvé par l'essai de bout en bout, test ajouté |

**Vérifié** : 512 tests (dont 14 nouveaux), types, lint, build de production. Serveur de production d'essai sur une base jetable, envois captés : sans secret ou avec un mauvais, 404 ; deux appels en même temps, un seul passage (1,3 s) ; un email par personne ; toutes les tâches refaites, aucun doublon. Commande `reveil` essayée sur une imitation de la base hébergée (activer, refus du site, changement de secret, couper).
**Migration** : `20261213230000_reveil` (une table ajoutée), appliquée à la base hébergée le 2026-12-13 ; garde-fous relus ensuite, tous au vert
**Reste à faire** : après le déploiement, `pnpm reveil activer` avec l'adresse du site ; puis partie 3 (notifications sur le téléphone).

### 2026-12-13 · Étape 9 quater, partie 1 : la cloche des notifications
**Type** : Fonctionnalité · Données · Documentation
**Commit** : `e8c5d3d` – add: Étape 9 quater, partie 1 : la cloche des notifications

**Quoi** : une cloche en haut à droite, sur toutes les pages, avec le nombre de nouvelles.
- Page « Notifications » : nouvelle facture, date limite proche, retard, facture réglée, abonnement, partages avec les proches, sur 30 jours. Un clic ouvre la facture (`src/core/use-cases/inbox.ts`, `src/app/(app)/notifications/page.tsx`).
- Une facture = une seule ligne, écrite d'après son état du jour. Réglée, ses rappels disparaissent.
- Mêmes choix que pour les messages : Réglages, cases du service, sourdine.
- La pastille s'efface à l'ouverture de la liste. Un partage proposé reste compté jusqu'à la réponse.
- À l'ouverture de l'application, les échéances et rappels du jour sont préparés (une fois par heure au plus) : la cloche marche sans le worker.
- Réglages, « Mes rappels » : la liste des types vaut aussi pour la cloche. Question ajoutée à l'aide.
- Plan des trois parties ajouté à `documentation/pipeline.md` (étape 9 quater), décision D17 dans `documentation/idéé.md`.

**Pourquoi** : voir ce qui arrive directement dans Kpoda, sans dépendre de l'email, de WhatsApp ni du worker.

**Choix retenus** :
- Rien n'est recopié : la cloche lit les événements déjà enregistrés des factures. Seule la date de la dernière ouverture est gardée (`User.inboxSeenAt`).
- Les factures déjà là quand on ajoute un service ne sont pas des nouvelles.
- « J'ai payé » par la personne elle-même ne lui est pas signalé ; ses proches voient « marquée comme payée ».

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Deux nouvelles de la même vérification : la facture réglée passait avant celle à payer | Même heure, ordre laissé au hasard | À heure égale, ce qui reste à payer passe d'abord |
| Un message « facture réglée » pouvait partir alors que la facture était de nouveau à payer | L'envoi ne revérifiait pas ce cas | Règle commune à la cloche et aux messages (`isStillTrue`) |

**Vérifié** : 498 tests (dont 12 nouveaux), types, lint, build de production ; migration sur une base jetable, sans écart avec le schéma ; dans Chrome, sur téléphone, tablette et ordinateur : pastille, liste, ouverture d'une facture, pastille effacée. Deux comptes servis en même temps : aucun mélange entre leurs listes.
**Migration** : `20261213220000_cloche` (une colonne ajoutée), appliquée à la base hébergée le 2026-12-13 ; garde-fous relus ensuite, tous au vert.
**Reste à faire** : partie 2 (réveil automatique sans worker), partie 3 (notifications sur le téléphone).

### 2026-12-13 · Kpoda s'installe comme une application (PWA)
**Type** : Fonctionnalité · Design
**Commit** : `4cefb03` – add: Kpoda installable (PWA), et tables réservées à l'application

**Quoi** : Kpoda s'installe depuis Chrome, Edge ou Safari, sur téléphone et ordinateur, et s'ouvre depuis son icône, sans barre de navigateur.
- Manifeste `src/app/manifest.ts` : nom, icônes, écran d'ouverture, raccourcis (appui long).
- Bouton « Installer » : invitation sur l'accueil (« Plus tard » = 30 jours) et rubrique « Application Kpoda » dans Réglages (`src/components/kpoda/install-app.tsx`, `src/lib/install.ts`). Sur iPhone, les étapes sont expliquées.
- Sans réseau : page « Pas de connexion » (`public/sw.js`, `public/hors-ligne.html`).
- Icônes provisoires tirées du nom (« K » et son point) : `design/icone/icone-app.svg`, puis `pnpm icones`. Elles remplacent aussi l'icône de Next.js dans l'onglet.

**Pourquoi** : retrouver Kpoda d'un geste, sans passer par un magasin d'applications.

**Choix retenus** :
- Aucune facture ni page du compte n'est gardée sur l'appareil : un téléphone se prête ou se perd, et un montant ancien tromperait.
- L'administration ne s'installe pas.
- Pas de notifications du navigateur pour l'instant : les rappels restent sur WhatsApp et par email.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Sur un téléphone lent, la proposition d'installation de Chrome peut arriver avant le démarrage de React et être perdue | Chrome ne l'envoie qu'une fois par page | Un petit script en tête de page la retient (`InstallScript`) |
| iPhone : aucun bouton d'installation possible | Safari n'a pas cet événement | Les trois étapes à suivre sont affichées |

**Vérifié** : 486 tests, types, lint, build de production ; dans Chrome, aucune erreur d'installation et la vraie proposition du navigateur est reçue ; serveur coupé, « Pas de connexion » sur l'accueil, les services et les dépenses, sans aucune facture.
**Non vérifié** : l'installation sur un vrai téléphone (il faut le site en HTTPS).
**Reste à faire** : remplacer l'icône quand le logo sera choisi.

### 2026-12-13 · Base de données : tables réservées à l'application
**Type** : Sécurité · Données
**Commit** : `4cefb03` – add: Kpoda installable (PWA), et tables réservées à l'application

**Quoi** : migration `20261213200000_tables_reservees_a_application` : protection par ligne sur toutes les tables, et aucun droit pour les rôles de l'API automatique de l'hébergeur. Les tables des prochaines migrations sont fermées d'office. Nouveau contrôle dans `pnpm db:check-security`.
**Pourquoi** : seule l'application doit pouvoir lire et écrire. Elle utilise le rôle propriétaire : rien ne change pour elle.
**Vérifié** : sur une base jetable montée comme la base hébergée (propriétaire non super-administrateur) : lecture et écriture refusées aux autres rôles, les 11 garde-fous de l'application au vert.
**Migration** : appliquée à la base hébergée le 2026-12-13, avant le déploiement (16 migrations sur 16 en place) ; droits relus ensuite : aucune table ouverte aux autres rôles.

### 2026-12-13 · Étape 9 bis, partie 2 : le proche voit les services partagés dans son compte
**Type** : Fonctionnalité · Données · Sécurité
**Commit** : `0abfee0`

**Quoi** : un proche qui se connecte avec l'email ou le numéro WhatsApp donné par la personne voit « Awa partage 2 services avec vous » : [Accepter] [Refuser]. Après son accord, il voit ces services en lecture seule, sur le site et dans le bot.
- Base : `ServiceShare`, `Contact.appAccess`, `Follow.shareId` et `Follow.sourceFollowId`, migration `20261213180000_partage_services`.
- Noyau : `src/core/use-cases/sharing.ts` ; chaque action vérifie maintenant qui est le titulaire (`services.ts`, `dues.ts`, `payments.ts`, `spending.ts`).
- Écrans : accueil, services, fiche d'un service, échéance, Proches ; dans le bot, « Mes factures » et « Mes proches ».
- Aussi : fiche client du back-office, export et suppression de compte, journal d'audit (`share.accept`, `share.decline`, `share.leave`, `contact.access`), politique de confidentialité.

**Pourquoi** : le proche recevait les rappels sans pouvoir consulter les factures. Il ne doit pas pouvoir agir dessus : « J'ai payé » règle la facture pour tous ceux qui suivent le compteur.

**Choix retenus** :
- Avant l'accord, seuls un prénom et un nombre de services sont montrés : un numéro peut avoir changé de main.
- Proches déjà enregistrés : accès fermé tant que la personne ne l'ouvre pas.
- Un proche qui a accepté est prévenu par son compte, plus par la liste des proches : jamais deux fois le même rappel.
- Les services reçus ne comptent ni dans le total à payer, ni dans la limite de 20.
- S'il ajoute lui-même ce compteur, il garde son propre suivi complet.
- Quitter le partage arrête aussi les rappels ; pour reprendre, la personne le retire puis l'ajoute de nouveau.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Le rôle « lecture seule » existait en base sans être vérifié nulle part | Prévu dès le début, jamais utilisé | Par défaut, une action exige le titulaire ; seules les lectures l'autorisent explicitement. La base refuse aussi un suivi en lecture seule sans partage |
| Après le départ du proche, sa carte disait à la fois « Reçoit vos rappels » et « ne reçoit plus rien » | L'état de l'email et celui du partage étaient affichés séparément | L'état du moyen est masqué quand il a quitté, sur le site et dans le bot |
| Icône de téléphone seule sur sa ligne (page Proches, téléphone) | Étiquette trop longue pour la même ligne | Icône retirée |
| Base d'essai bloquée (« could not reserve shared memory region », code 487) | Sortie de `pg_ctl` envoyée dans un tube : la commande ne rendait jamais la main, et la couper a abîmé le serveur | Lancer `pg_ctl` détaché, avec sa sortie dans un fichier |

**Migration** : appliquée à la base hébergée le 2026-12-13, avant le déploiement (15 migrations sur 15 en place).
**Vérifié** : 481 tests, types, lint, build de production ; scénario complet (28 vérifications) sur une vraie base PostgreSQL jetable, migration comprise ; parcours accepter → consulter → quitter essayé dans Chrome (téléphone et ordinateur).
**Non vérifié** : un envoi réel d'email ou de WhatsApp (le worker n'est pas encore en ligne).

### 2026-12-13 · Étape 9 bis, partie 1 : choisir les services que reçoit chaque proche
**Type** : Fonctionnalité · Données
**Commit** : `0d4de3f`

**Quoi** : pour chaque proche, « Tous mes services » ou « Seulement ceux que je choisis ». Le choix se fait à l'ajout, puis à tout moment, sur la page Proches et dans le bot (Mes proches → Services).
- Base : `Contact.allServices`, table `ContactService`, migration `20261213120000_services_par_proche`.
- Noyau : `src/core/use-cases/contacts.ts` (`setContactServices`, `listShareableServices`), `src/core/notifications/dispatch.ts` (un message par proche, avec ses services).
- Aussi : fiche client du back-office, export « Mes données », journal d'audit (`contact.services`).

**Pourquoi** : un proche recevait les rappels de tous les services, sans choix possible.

**Choix retenus** :
- Les proches déjà enregistrés restent sur « Tous » : rien ne change pour eux.
- Au moins un service doit être coché ; pour tout arrêter, on retire le proche.
- Un service retiré du choix l'est aussi des messages pas encore partis.
- Un proche dont tous les services choisis ont été supprimés ne reçoit plus rien ; il ne repasse jamais à « Tous ».

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Après un message d'erreur, « Tous mes services » se recochait seul, et l'enregistrement suivant partageait tout | React remet le formulaire à zéro après chaque action serveur, sans prévenir l'état des cases | Le choix part par des champs cachés, et les cases sont recréées après une remise à zéro (`use-form-resets.ts`) |
| Même risque sur les cases « Par email » et « Sur WhatsApp » de l'ajout d'un proche | Même cause | Même correction |

**Migration** : appliquée à la base hébergée le 2026-12-13, avant le déploiement (14 migrations sur 14 en place).
**Vérifié** : 459 tests, types, lint, build de production ; envoi de bout en bout sur une vraie base PostgreSQL jetable ; page Proches essayée dans Chrome (téléphone et ordinateur).
**Non vérifié** : un envoi réel d'email ou de WhatsApp (le worker n'est pas encore en ligne).

### 2026-12-13 · Étape 9 bis ajoutée à la pipeline : partage des services avec les proches
**Type** : Documentation (décision de produit)
**Commit** : `0d4de3f`

**Quoi** : nouvelle étape 9 bis dans `documentation/pipeline.md`, décision D16 dans `documentation/idéé.md`. Aucun code modifié. Les entrées de ce fichier restées « non commité » portent maintenant leur numéro de commit.
**Pourquoi** : aujourd'hui, un proche reçoit les rappels de **tous** les services. On veut choisir lesquels, puis permettre au proche de les voir dans son propre compte.

**Décisions** :
- Ordre : worker en ligne, partie 1 (choix des services par proche), partie 2 (lecture dans le compte du proche).
- Le proche ne peut pas cliquer sur « J'ai payé » au début.
- Une seule liste de services par proche, pour les rappels et pour la lecture.
- 2 proches au plus ; les services reçus ne comptent pas dans la limite de 20.

**Constaté en lisant le code** : le rôle `viewer` existe dans `Follow` mais n'est vérifié nulle part ; à faire avant tout partage.
**Reste à faire** : le worker, que lk.corp hébergera bientôt sur un VPS.

### 2026-12-13 · Factures sans date limite (SBEE et SONEB), et « Trop d'essais » à l'ajout
**Type** : Correction · Fiabilité
**Commit** : `f05a767`

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Une référence SONEB échoue à chaque fois : « date limite (dtliab) invalide » | Le fournisseur publie la facture du mois avant sa date limite ; notre code refusait alors tout le compte | Facture gardée sans date, complétée à une prochaine vérification |
| « Trop d'essais. Réessayez un peu plus tard. » en ajoutant une référence | 10 vérifications par jour et par compte, échecs compris | 30 par jour ; le message donne le nombre d'heures à attendre |

**Ce que voit le client** : « Date limite pas encore communiquée » à l'ajout, sur la page du service, sur la facture, dans le message « nouvelle facture » et dans le résumé.

**Garde-fous** (SBEE et SONEB partagent le même code, `src/core/providers/_service-public-bj`) :
- Information secondaire illisible (date limite, période) : la facture passe toujours, et un avertissement est noté dans le journal des vérifications.
- Plus de 20 % d'avertissements en 1 heure : alerte `format:CODE` à l'équipe (le fournisseur a peut-être changé son format).
- Vue d'ensemble : une seule réponse refusée en 24 h apparaît dans « À regarder ». Avant, il fallait 20 % d'échecs, donc un client bloqué seul passait inaperçu.
- Une date déjà connue n'est jamais effacée si le fournisseur cesse de la donner.
- Toujours refusés : montant, numéro de facture ou référence illisibles. Deviner un montant, ou croire une facture réglée, serait pire qu'une erreur.

**Point d'attention** : sans date limite, pas de rappel « bientôt à payer » ni « en retard ». Ils partent dès que la date est connue.
**Vérifié** : 451 tests, types, lint, build de production.
**Non vérifié** : les écrans dans un navigateur, et la vraie référence SONEB concernée.

### 2026-12-13 · Double authentification : QR code
**Type** : Fonctionnalité · Sécurité
**Commit** : `79d0217`

**Quoi** : à la première connexion d'un membre de l'équipe, l'ordinateur affiche un QR code à scanner. Sur téléphone, un bouton ouvre directement l'application. La clé à recopier reste disponible sous « Ça ne marche pas ? ».
- Code : `src/lib/qr.ts`, `src/components/kpoda/admin/qr-code.tsx`, `totp-enrollment.tsx`.
- Dépendance ajoutée : `uqr` 0.1.3.

**Pourquoi** : recopier 32 caractères à la main est long et source d'erreurs.

**Choix retenus** :
- `uqr` plutôt que `qrcode` : aucune dépendance indirecte.
- Le dessin est fait par notre serveur : la clé ne passe par aucun service extérieur.
- Toujours noir sur blanc, même en mode sombre : beaucoup d'applications ne lisent pas un code inversé.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Nom du compte encodé « Kpoda+Admin » | `URLSearchParams` écrit « + » pour un espace ; certaines applications l'affichent tel quel | « %20 » dans `totpUri` (`src/lib/crypto/totp.ts`) |

**Vérifié** : QR code relu par un décodeur sur la capture de la page, code à 6 chiffres calculé à partir de ce QR code, connexion réussie (base jetable) ; affichage ordinateur et 390 px.
**Non vérifié** : scan avec un vrai téléphone.

### 2026-12-13 · Étape 9, partie 4 : exploitation
**Type** : Fonctionnalité · Sécurité
**Commit** : `409f16a`

**Quoi** :
- **Vue d'ensemble** : liste « À regarder » (worker arrêté, fournisseur en panne, messages retenus, échecs d'envoi, demandes en retard, pauses en cours), puis clients, factures, rappels et santé.
- **Fournisseurs** : santé sur 24 h, journal des vérifications, statut et ordre d'affichage, essai d'une référence, réarmement du disjoncteur.
- **Rappels** : historique filtrable, envois par canal, coût WhatsApp estimé, renvoi d'un échec de moins de 24 h.
- **Tâches** : état du worker, dernière et prochaine exécution de chaque tâche ; lancer, relancer, annuler.
- **Réglages** : pause des rappels, pause des vérifications, fermeture des inscriptions, message aux clients, seuils du disjoncteur, prix d'un modèle WhatsApp.
- **Alerte** quand le disjoncteur retient des messages « réglée » (tâche `provider-health`).
- **Code** : noyau `src/core/ops/`, accès base `src/lib/stores/ops.ts` et `job-queue.ts`, branchement `src/server/ops/`, actions `src/server/actions/admin-ops.ts`.
- **Base** : aucune migration (`Provider.config` et `SystemSetting` existaient déjà).

**Pourquoi** : l'équipe doit voir une panne et y réagir sans toucher au code ni à la base.

**Choix retenus** :
- Arrêter quelque chose pour les clients demande un motif. Chaque action est dans le journal d'audit.
- L'essai d'une référence n'enregistre rien chez un client, et la référence n'est pas écrite dans le journal (10 essais par heure et par membre).
- Un réglage est pris en compte en 30 secondes, sans redéploiement. Illisible ou absent, il vaut sa valeur par défaut.
- Horaires et libellés des tâches au même endroit (`job-catalog.ts`), lus par le worker et par le back-office.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| « Lancer » une tâche échoue : `P2010`, type `regclass` | L'adaptateur Prisma de pg-boss ne démarre pas avec Prisma 7 | pg-boss ouvre sa propre connexion, le temps de l'action |
| Worker arrêté affiché « En marche », dates avancées d'une heure | L'adaptateur Prisma ignore le fuseau des dates de pg-boss ; visible seulement si la base n'est pas en UTC | Lectures en `AT TIME ZONE 'UTC'` (`job-queue.ts`) |
| Messages « réglée » retenus sans que personne soit prévenu | Le disjoncteur n'émettait aucune alerte | Alerte `breaker:CODE` |
| Vercel : page d'accueil de l'administration en erreur, `P2022`, colonne `SupportTicket.waitingSince` absente | Code déployé avant la migration de la partie 3 (`20261212120000_service_client`) | Migration appliquée sur la base hébergée le 2026-12-13 (port 5432) ; les 13 migrations y sont. À l'avenir : toujours la migration **avant** le déploiement |
| `Connection terminated unexpectedly` pendant les essais | PGlite ne supporte pas plusieurs programmes à la fois | PostgreSQL 18 jetable, sur un autre port |

**Vérifié** : 446 tests, types et lint sans erreur, build de production ; vrai worker sur une base jetable (lancement, relance, annulation, alerte) ; pages et actions dans Chrome (ordinateur et 390 px).
**Non vérifié** : ces pages sur la base hébergée.

**Reste à faire / points d'attention** :
- **Héberger le worker** : sans lui, ni vérification automatique ni rappel, et la vue d'ensemble affiche « Le worker ne tourne pas ».
- Tant que WhatsApp est désactivé, les alertes techniques restent dans le back-office et les journaux : seules les demandes d'aide préviennent l'équipe par email.
- Confirmé en production : le code de connexion à l'administration et les vrais emails arrivent.

### 2026-12-12 · Étape 9, partie 3 : service client
**Type** : Fonctionnalité · Données · Sécurité
**Commit** : `d976c32`

**Quoi** :
- **Back-office** (`/admin/support`) : boîte de réception, page d'une demande (conversation, contexte du client, réponse, notes, catégorie, priorité, attribution), réponses types.
- **Client** : section « Mes demandes » sur la page Aide ; réponses reçues sur WhatsApp, par email ou sur le site.
- **Bot** : en pause pendant qu'un conseiller répond ; « menu » le rappelle ; 👍 / 👎 à la fin.
- **Équipe** : email quand un client attend, alerte après 4 h sans réponse (tâche `support-sla`).
- **Code** : noyau `src/core/support/`, accès base `src/lib/stores/support.ts`, branchement `src/server/support/deps.ts`. `src/server/account/support.ts` est supprimé (remplacé).
- **Base** : migration `20261212120000_service_client` (`SupportTicket.waitingSince` et `slaAlertedAt`, `TicketNote.text` → `noteText` chiffré, `Message.phoneHash` facultatif, 3 index).

**Pourquoi** : les demandes d'aide étaient enregistrées, mais personne ne pouvait y répondre depuis l'application.

**Choix retenus** :
- La réponse suit le canal de la demande ; si un canal échoue, le suivant est essayé. Le client retrouve toujours la réponse sur la page Aide.
- Répondre attribue la demande. Pas de tour de rôle automatique.
- Le journal d'audit note les actions, jamais le contenu des messages.
- L'export des données contient les échanges ; supprimer un compte supprime aussi les notes internes.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Fiche client : les messages s'affichaient en JSON brut | Le contenu est enregistré sous forme structurée | `readableMessage` (`src/core/support/messages.ts`) |
| Zone de réponse trop basse sur une longue conversation | Tous les anciens échanges étaient affichés | Échanges d'avant la demande repliés |
| Une base locale vide était nécessaire pour les essais | Le `.env` local pointe sur la base hébergée | PostgreSQL embarqué et jetable (PGlite), clés fictives |

**Vérifié** : 426 tests, types et lint sans erreur, build de production, les 13 migrations sur une base vide, parcours complet (base jetable, envois simulés) et pages dans Chrome (ordinateur et 390 px).
**Non vérifié** : vrais envois WhatsApp et email de ces nouveaux messages ; tâche `support-sla` dans le vrai worker.

**Reste à faire / points d'attention** :
- **Appliquer la migration avant de déployer** : `pnpm db:deploy` avec le port 5432. Sans elle, les demandes d'aide échouent avec le nouveau code.
- Ajouter les réponses types de départ (bouton « Les ajouter »).
- Faire valider le modèle `reponse_support` par Meta.
- L'alerte à 4 h a besoin du worker, qui ne tourne pas sur Vercel.
- Code de connexion à l'administration « envoyé » mais non reçu sur Vercel : l'adresse saisie n'était pas celle d'un membre de l'équipe (la réponse est volontairement identique). Utiliser la bonne adresse, ou `pnpm kpoda equipe-ajout`.

### 2026-12-12 · Production : base Supabase par le pooler, tous les fournisseurs actifs
**Type** : Configuration · Données
**Commit** : `d976c32` (historique seulement, aucun code modifié)

**Quoi** : les 8 fournisseurs du registre sont passés en `ACTIVE` dans la base Supabase (`pnpm kpoda activer tous`) : SBEE, SONEB, CANALBOX, LOYER, SCOLARITE, TONTINE, ABONNEMENT, AUTRE.
**Pourquoi** : les services doivent être visibles de tous les clients, et plus seulement des testeurs (BETA).

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `Configuration manquante en production : TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY` (Vercel) | Clés absentes des variables Vercel | Clés Turnstile ajoutées, puis redéploiement |
| `Can't reach database server at db.….supabase.co` (Vercel et en local) | L'adresse directe de Supabase n'existe qu'en IPv6 ; Vercel sort en IPv4 | Passer par le pooler Supabase |
| `prisma migrate status` ne répond pas | `DATABASE_URL` sur le port 6543 (mode transaction) | Port 5432 (mode session) pour les migrations et le worker |
| `curl` : échec TLS sur `*.service-public.bj` | Propre au `curl` de Windows | Aucun souci pour l'application : Node reçoit 200 sur les pages de paiement SBEE et SONEB |

**Reste à faire / points d'attention** :
- `/admin` répond 404 en production tant que `ADMIN_HOST` ne désigne pas un domaine dédié. Ne pas y mettre le domaine du site client : `src/proxy.ts` y redirige toutes les pages vers `/admin`.
- Le worker (vérifications et rappels) ne tourne pas sur Vercel : à héberger à part.

### 2026-12-11 · Build Vercel : client Prisma généré pendant le build, Node 24
**Type** : Configuration
**Commit** : `398a405`

**Quoi** : `package.json` :
- `"build": "prisma generate && next build"` ;
- `"engines": { "node": "24.x" }`.

**Pourquoi** : le build Vercel échouait. Le client Prisma est généré dans `src/generated/prisma`, et ce dossier est ignoré par git (`.gitignore`) : il n'existe donc pas sur une machine neuve. Avec le générateur `prisma-client` de Prisma 7, rien ne le génère automatiquement à l'installation.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `Module not found: Can't resolve '@/generated/prisma/client'` (5 erreurs Turbopack, `next build` sur Vercel) | Client Prisma absent : dossier ignoré par git, jamais généré pendant le build | `prisma generate` avant `next build` dans le script `build`. Vérifié : la génération fonctionne sans `DATABASE_URL`. |
| `Prisma only supports Node.js versions 20.19+, 22.12+, 24.0+` à l'installation | Version de Node du projet Vercel trop ancienne | `engines.node` à `24.x` (la version utilisée en local) ; Vercel suit ce champ |

**Reste à faire / points d'attention** :
- Pas de `postinstall: prisma generate` : `prisma` est une dépendance de développement, et une installation de production (`--prod`, image Docker de l'étape 11) échouerait.
- Sur Vercel, `DATABASE_URL` doit être renseignée (Production et Preview) : `src/lib/env.ts` la vérifie dès le chargement de `src/lib/db.ts`, donc pendant le build.

### 2026-12-11 · Étape 9, partie 2 : fiche client du back-office
**Type** : Fonctionnalité · Sécurité
**Commit** : `a7c673c` (branche `etape-9-backoffice`)

**Quoi** :
- **Noyau** `src/core/staff/customers.ts` (nouveau) :
  - `searchCustomers` (permission `users.read`) cherche par numéro (normalisé puis empreinte), adresse email (empreinte), identifiant, référence de compteur ou d'abonné (empreinte calculée pour chaque fournisseur automatique) ou prénom. La recherche est journalisée (`user.search`) avec sa nature et le nombre de résultats, jamais avec ce qui a été tapé.
  - `getCustomerRecord` donne la fiche. Numéro, adresse et destinataires y sont masqués, et les empreintes ne sortent jamais du noyau. Chaque ouverture est journalisée (`user.view`).
  - `revealCustomerContact` (permission `users.reveal`) affiche le numéro ou l'adresse en entier. Motif obligatoire, `user.reveal_phone` ou `user.reveal_email`, nouvelle limite `staffRevealPerStaffHour` (30 par heure et par membre).
  - Dépannage (permission `users.assist`) :
    - `forceCustomerSync` passe par `requireFollow` et `syncAccount` avec le déclencheur `admin` ; nouvelle limite `adminSyncPerAccount` (3 par 10 min et par compte) ;
    - `revokeCustomerSessions` ;
    - `unblockCustomer` ne lève que les blocages du numéro et de l'adresse du client.
  - `setCustomerSuspended` (permission `users.suspend`, exploitation seulement) suspend ou réactive le compte ; suspendre ferme ses sessions. Un compte supprimé ne se réactive pas d'ici.
  - Nouvelles actions d'audit : `user.search`, `user.reveal_email`, `user.sync_forced`, `user.sessions_revoked`, `user.unblock`, `user.reactivate` (motif obligatoire pour les trois dernières et pour l'affichage).
- **Base** : `src/lib/stores/customers-admin.ts`. La fiche est lue en une requête (plus les messages et les blocages). Pas de migration.
- **Serveur** :
  - `src/server/staff/customers-deps.ts` ;
  - `src/server/staff/actor.ts` : session, permission et limite, partagés par toutes les actions du back-office ;
  - actions dans `src/server/actions/admin-customers.ts`.
- **Pages** :
  - `/admin/utilisateurs` : recherche, résultats masqués.
  - `/admin/utilisateurs/[id]` : coordonnées (affichage motivé), consentements, services avec les 5 dernières vérifications et le bouton « Vérifier maintenant », destinataires, tickets, 20 derniers rappels, conversation WhatsApp (30 derniers messages, repliée), sessions (« Déconnecter partout »), blocages (« Débloquer »), suspension.
  - Pastilles et libellés dans `src/components/kpoda/admin/customer-bits.tsx`.
- **Tests** : `tests/core/customers-admin.test.ts` (11 tests : recherches, masquage, journalisation sans contenu, permissions, motif obligatoire, plafonds, vérification forcée, service d'un autre client, suspension, déblocage ciblé).

**Pourquoi** : étape 9, partie 2. Le service client doit pouvoir aider sans voir plus que nécessaire. Toute consultation laisse une trace.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Aucun | — | Tests passés du premier coup ; types et lint propres |

**Reste à faire / points d'attention** :
- Écrans non vérifiés en vrai : il faut une connexion de l'équipe (double authentification sur votre téléphone).
- « Voir comme le client » (lecture seule, 30 min, motif) : plus tard.
- Renvoyer une vérification de numéro, demandes d'export et de suppression : avec la partie « Données ».
- Partie 3 : boîte de réception du service client.

### 2026-12-09 · Étape 9, partie 1 : back-office, comptes de l'équipe, double authentification, journal d'audit
**Type** : Fonctionnalité · Sécurité · Données
**Commit** : `8114c1b` (branche `etape-9-backoffice`, créée depuis `etape-8-whatsapp`)

**Quoi** :
- **Noyau** `src/core/staff/` (nouveau) :
  - `login.ts` : `requestStaffCode` (code par email ; adresse inconnue ou désactivée → même réponse, aucun email, jeton leurre), `verifyStaffCode`, `getStaffMfaChallenge`, `verifyStaffMfa` (TOTP, anti-rejeu, inscription à la première connexion), `validateStaffSession` (8 h, durée absolue), `logoutStaff`.
  - `team.ts` : `listStaff`, `createStaff`, `updateStaff`, `setStaffActive`, `resetStaffMfa` (permission `team.manage`, motif obligatoire pour retirer un accès ou réinitialiser la 2FA, pas d'action sur soi-même, toujours un super-administrateur actif) ; `createStaffFromConsole`, `resetStaffMfaFromConsole` ; `listAudit` (permission `audit.read`, filtres contrôlés, pages de 50, prénoms des membres) et `AUDIT_ACTION_LABELS`.
  - `types.ts` (contrats `StaffStore`, `StaffTotp`, `StaffDeps`), `memory-store.ts` (référence pour les tests).
- **Sécurité** :
  - `src/lib/crypto/totp.ts` : TOTP maison (RFC 6238, vérifié sur les vecteurs de la RFC), sans dépendance.
  - `src/core/security/permissions.ts` : rôles, libellés, matrice des permissions, `can()`.
  - Nouvelles actions d'audit `staff.logout`, `staff.mfa_enrolled`, `staff.create`, `staff.update`, `staff.deactivate`, `staff.reactivate`, `staff.mfa_reset` (motif obligatoire pour les trois dernières), `staff.console` (système).
  - Nouvelles limites `staffCodeRequestPerEmailHour` et `staffMfaFailuresPerStaffHour`.
  - `enforceWithAudit` et `registerFailure` (`src/core/auth/login-code.ts`) n'exigent plus que les limites, la liste de blocage et l'audit : la connexion de l'équipe applique exactement les mêmes protections que celle des clients.
- **Base** : migration `20261209120000_backoffice_equipe` (`StaffUser.mfaLastStep`, index `StaffSession.staffId` et `AuditLog.createdAt`) ; stockage `src/lib/stores/staff.ts`.
- **Serveur** : `src/server/staff/` (`deps`, `session` avec `getCurrentStaff` et `requireStaff(permission)`, `pending`) ; actions `src/server/actions/staff.ts` ; cookies `kpoda-staff`, `kpoda-staff-code`, `kpoda-staff-mfa` (`SameSite=Strict`) ; email de code avec l'objet « Code de connexion à l'administration ».
- **Pages** :
  - Les pages existantes passent dans le groupe protégé `src/app/admin/(espace)/`. Sa mise en page affiche l'en-tête (membre, rôle, déconnexion) et le menu filtré par rôle. Chaque page revérifie sa permission.
  - Écrans de connexion : `/admin/connexion`, `/admin/connexion/code`, `/admin/connexion/double-authentification` (clé à recopier, bouton copier, lien d'ouverture de l'application sur téléphone).
  - Nouvelle page `/admin/equipe`.
  - `/admin/securite` devient le journal d'audit.
- **Proxy** : en production, `/admin` n'est servi que sur l'hôte `ADMIN_HOST` (404 ailleurs, la racine de cet hôte mène à `/admin`). Sans cookie de l'équipe, redirection vers `/admin/connexion`.
- **Console** : `pnpm kpoda equipe-ajout <email> <prénom> [RÔLE]`, `equipe-liste`, `equipe-2fa-reset <email>`.
- **Tests** : `tests/core/staff.test.ts` (31 tests : vecteurs TOTP, matrice des permissions, énumération impossible, inscription, rejeu, blocage, sessions de 8 h, gestion de l'équipe, journal). Au total, 391 tests passent ; tsc et lint sont propres.
- **Docs** : `pipeline.md` (étape 9 découpée en parties), `securite.md` 4.2 (mise en œuvre).

**Pourquoi** : étape 9 de la pipeline. L'équipe doit pouvoir se connecter de façon sûre avant toute fiche client ou boîte de réception. Chaque action est tracée.

**Correction au passage (bug existant)** : le stockage PostgreSQL de l'authentification gardait sa propre liste des sortes de preuves, sans `site_link`. Le lien « Ouvrir le site » envoyé par le bot était donc refusé en base réelle (les tests, en mémoire, ne le voyaient pas). Il n'existe plus qu'une seule liste, `TOKEN_KINDS`, dans `src/core/auth/types.ts`, relue par `src/lib/stores/auth.ts`.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `pnpm add qrcode` refusé par le mode automatique | Ajout de dépendance soumis à validation | Pas de QR code pour l'instant. L'écran affiche la clé groupée par 4 caractères, un bouton « Copier » et un lien `otpauth://` sur téléphone. QR code à ajouter si `qrcode` est installé. |
| `git mv src/app/admin/utilisateurs …` : `Permission denied` | Dossier verrouillé par Windows (serveur de dev qui le surveille) | Déplacement fichier par fichier (`git mv` de chaque `page.tsx`), puis suppression des dossiers vides |
| Appeler `adminSectionsFor()` depuis une page serveur | Une fonction exportée d'un module `"use client"` n'est, côté serveur, qu'une référence client, et ne peut pas être appelée | Liste des rubriques déplacée dans un module neutre, `src/components/kpoda/admin/sections.ts` |
| Test `otpauth://` : `expected '/Kpoda Admin:…' to be '//totp/…'` | `new URL` range « totp » dans l'hôte | Test corrigé (`host` = `totp`, puis chemin) |
| Capture à 420 px : texte coupé à droite | Largeur minimale de la fenêtre de Chrome sans interface | Capture dans un `iframe` de 390 px : l'affichage est correct |
| `ADMIN_HOST` ajouté en double dans `.env.example` | La variable y figurait déjà (`admin.kpoda.bj`) | Doublon retiré, aucune modification du fichier |

**Reste à faire / points d'attention** :
- **Appliquer la migration** : `pnpm prisma migrate dev` (ou `deploy`). La base de développement est hébergée, donc je ne l'ai pas appliquée moi-même.
- Créer le premier super-administrateur : `pnpm kpoda equipe-ajout <email professionnel> <prénom>`.
- En production : renseigner `ADMIN_HOST`, et ajouter Cloudflare Access ou une liste d'IP devant l'hôte de l'administration (`securite.md`, 4.2).
- La pagination du journal se fait par date : deux entrées de la même milliseconde à la limite d'une page peuvent être sautées (risque négligeable, à revoir si besoin).
- Parties suivantes de l'étape 9 : fiche client, service client, exploitation.

### 2026-12-09 · Statistiques de dépenses : page « Mes dépenses » et récap par service
**Type** : Fonctionnalité
**Commit** : `7456d79` (branche `etape-8-whatsapp`)

**Quoi** :
- **Noyau** : `src/core/use-cases/spending.ts` (nouveau).
  - `getSpendingStats` (autorisation : seulement ses services ; le service d'un autre donne NotFoundError) s'appuie sur `computeSpending` (calcul pur).
  - Filtres : un service ou tous ; période de 3, 6 ou 12 mois glissants (mois en cours compris), ou « année » depuis janvier.
  - Une facture compte dans le mois qu'elle concerne : mois de consommation, sinon mois de la date limite, sinon mois où Kpoda l'a vue. Annulées et expirées exclues.
  - Résultats :
    - dépenses de la période et reste à payer ;
    - moyenne par mois (sur les mois qui ont des factures) et tendance par rapport à la période d'avant (rien n'est inventé s'il n'y a pas de période d'avant) ;
    - facture la plus haute et la plus basse ;
    - un point par mois ;
    - répartition par service ;
    - ponctualité : à temps, après la date limite, encore en retard, délai moyen de paiement (un jour de tolérance quand le paiement est détecté par la vérification du lendemain) ;
    - `since` : début des données.
- **Analytics** : événement `spending.viewed` (`via`, `place` page/service, période, filtré, nombre de services ; aucune donnée personnelle).
- **Site** :
  - page `src/app/(app)/depenses/page.tsx`, avec des filtres en liens (fonctionnent sans JavaScript, bouton retour du téléphone), 4 tuiles de chiffres clés, le graphique « Mois par mois » (une teinte, pas de barre pour un mois sans facture, montant du mois le plus cher écrit, bulle au survol ou au toucher, tableau pour lecteurs d'écran, détail dépliable), la répartition par service (barres horizontales triées) et une note sur le début de l'historique.
  - Composants dans `src/components/kpoda/spending/`.
  - Carte « Mes dépenses » sur l'accueil.
  - Section « Statistiques » (12 mois) sur la page d'un service, avec « Voir toutes les statistiques » déjà filtré.
  - Route protégée dans `src/proxy.ts`.
  - Section de démonstration (données fictives) sur `/design`.
- **Tests** : `tests/core/spending.test.ts`, 4 scénarios :
  - totaux, mois, ponctualité et analytics ;
  - tendance ;
  - filtre et isolement entre personnes ;
  - bornes des périodes.
- **Docs** : `idéé.md` (pages, section 12.2), `pipeline.md`.

**Pourquoi** : demande de l'utilisateur : des statistiques de dépenses par service (un compteur SBEE, par exemple) et globales, filtrables par service et par période. Il a choisi l'emplacement (page dédiée et récap par service, menu du bas inchangé) et les quatre familles de statistiques.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `TS2344 : "/depenses" does not satisfy AppRoutes` | Types de routes Next pas encore régénérés pour la nouvelle page | `next typegen` |
| Gabarits `${…}` vidés dans des correctifs passés par le shell | Interprétation par bash | Correction avec l'outil d'édition |

**Reste à faire / points d'attention** :
- L'historique ne commence qu'au premier suivi du compteur : SBEE et SONEB ne renvoient pas les factures déjà payées. Les statistiques s'enrichissent donc avec le temps.
- Pistes : statistiques dans le bot (« Mes dépenses »), export CSV, comparaison avec des foyers semblables.

### 2026-12-09 · Mode sombre harmonisé : « Nuit & Indigo » (fin de l'or)
**Type** : Design
**Commit** : `a53308b` (branche `etape-8-whatsapp`)

**Quoi** :
- `src/app/globals.css`, bloc `.dark` uniquement :
  - fond bleu nuit conservé ;
  - boutons, liens, total, anneau de focus et graphiques passent de l'or `#E2B04A` à l'indigo clair `#818CF8`, avec un texte nuit `#0A1428` sur les boutons ;
  - survol et sélection : fond `#1E1B4B`, texte `#C7D2FE` ;
  - jetons de marque `brand-50/600/800` alignés.
- Nouveau jeton `hero` / `hero-foreground` pour les grands aplats de marque (carte « Total à payer ») : indigo `#4338CA` en clair (comme avant), indigo nuit `#312E81` en sombre, texte blanc (11,4:1). Un aplat d'indigo clair éblouissait sur fond sombre. `total-card.tsx` utilise `bg-hero`.
- `src/app/layout.tsx` : la couleur de la barre du navigateur vient de `THEME_BAR_COLORS` (`src/lib/theme.ts`) au lieu d'être recopiée.
- Docs : `charte-graphique.md` (v1.2, section 3 bis, règle « un seul endroit pour les couleurs ») et `pipeline.md`.

**Pourquoi** : retour de l'utilisateur. Le mode sombre (boutons dorés) n'était pas cohérent avec le mode clair (indigo et blanc). Il a choisi de garder le fond nuit et de reprendre l'indigo du mode clair pour les boutons. Les couleurs ne se changent qu'à un seul endroit : `globals.css`.

**Contrastes vérifiés (WCAG)** :
- indigo : 6,2:1 sur le fond, 5,5:1 sur les cartes, 4,9:1 sur les surfaces secondaires ;
- texte nuit sur bouton indigo : 6,2:1 ;
- sélection : 10,7:1.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Carte « Total à payer » éblouissante en sombre (vu sur la page `/design`) | Elle utilisait `bg-primary`, devenu indigo clair | Jeton `hero` : indigo nuit en sombre |

**Reste à faire / points d'attention** : la planche visuelle de la charte (artefact) montre encore Nuit & Or. Les emails gardent leur propre palette fixe (indigo sur fond clair), puisqu'ils ne suivent pas le mode sombre.

### 2026-12-09 · Résumé par email : correction de l'envoi, email détaillé « premium », référence en majuscules, nombre de factures sur les cartes
**Type** : Correction | Design | Fonctionnalité
**Commit** : `0b90c07` (branche `etape-8-whatsapp`)

**Quoi** :
- **Correction de l'envoi** :
  - `refreshStaleAccounts` (`src/core/use-cases/services.ts`) ne lève plus : chaque compte est vérifié dans son propre `try`, les erreurs sont rendues (`errors`) et les autres comptes sont quand même vérifiés.
  - Actions `refreshOnOpenAction` et `sendSummaryEmailAction` (`src/server/actions/services.ts`) : nouvelle fonction `refreshQuietly`. L'actualisation est journalisée (warn) et jamais bloquante ; le résumé part avec l'état connu si elle échoue.
  - `src/lib/db.ts` : `transactionOptions` est passé à `maxWait` 10 s et `timeout` 20 s (au lieu de 2 s et 5 s).
- **Email détaillé** :
  - `src/core/notifications/summary-report.ts` (nouveau) : `buildSummaryReport` produit les données du résumé, service par service et facture par facture (titre, reste à payer, payée en partie, date limite, délai, état), plus les services à jour, le total et les nombres (en retard, bientôt) ; `summaryReportText` en donne la version texte avec émojis.
  - `src/channels/email/summary.ts` (nouveau) : HTML d'email soigné. Il contient un bandeau du total avec des pastilles (factures, en retard, bientôt), une phrase d'accroche selon la situation, une carte par service (sous-total, chaque facture avec badge coloré, lien « Voir le détail »), un bloc « À jour », le bouton « Voir et payer mes factures » et un rappel de sécurité.
  - Nouvelle méthode facultative `sendSummaryReport` de `EmailNotificationSender` (Brevo et terminal de développement). L'objet du mail devient « 📊 Votre point factures détaillé · 61 454 FCFA à payer », ou « · tout est à jour ».
- **Référence SBEE / SONEB en majuscules** :
  - le champ `uppercase` du contrat fournisseur (`contract.ts`) est activé pour SBEE et SONEB ; le formulaire d'ajout (`add-service-form.tsx`) met les lettres en majuscules pendant la saisie, sans déplacer le curseur, avec un clavier en majuscules sur téléphone.
  - L'enregistrement passait déjà par `normalize` (majuscules), sur le site comme sur le bot.
  - CanalBox (code sensible à la casse) n'a plus le clavier en majuscules.
- **Cartes des services** (accueil, « Mes services ») : une pastille « 2 factures à payer », « 1 échéance à payer » ou « 1 réabonnement à payer » apparaît sous le montant (`service-card.tsx`, `service-summary-card.tsx`).
- **Tests** :
  - email soigné : textes échappés, liens seulement vers Kpoda, aucune référence ;
  - contenu détaillé du résumé ;
  - base indisponible pendant l'actualisation : l'erreur est rendue, jamais levée.

**Pourquoi** : retours de l'utilisateur :
- un clic sur « M'envoyer mon résumé » affichait « Un problème est survenu » ;
- le mail reçu ne détaillait pas les factures une à une : il le voulait plus vivant, plus sérieux, plus « premium » ;
- il voulait les références en majuscules, et le nombre de factures visible sur chaque carte.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| « Un problème est survenu » au clic, journal `Transaction API error: Unable to start a transaction in the given time.` | La base est distante, et l'actualisation de l'ouverture tournait en même temps que l'action. SBEE ne répondait pas (15 s), puis la transaction d'enregistrement n'a pas obtenu de connexion en 2 s. L'erreur remontait et annulait l'envoi. | Actualisation non bloquante, erreur par compte, délai de transaction plus large. |
| Montants absents dans le HTML d'un test | `formatFcfa` met une espace insécable avant « FCFA » | Le test compare avec `formatFcfa(…)`. |
| Lint : variables `_u`, `_f` inutilisées | Déstructuration pour retirer les champs de tri | Tableau intermédiaire `{ service, urgency, firstDue }`. |

**Reste à faire / points d'attention** : le premier chargement de la page reste lent avec la base distante (≈ 20 s en développement) : à surveiller en production, où la base sera plus proche.

### 2026-12-09 · Bouton « M'envoyer mon résumé » (email à la demande)
**Type** : Fonctionnalité
**Commit** : `6c33e94` (branche `etape-8-whatsapp`)

**Quoi** :
- Noyau : `sendSummaryEmailNow` (`src/core/notifications/on-demand.ts`) : le point de toutes les factures (même texte que le résumé du mois : total, chaque échéance ouverte, date limite), envoyé tout de suite par email. `summaryFor` (`dispatch.ts`) est maintenant partagé. Seulement à l'adresse **vérifiée** du compte ; 3 envois / jour / compte (`summaryEmailPerUserDay`) ; à toute heure (demandé par la personne). Événement analytics `summary.requested` (canal, nombre d'échéances ; aucune donnée personnelle).
- Site : action `sendSummaryEmailAction` (revérifie d'abord les services vérifiés il y a plus d'1 h) et carte « Mon résumé par email » sur l'accueil (`src/app/(app)/accueil/page.tsx`) avec le bouton « M'envoyer mon résumé » ; message « Résumé envoyé à a••••@… » (adresse masquée). Sans adresse vérifiée : bouton « Ajouter mon adresse email ».
- Tests : 3 scénarios dans `tests/core/notifications.test.ts` (envoi à 22 h 30 avec le bon contenu et sans référence, limite de 3 par jour, sans adresse ou sans service, rien à payer).
- Docs : `idéé.md` (section 2, résumé à la demande), `securite.md` (limites).

**Pourquoi** : demande de l'utilisateur : pouvoir s'envoyer un résumé quand on veut, d'un clic.

**Problèmes rencontrés** : aucun.

**Reste à faire / points d'attention** : en développement sans `BREVO_API_KEY`, l'email n'est pas envoyé : il s'affiche dans le terminal du site (comme les autres emails).

### 2026-12-09 · Factures actualisées au chargement de l'app (site et WhatsApp)
**Type** : Fonctionnalité
**Commit** : `f1d2f3c` (branche `etape-8-whatsapp`)

**Quoi** :
- Noyau : `refreshStaleAccounts` et `needsOpenRefresh` (`src/core/use-cases/services.ts`) : revérifie chez le fournisseur les services de la personne vérifiés il y a plus d'**1 heure** ou dont la dernière vérification a échoué, l'un après l'autre ; les services suivis à la main ne sont pas concernés. Nouvelle limite `openRefreshPerAccount` (1 / 10 min / compte, séparée du bouton « Actualiser »). Nouveaux déclencheurs `open_web` et `open_whatsapp` (historique des synchronisations, analytics).
- Site : action `refreshOnOpenAction` et composant `<OpenRefresh />` (`src/components/kpoda/open-refresh.tsx`) dans l'espace client (`src/app/(app)/layout.tsx`) : la page s'affiche tout de suite, la vérification part juste après, la page se réaffiche seule si quelque chose a changé. Une fois par chargement de l'app, pas à chaque changement de page.
- WhatsApp : « Mes factures » fait la même vérification avant de répondre.
- Tests : `tests/core/use-cases.test.ts` (récent : aucun appel ; plus d'1 h : facture réglée ; panne ; rechargements dans les 10 min ; reprise après échec) et `tests/core/bot.test.ts` (« Mes factures » 2 h après, facture payée entre-temps).
- Docs : `idéé.md` (section 10, synchronisation), `securite.md` (limites).

**Pourquoi** : demande de l'utilisateur : à chaque chargement de l'app, les factures doivent être à jour. Constat (historique des synchronisations) : rien n'était actualisé à la connexion ni à l'ouverture ; le worker ne revérifie chaque service qu'une fois par 24 h (6 h après un échec), et il fallait toucher « Actualiser » sur la page du service.

**Problèmes rencontrés** : aucun.

**Reste à faire / points d'attention** : le worker garde sa vérification quotidienne (rappels même sans ouverture de l'app).

### 2026-12-08 · Correction : facture payée affichée « indisponible » (SBEE, SONEB)
**Type** : Correction
**Commit** : `f1d2f3c` (branche `etape-8-whatsapp`)

**Quoi** : `src/core/providers/_service-public-bj/index.ts` : la réponse `200 { result: [], error: { code: "SUBSCRIBER_HAS_NO_BILLS" } }` veut dire « aucune facture à payer » ; elle est maintenant lue comme une liste vide (les échéances ouvertes passent « réglées », le service reste « à jour »). Fixtures `aucune-facture.json` (SBEE et SONEB), test de bout en bout dans `tests/core/use-cases.test.ts`, tableau des réponses dans `idéé.md` (section 3).
**Pourquoi** : signalé par l'utilisateur : une facture SBEE / SONEB payée apparaissait « indisponible » au lieu de « réglée ».

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Service affiché « indisponible » après paiement ; historique : `Réponse inattendue de SBEE : erreur inconnue : SUBSCRIBER_HAS_NO_BILLS` (`format_error`) | Quand tout est payé, l'API ne renvoie pas une liste vide (seul cas prévu, d'après la documentation) mais ce code d'erreur, inconnu de l'adaptateur | Code reconnu comme « rien à payer », **seulement** avec une liste vide (tout autre code inconnu reste une réponse inattendue : un échec n'est jamais un paiement) |
| Script de diagnostic : `Cannot find module 'dotenv/config'` | Script lancé depuis le dossier temporaire, hors du projet | Script temporaire dans `scripts/`, supprimé après usage (n'affichait que fournisseur, statut et code d'erreur, aucune référence) |

**Reste à faire / points d'attention** : le compte concerné repasse « à jour » à sa prochaine vérification (au plus 6 h) ou tout de suite avec « Actualiser ». Pour SONEB, le même code est attendu (même API) mais n'a pas encore été vu sur une vraie réponse.

### 2026-12-08 · Étape 8, partie 3 – Branchement sur Meta (file des messages, accusés de lecture, modèles hors fenêtre de 24 h)
**Type** : Fonctionnalité · Sécurité · Données · Documentation
**Commit** : `f1d2f3c` (branche `etape-8-whatsapp`)

**Quoi** :
- **Messages entrants** (`src/bot/inbound.ts`, `src/app/api/webhooks/whatsapp/route.ts`) : le webhook **enregistre** chaque message (`Message.body` chiffré, une seule fois grâce à `waMessageId`), répond **200 tout de suite**, puis le traite juste après la réponse (`after()` de Next.js). Un message n'est traité qu'une fois : la ligne est « réservée » (`processedAt`) avant traitement.
- **Tâche `handle-inbound`** du worker (chaque minute) : reprend les messages restés sans traitement après 1 minute (serveur arrêté, délai dépassé), dans l'ordre d'arrivée ; au-delà d'1 heure, ils sont classés sans réponse. Migration `20261208120000_whatsapp_messages_a_traiter` : index `Message(direction, processedAt, createdAt)`.
- **Contenu minimal** : après traitement, le contenu des messages techniques (connexion, numéro, invitation, STOP) est effacé ; l'échange avec le bot est gardé (historique du conseiller, réponses du bot comprises), sauf pour un numéro sans compte (inscription refusée, compte supprimé). Tout message reçu prolonge la fenêtre de 24 h.
- **Accusés** (`parseDeliveryReceipts`, `src/bot/receipts.ts`, `src/core/notifications/tracking.ts`) : envoyé → reçu → lu, ou échec (code d'erreur seulement) → `Notification.status` (jamais de retour en arrière), événement `reminder.read` (minutes avant lecture), statut des réponses du bot.
- **Client WhatsApp** : chaque envoi renvoie l'identifiant WhatsApp (gardé dans `Notification.providerMessageId`) ; nouvel envoi `sendTemplate` (Cloud API et simulateur, qui affiche le modèle et ses boutons). Lecture des boutons de modèles (`type: "button"`).
- **Modèles hors fenêtre de 24 h** (`src/core/notifications/templates.ts`) : si la personne n'a pas écrit au bot depuis plus d'un jour (`BotSession.windowEndsAt`), le rappel part avec le modèle `rappel_kpoda` (une phrase sans montant ni nom, bouton [Voir le message]) ; le toucher renvoie le texte complet, au seul destinataire actuel de la notification. Invitations des proches : modèle `invitation_destinataire` ([Accepter] [Refuser], mêmes identifiants qu'avant).
- **Anti-fraude** : pays autorisés vérifiés aussi au moment de l'envoi ; 20 modèles / jour / compte (`waTemplatePerUserDay`, proches compris).
- **Docs** : nouvelle procédure [documentation/whatsapp-meta.md](documentation/whatsapp-meta.md) (compte Meta, variables, webhook, textes exacts des modèles, passage au numéro définitif) ; `pipeline.md`, `idéé.md` 11.4 et 11.5, `securite.md` 3.3 et 6, `README.md` (rôle du worker).
- Tests : 6 scénarios dans `tests/core/notifications.test.ts` (modèle hors fenêtre sans donnée, [Voir le message] réservé au destinataire, texte libre dans la fenêtre, accusés sans recul + « rappel lu », pays non ouvert, invitation par modèle, variables) et `tests/lib/whatsapp-payload.test.ts` (4 : messages, boutons de modèles, accusés).

**Pourquoi** : partie 3 de l'étape 8. Meta exige une réponse rapide du webhook (sinon il renvoie le message) et n'accepte hors de la fenêtre de 24 h que des modèles validés. Un **seul** modèle de rappel générique, sans donnée personnelle, plutôt qu'un modèle par événement : une seule validation chez Meta, et le même texte riche qu'en conversation.
**Choix technique** : traitement juste après la réponse + reprise par le worker, plutôt qu'une file pg-boss alimentée par le site : pas de client pg-boss dans Next.js, et rien n'est perdu si le serveur s'arrête (le message est déjà en base).

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `TS2322` : `Promise<string \| undefined>` non assignable à `Promise<void>` (connexion par code WhatsApp) et expéditeur des tests | Les envois renvoient maintenant l'identifiant WhatsApp | Fonction enveloppe dans `src/server/actions/auth.ts` ; `return undefined` dans l'expéditeur des tests |
| Remplacement Node en échec (`Error: x`) sur `tests/core/notifications.test.ts` | Fichier en CRLF, motif cherché en LF | Conversion LF avant remplacement, CRLF après |
| Texte du simulateur sur plusieurs lignes dans le code (`\n` devenu un vrai retour à la ligne) | Échappement dans le gabarit du script | Corrigé avec l'outil d'édition |
| Risque relevé en relisant : historique gardé pour un numéro qui refuse l'inscription, ou ligne mise à jour après suppression du compte | Le traitement ne savait pas si un compte existait encore | Contenu gardé seulement si un compte existe après traitement ; mise à jour par `updateMany` |

**Vérifié** : VERIF_TESTS

**Reste à faire / points d'attention** :
- Appliquer la migration (`pnpm lancer` le fait), et **garder le worker allumé** : il reprend les messages non traités.
- Chez Meta : soumettre `rappel_kpoda` et `invitation_destinataire` (textes exacts dans `whatsapp-meta.md`), s'abonner au champ `messages`, puis passer au numéro définitif. Tant qu'un modèle n'est pas validé, ses envois échouent et sont réessayés.
- « Actualiser » interroge toujours les fournisseurs pendant le traitement ; ce n'est plus un problème pour Meta (réponse 200 déjà partie).

### 2026-12-08 · Étape 8, partie 2 – Le reste du menu (proches, réglages, mes données, conseiller)
**Type** : Fonctionnalité · Sécurité
**Commit** : `f1d2f3c` (branche `etape-8-whatsapp`)

**Quoi** :
- **Menu complet** (10 lignes, le maximum de WhatsApp) : Mes factures, Actualiser, Ajouter, Payer, **Mes proches**, **Réglages**, **Mes données**, Ouvrir le site, Aide, **Parler à un conseiller**. « J'ai payé » reste accessible par mot-clé et par les boutons après un paiement.
- **Nouveau fichier** `src/core/bot/account-flows.ts` (mêmes cas d'usage que les pages du site) et `src/core/bot/replies.ts` (briques communes : réponses dans les limites de WhatsApp, menu, contexte d'un message).
  - **Mes proches** : liste (adresse masquée, état), ajout (nom, puis email ou WhatsApp ; email seulement si WhatsApp est en pause), retrait avec confirmation. Un identifiant de proche d'un autre compte est refusé (« introuvable »).
  - **Réglages** : jour (1 à 28) et heure (6 h à 21 h) du résumé, canaux de réception (si une adresse email est vérifiée), types de messages (✅ / ⬜ d'un toucher).
  - **Mes données** : consentements facultatifs d'un toucher, téléchargement via un lien de connexion au site, suppression du compte en écrivant *SUPPRIMER* (même traitement que le site ; rien n'est gardé de la conversation).
  - **Parler à un conseiller** : la question (10 à 1 000 caractères) ouvre un ticket chiffré (canal « whatsapp », `openSupportTicket` prend désormais un canal), puis le bot se tait **48 h au plus** ; la fenêtre de 24 h reste ouverte pour la réponse. 5 demandes / jour / compte.
- **Mémoire** : `BotSessionStore` gagne `handOver` (conseiller) et `openWindow` ; `save` rend la main au bot. Nouvelles étapes dans `src/lib/stores/bot.ts`. Mots-clés : « conseiller », « mes données », « proches », « réglages ».
- Tests : `tests/core/bot.test.ts` passe à 26 scénarios (+9 : proche ajouté puis retiré, WhatsApp en pause, proche d'un autre compte, jour/heure, type de message, consentement + export, suppression confirmée ou annulée, conseiller 48 h, « conseiller » en toutes lettres).

**Pourquoi** : partie 2 de l'étape 8 : tout ce qui se fait sur le site doit se faire dans WhatsApp. Décision du 2026-12-07 : « Parler à un conseiller » enregistre la demande et le bot se tait.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `router.ts` : mots-clés jamais reconnus après modification | Dans le script de remplacement, `\b` est devenu le caractère de contrôle 0x08 (retour arrière) | Caractères remplacés par `\b` ; vérification qu'aucun 0x08 ne reste |
| Test « ajoute un compteur SONEB… » : `Test timed out in 5000ms` | Conversations longues sur une machine chargée (premier test : chargement des modules) | `vi.setConfig({ testTimeout: 30_000 })` dans ce fichier |
| Test « Retirer \*Maman\* » en échec | `\*` perdu dans le gabarit du script (expression « Retirer *Maman* ») | Corrigé avec l'outil d'édition |
| Lint : `security/detect-unsafe-regex` sur la lecture de l'heure (« 19 h », « 08:00 ») | Groupes optionnels successifs | La fin (« h », « heures », « :00 ») est retirée d'abord, puis un nombre seul est attendu |

**Reste à faire / points d'attention** : la réponse du conseiller et « rendre la main au bot » viendront du back-office (étape 9).

### 2026-12-07 · Étape 8, partie 1 – Le bot WhatsApp (menu, factures, ajout de service, inscription)
**Type** : Fonctionnalité · Données · Sécurité
**Commit** : `ad4025c` – fix: Étape 8, partie 1 – Le bot WhatsApp (menu, factures, ajout de service, inscription) (branche `etape-8-whatsapp`, créée depuis `develop`)

**Quoi** :
- **Noyau du bot** `src/core/bot/` (pur, sans WhatsApp ni Prisma) : `conversation.ts` (parcours), `router.ts` (identifiants de boutons et mots-clés), `texts.ts`, `types.ts`, `memory-store.ts`. Il réutilise les cas d'usage du site (`getSummary`, `addService`, `previewService`, `refreshAccount`, `createPaymentLink`, `markDuePaid`).
- **Parcours** : menu (liste interactive de 7 lignes), Mes factures (total, état de chaque service, nom masqué), Actualiser, Ajouter un service (questions tirées des `fields` du fournisseur, aperçu « au nom de T. K… ? », échéances manuelles : montant, date, fréquence), Payer (lien `/p/…`), « J'ai payé » (avec confirmation), Ouvrir le site, Aide.
- **Inscription par WhatsApp** (décision de l'utilisateur) : un numéro inconnu reçoit la présentation et [✅ J'accepte] [Non merci] ; compte créé seulement au clic, pays autorisés seulement ; consentements « whatsapp » (IA refusée) ; prénom ; premier service. Un compte dont les conditions ne sont plus à jour doit les accepter à nouveau.
- **« Ouvrir le site »** : `src/core/auth/site-link.ts` (jeton `site_link` : id + secret de 256 bits, empreinte seule stockée, usage unique, 15 min, 5 par heure `siteLinkPerUserHour`), page `/connexion/lien/[token]` avec bouton « Se connecter » (afficher la page ne connecte pas), action `openSiteLinkAction`, audit `auth.site_link_used`.
- **Mémoire de la conversation** : `BotSession` (30 min, fenêtre de 24 h). Migration `20261207120000_bot_whatsapp` : la colonne JSON `context` (jamais utilisée) devient `draft`, **chiffrée** (`ENCRYPTED_FIELDS`, contrainte CHECK), car une référence peut s'y trouver pendant l'ajout. Stockage `src/lib/stores/bot.ts`, assemblage `src/server/bot/deps.ts`. `pnpm db:check-security` vérifie la nouvelle contrainte.
- **Branchement** : `src/bot/inbound.ts` envoie au bot tout ce qui n'est pas technique (connexion, numéro, invitation, STOP) ; intention enregistrée dans `Message.intent`. Client WhatsApp : `sendList` (Cloud API et simulateur) ; lecture des réponses de liste (`list_reply`). Simulateur : affichage des listes.
- **Mots-clés** : actifs au repos et dans les choix ; quand le bot attend un texte libre (nom, référence, montant, date), le texte est une réponse.
- Bot muet si la conversation a été reprise par un conseiller (`BotSession.mode = human`, étape 9).
- Docs : `pipeline.md` (étape 8 découpée en 3 parties), `idéé.md` 11.4 (mise en œuvre), `securite.md` 3.3 (limite du lien).
- Tests : `tests/core/bot.test.ts`, 17 scénarios (inscription, refus, pays non ouvert, conditions à revalider, ajout SONEB, référence inconnue ou mal écrite, loyer, oubli après 30 min, mot-clé dans une réponse, payer, J'ai payé, bouton visant l'échéance d'un autre compte, lien du site à usage unique / expiré / falsifié, conseiller, mots-clés, dates). Les limites de WhatsApp (3 boutons de 20 caractères, 10 lignes de 24) sont vérifiées sur chaque réponse.

**Pourquoi** : étape 8 de la pipeline. Décisions de l'utilisateur (2026-12-07) : un inconnu qui écrit peut créer son compte ; « Parler à un conseiller » enregistrera la demande (partie 2) ; découpage en 3 parties, le bot d'abord.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Test « site » : aucun lien renvoyé juste après l'inscription | Après le prénom, le bot attend le choix d'un service ; « site » y était lu comme une réponse | Les mots-clés ne sont bloqués que dans les étapes à texte libre (nom, référence, montant, date) |
| Lint : `security/detect-unsafe-regex` sur la lecture des dates (deux fois) | Quantificateurs imbriqués, puis alternance optionnelle | Séparateurs ramenés à « / », puis découpage et vérification de chaque morceau |
| Script de remplacement Node : `absent:` sur des textes contenant `\d` ou `\n` | Heredoc + gabarits JavaScript : les barres obliques inverses sont mal transmises | Modifications faites avec l'outil d'édition |
| Identifiants trop courts pour le lien du site dans les tests (`tok_1`) | Le stockage en mémoire numérote `tok_1`, `tok_2`… | Identifiant accepté de 1 à 64 caractères (le secret reste de 32 caractères au moins) |

**Vérifié** : 328 tests passent ; typecheck, lint et build OK (nouvelle route `/connexion/lien/[token]`).

**Reste à faire / points d'attention** :
- Appliquer les migrations : `pnpm lancer` le fait au démarrage (ou `pnpm db:deploy`), puis tester dans `/simulateur-whatsapp` avec un numéro qui n'a pas de compte.
- Partie 2 : Proches, Réglages, Mes données, « Parler à un conseiller ». Partie 3 : file `handle-inbound`, statuts de livraison, modèles Meta, numéro réel.
- « Actualiser » interroge les fournisseurs pendant le traitement du message : à passer en file à la partie 3 (Meta attend une réponse rapide du webhook).

### 2026-12-07 · Une seule commande pour tout lancer : `pnpm lancer`
**Type** : Configuration
**Commit** : `c06f489` – add: Une seule commande pour tout lancer

**Quoi** :
- `scripts/lancer.ts` (nouveau) et script `pnpm lancer` dans `package.json`. Dans un seul terminal :
  1. vérifie `.env` (fichier présent, `DATABASE_URL` et `APP_URL` bien écrites), les dépendances et le client Prisma ;
  2. démarre la base locale (`prisma dev`) si `DATABASE_URL` pointe vers `localhost`, et attend qu'elle réponde (60 s au plus) ;
  3. applique les migrations en attente (`prisma migrate deploy`) ; s'arrête si elles échouent ;
  4. lance ensemble le site (`next dev`), le worker (`tsx watch`) et le tunnel ngrok (seulement si `APP_URL` est une adresse `https` publique et que ngrok est installé).
- Chaque ligne est préfixée par son programme (`[site]`, `[worker]`, `[tunnel]`…). `Ctrl+C` arrête tout ; si le site s'arrête, tout s'arrête ; si le worker ou le tunnel s'arrête, le site continue.
- Options : `--sans-worker`, `--sans-tunnel`, `--sans-migration`. Avec la base locale, le worker n'est pas lancé (une seule connexion à la fois).
- Le script n'affiche **jamais** une valeur de `.env` : le journal de ngrok est limité aux avertissements pour ne pas répéter l'adresse du tunnel.
- Les programmes sont lancés directement avec Node (pas de `shell`), ce qui évite les soucis de `pnpm.cmd` sous Windows et permet de les arrêter proprement (`taskkill /T`, qui arrête aussi les programmes qu'ils ont lancés).
- README : section « Une seule commande : `pnpm lancer` » et ligne dans le tableau des scripts. `pnpm dev` et `pnpm worker` restent disponibles séparément.

**Pourquoi** : l'utilisateur veut une seule commande pour lancer le site, le worker et le reste, au lieu de plusieurs terminaux.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Lint : `security/detect-non-literal-fs-filename` sur `existsSync(path)` | Les chemins viennent d'une boucle sur la liste des programmes | Chemins fixes du projet : exception commentée sur cette ligne |
| `prisma migrate status` : `P1001: Can't reach database server` (une fois) | Coupure isolée de la base en ligne, déjà connue | Relancer ; le script le rappelle si les migrations échouent |

**Vérifié** : essai avec `--sans-worker --sans-migration` : site prêt sur http://localhost:3000, port libéré à l'arrêt. Lint OK.

**Reste à faire / points d'attention** : pour un futur programme (ex. le webhook WhatsApp de l'étape 8 passe par le site et le tunnel, rien à ajouter), l'ajouter dans `scripts/lancer.ts`, étape 4.

### 2026-12-07 · Ménage des branches git
**Type** : Configuration
**Commit** : `d1b7728` – Ménage des branches git (entrée de cet historique ; la suppression des branches ne change aucun fichier)

**Quoi** : suppression de toutes les branches déjà fusionnées dans `develop`, vérifiées avec `git branch --merged develop` (aucune branche non fusionnée) :
- en local : `etape-0-fondations`, `etape-1-socle`, `etape-2-design-system`, `etape-3-authentification`, `etape-4-fournisseurs`, `etape-5-moteurs`, `etape-6-web`, `etape-7-automatisation`, `etape-7bis-canalbox`, `rappels-par-email`, `profil-et-canaux` (avec `git branch -d`, qui refuse une branche non fusionnée) ;
- sur GitHub : `etape-0-fondations`, `etape-1-socle`, `etape-2-design-system`, `etape-6-web`.

Il reste `main` et `develop`, en local et sur GitHub. Aucun travail perdu : tous les commits de ces branches sont dans `develop`.

**Pourquoi** : faire de l'ordre, à la demande de l'utilisateur.

**Reste à faire / points d'attention** : chaque nouvelle étape part de `develop` dans une nouvelle branche, à supprimer une fois fusionnée.

### 2026-12-06 · Proches par email et/ou WhatsApp (partie 2)
**Type** : Fonctionnalité · Données · Sécurité
**Commit** : `9d58c06` – add & fix : Proches par email et/ou WhatsApp (partie 2) (contient aussi la partie 1)

**Quoi** :
- **Un proche = un email, un numéro WhatsApp, ou les deux** : une ligne `Contact` par moyen (`channel` « email » ou « whatsapp »), reliées par la nouvelle colonne `Contact.personId` (l'id de la première ligne). Il compte pour **un** proche (2 au plus). Retirer un proche retire ses deux moyens. Ajout dans la même migration `20261206120000_profil_et_canaux`.
- **Page « Proches »** (`/destinataires`, composant `ContactWays`) : nom, puis cases « Par email » / « Sur WhatsApp » qui font apparaître leur champ. Statut affiché pour chaque moyen. Pendant la pause WhatsApp, seule la case email est utilisable.
- **Par email, sans page accepter/refuser** (décision de l'utilisateur) : le worker (`sendContactInvitations`) envoie d'abord un premier email « Awa vous a ajouté sur Kpoda » ; le proche devient alors joignable et reçoit le résumé des rappels (« Rappel des factures de Awa »). Les emails partent même pendant la pause WhatsApp.
- **Chaque message à un proche** finit par une invitation à découvrir Kpoda (« Vous aussi, suivez vos factures… » + lien) et par le moyen d'arrêter : « Répondez STOP » sur WhatsApp, lien **« Ne plus recevoir »** par email.
- **« Ne plus recevoir »** : jeton = id de la ligne + signature HMAC (`contactUnsubscribeToken`, rien de stocké, comparaison à temps constant). Page publique `/arret/<jeton>` avec un bouton ; en-têtes `List-Unsubscribe` et `List-Unsubscribe-Post` (Brevo) pour le bouton « Se désabonner » de Gmail/Outlook, qui appelle `POST /api/arret/<jeton>`. Vaut pour tout le monde : plus aucun email à cette adresse, plus de réinvitation.
- Textes : « Destinataires » devient « Proches » (Réglages, Aide, inscription) ; Confidentialité mentionne les adresses email des proches. L'export de mes données inclut le moyen (`channel`) et la date du premier message.
- Tests : 6 nouveaux (email + numéro = un proche, limite de 2, jeton signé et « Ne plus recevoir », premier email puis résumé, proche désinscrit, envoi d'emails absent). 310 tests passent ; typecheck, lint et build OK.

**Pourquoi** : l'utilisateur veut que les proches puissent être prévenus par email (WhatsApp est en pause), avec juste un résumé et un message qui donne envie d'essayer Kpoda. Le premier email et le lien « Ne plus recevoir » ont été acceptés pour respecter les personnes ajoutées et éviter que les emails de Kpoda soient classés comme indésirables.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Script Node de remplacement : `absent: export type ContactRecord…` | Les fichiers sont en CRLF, le texte cherché en LF | Le script convertit en LF, remplace, puis remet en CRLF |
| Le remplacement dans `compose.ts` ne trouvait pas son texte | Heredoc : les `\n` du texte cherché sont mal transmis | Modification faite avec l'outil d'édition |

**Reste à faire / points d'attention** :
- `pnpm db:deploy` (la migration contient aussi `personId`), puis relancer `pnpm dev` et `pnpm worker`.
- Avant le lancement : domaine d'envoi à soi (SPF, DKIM, DMARC) ; la désinscription en un clic de Gmail ne s'affiche qu'avec un domaine authentifié.

### 2026-12-06 · Profil et canaux de réception (partie 1)
**Type** : Fonctionnalité · Données · Sécurité
**Commit** : `9d58c06` – add & fix : Proches par email et/ou WhatsApp (partie 2) (parties 1 et 2 dans le même commit)

**Quoi** :
- **Choix des canaux** : `User.notifyByEmail` et `User.notifyByWhatsapp` (cochés par défaut). Composant `ChannelChoices` (« Recevoir mes rappels par » ☑ Email ☑ WhatsApp) dans les Réglages et à l'inscription. Une case grisée (pas d'adresse, WhatsApp en pause) ne change pas le choix enregistré : seules les cases utilisables sont envoyées (champ caché `channels`). Tout décocher est enregistré, avec un avertissement.
- **Envoi** (`src/core/notifications/dispatch.ts`) : `userChannelFor` (un seul canal) devient `userChannelsFor` (tous les canaux cochés, vérifiés et disponibles). **Les deux cochés → le même rappel part des deux côtés** : une notification par canal, et le résumé du mois une fois par canal (`monthly_summary:<user>:<canal>:<mois>`). L'affichage suit la même règle (`effectiveChannels`, accueil et Réglages).
- **Profil** : nom de famille `User.lastName` (chiffré, contrainte CHECK `enc:v…`, `LAST_NAME_MAX = 60`), en plus du prénom. Section « Mon profil » remise en tête des Réglages.
- **Ajouter ou changer son email** (`src/core/auth/email-verify.ts`, page `/parametres/email`, composant `EmailChange`) : code de 6 chiffres envoyé à la nouvelle adresse (jeton `email_verify` lié au compte, limites par adresse et par IP, essais comptés). À la confirmation, l'adresse remplace l'ancienne et l'ancienne ne permet plus de se connecter. Une adresse déjà prise par un autre compte est refusée. Audit `email.change`. L'email du code a un objet propre (« Confirmez votre adresse email sur Kpoda »).
- **Inscription** : nouvelle étape 1 « Vous » (`/bienvenue/vous` : prénom obligatoire, nom, canaux). WhatsApp coché sans numéro → étape « Votre numéro » ; sinon « Votre premier service ».
- **Proches** : au plus **2** par compte (`DEFAULT_LIMITS.maxContactsPerUser`, c'était 5).
- « Télécharger mes données » inclut le nom et les canaux ; la suppression efface le nom.
- Migration `20261206120000_profil_et_canaux`.
- Tests : 11 nouveaux (les deux canaux, une case ou aucune, résumé du mois par canal, changement d'email ×5, nom de famille, canaux du profil, canaux effectifs). 304 tests passent ; typecheck, lint et build OK.

**Pourquoi** : l'utilisateur veut que chacun choisisse où recevoir ses rappels (email, WhatsApp, ou les deux, « le même rappel des deux côtés »), puisse renseigner nom et prénom, et ajouter un email même s'il s'est inscrit autrement. Proches limités à 2 pour l'instant.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Test « faux codes » : `expected to throw error matching /Code incorrect/ but got 'Connexion refusée : invalid_code'` | `AuthError.message` est technique ; le texte pour la personne est dans `userMessage` | Le test vérifie `userMessage` (`toMatchObject({ userMessage: … })`) |
| Une commande Node écrite par heredoc n'avait rien modifié | Le heredoc de Git Bash mange les barres obliques inverses des expressions régulières | Lignes concernées modifiées avec l'outil d'édition |
| Vérification des fins de ligne : `ENOENT … "documentation\id\303\251\303\251.md"` | `git diff --name-only` met entre guillemets les noms avec accents | `git -c core.quotepath=off` |

**Reste à faire / points d'attention** :
- Appliquer la migration : `pnpm db:deploy`, puis relancer `pnpm dev` et `pnpm worker`.
- Partie 2 : proches par email et/ou WhatsApp (résumé + invitation à découvrir Kpoda, sans page accepter/refuser). Recommandé : un lien « Ne plus recevoir » en un clic dans chaque email, et un premier email qui dit qui a ajouté la personne.

### 2026-12-06 · Rappels par email et WhatsApp « en pause » (en attendant le branchement Meta)
**Type** : Fonctionnalité · Configuration
**Commit** : `7e62f99` – add:  Rappels par email et WhatsApp « en pause » (en attendant le branchement Meta) (branche `rappels-par-email`, créée depuis `etape-7bis-canalbox` à `3e83214`)

**Quoi** :
- **Interrupteur `WHATSAPP_ENABLED`** (`src/lib/config.ts`, `.env.example`, `true` par défaut ; mis à `false` dans le `.env` local). Quand il vaut `false`, tout ce qui passe par WhatsApp est fermé proprement (`src/lib/whatsapp-pause.ts`, textes au même endroit) :
  - **connexion** : le bouton « Continuer avec WhatsApp » est remplacé par « WhatsApp : bientôt disponible » ; `/connexion/whatsapp`, `startWhatsAppAction` et le code par WhatsApp (repli) renvoient vers l'email (`?erreur=whatsapp_indisponible`) ;
  - **numéro** : l'étape « Votre numéro WhatsApp » de l'inscription est sautée ; « Relier mon numéro » (Réglages) affiche un message au lieu du bouton ; `startPhoneVerificationAction` refuse ;
  - **destinataires** : le formulaire d'ajout est remplacé par un message, `inviteContactAction` refuse, les invitations attendent (elles restent valables 7 jours) ;
  - **webhook** : la vérification GET reste ouverte (on peut brancher Meta pendant la pause), les messages POST sont ignorés avec un 200 ;
  - **alertes à l'équipe** : seulement dans le journal et l'audit ;
  - en production, les clés `WA_*` ne sont plus exigées pendant la pause.
- **Canal email pour les rappels** (`src/core/notifications`) : `userChannelFor` choisit **WhatsApp si possible** (numéro vérifié et WhatsApp actif), **sinon l'email vérifié**, sinon rien (`no_channel`). C'est la même règle quand WhatsApp est actif : une personne inscrite par email ou Google, sans numéro, reçoit désormais ses rappels par email. Les proches restent sur WhatsApp seulement.
  - `Notification.channel` vaut maintenant `whatsapp` ou `email` (la colonne existait, elle était toujours « whatsapp ») ; un email en échec est réessayé par email (`listUnsent` relit l'adresse vérifiée) ; le résumé du mois part aussi par email.
  - Objet de l'email selon le message (`emailSubject` : « Kpoda · Rappel : une date limite approche », « Kpoda · Votre point factures du mois »…).
  - Mise en forme (`src/channels/email/render.ts`) : le texte est celui de WhatsApp ; `*gras*` devient du gras, **seuls les liens vers Kpoda sont cliquables** (un nom de service saisi ne peut pas glisser un lien vers un autre site), tout le reste est échappé.
  - Envoi par Brevo (`sendNotification`, étiquette `rappel`) ; sans clé en développement, le message s'affiche dans le terminal.
  - Analytics : `reminder.sent` porte le canal.
- **Écrans** : l'accueil et les Réglages disent où arrivent les rappels (« par email », « sur WhatsApp ») ; libellés neutres « Messages à recevoir (WhatsApp ou email) » et « Messages pour ce service » ; page publique : « sur WhatsApp ou par email ».
- **Commande de test** : `pnpm kpoda email-test <adresse>` envoie un rappel d'**exemple** (données fictives) par le même chemin que le worker. Le script `kpoda` tourne désormais avec `--conditions=react-server`, comme le worker, pour charger les modules serveur.
- Tests : 9 nouveaux (canal choisi, pause, numéro seul, proches, réessai d'un email, résumé du mois, objets, HTML échappé). 293 tests passent.

**Pourquoi** : le branchement complet de WhatsApp (application Meta, webhook, modèles) prend du temps. L'utilisateur veut une application **utilisable tout de suite** : connexion par email (ou Google) et rappels par email, la connexion WhatsApp étant affichée « temporairement indisponible ». Remettre `WHATSAPP_ENABLED=true` rouvre tout sans autre changement.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `python: Invalid request code` (exit 126) | Pas de Python sur la machine : seul l'alias du Microsoft Store existe | Modifications faites avec l'outil d'édition |
| Test « email en échec réessayé » : l'email était déjà parti | Le test lançait le worker deux fois : le second passage réessaie l'envoi en échec, comme prévu | Le test lance le worker une seule fois avant de vérifier l'échec |
| `curl` vers Brevo : `HTTP 000` | `curl` de Git Bash n'arrive pas à se connecter (certificats) | Vérification avec `fetch` de Node : HTTP 200, la clé Brevo est acceptée |
| Fichiers en fins de ligne mélangées (LF et CRLF) | Insertion de lignes par `sed` | Tous les fichiers modifiés remis en CRLF |
| `pnpm build` : `Export encountered an error on /connexion/whatsapp` · `ConfigError: Configuration manquante en production : TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY` | La page lisait la configuration **avant** le cookie : Next.js la pré-rendait au build, en mode production, où les clés Turnstile vides sont une erreur. La page publique avait le même défaut | Cookie lu d'abord sur `/connexion/whatsapp` ; bouton WhatsApp de la page publique dans un composant rendu à la demande (`connection()`). Build : OK |

**Reste à faire / points d'attention** :
- Relancer `pnpm dev` et `pnpm worker` pour que `WHATSAPP_ENABLED=false` soit pris en compte.
- Une personne inscrite **uniquement par WhatsApp** (sans email) ne reçoit rien pendant la pause : l'accueil le lui dit. Ajouter un email depuis les Réglages n'existe pas encore.
- `EMAIL_FROM` est une adresse Gmail : les emails risquent d'arriver dans les indésirables. Avant le lancement, utiliser un domaine à soi, authentifié dans Brevo (SPF, DKIM, DMARC).
- Aucune migration : la colonne `Notification.channel` existait déjà.

### 2026-12-05 · Étape 7 bis – Abonnements (CanalBox) et messages choisis par service
**Type** : Fonctionnalité · Données · Sécurité
**Commit** : `3e83214` – add:Étape 7 bis – Abonnements (CanalBox) et messages choisis par service (branche `etape-7bis-canalbox`, créée depuis `etape-7-automatisation` à `6c7470f`)

**Quoi** :
- **Fournisseur CanalBox** (`src/core/providers/canalbox/`, famille `SUBSCRIPTION`) : lit la page de réabonnement `canalbox.ppay.link/<code>` (plateforme pawaPay), qui contient `var globalData = {…}`. On en tire la date de fin, l'état de la connexion (Active / Inactive), la formule, le débit, le prix d'un mois et le nom masqué. Le code peut être tapé ou collé avec le lien entier. Le bouton « Renouveler » ouvre directement cette page de paiement.
- 9 pages enregistrées **aux données fictives** (`fixtures/`) : nominale, coupée, lien collé, code inconnu, erreur inconnue, page sans données, date illisible, page d'un autre box, panne. Le test de contrat commun accepte désormais les abonnements (`expect.state`).
- **Rappels d'abonnement** : J-7, J-3, J-1, le jour J (`reminders.daysBefore: [7, 3, 1, 0]`), puis « ⛔ abonnement expiré… Renouvelez-le » et « ✅ renouvelé jusqu'au … ». Jamais « en retard » (`reminderFor`) ni « nouvelle facture » (`preferenceFor` : `appeared` d'un `RENEWAL` → aucun message). « Expiré » n'est plus envoyé si l'abonnement a été renouvelé entre-temps. Un changement de formule avant paiement met à jour le montant.
- **Deux cases par service** : `Follow.notifyNew` (« Nouvelle facture disponible ») et `Follow.notifyReminders` (« Rappel avant la date »), cochées par défaut. Migration `20261205120000_alertes_par_service`. Contrôlées dans `dispatchNotifications` (`followSwitchFor`), réglables sur la page du service (`serviceAlertsAction`), incluses dans « Télécharger mes données ».
- **Page du service** : pour un abonnement, fin de l'abonnement, badge « Connexion active / coupée », formule et prix, bouton « Renouveler sur le site officiel ». Le nom de la référence vient du fournisseur (« Code de réabonnement »). À l'ajout, l'aperçu montre la date de fin au lieu de « aucune facture ».
- `InvalidReferenceError` : on peut dire où retrouver sa référence (« sur votre lien de réabonnement CanalBox »).
- Stockage : `ServiceAccount.state` est écrit en JSON pur (dates en texte ISO) ; `readSubscriptionState` relit la date en texte comme en `Date`.
- Documentation : `documentation/idéé.md` (sections 7.7, 9.2, 11.6) et `documentation/pipeline.md` (étape 7 bis).

**Pourquoi** : l'utilisateur veut des rappels avant la date de fin de ses services prépayés (CanalBox d'abord), et choisir service par service entre « facture disponible » et « rappel avant la date ». CanalBox n'a pas d'API, mais sa page de réabonnement contient les données sous forme de JSON. C'est le premier fournisseur de la famille `SUBSCRIPTION`, prévue depuis l'étape 5.

**Décisions** :
- CanalBox est classé en `SUBSCRIPTION` (date de fin), pas en `PREPAID`, réservé à un solde (compteur prépayé).
- Le nom complet que la page affiche (`accountName`) n'est jamais lu : on garde seulement le nom déjà masqué par CanalBox.
- La casse du code est gardée telle que saisie : l'utilisateur constate que le lien s'écrit toujours sous la forme « DBA08a87 ». La clé de compte l'ignore, donc deux personnes qui suivent le même box partagent le même compte.
- Les références réelles fournies par l'utilisateur ne sont pas dans le dépôt : tous les exemples sont fictifs (`AB12cd34`).

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Code CanalBox inconnu : réponse « 200 OK » quand même | La page affiche son erreur dans un script (`var errorType = "VERIFY_ERROR_WRONG_BOX_NO"`) | Ce script est lu avant les données ; `WRONG_BOX` → « référence introuvable », toute autre erreur → « format inattendu » |
| Risque : `state.expiresAt` (Date) mal enregistré dans une colonne JSON | Prisma attend du JSON pur | Aller-retour `JSON.stringify` avant l'écriture ; lecture tolérante (`readSubscriptionState`) |
| `\d` devenu `d` dans `dispatch.ts` | Script d'édition passé par un heredoc (barres obliques inverses perdues, piège déjà connu) | Corrigé avec l'outil Edit |
| Test « case décochée » : un message reçu quand même le 25/12 | C'était le **résumé du mois** (jour 25 par défaut), qui ne dépend pas de la case | Comportement voulu ; le test place le résumé le 15 |

**Reste à faire / points d'attention** :
- Appliquer la migration (`pnpm db:deploy`), puis `pnpm db:seed` (crée CANALBOX en BETA) et `pnpm kpoda activer CANALBOX`.
- Tester avec un vrai code CanalBox depuis le site : « Ajouter un service » → CanalBox → « Vérifier ».
- Page non officielle : elle peut changer sans préavis. L'alerte « fournisseur en panne » de l'étape 7 le signalera. Idéalement, demander un jour à CanalBox ou pawaPay si cet usage leur convient.
- Le résumé du mois parle encore de « factures » pour un abonnement (« 1 facture ») : formulation à revoir avec les modèles Meta (étape 8).

---

### 2026-12-04 · Tester l'application depuis un téléphone (tunnel)
**Type** : Configuration
**Commit** : `6c7470f` – add: Tester l'application depuis un téléphone (tunnel) (même commit que l'étape 7)

**Quoi** :
- `next.config.ts` : si `APP_URL` n'est pas `localhost`, son hôte est ajouté à `allowedDevOrigins` et à `experimental.serverActions.allowedOrigins`.
- `.env.example` : mode d'emploi du tunnel.

**Pourquoi** : l'utilisateur voulait ouvrir le site sur son téléphone. Le transfert de port de l'éditeur Antigravity échoue (`spawn …\code-tunnel.exe ENOENT` : l'outil de tunnel n'est pas installé avec l'éditeur). On passe donc par un tunnel ngrok à adresse fixe, qui servira aussi au webhook WhatsApp de Meta (étape 8).

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `Unable to forward localhost:3000. spawn …\code-tunnel.exe ENOENT` | Le transfert de port de l'éditeur s'appuie sur `code-tunnel.exe`, absent de l'installation | Tunnel ngrok indépendant de l'éditeur |
| Risque : formulaires refusés et fichiers de développement bloqués depuis l'adresse du tunnel | Next.js ne fait confiance qu'à `localhost` (protection CSRF des Server Actions, `allowedDevOrigins`) | Hôte d'`APP_URL` autorisé, et lui seul |

---

### 2026-12-04 · Étape 7 – Automatisation (worker pg-boss, rappels WhatsApp, purge, surveillance)
**Type** : Fonctionnalité · Données · Sécurité
**Commit** : `6c7470f` – add: Tester l'application depuis un téléphone (tunnel) (branche `etape-7-automatisation`, créée depuis `develop` à `ec425ef` ; ce commit contient aussi l'étape 7)

**Quoi**
- **Noyau des notifications** (`src/core/notifications/`) :
  - `schedule.ts` : créneau d'envoi de chaque personne, de l'heure choisie jusqu'à 20 h ; résumé du mois le jour choisi, rattrapé 2 jours au plus.
  - `compose.ts` : textes simples, une ligne par échéance, avec un lien « Payer » (`/p/…`). Jamais de référence abonné ni de nom de titulaire.
  - `dispatch.ts` : chaque événement est envoyé, écarté ou mis en attente. Ce qui part pour une personne est regroupé en un seul message, résumé du mois compris. Les proches ont leur propre message (avec STOP). Un envoi en échec est réessayé 3 fois au plus.
  - `invitations.ts` : invitation des destinataires avec les boutons [Accepter] / [Refuser], une seule fois, de 8 h à 20 h.
  - Stockage mémoire de référence.
- **Tâches du noyau** (`src/core/automation/`) :
  - comptes à synchroniser ;
  - échéances manuelles et rappels du jour ;
  - durées de conservation ;
  - seuils de la surveillance (sécurité et fournisseurs).
- **Stockage PostgreSQL** : `src/lib/stores/notifications.ts` et `src/lib/stores/automation.ts` (sélections, purge, comptages).
- **Worker** (`worker.ts`, `src/jobs/`) : 9 tâches pg-boss à l'heure du Bénin.
  - Toutes les 15 min : `plan-sync` (qui met en file `sync-account`, une à la fois par fournisseur), `dispatch-notifications` et `send-invitations`.
  - Chaque jour : `generate-manual-dues` (4 h), `daily-reminders` (7 h 30), `retention-purge` (2 h 30).
  - `security-watch` toutes les 5 min, `provider-health` chaque heure.
  - Alertes : journal, audit `security.alert`, et WhatsApp au numéro `ADMIN_ALERT_PHONE`, au plus une par heure et par sujet.
  - Commandes : `pnpm worker` et `pnpm worker:start`.
- **Bot** : réponses aux invitations et mot STOP (aussi « Arrêt »).
- **Simulateur WhatsApp** : la boîte d'envoi est un fichier du dossier temporaire du système, pour voir aussi les messages envoyés par le worker.
- **Données** : migration `20261204210000_automatisation`, **non appliquée** (`pnpm db:deploy`).
  - Nouvelle table `EventDelivery` : une trace par événement et par personne, qui empêche tout doublon.
  - `Notification` : `messageText` 🔒 (chiffré, avec une contrainte CHECK), `dedupeKey`, `attempts`.
  - `Contact.invitedAt`, et un index `AuditLog(action, createdAt)`.
- **Suppression de compte** : efface aussi les traces `EventDelivery`.
- **Tests** : `tests/core/notifications.test.ts` (15 tests, dont la simulation de 7 jours). Total : 259 tests ; types, lint et `pnpm build` sans erreur.

**Pourquoi** : étape 7 du pipeline. L'utilisateur voulait aussi que les messages partent automatiquement au jour et à l'heure choisis, sans passer par le bot.

**Décisions**
- L'« heure des messages » des réglages s'applique à tous les messages, pas seulement au résumé du mois. Les heures silencieuses (20 h – 8 h) ne concernent que les messages sans heure choisie, et `QUIET_HOURS` est retiré de `.env.example`.
- Une personne qui commence à suivre un compte ne reçoit pas les événements d'avant : sinon, elle recevrait « nouvelle facture » juste après l'avoir ajoutée.
- Un « J'ai payé » déclaré par la personne ne déclenche pas de message « réglée ».

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `This module cannot be imported from a Client Component module` en lançant un module serveur avec `tsx` | Le paquet `server-only` lève une erreur hors de Next.js | Worker lancé avec `--conditions=react-server`, qui charge la version vide de `server-only` |
| Le simulateur n'aurait pas vu les messages du worker | Boîte d'envoi en mémoire, propre à chaque processus | Boîte d'envoi dans un fichier partagé (développement seulement) |
| Textes du bot coupés et expression régulière STOP cassée (`\s` devenu `s`) | Les barres obliques inverses étaient perdues dans un script d'édition passé par la console | Corrigé directement dans le fichier ; plus de scripts de ce type pour du code contenant `\` |
| Tests : montants différents alors que le texte semblait identique | Espaces insécables de `formatFcfa` | Comparaison après normalisation des espaces |
| Simulation de 7 jours : `Test timed out in 5000ms` avec toute la suite | 672 quarts d'heure, plus longs que le délai par défaut quand les tests tournent en parallèle | Délai du test porté à 60 s |
| Lint : `security/detect-non-literal-fs-filename` | Chemin de la boîte d'envoi calculé | Exception commentée (chemin fixe, développement seulement) |

**Reste à faire / points d'attention**
- Appliquer la migration (`pnpm db:deploy`), puis lancer `pnpm worker` sur une base qui accepte plusieurs connexions : la base locale `prisma dev` n'en accepte qu'une.
- Étape 8 : avec la vraie API Meta, il faudra des modèles approuvés pour écrire en premier ; les textes de `compose.ts` servent de base.
- Le numéro d'astreinte `ADMIN_ALERT_PHONE` est à renseigner pour recevoir les alertes sur WhatsApp.

---

### 2026-12-04 · Configuration locale : emails (Brevo) et connexion Google
**Type** : Configuration
**Commit** : `ec425ef` – add: Configuration locale : emails (Brevo) et connexion Google (seule cette entrée est commitée ; le fichier `.env` ne l'est jamais)

**Quoi** :
- Ajout dans `.env` des variables Google, Brevo, WhatsApp et Turnstile, laissées vides au départ.
- L'utilisateur a rempli `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `BREVO_API_KEY` et `EMAIL_FROM` (adresse validée dans Brevo).
- Formats vérifiés sans lire les valeurs : ID Google en `.apps.googleusercontent.com`, clé Brevo en `xkeysib-`, `EMAIL_FROM` au format `Nom <adresse>`, `APP_URL` à `http://localhost:3000`.

**Pourquoi** : rendre la connexion par Google et par code email réellement utilisable. Sans ces clés, le bouton Google est masqué et le code email ne s'affiche que dans le terminal.

**Reste à faire / points d'attention**
- WhatsApp (Meta) : reporté, faute de compte développeur Meta pour l'instant ; le simulateur `/simulateur-whatsapp` le remplace en développement.
- Turnstile : à configurer avant la mise en production.
- Production : ajouter l'URI de redirection Google du domaine définitif et authentifier le domaine d'envoi dans Brevo (SPF, DKIM, DMARC).

---

### 2026-12-04 · Étape 6 – Application web (inscription, services, réglages, mes données, pages publiques)
**Type** : Fonctionnalité · Sécurité · Données
**Commit** : `6d05974` – add: Étape 6 – Application web (inscription, services, réglages, mes données, pages publiques) (branche `etape-6-web`, créée depuis `develop` à `57b8b22`)

**Quoi**
- **Inscription en 3 étapes** (`src/app/(auth)/bienvenue/`) :
  - `numero` : relier son numéro WhatsApp ;
  - `service` : ajouter un premier service ;
  - `rappels` : choisir le jour et l'heure des rappels ;
  - `/accueil` renvoie vers l'inscription tant qu'elle n'est pas terminée.
- **Vérification du numéro par message WhatsApp prérempli** (`src/core/auth/phone-verify.ts`, `src/bot/inbound.ts`) :
  - la personne envoie « … Code : XXXX-XXXX », puis le bot demande « Oui, c'est moi » ;
  - un numéro ne peut appartenir qu'à un seul compte ;
  - la demande expire après 10 minutes, avec au plus 5 demandes par heure ;
  - le changement est inscrit à l'audit (`phone.change`).
- **Espace client** :
  - accueil ;
  - services : liste, ajout (vérifier, confirmer, corriger), détail avec historique et graphique des montants ;
  - page d'une échéance, avec ses événements en phrases simples ;
  - destinataires ;
  - réglages : rappels, profil, numéro WhatsApp ;
  - aide : FAQ, état des fournisseurs, « Nous contacter ».
- **Mes données** (`src/server/account/data-rights.ts`) :
  - consentements (`analytics` oui par défaut, `model_training` et `marketing` non) ;
  - export JSON (POST avec vérification de l'origine, 3 par jour) ;
  - suppression du compte après avoir écrit « SUPPRIMER ». La suppression se fait en une transaction : données retirées ou anonymisées, compteurs que plus personne ne suit anonymisés, pseudonyme retiré des événements analytics, audit et `DataRequest` gardés.
- **Liens de paiement** (`src/core/use-cases/payments.ts`, page publique `/p/[token]`) :
  - jeton aléatoire, dont seule l'empreinte SHA-256 est stockée ;
  - valable 30 jours ;
  - la page n'affiche aucun nom, n'est pas indexée et n'envoie pas de référent au site du fournisseur.
- **Pages publiques** : accueil, conditions, confidentialité (`legal-page.tsx`).
- **Noyau** :
  - `src/core/profile/` : rappels, profil, fin d'inscription et consentements ;
  - `src/core/service-status.ts` ;
  - `getDueDetail` et `describeDueEvent` ;
  - nouvelles limites : `phoneVerifyStartPerUserHour`, `dataExportPerUserDay`, `supportTicketPerUserDay`, `paymentLinkPerUserDay` ;
  - nouveaux événements analytics : `user.onboarded`, `settings.updated`, `support.contacted`, `account.deleted`.
- **Actions serveur** : `src/server/actions/` (`services.ts`, `contacts.ts`, `account.ts`, `helpers.ts`). Chaque action vérifie la session et la limite par minute.
- **Données** :
  - `SupportTicket.firstMessage` est chiffré, avec une contrainte `CHECK` ;
  - migration `20261204180000_application_web`, **non appliquée** : `pnpm db:deploy`.
- **Commande** : `pnpm kpoda activer <CODE…|tous>` et `pnpm kpoda statut <CODE> <ACTIVE|BETA|DISABLED>`. Les fournisseurs créés en BETA ne sont visibles que des testeurs.
- **Tests** :
  - `tests/core/profile.test.ts` et `tests/core/service-status.test.ts` (nouveaux) ;
  - nouveaux blocs dans `auth.test.ts` et `use-cases.test.ts` ;
  - total : 243 tests ; `pnpm build` réussi (42 pages).

**Pourquoi** : étape 6 du pipeline. Critère de fin : une personne peu à l'aise avec le numérique ajoute seule sa facture SBEE en moins de 3 minutes. D'où une seule action principale par écran, des phrases simples et la photo d'aide pour trouver sa référence.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| TS : arguments de `AuthError` inversés | La signature est `(reason, userMessage)` | `new AuthError("inactive_account", "Compte introuvable.")` |
| Test d'un montant en échec alors que le texte semblait identique | `formatFcfa` utilise des espaces insécables | L'attendu est calculé avec `formatFcfa(...)` |
| TS1002 « Unterminated string literal » dans `src/bot/inbound.ts` | Les textes du bot contenaient de vrais sauts de ligne | Remplacés par `\n\n` |
| Erreur Next : un fichier `"use server"` ne peut exporter que des fonctions async | `DELETE_CONFIRMATION` était exportée depuis `actions/account.ts` | Constante déplacée dans `src/server/account/data-rights.ts` |
| Expression régulière avec le drapeau `v` refusée | Cible de compilation | Fonction `withoutControlChars` |
| Lint : paramètre `_prev` inutilisé | `startPhoneVerificationAction` n'est pas liée à un formulaire | Paramètre retiré |
| Accessibilité : barres du graphique focalisables dans un bloc `aria-hidden` | `tabIndex` sur les barres | `tabIndex` retiré ; un tableau est lu par les lecteurs d'écran |
| L'écran d'attente de la vérification du numéro continuait d'interroger le serveur | La boucle ne regardait pas l'expiration | Arrêt dès que la demande a expiré |

**Reste à faire / points d'attention**
- Appliquer les migrations `20261204120000_moteurs_cas_usage` (si pas déjà fait) et `20261204180000_application_web` sur chaque base : `pnpm db:deploy`.
- Rendre les fournisseurs visibles : `pnpm kpoda activer tous`.
- Code de repli par modèle WhatsApp (OTP) pour relier un numéro : étape 8.
- Invitations des destinataires : elles restent « en attente » jusqu'à l'envoi (étapes 7 et 8).
- « Recevoir sur WhatsApp » ouvre wa.me avec « Mes factures », que le bot traitera à l'étape 8.
- En cas d'erreur, le formulaire d'invitation se vide : React réinitialise les formulaires après une action.

---

### 2026-12-04 · Étape 5 – Moteurs, cas d'usage, analytics ; fournisseur « Abonnement »
**Type** : Fonctionnalité · Sécurité · Données
**Commit** : `57b8b22` – add: Étape 5 – Moteurs, cas d'usage, analytics ; fournisseur « Abonnement » (branche `etape-5-moteurs`, créée depuis `develop` à `e484176`)

**Quoi**
- `src/core/engines/` (fonctions pures) :
  - `bills.ts` : apparue, payée en partie, réglée, rouverte. Délai de grâce de 7 jours après un « J'ai payé » sur une facture.
  - `manual.ts` : échéances à 7 jours, récurrence mensuelle, trimestrielle, annuelle ou unique, jour 1 à 28, au plus 24 échéances rattrapées d'un coup.
  - `reminders.ts` : J-3, jour J, J+1, J+8, J+15 ; un seul rappel par passage, clé de déduplication, jours à l'heure du Bénin.
  - `subscription.ts` (préparé) et `circuit-breaker.ts` (plus de 30 % de comptes vidés, au moins 10 comptes).
- `src/core/use-cases/` : addService, previewService, refreshAccount, updateFollow, unfollowService, revealHolderName (bouton « œil »), getSummary, getServiceHistory, markDuePaid, contacts (inviter, répondre, STOP, retirer), syncAccount, runManualSchedule, scanReminders, settledNotificationsHeld. Stockage mémoire de référence.
- `src/core/analytics/` : plan de suivi typé, schémas **stricts**, pseudonyme ou aucun rattachement en cas d'opposition ; une panne d'enregistrement ne bloque jamais l'action.
- `src/lib/stores/services.ts` (PostgreSQL, `applyChanges` en une transaction) et `src/server/services/deps.ts` (`serviceDeps()`).
- Migration `20261204120000_moteurs_cas_usage` : `SyncRun.openBefore`, index `Contact.addressHash`. **Non appliquée** : `pnpm db:deploy`.
- Fournisseur manuel `ABONNEMENT` 🔁 (catégorie `subscription`) ; limite `contactInvitePerUserDay` ; `maskName` déplacé dans `src/core/format/name.ts`.
- Tests : `tests/core/engines.test.ts` et `tests/core/use-cases.test.ts`, avec les scénarios complets demandés par le pipeline. Total : 222 tests.

**Pourquoi** : étape 5 du pipeline. Demandes de l'utilisateur :
- nom du titulaire masqué par défaut, avec un bouton « œil » pour l'afficher. Le nom complet n'est envoyé qu'au clic, après vérification que la personne suit ce compteur ;
- ajouter « Abonnement » aux fournisseurs.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `PARSE_ERROR Invalid Character` sur `tests/core/use-cases.test.ts` | La session s'est coupée pendant l'écriture : fichier rempli d'octets nuls | Fichier supprimé puis réécrit ; vérification qu'aucun autre fichier n'était touché |
| Test STOP : `expected … /choisi de ne pas recevoir/ but got 'Conflit : invitation refusée'` | `toThrow(regex)` lit le message technique, pas `userMessage` | Test corrigé (`toMatchObject({ userMessage })`) |
| TS2322 sur `serviceAccount.updateMany` (`state: null`) | Un champ JSON n'accepte pas `null` : il faut `Prisma.DbNull` | `state` séparé et converti par `json()` |
| Risque relevé en relecture : retirer un destinataire qui a dit STOP permettait de le réinviter | Suppression de la ligne qui portait le refus | Un refus reste enregistré ; un STOP bloque les invitations de tout le monde |
| Risque relevé en relecture : une donnée personnelle ajoutée par erreur à un événement analytics aurait été retirée en silence | `z.object` ignore les clés inconnues | `z.strictObject` : erreur dès les tests |
| `-0` dans `daysLate` | `-calendarDaysFrom(...)` vaut `-0` le jour même | `calendarDaysFrom(dueDate, now)` |

**Reste à faire / points d'attention**
- Appliquer la migration (`pnpm db:deploy`) sur chaque base.
- Option « double confirmation » (`PAID_DOUBLE_CHECK`) non codée.
- Envoi des invitations et des rappels : étape 7 (worker).

### 2026-12-04 · Étape 4 – Fournisseurs : contrat, SBEE, SONEB, échéances manuelles, diagnostic
**Type** : Fonctionnalité · Sécurité · Documentation
**Commit** : `e484176` – add: Étape 4 – Fournisseurs : contrat, SBEE, SONEB, échéances manuelles, diagnostic (sur `develop`)

**Quoi**
- `src/core/providers/contract.ts` : contrat commun (`ProviderDefinition`, `ProviderField` avec exemple fictif, `NormalizedDue`, `FetchResult`, `ProviderContext` avec `http` et `now`), `defineProvider`, `parseIdentifiers` (normalise puis vérifie le format ; sinon `ValidationError`), `isAutomatic`.
- `src/core/providers/_service-public-bj/` : base commune SBEE / SONEB. Traduction des réponses (tableau dans idéé.md §3), normalisation (clés en majuscules ou minuscules, nombres ou texte), montants entiers ≥ 0, dates UTC vérifiées, titre « Facture d'octobre 2026 », doublons retirés, factures soldées ignorées, nom du titulaire nettoyé.
- `sbee/`, `soneb/` (une définition chacun + 10 fixtures fictives ou capturées), `manual/` (LOYER, SCOLARITE, TONTINE, AUTRE), `registry.ts` (`providers`, `findProvider`, `getProvider`, codes vérifiés et uniques).
- `src/core/errors.ts` : `InvalidReferenceError` (INVALID_REFERENCE) et `ProviderFormatError` (PROVIDER_FORMAT).
- `src/lib/providers/http.ts` : GET HTTPS seulement, sans redirection, délai de 15 s, requêtes espacées par hôte (`PROVIDER_MIN_INTERVAL_MS`), réponse limitée à 1 Mo, User-Agent générique ; toute erreur réseau devient `ProviderUnavailableError`.
- `src/lib/providers/catalog.ts` + `prisma/seed.ts` : la table Provider est synchronisée depuis le registre (création en BETA ; statut et ordre réglés dans l'admin jamais écrasés ; codes orphelins signalés). La liste codée en dur du seed est supprimée.
- `scripts/kpoda.ts` (`pnpm kpoda providers`, `pnpm kpoda sync <CODE> <référence>`) : interroge le fournisseur sans rien écrire en base, nom du titulaire masqué.
- Tests : `tests/providers/contract.test.ts` (contrat commun appliqué à tout le registre, rejeu des fixtures, invariants : montants entiers, BILLS non soldées, `externalId` unique, aucun nom ni référence dans `raw`) et `tests/lib/provider-http.test.ts`. Total : 166 tests.
- Documentation : pipeline.md (étape 4 cochée), idéé.md §3 (points vérifiés, réponses constatées, tableau de traduction) et §19 (format des fixtures, étape `pnpm kpoda sync`).

**Pourquoi** : étape 4 du pipeline. Ajouter un fournisseur ne demande plus qu'un dossier et une ligne dans le registre, sans migration.

**Constats sur l'API (2026-12-04)**
- Référence inconnue : HTTP 200 avec `error.code = SUBSCRIBER_NOT_EXIST` ; référence mal formée : HTTP 400 `INVALID_SUBSCRIBER` (SBEE et SONEB).
- Pages officielles : pas de préremplissage possible (application d'une seule page, aucun paramètre lu) ; la référence sera affichée avec un bouton « Copier ».
- `pnpm kpoda sync` a lu et normalisé une facture réelle SBEE et une facture réelle SONEB (références fournies par l'utilisateur, non conservées dans le dépôt).

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `curl` : `SEC_E_ILLEGAL_MESSAGE` vers soneb-api.service-public.bj | Le TLS de Windows (schannel) refuse la négociation avec ce serveur | Sondage avec `fetch` de Node, qui fonctionne (c'est aussi ce qu'utilise l'application) |
| Test « retire le nom et la référence de raw » : `ProviderFormatError … n° de facture (piecab) invalide` | Le test utilisait un n° de facture trop court (« FE1 ») | Test corrigé (« FE0001 ») ; la règle (4 à 40 caractères) est gardée |
| `pnpm kpoda sync SBEE …` : « référence introuvable » | Faute de frappe dans la référence essayée (un chiffre) | Avec la bonne référence, la facture s'affiche ; le message d'erreur était le bon |
| `pnpm kpoda` coupé par un délai de 60 s | Démarrage de `tsx` lent sur ce poste (environ 28 s) ; pas de blocage | Aucune ; prévoir ce délai |
| Vraie référence SBEE, vrais n° de facture et référence SONEB d'exemple présents dans idéé.md §3, `field-with-help.tsx` et `tests/lib/logger.test.ts` | Exemples copiés de vraies réponses lors de la découverte de l'API | Remplacés par des valeurs fictives (`123456789012AB`, `987654321098AB`, `FE900000000001`…). ⚠️ Elles restent dans l'historique git déjà poussé. |

**Reste à faire / points d'attention**
- Photos d'aide `public/aide/sbee-reference.jpg` et `soneb-reference.jpg` (référencées par les champs, pas encore fournies).
- Lancer `pnpm db:seed` sur chaque base pour passer au catalogue issu du registre.
- Limitation de débit de l'API non testée (volontairement).
- Données réelles dans l'historique git : décider s'il faut réécrire l'historique (opération lourde sur un dépôt partagé) ou l'accepter.

### 2026-12-03 · Étape 3 – Authentification : Google, code email, WhatsApp, sessions
**Type** : Sécurité · Fonctionnalité · Données · Dépendances
**Commit** : `afb891d` – fix: Étape 3 – Authentification : Google, code email, WhatsApp, sessions (sur `develop`)

**Quoi**
- **Décisions** : envoi des emails par **Brevo** ; connexion WhatsApp codée et testée avec un **simulateur** en attendant le numéro de test Meta (choix de l'utilisateur, 2026-12-03).
- **Base** : deux migrations appliquées sur la base en ligne, sans écart avec le schéma.
  - `20261203160000_authentification` :
    - `User` : numéro facultatif, plus `email` 🔒, `emailHash` et `emailVerifiedAt` ;
    - nouveau modèle `AuthIdentity` ;
    - `AuthToken` : `phoneHash` renommé `targetHash`, plus `channel`, `target` 🔒, `browserHash`, `device`, `userId` et `confirmedAt` ;
    - `Session.method` ;
    - `StaffUser.email` renommé `workEmail` ;
    - contraintes CHECK : `User_email_chiffre`, `AuthToken_target_chiffre`, et deux listes de valeurs autorisées (`method`, `channel`).
  - `20261203170000_noms_champs_chiffres` : `TicketNote.body` et `CannedResponse.body` deviennent `text`.
- **Noyau** `src/core/auth/` (pur, testé sans base) :
  - `login-code.ts` : code à 6 chiffres par email ou WhatsApp, 10 min, 5 essais, usage unique, lié à sa cible. Limites par adresse, numéro et IP ; blocage 1 h après 10 codes faux par adresse ou numéro, ou 20 par IP.
  - `whatsapp-login.ts` : message prérempli → confirmation « Oui, c'est moi » par le titulaire → session pour le seul navigateur qui a lancé la demande.
  - `google.ts` : émetteur, audience, expiration et adresse vérifiée exigée.
  - `accounts.ts` : rattachement, une même adresse donnant le même compte ; jamais d'adresse ou de numéro non prouvé.
  - `sessions.ts` : jeton de 256 bits haché, 30 jours glissants, révocation.
  - `identity.ts` (email, appareil) et `memory-store.ts`.
- **Consentements** `src/core/consent/` : conditions et confidentialité obligatoires, versionnées ; amélioration par l'IA facultative et décochée.
- **Serveur** :
  - `src/lib/stores/auth.ts` (PostgreSQL, opérations « une seule fois » atomiques) ;
  - `src/lib/config.ts` : clés lues à l'usage ; mode local en développement, toutes obligatoires en production ;
  - `src/server/auth/` (dépendances, cookies, session avec `cache`, Google via Arctic, Turnstile, demandes en cours) ;
  - `src/server/actions/auth.ts` ;
  - `src/lib/safe-path.ts` (pas de redirection ouverte) et `src/lib/login-errors.ts`.
- **Canaux** :
  - `src/channels/email` : Brevo, ou le terminal en développement ;
  - `src/channels/whatsapp` : signature du webhook, lecture des messages, envoi via la Cloud API ou une boîte en mémoire ;
  - `src/bot/inbound.ts` : connexion uniquement, idempotent, limité.
- **Écrans** :
  - `/connexion` (Google, WhatsApp, code email), `/connexion/code`, `/connexion/whatsapp` (avec repli « recevoir un code ») ;
  - routes `/connexion/google` et `/connexion/google/retour` ;
  - `/bienvenue` (conditions) ;
  - `/parametres` (apparence, déconnexion) et `/parametres/appareils` ;
  - espace client protégé par la mise en page ;
  - `src/proxy.ts` ; webhook `/api/webhooks/whatsapp` ;
  - simulateur `/simulateur-whatsapp`, en développement seulement.
- **Tests** : `tests/core/auth.test.ts` (33 tests, dont les tests d'attaque de la pipeline) et un test qui vérifie que chaque nom de champ chiffré est unique dans le schéma. 109 tests au vert. `pnpm db:check-security` vérifie aussi les deux nouvelles contraintes.
- **Dépendance** : `arctic` ^3.7.0.

**Pourquoi** : étape 3 de la pipeline (décision D15) : se connecter sans mot de passe, de la façon que chacun connaît, sans affaiblir la sécurité des comptes.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Conflit de noms : un `User.email` chiffré aurait cassé `StaffUser.email` (filtres refusés) | L'extension de chiffrement reconnaît un champ par son nom seul | `StaffUser.email` renommé `workEmail` (table vide) ; test permanent d'unicité des noms |
| Le test d'unicité a révélé une erreur existante : `TicketNote.body` et `CannedResponse.body` portaient le nom du champ chiffré `Message.body` | Même cause, présente depuis l'étape 1 ; une note créée depuis un ticket aurait été refusée | Migration `20261203170000_noms_champs_chiffres` : colonnes renommées `text` |
| Fonctions de lecture des cookies exportées depuis un fichier `"use server"` | Toute fonction exportée d'un tel fichier devient une action appelable depuis le navigateur | Déplacées dans `src/server/auth/pending.ts` (`server-only`) |
| Message d'erreur en clair dans l'adresse de `/connexion` | Un lien piégé aurait pu afficher un faux message (« appelez le … ») sur le site | Seuls des codes connus passent dans l'adresse (`src/lib/login-errors.ts`) |
| Risque d'hameçonnage de la connexion WhatsApp | Un tiers peut faire envoyer son propre code par la victime | Confirmation « Oui, c'est moi » avec le nom de l'appareil ; seul le numéro expéditeur peut confirmer |
| Build : `Error occurred prerendering page "/connexion/google"` puis `ConfigError: Configuration manquante en production` | Avec `cacheComponents`, une route `GET` qui ne lit pas la requête avant la configuration est pré-rendue au build ; or le build tourne en mode production, où toutes les clés sont exigées | `await connection()` en tête des routes `GET` (Google, webhook) : exécutées seulement à la requête. Les clés restent obligatoires au démarrage en production, mais plus au build (la CI n'en a pas) |
| En développement, après connexion : `Route "/accueil": Next.js encountered the unstable value new Date() while prerendering` (signalé par l'utilisateur) | Navigations instantanées (Next 16.3+) : la page est aussi pré-rendue par session, cookies disponibles ; la validation de session lisait alors l'heure pendant ce pré-rendu | `await io()` (`next/cache`) dans `getCurrentSession()` avant la validation : elle ne s'exécute qu'à la requête. Couvre aussi les pages qui lisent l'heure après la session (« Mes appareils ») |
| `TS2554` dans un test (`consents.append`) | Paramètre `channel` oublié | Corrigé |
| Lint : `security/detect-non-literal-fs-filename` sur la lecture du schéma dans un test | Chemin construit à partir de `import.meta.url` | Commentaire de justification (chemin fixe du dépôt) |
| Couleur WhatsApp `#1F8F4E` : contraste de 4,1 avec le blanc | Sous le seuil de 4,5 (WCAG AA) | `#157A3F` (contraste 5,4) |

**Reste à faire / points d'attention**
- **Activer les services** (aucune clé dans le dépôt) :
  - `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, avec l'URI de retour `<APP_URL>/connexion/google/retour` ;
  - `BREVO_API_KEY`, plus SPF, DKIM et DMARC sur le domaine ;
  - `TURNSTILE_*` ;
  - `WA_*` et le modèle « Authentication » `kpoda_code_connexion` approuvé par Meta.
- Le webhook traite les messages directement ; la file pg-boss arrive avec l'étape WhatsApp.
- Non fait à cette étape : alerte WhatsApp « nouvel appareil connecté » (securite.md 4.1, échange de carte SIM), en-têtes CSP avec nonce (3.2, à prévoir avant l'ouverture, Turnstile compris), purge des `AuthToken` expirés (tâche planifiée), connexion de l'équipe (`/admin` renvoie 404 en production).
- `AUTH_SECRET` n'est plus utilisé : les sessions reposent sur des jetons aléatoires hachés en base.

### 2026-12-03 · Étape 2 – Design system : thème clair/sombre, composants, mises en page
**Type** : Design · Fonctionnalité · Dépendances
**Commit** : `84ae3f6` – fix: Étape 2 – Design system : thème clair/sombre, composants, mises en page (branches `etape-2-design-system` et `develop`)

**Quoi**
- **Thème clair / sombre** :
  - `src/lib/theme.ts` : préférence « Automatique / Clair / Sombre » mémorisée dans le navigateur (`kpoda-theme`) ;
  - script d'en-tête (`theme-script.tsx`) qui applique le thème avant le premier affichage, sans flash (méthode du guide Next.js) ;
  - `theme.tsx` : hooks `useThemePreference` et `useResolvedTheme` (`useSyncExternalStore`), `ThemeWatcher` ;
  - `ThemeSwitcher` : trois tuiles radio natives.
- **shadcn/ui** : card, input, label, sonner, tabs, separator, skeleton, radio-group, badge, dialog, sheet. Bouton, champ et carte adaptés à la charte : 48 px de haut, texte 16 px, arrondis 12/16 px, ombre douce en clair et aucune en sombre (`--shadow-card`).
- **Règle d'affichage d'une échéance** (`src/core/due-display.ts`) : Réglée, À payer, Bientôt (≤ 3 jours), En retard, Expiré, Indisponible. Une seule règle pour le web, le bot et les rappels.
- **Composants Kpoda** (`src/components/kpoda/`) : `StatusBadge` (toujours couleur + icône + mot), `Amount`, `CategoryIcon`, `Wordmark`, `TotalCard`, `ServiceCard` (toute la carte cliquable, actions à part), `ProviderTile` (lien ou radio de formulaire), `FieldWithHelp` (aide dépliable sans JavaScript, `aria-describedby`), `SyncStamp`, `BottomNav` et `TopNav`, `SkipLink`.
- **Mises en page** :
  - `(public)` : en-tête avec « Se connecter », pied « Kpoda – développé par lk.corp solution » ;
  - `(auth)` : une colonne centrée ;
  - `(app)` : en-tête, plus barre du bas sur mobile ou navigation dans l'en-tête sur écran large.
- **Page de démonstration** `/design` (`src/app/(dev)/design`) : tous les composants avec des données fictives et des dates fixes. Elle renvoie une 404 en production.
- **Tests** : `tests/core/due-display.test.ts`, `tests/lib/theme.test.ts`. On vérifie notamment que le script d'en-tête donne le même résultat que `resolveTheme`. 68 tests au vert (dont `tests/core/app-nav.test.ts`).

**Pourquoi** : poser une base visuelle commune avant les écrans réels (étapes 3 et suivantes), conforme à la charte v1.1 : lisible pour un public peu habitué au numérique, accessible, dans les deux modes.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `shadcn add sonner` a installé `next-themes` | Le composant généré dépend de next-themes | `sonner.tsx` réécrit sur `useResolvedTheme`, `next-themes` désinstallé (une seule source de vérité pour le thème) |
| Risque de flash du mode sombre vers le clair à l'hydratation | Le premier `ThemeWatcher` réappliquait l'état React, encore à « system » au premier rendu | `ThemeWatcher` relit `localStorage` au lieu de l'état |
| Icônes Lucide sous d'anciens noms (alias) | Alias dépréciés dans lucide-react 1.x | Noms canoniques (`CircleCheck`, `TriangleAlert`, `House`…) |
| Pages provisoires illisibles en sombre | `PagePlaceholder` utilisait `text-ink` / `text-ink-soft`, des couleurs du mode clair uniquement | Passage à `text-foreground` / `text-muted-foreground` ; le `<main>` est maintenant fourni par les mises en page |
| Build : `Route "/echeances/[id]": Next.js encountered URL data usePathname() in a Client Component outside of <Suspense>` (`CLIENT_HOOK_DYNAMIC`) | Avec `cacheComponents`, l'adresse d'une page à paramètre inconnu au build n'existe qu'à la requête ; la navigation de `(app)` la lisait hors `<Suspense>` | `BottomNav` et `TopNav` lisent `usePathname()` sous `<Suspense>` ; le repli est la même barre, sans onglet actif. Logique `isNavActive` testée (`tests/core/app-nav.test.ts`) |
| Bouton-lien avec le `Button` Base UI | Base UI rend un `<button>` ; un lien demanderait `render` + `nativeButton={false}` | Les liens stylés en bouton utilisent `buttonVariants()` sur `<Link>` |

**Reste à faire / points d'attention**
- Valider `/design` à l'œil : clair et sombre, à 360 px de large (outils de développement du navigateur, mode appareil).
- L'aide « Où trouver ma référence ? » attend des photos de factures anonymisées (étape 4).
- La vérification de session dans `(app)` arrive à l'étape 3.

### 2026-12-03 · Étape 1 – Socle technique : chiffrement, formats, journaux, limites, audit
**Type** : Sécurité · Fonctionnalité · Données
**Commit** : `55da93b` – fix:tape 1 – Socle technique : chiffrement, formats, journaux, limites, audit · fusionné dans `main` par la PR #2 (`b56ab36`)

**Quoi**
- **Chiffrement** (`src/lib/crypto/`) :
  - `keys.ts` : clés lues et validées au premier usage (32 octets en base64, une par usage, toutes différentes) ; trousseau versionné `ENCRYPTION_KEY_V<n>`, où la plus haute version chiffre et toutes déchiffrent ;
  - `aead.ts` : AES-256-GCM, iv aléatoire, format `enc:v1:…`, nom du champ lié au chiffré (donnée associée) ;
  - `hash.ts` : index aveugles HMAC avec domaines séparés, pseudonymes d'analytics, jetons ≥ 128 bits et leur empreinte SHA-256, codes à 6 chiffres hachés avec poivre et contexte, comparaison à temps constant ;
  - `fields.ts` + `prisma-encryption.ts` : **extension Prisma**.
    - Écritures : chiffrement automatique ; écriture imbriquée en clair refusée.
    - Lectures : déchiffrement à toute profondeur.
    - Filtres : un `where` sur un champ chiffré est refusé.
    - Les clés ne sont lues que si un champ sensible est touché, donc le seed et le build n'en ont pas besoin.
  - `index.ts` : raccourcis `phoneIndex`, `emailIndex`, `sealValue`, `otpHash`…
- **Migration `20261203120000_securite_chiffrement_audit`**, écrite à la main et appliquée sur la base en ligne :
  - contraintes `CHECK` : la base refuse toute valeur en clair dans `User.phone`, `Contact.address`, `ServiceAccount.identifiers` et `holderName`, `Message.body`, `StaffUser.mfaSecret` ;
  - déclencheurs : `AuditLog` refuse `UPDATE`, `DELETE` et `TRUNCATE`.
- **Formats** (`src/core/format/`) :
  - montants `94 826 FCFA` (espace fine insécable) et lecture des saisies (« 15 000 F ») ;
  - dates familières dans le fuseau du Bénin (« avant le 07/12 », « dans 3 jours », « en retard de 2 jours », « aujourd'hui à 06:12 ») ;
  - numéros : E.164 ; un ancien numéro béninois à 8 chiffres est complété par 01 ; affichage ; masquage `+229 01 ** ** ** 81` ; pays autorisés.
- **Sécurité** (`src/core/security/`, noyau pur avec stockage injecté) :
  - limites de débit à fenêtre fixe (règles du tableau 3.3) ;
  - identités bloquées ;
  - journal d'audit dont chaque action est déclarée, avec un motif obligatoire pour les actions sensibles de l'équipe.
- **Branchements PostgreSQL** (`src/lib/stores/security.ts`) : compteur atomique (`INSERT … ON CONFLICT`, requête paramétrée), liste de blocage, audit. Ils acceptent `db` ou une transaction.
- **Erreurs métier** (`src/core/errors.ts`) : un `code` stable et un `userMessage` en français simple qui ne révèle rien sur un autre compte.
- **Journal applicatif** (`src/lib/logger.ts`) : JSON sur une ligne, masquage automatique (secrets, données personnelles, numéros et emails repérés dans le texte), contextes enfants, niveau réglable avec `LOG_LEVEL`.
- **Scripts** :
  - `pnpm secrets:init` : génère les clés manquantes et ne remplace jamais une clé existante ; il n'accepte qu'un fichier `.env…` du projet ;
  - `pnpm db:check-security` : vérifie 7 garde-fous sur une vraie base, dans des transactions annulées.
- **ESLint** : interdiction de `$queryRawUnsafe` / `$executeRawUnsafe` et de `dangerouslySetInnerHTML`.
- **Tests** : 53 tests unitaires (`tests/lib/crypto`, `tests/lib/logger`, `tests/core/format`, `tests/core/security`).
- **Documentation** : pipeline (étape 1 cochée), sécurité (garde-fous, audit), README (scripts), `.env.example` (clés, `LOG_LEVEL`), tableau d'avancement d'idéé.md.
- `.env` local : les 4 clés ont été générées.

**Pourquoi** : étape 1 de la pipeline. Tout le reste (connexion, fournisseurs, bot) s'appuie sur ces briques. Le chiffrement, en particulier, est très difficile à ajouter une fois qu'il y a des données.

**Décisions**
- **Une contrainte en base en plus de l'extension Prisma** : l'extension couvre l'usage normal ; la base couvre les oublis (SQL brut, écriture imbriquée, futur outil).
- **Le contexte du chiffré est le nom du champ**, pas le modèle : les noms de champs chiffrés sont uniques dans le schéma, et c'est ce qui permet de déchiffrer les relations incluses (`include`).
- **Branchements PostgreSQL dans `src/lib/stores/`** : le noyau (`src/core`) reste pur, sans Prisma, et se teste en mémoire.
- **Anciens numéros à 8 chiffres complétés par 01** : beaucoup de personnes tapent encore l'ancien format.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Premier jet du masquage des journaux : une date `2026-12-03` aurait été prise pour un numéro | Repérage par expression régulière (suite de chiffres) | Détecteur `findPhoneNumbersInText` de libphonenumber, qui ne retient que des numéros valides ; test dédié |
| Test d'altération du chiffré potentiellement instable | Modifier le dernier caractère base64 peut ne toucher que des bits de remplissage, donc ne rien altérer | Le test modifie un vrai octet du texte chiffré |
| 3 tests en échec : `expected … to throw error matching /réservée/ but got 'Validation : actorType'` | `ValidationError` ne mettait que le nom du champ dans son message technique | Le message technique reprend l'explication (`… (champ : actorType)`) |
| Lint : 4 avertissements `security/detect-non-literal-regexp` et `detect-non-literal-fs-filename` | `new RegExp(…)` dans le script de contrôle ; chemin de fichier venu de la ligne de commande dans `secrets-init` | Expression littérale ; chemin limité aux fichiers `.env…` du dossier du projet, et `.env.example` refusé |
| `ÉCHEC (0 occurrences)` dans l'outil de remplacement de texte | Après le changement de branche, Git avait réécrit les fichiers en CRLF ; l'outil cherchait des fins de ligne LF | L'outil suit maintenant les fins de ligne du fichier |

**Vérifications**
- `pnpm test` : 53/53 ✅ ; `pnpm typecheck` ✅ ; `pnpm lint` ✅.
- `pnpm db:check-security` sur la base en ligne : **7/7** ✅
  - numéro chiffré en base et retrouvé par son empreinte ;
  - numéro en clair refusé par la base ;
  - filtre sur un champ chiffré refusé ;
  - audit : ajout possible, modification et suppression refusées ;
  - compteur : 3 autorisés, le 4e refusé.
- `pnpm secrets:init` relancé : clés « conservées » ; écriture dans `.env.example` refusée.

**Reste à faire / points d'attention**
- **Sauvegarder les clés de `.env` hors du dépôt** : sans elles, les données chiffrées sont perdues.
- Purge légale du journal d'audit (durée de conservation) : elle exigera de désactiver le déclencheur, par le propriétaire de la table, et de le tracer.
- Étape 3 : `User.phone` deviendra facultatif ; la contrainte `CHECK` l'accepte déjà (une valeur NULL passe).

---

### 2026-12-03 · CI : deux vérifications en échec au premier passage, corrigées
**Type** : Correction · Sécurité
**Commit** : `0b90ed5` – ci: actions figées par SHA (Node 24), pas de cache dans la tâche d'audit (branche `etape-0-fondations`)

**Résultat** : second passage de la CI **entièrement au vert** (Semgrep, lint/types/tests/build, gitleaks, dépendances vulnérables), sans aucun avertissement restant.

**Quoi** : `.github/workflows/ci.yml`
- Chaque action GitHub est **figée sur l'identifiant complet (SHA) d'un commit**, la version restant en commentaire.
- Les actions passent aux dernières versions majeures, qui tournent sous Node 24 :
  - `actions/checkout` v7.0.1 ;
  - `actions/setup-node` v7.2.0 ;
  - `actions/cache` v6.1.0 ;
  - `pnpm/action-setup` v6.1.1.
- Tâche « Dépendances vulnérables » : `cache: pnpm` retiré et `package-manager-cache: false` ajouté.

**Pourquoi** : premier passage de la CI sur la pull request `etape-0-fondations` : 2 vérifications réussies (lint/types/tests/build, gitleaks), 2 en échec.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Semgrep, 9 résultats bloquants : `yaml.github-actions.security.github-actions-mutable-action-tag` (« GitHub Actions step uses a mutable tag or branch reference ») | Les références `@v4` sont des étiquettes que leur propriétaire peut déplacer en douce (attaque par la chaîne d'approvisionnement, comme pour trivy-action) | Références figées sur des SHA, relevés avec `git ls-remote` |
| « Dépendances vulnérables » : `Path Validation Error: Path(s) specified in the action for caching do(es) not exist` (nettoyage de fin de tâche) | `setup-node` avec `cache: pnpm`, alors que cette tâche n'installe rien : le dossier de cache n'existe pas. L'audit lui-même passait | Pas de cache dans cette tâche |
| Avertissement : `Node.js 20 is deprecated … actions/checkout@v4, actions/setup-node@v4, pnpm/action-setup@v4` | Les actions v4 visent Node 20, retiré des machines GitHub | Passage aux versions qui tournent sous Node 24 (champ `using: node24` vérifié dans chaque `action.yml`) |
| Journaux de la CI illisibles depuis l'API (`404 Not Found`) | Dépôt privé | Dépôt passé en **public** par l'utilisateur le 2026-12-03 ; annotations lues via l'API publique |

**Points d'attention**
- Changement de version majeure des actions : vérifié par la CI elle-même au prochain passage.
- `setup-node` v5 et plus active le cache par défaut : le garder en tête pour toute nouvelle tâche qui n'installe rien.
- Le dépôt étant public, **aucun secret ni aucune donnée réelle** ne doit y entrer (gitleaks et Semgrep le vérifient à chaque pull request).

---

### 2026-12-02 · Étape 0 – Fondations : CI, conventions, seed, base en ligne
**Type** : Configuration · Sécurité · Données · Dépendances
**Commit** : `4f92762` – chore: étape 0 – CI, conventions, seed du catalogue, base en ligne (branche `etape-0-fondations`, envoyée le 2026-12-03)

**Quoi**
- **CI GitHub Actions** (`.github/workflows/ci.yml`), à chaque pull request et à chaque envoi sur `main`. Quatre tâches en parallèle :
  1. qualité : lint, typecheck, tests, build ;
  2. `pnpm audit --prod --audit-level high` ;
  3. **gitleaks** sur tout l'historique : binaire officiel v8.18.4, parce que l'action GitHub exige une licence pour les organisations ;
  4. **Semgrep** avec les règles typescript, react, javascript, secrets et owasp-top-ten, exclusions dans `.semgrepignore`.
- **Conventions** : `CONTRIBUTING.md` (branches, messages de commit, vérifications, règles de code), modèle de pull request `.github/pull_request_template.md`.
- **ESLint de sécurité** : `eslint-plugin-security` 4.2.1, avec la règle `detect-object-injection` désactivée car elle donne trop de faux positifs.
- **Seed** (`prisma/seed.ts`) :
  - 6 fournisseurs créés en `BETA` : SBEE, SONEB, LOYER, SCOLARITE, TONTINE, AUTRE ;
  - le seed peut être relancé sans risque : il ne modifie ni le statut ni l'ordre réglés depuis l'administration.
- **Base en ligne Prisma Postgres** documentée dans `.env.example` et le README : plusieurs connexions possibles, donc utilisable par le worker. Données de test uniquement.
- `@types/node` passe de ^20 à **^24** (alignement sur Node 24, exigé par Vitest 5).
- `vitest.config.ts` renommé en **`vitest.config.mts`**.
- `pnpm-workspace.yaml` : règle `overrides` `effect: ^3.22.1`.
- `documentation/pipeline.md` : cases de l'étape 0 cochées.

**Pourquoi** : étape 0 de la pipeline. On vérifie automatiquement chaque modification avant de commencer le code métier.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| `Error: P1001 Can't reach database server at db.prisma.io:5432` (`prisma migrate status`) | Connexion lente à la base en ligne : environ 3 s avec le chiffrement, plus 1,1 s pour l'ouverture TCP. Le réseau n'était pas bloqué (test TCP réussi) | Vérification directe avec `pg` : 30 tables, migration `20261202165059_init` déjà appliquée. Relancer la commande en cas d'échec isolé |
| Avertissement `pg` : `SSL modes 'prefer', 'require', and 'verify-ca' are treated as aliases for 'verify-full'` | La prochaine version majeure de `pg` affaiblira `sslmode=require` | `.env.example` recommande `sslmode=verify-full` ; `.env` local modifié le 2026-12-03 (connexion vérifiée, plus d'avertissement) |
| `pnpm audit` : **1 faille high**, `effect` ≤ 3.22.0, ReDoS (GHSA-7589-6fvf-x4pw), chemin `@prisma/client > prisma > @prisma/config > effect` | `@prisma/config` 7.10.1 fige `effect@3.20.0` | `overrides: effect: ^3.22.1` (installé : 3.22.6) ; `prisma generate`, `prisma validate` et le seed fonctionnent. À retirer quand Prisma intégrera la correction |
| `unmet peer @types/node@"^22.0.0 \|\| >=24.0.0": found 20.19.43` (Vitest) | create-next-app avait installé les types de Node 20 | `@types/node@^24` |
| Avertissement Vite : `ESM syntax in a file loaded as CommonJS (vitest.config.ts)` | `package.json` n'a pas `"type": "module"` | Renommage en `vitest.config.mts` |
| `unmet peer eslint@"…^9": found 10.16.0` (eslint-plugin-import, jsx-a11y, react) | Plugins de `eslint-config-next` pas encore déclarés compatibles avec ESLint 10 | Aucun effet constaté (le lint passe) ; on surveille |
| `python: Invalid request code` | Python n'est pas installé | Scripts en Node.js |

**Vérifications** (machine locale) : `pnpm lint` ✅ (196 s) · `pnpm typecheck` ✅ · `pnpm test` ✅ · `pnpm build` ✅ (468 s) · `pnpm audit --prod --audit-level high` ✅ après correction (« No known vulnerabilities found ») · `prisma validate` ✅ · seed ✅ (« 6 fournisseurs traités, 6 en base »).

**Reste à faire pour clore l'étape 0**
- ~~Ouvrir la pull request et voir la CI passer~~ : fait le 2026-12-03 (voir l'entrée du jour). Reste à fusionner la pull request.
- **Protéger la branche `main`** dans les réglages GitHub de l'organisation.
- Exclure le dossier du projet de Windows Defender, si souhaité.

---

### 2026-12-02 · Palette décidée (clair + sombre), conception de la connexion, pipeline de développement
**Type** : Design · Documentation
**Commit** : `463bc87` – style(theme): palette clair Indigo & Sable, sombre Nuit & Or ; conception de la connexion (branche `etape-0-fondations`). Les nouveaux fichiers `documentation/pipeline.md`, `README.md` et `HISTORIQUE.md` sont dans `4f92762`

**Quoi**
- `src/app/globals.css` :
  - mode clair « Indigo & Sable » confirmé : la mention « provisoire » est retirée ; les surfaces secondaires passent au sable foncé `#F3EEE6`, l'accent à l'indigo brume, les graphiques et la barre latérale à la palette Kpoda (au lieu des gris par défaut de shadcn) ;
  - **mode sombre « Nuit & Or »** dans le bloc `.dark` : variables shadcn **et** jetons Kpoda (marque, états, catégories) redéfinis, donc `bg-ok-bg`, `text-cat-water`… basculent automatiquement ;
  - bordure des champs renforcée : `#8F8883` (clair) et `#5A6F99` (sombre).
- `src/app/layout.tsx` : `themeColor` en deux valeurs (sable `#FBF8F3` en clair, nuit `#0A1428` en sombre) pour la barre du navigateur mobile.
- Nouveau **`documentation/pipeline.md`** : ordre de développement en 13 étapes (0 Fondations → 12 Bêta et lancement), avec un critère « Fini quand » par étape, une piste administrative en parallèle et le rituel de fin d'étape.
- `documentation/idéé.md` (v2.2) :
  - décisions **D14** (palette) et **D15** (connexion) ;
  - section 12.1 réécrite : écran de connexion à trois méthodes et tableau des coûts ;
  - section 11.2 : connexion au web par WhatsApp ;
  - section 8 : évolution prévue du schéma (email, `AuthIdentity`, `AuthToken.targetHash`) ;
  - stack, `.env` et sécurité mis à jour ;
  - section 20 remplacée par un résumé de la pipeline ;
  - décisions ouvertes : palette et mode sombre retirés ; ajout du service d'emails et de « numéro WhatsApp obligatoire ? ».
- `documentation/charte-graphique.md` (v1.1) : décision notée, nouvelle section **3 bis « Mode sombre »** avec toutes les valeurs et leurs contrastes, bordures de champs, logo à prévoir en deux versions.
- `documentation/securite.md` : les trois méthodes de connexion et la règle de rattachement par email vérifié. `README.md` : lien vers la pipeline, état du projet.

**Pourquoi**
- Palette choisie : « Indigo & Sable » en clair ; le noir et l'or (proposition B) en sombre.
- Demande d'une connexion plus simple que le seul numéro de téléphone : **email** et **« Continuer avec Google »** ajoutés.
- Demande d'une pipeline complète, pour avancer pas à pas.

**Décisions**
- **Connexion** : Google, code à 6 chiffres par email, ou WhatsApp (message prérempli au bot, gratuit et sans code à recopier ; repli : code WhatsApp payant).
  - Une preuve est indispensable pour le téléphone comme pour l'email : sinon, n'importe qui pourrait saisir le numéro d'un autre.
  - Une fois connecté, l'appareil le reste 30 jours glissants.
- **Sessions maison + Arctic** (OAuth Google) plutôt que Better Auth : un client inscrit par WhatsApp peut n'avoir aucun email ; la règle des jetons hachés en base est conservée ; la vérification par le bot est de toute façon spécifique. La recommandation déjà inscrite dans les décisions ouvertes est confirmée.
- Le **numéro WhatsApp vérifié reste nécessaire pour les rappels** ; un bouton « Plus tard » est proposé (à confirmer).
- **Mode sombre dès le MVP** (il était prévu « plus tard »).

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Bordure des champs à 1,5:1 en sombre (et environ 1,2:1 en clair, valeur shadcn par défaut) | Couleur de bordure décorative réutilisée pour les champs ; le seuil WCAG 1.4.11 est de 3:1 | `--input` séparé de `--border` : `#8F8883` (3,5:1) et `#5A6F99` (3,3:1) |
| `python: Invalid request code` | Python n'est pas installé : seul l'alias du Microsoft Store répond | Scripts de modification écrits en Node.js |

**Vérifications** : contrastes calculés pour toutes les paires de couleurs (texte ≥ 5,68:1 en sombre, ≥ 6,1:1 pour les nouvelles paires en clair) ; `pnpm typecheck` passe (264 s).

**Reste à faire / points d'attention**
- La bascule clair / sombre elle-même (bouton, mémorisation du choix) est prévue à l'étape 2.
- Les modifications du schéma pour la connexion sont prévues à l'étape 3 (migration).
- À lancer dès maintenant, en parallèle : domaine, service d'emails, projet Google Cloud, Meta Business (voir la pipeline, section 3).

---

### 2026-12-02 · Premier commit et publication sur GitHub
**Type** : Configuration
**Commits**
- `55d4ea6` – first commit (19:53, fait à la main : README.md seul)
- `5cbf3e9` – chore: initialisation du projet Kpoda (structure, docs, schéma Prisma) — 88 fichiers
- Envoyés sur `origin/main` (https://github.com/LK-Web-Projet/kpoda) le 2026-12-02 ; ce relevé des hash fait l'objet d'un commit séparé

**Quoi**
- Remote `origin` remplacé : `https://github.com/Bryan-lk4/Kpoda.git` → **`https://github.com/LK-Web-Projet/kpoda.git`** (dépôt de l'organisation). Le dépôt `Bryan-lk4/Kpoda` sur GitHub n'est pas modifié ; seul le lien local est retiré.
- `.gitignore` : ajout de `.eslintcache`, des skills IA installées par `prisma init` (`.agents/`, `.windsurf/`, `.claude/skills/`, `skills-lock.json`) et de `.claude/settings.local.json`.
- Premier commit de tout le projet (structure, documentation, design, schéma et migration Prisma), puis envoi sur la branche `main`.

**Pourquoi** : mettre le projet sur GitHub, dans le dépôt de l'organisation.

**Décisions**
- Skills IA : **gardées en local, non versionnées** (elles orientent vers Prisma 8 alors que le projet reste en 7.10.1).
- Le script proposé par GitHub n'a pas été exécuté tel quel : `echo "# kpoda" >> README.md` aurait ajouté une ligne à la fin du README existant, et seul le README aurait été commité.

**Vérifications avant envoi** : `.env`, `node_modules/`, `.next/` et `src/generated/prisma/` bien ignorés ; recherche de secrets (clés API, jetons, clés privées) dans les fichiers envoyés : aucun résultat ; dépôt distant accessible et vide.

---

### 2026-12-02 · Création de l'historique des modifications
**Type** : Documentation
**Commit** : `5cbf3e9`

**Quoi** : création de `HISTORIQUE.md` (ce fichier) à la racine, lien ajouté dans le `README.md`, reprise rétroactive de tout ce qui a été fait depuis le 2026-12-01.
**Pourquoi** : disposer d'une référence unique et datée pour suivre chaque modification, ses raisons, les erreurs rencontrées et leurs solutions, ainsi que les commits.

---

### 2026-12-02 · Initialisation du projet (structure uniquement)
**Type** : Configuration · Dépendances
**Commit** : `5cbf3e9` (le dépôt git existe, sans aucun commit)

**Quoi**
- Application **Next.js 16.5.0** (App Router, TypeScript, `src/`, alias `@/*`) créée avec `create-next-app`, puis remontée à la racine du projet, à côté de `documentation/` et `design/`.
- **Tailwind CSS 4.3** et **shadcn/ui 4.23** (style `base-nova`, composants Base UI, icônes Lucide).
- **Prisma 7.10.1** (version stable fixée) + `@prisma/client` + `@prisma/adapter-pg`, **pg**, **pg-boss 12**, **Zod 4**, **libphonenumber-js**, **server-only** ; en développement : **Vitest 5**, **tsx**, **dotenv**, `@types/pg`.
- `prisma/schema.prisma` complet (29 modèles, repris de idéé.md §8) et **migration initiale** `20261202165059_init` appliquée sur la base locale (29 tables + `_prisma_migrations`).
- `prisma.config.ts` (Prisma 7 : URL de la base, chemin des migrations, commande de seed).
- Arborescence des routes : 26 pages provisoires (public, connexion, application, `/admin`) via le composant `src/components/kpoda/page-placeholder.tsx`, plus `/api/health` et `/api/webhooks/whatsapp` (réponse 501, à implémenter).
- Dossiers du domaine créés vides (`.gitkeep`) : `src/core/*`, `src/channels/whatsapp`, `src/bot/flows`, `src/jobs/handlers`, `src/server/*`, `src/lib/crypto`, `tests/*`, `public/aide`.
- Fichiers de liaison : `src/lib/db.ts` (client Prisma unique avec adaptateur), `src/lib/env.ts` (variables validées par Zod), `worker.ts` et `prisma/seed.ts` (vides), `vitest.config.ts`.
- `layout.tsx` : langue `fr`, polices **Inter** et **Plus Jakarta Sans**, métadonnées Kpoda. `globals.css` : jetons de la charte (états, catégories, formes) et palette A **provisoire**.
- `package.json` renommé `kpoda`, scripts `typecheck`, `test`, `worker`, `db:*` ; `.env.example` ; `.gitignore` (garde `.env.example`) ; ESLint ignore le client généré et les dossiers hors code ; `README.md` réécrit.

**Pourquoi** : poser la structure décidée (idéé.md §5–§6) avant de commencer la phase 1, sans encore coder de fonctionnalité.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| L'étiquette npm `latest` de Prisma pointe vers **8.0.0-rc.36** | Prisma publie sa version 8 candidate sous `latest` | Versions **fixées à 7.10.1** (dernière stable, étiquette `prev`). Ne jamais lancer `npm i prisma@latest` |
| `create-next-app` refuse un dossier non vide | La racine contenait déjà `documentation/` et `design/` | Création dans `kpoda-app/`, puis déplacement à la racine |
| `mv: cannot move 'kpoda-app/src' to './src': Permission denied` | Dossier verrouillé par l'éditeur ou un observateur de fichiers | `src/` copié avec `cp -r`, puis `kpoda-app/` supprimé |
| `ERR_PNPM_UNEXPECTED_VIRTUAL_STORE` | `node_modules` déplacé : pnpm garde le chemin d'origine de son magasin virtuel | `node_modules` supprimé, puis `pnpm install` |
| « Ignored build scripts: @prisma/engines, esbuild, prisma » | pnpm 10 bloque par défaut les scripts d'installation | Autorisation explicite dans `pnpm-workspace.yaml` (`onlyBuiltDependencies`), puis `pnpm rebuild` |
| shadcn ajoute une dépendance inconnue `cn` | Nouveau paquet officiel de shadcn qui remplace `clsx` + `tailwind-merge` | Vérifié (dépôt `shadcn-ui/cn`, mainteneur shadcn) : **conservé** |
| `prisma init` crée `prisma7.config.ts` | Nom généré par l'outil | Renommé en `prisma.config.ts` (nom standard) |
| `prisma init` ajoute `.agents/`, `.claude/skills/`, `.windsurf/`, `skills-lock.json` | Installation automatique des « skills » IA officielles de Prisma | **Laissés en place, décision en attente** (ceux de `.claude/skills/` sont chargés par Claude Code) |
| Pas de Docker sur la machine | — | Base locale avec **`prisma dev`** (PostgreSQL embarqué PGlite, sans installation) plutôt que SQLite (migrations non portables, `String[]` non géré) |
| `prisma dev stop` / `prisma dev ls` / `prisma format` restent bloqués | Vérification de mise à jour en ligne de Prisma (`prisma dev` retélécharge aussi un composant à chaque commande) | `CHECKPOINT_DISABLE=1` (ajouté à `.env` et `.env.example`) ; le serveur `kpoda` déjà démarré est conservé (ports 51216–51218) |
| `prisma migrate dev` bloqué, puis `P1001 Can't reach database server at localhost:51219` | La base « fantôme » de `prisma dev` ne démarre pas à la demande en TCP | Vérification directe en SQL : la migration avait **déjà été appliquée** lors du premier essai ; `shadowDatabaseUrl` rendu **facultatif** dans `prisma.config.ts` |
| `P1013 … shadowDatabaseUrl must not be an empty string` | Variable vide passée à la configuration | Option ajoutée seulement si `SHADOW_DATABASE_URL` est définie |
| `TS2304: Cannot find name 'LayoutProps'` | Types globaux de routes générés dans `.next/`, supprimé pendant le déplacement | Script `typecheck` = `next typegen && tsc --noEmit` |
| ESLint ~8 min, `tsc` ~3 min, build ~8 min | Chargement des modules extrêmement lent (ESLint : 8 min 30 rien que pour charger sa configuration). Cause la plus probable : analyse antivirus (Windows Defender) de `node_modules` | Non corrigé côté projet. **Recommandation** : exclure le dossier du projet de l'analyse en temps réel |
| Commandes arrêtées laissant un processus orphelin (ESLint, PID 9484) | `TaskStop` arrête le shell, pas toujours le processus Node enfant sous Windows | Processus arrêté individuellement (sans tuer tous les `node.exe`, la base locale en fait partie) |

**Vérifications** : `tsc` ✅ · ESLint ✅ · Vitest ✅ (aucun test pour l'instant) · `next build` ✅ (31 routes).
**Reste à faire / points d'attention**
- Décider du sort des dossiers de skills IA ajoutés par Prisma.
- Premier commit à faire.
- Worker (phase 3) : prévoir un vrai PostgreSQL (`prisma dev` n'accepte qu'une connexion à la fois).
- `/api/health` est pré-rendue en statique : à rendre dynamique quand elle vérifiera la base.

---

### 2026-12-02 · Sécurité, données et IA, back-office et service client
**Type** : Documentation · Sécurité · Données
**Commit** : `5cbf3e9`

**Quoi** : création de `documentation/securite.md`, `documentation/donnees-et-ia.md` et `documentation/back-office.md` ; `idéé.md` passe en **v2.1** :
- décisions D11–D13 ;
- 14 tables ajoutées au modèle (consentements, analytics, audit, équipe, support…) ;
- champs chiffrés (🔒) avec empreintes HMAC ;
- tâches `retention-purge`, `security-watch`… ;
- menu du bot complété (« Mes données », « Parler à un conseiller ») ;
- sections 14 et 15 ajoutées et sections renumérotées.

**Pourquoi** : demande d'une application très sécurisée, d'une collecte maximale de données (amélioration du service, entraînement de modèles), d'un back-office et d'un service client.

**Points d'attention** : « collecter le maximum » est encadré (finalité, consentement par usage, conservation limitée) pour rester conforme au Code du numérique du Bénin (APDP). **À faire valider par un juriste** : formalités APDP, hébergement hors du Bénin, usage des données pour l'IA, conditions WhatsApp Business.

---

### 2026-12-02 · Message de présentation pour un collaborateur
**Type** : Documentation
**Commit** : —

**Quoi** : rédaction (dans la conversation) d'un message court présentant Kpoda (« Kpɔn » + « Da ») et demandant de choisir une palette A, B ou C, **sans mentionner le bot WhatsApp**.
**Points d'attention** : la planche visuelle mentionne encore WhatsApp à trois endroits ; elle est privée tant qu'elle n'est pas partagée depuis claude.ai.

---

### 2026-12-02 · Charte graphique et planche des palettes
**Type** : Design · Documentation
**Commit** : `5cbf3e9`

**Quoi**
- `documentation/charte-graphique.md` : trois palettes (A Indigo & Sable, recommandée ; B Nuit & Or ; C Violet royal), couleurs d'état et de catégorie, typographie, composants, ton des messages.
- Planche visuelle publiée en privé sur claude.ai (https://claude.ai/artifact/Uttts7CrsDFtEFJMs1GLMt), source dans `design/palettes/project/`.
- Nom confirmé : **Kpoda**, développé par **lk.corp solution** ; mode `MANUAL` (loyer, scolarité, tontine…) intégré au MVP.

**Pourquoi** : choisir une identité visuelle lisible par un public peu à l'aise avec le numérique.

**Problèmes rencontrés**
| Erreur / symptôme | Cause | Solution |
|---|---|---|
| Publication refusée depuis le dossier temporaire (« only files this session is allowed to read ») | Le client ne joint que les fichiers du dossier de travail | Source de la planche placée dans `design/palettes/` du projet |
| Or sur fond blanc : contraste de 3,24:1 seulement | Couleur trop claire | Or réservé aux fonds sombres et à la décoration ; tous les autres textes vérifiés ≥ 4,5:1 |

---

### 2026-12-02 · Spécification v2.0 : WhatsApp et web, familles de services
**Type** : Documentation
**Commit** : `5cbf3e9`

**Quoi** : réécriture de `documentation/idéé.md` (v2.0). `documentation/structurenextjs.md` est marqué comme remplacé.
**Pourquoi** : les décisions prises ensemble ont changé le projet :
- **Next.js / TypeScript** plutôt que Python / FastAPI ;
- **worker séparé** avec pg-boss, hébergement sur VPS (pas Vercel) ;
- **WhatsApp et web à égalité**, vérification du numéro par message au bot ;
- **quatre familles de services** (`BILLS`, `SUBSCRIPTION`, `PREPAID`, `MANUAL`) ;
- compteur partagé (`ServiceAccount` + `Follow`) ;
- ajout d'un fournisseur **sans migration de base**.

---

### 2026-12-01 · Spécification initiale v1.0
**Type** : Documentation
**Commit** : —

**Quoi** : `documentation/idéé.md` v1.0 (projet « Rappel Factures » : SBEE / SONEB, Python / FastAPI / Celery) et `documentation/structurenextjs.md` (alternative Next.js).
**Pourquoi** : point de départ du projet ; API SBEE et SONEB découvertes et testées sur Google Colab.
