# Brancher Kpoda sur WhatsApp (Meta)

> Pour la personne qui configure le compte Meta. Étape 8, partie 3 de la [pipeline](pipeline.md).
> Le code est prêt : il ne reste que les réglages chez Meta, les modèles à faire valider, puis le passage au numéro définitif.
> Aucun secret dans ce document : les valeurs vont dans `.env` (serveur) et nulle part ailleurs.

---

## 1. Ce qu'il faut chez Meta

1. Un **portefeuille Business Meta** vérifié (nom légal de la société, justificatif). La vérification peut prendre plusieurs jours : à lancer tôt.
2. Une **application Meta** de type « Business », avec le produit **WhatsApp** ajouté.
3. Un **compte WhatsApp Business** (WABA) relié à l'application. Meta fournit d'abord un **numéro de test** (5 destinataires au plus, à déclarer).
4. Un **utilisateur système** (Paramètres Business › Utilisateurs système), rôle *Admin*, à qui l'on donne l'application et le WABA, puis un **jeton permanent** avec seulement les permissions `whatsapp_business_messaging` et `whatsapp_business_management`.

## 2. Variables à remplir dans `.env`

| Variable | Où la trouver |
|---|---|
| `WHATSAPP_ENABLED` | `true` pour tout ouvrir (`false` : WhatsApp en pause, rappels par email) |
| `WA_PHONE_NUMBER_ID` | WhatsApp › Configuration de l'API › « Identifiant du numéro de téléphone » |
| `WA_BUSINESS_NUMBER` | Le numéro lui-même, au format `+229…` (lien « Continuer avec WhatsApp ») |
| `WA_TOKEN` | Jeton permanent de l'utilisateur système |
| `WA_APP_SECRET` | Application › Paramètres › Général › « Clé secrète » (vérifie la signature du webhook) |
| `WA_WEBHOOK_VERIFY_TOKEN` | Une longue valeur au hasard, choisie par nous, recopiée chez Meta (étape 3) |
| `WA_AUTH_TEMPLATE` | Nom du modèle « Authentication » des codes (par défaut `kpoda_code_connexion`) |

Après modification : relancer le site **et** le worker (`pnpm lancer`).

## 3. Webhook

1. WhatsApp › Configuration › Webhook › **Modifier** :
   - URL de rappel : `https://<domaine>/api/webhooks/whatsapp` (HTTPS obligatoire ; en développement, l'adresse du tunnel donnée par `pnpm lancer`) ;
   - Jeton de vérification : la valeur de `WA_WEBHOOK_VERIFY_TOKEN`.
2. **S'abonner au champ `messages`** (il apporte les messages reçus **et** les accusés envoyé / reçu / lu / échec).
3. Vérifier : écrire « menu » au numéro depuis un téléphone déclaré ; le menu doit arriver en quelques secondes.

Ce que fait Kpoda à chaque appel : signature vérifiée sur le corps brut, message enregistré (contenu chiffré, une seule fois), réponse 200 immédiate, puis traitement. Ce qui n'a pas pu être traité est repris chaque minute par le worker (tâche `handle-inbound`) : **le worker doit tourner**.

## 4. Modèles à soumettre

WhatsApp Manager › **Modèles de message** › Créer. Langue : **Français**. Les textes doivent être recopiés **exactement** (source : `src/core/notifications/templates.ts`). Une variable `{{1}}` ne contient jamais de montant, de référence ni de nom de fournisseur.

### `kpoda_code_connexion` — Authentication
Modèle d'authentification standard de Meta (code à usage unique, bouton « Copier le code »). Nom = `WA_AUTH_TEMPLATE`.

### `rappel_kpoda` — Utility
```
Bonjour 👋 Kpoda a un message pour vous : {{1}}.

Touchez « Voir le message » pour le lire.
```
- Exemple pour `{{1}}` : `une facture arrive bientôt à échéance`
- Bouton : **Réponse rapide** « Voir le message »

Envoyé quand la personne n'a pas écrit au bot depuis plus de 24 h. Le bouton rouvre la conversation, et le bot envoie alors le rappel complet (montants, dates, lien de paiement), au seul destinataire de ce rappel.

### `invitation_destinataire` — Utility
```
Bonjour 👋 {{1}} vous a ajouté sur Kpoda pour recevoir les rappels de ses factures (électricité, eau, loyer…).

Kpoda ne vous demandera jamais d'argent ni de code.

Acceptez-vous de recevoir ces rappels ?
```
- Exemple pour `{{1}}` : `Awa`
- Boutons : **Réponse rapide** « Accepter », **Réponse rapide** « Refuser »

**`reponse_support`** (Utilitaire, français) : réponse d'un conseiller plus de 24 h après le dernier message du client
```
Bonjour 👋 Le service client de Kpoda a répondu à votre demande.

Touchez « Voir la réponse » pour la lire.
```
- Aucune variable : le contenu de la réponse n'est jamais dans le modèle.
- Bouton : **Réponse rapide** « Voir la réponse »
- Tant qu'il n'est pas validé, la réponse part par email (adresse vérifiée) ou attend sur la page Aide.

Tant qu'un modèle n'est pas validé, l'envoi échoue : la notification est notée en échec et réessayée (3 fois au plus en 24 h). Dans la fenêtre de 24 h, les messages partent en texte libre et n'ont pas besoin de modèle.

## 5. Passage du numéro de test au numéro définitif

1. **Choisir le numéro** : une ligne qui n'a **jamais** été utilisée avec l'application WhatsApp (sinon, supprimer d'abord le compte WhatsApp de cette ligne). Elle doit pouvoir recevoir un SMS ou un appel pour le code.
2. WhatsApp Manager › Numéros de téléphone › **Ajouter** : nom affiché « Kpoda » (validé par Meta), catégorie, code de vérification.
3. **Méthode de paiement** sur le WABA (les modèles sont facturés).
4. Dans `.env` : nouveaux `WA_PHONE_NUMBER_ID` et `WA_BUSINESS_NUMBER`. Le jeton, le secret et le webhook ne changent pas.
5. **Les modèles sont liés au WABA**, pas au numéro : pas besoin de les soumettre à nouveau.
6. Relancer le site et le worker, puis refaire le test du point 3.3 et une connexion « Continuer avec WhatsApp ».
7. Surveiller la **note de qualité** du numéro et sa **limite d'envoi** (WhatsApp Manager › Aperçu) pendant les premières semaines.

## 6. Garde-fous déjà en place

- Pays autorisés (`ALLOWED_PHONE_COUNTRIES`, `229` au départ) : vérifiés à l'inscription, à l'ajout d'un proche, **et à chaque envoi**.
- Plafonds : 30 messages entrants / min / numéro ; 20 modèles / jour / compte (proches compris) ; 5 invitations de proches / jour.
- STOP respecté immédiatement ; aucun message entre 20 h et 8 h.
- `WHATSAPP_ENABLED=false` coupe tout proprement (les rappels partent par email).
