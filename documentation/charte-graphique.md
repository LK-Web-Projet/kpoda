# Kpoda – Charte graphique et principes d'interface

> Kpoda · développé par **lk.corp solution**
> Version 1.0 – 02/12/2026 · Propositions à valider (le logo viendra ensuite)
>
> Planche visuelle (les 3 palettes sur l'écran d'accueil, plus les états et catégories) : https://claude.ai/artifact/Uttts7CrsDFtEFJMs1GLMt
> Source de la planche : `design/palettes/project/`

---

## 1. Les principes avant les couleurs

Kpoda s'adresse à **tout le monde, y compris les personnes peu à l'aise avec le numérique**. Une interface « premium » ici, ce n'est pas une interface chargée : c'est une interface **calme, claire et rassurante**.

| Principe | En pratique |
|---|---|
| **Une action principale par écran** | Un seul bouton plein (couleur principale) ; les autres sont secondaires |
| **Le montant d'abord** | Le total à payer est l'élément le plus grand de l'accueil |
| **Jamais la couleur seule** | Chaque état combine **couleur + icône + mot** (« 🔴 En retard ») : lisible par les daltoniens et par ceux qui lisent peu |
| **Icônes partout** | Chaque service a son icône : sur le web, une icône Lucide dans une pastille colorée ; dans WhatsApp, l'emoji équivalent (💡 💧 📺 🌐 🏠 🎒 📌) |
| **Mots simples** | « compteur », « réglée », « avant le 07/12 » ; jamais « compte de service », « soldée », « échéance J-3 » |
| **Grandes cibles** | Boutons d'au moins 48 px de haut, espacés ; texte de 16 px minimum |
| **Lisible en plein soleil** | Contrastes ≥ 4,5:1 pour tout texte (vérifiés ci-dessous) |
| **Léger** | Peu d'images, pas d'animation lourde : beaucoup d'utilisateurs ont un téléphone d'entrée de gamme et une connexion faible |
| **Aide visuelle** | Photo d'une facture avec la référence entourée, à côté de chaque champ |
| **Rassurant** | Toujours afficher « Vérifié aujourd'hui à 06:12 » et la formulation prudente « détectée comme réglée » |

---

## 2. Couleurs à éviter comme couleur de marque

| Couleur | Pourquoi |
|---|---|
| Vert | C'est le vert de WhatsApp, et le vert est réservé à l'état « réglée » |
| Jaune | C'est le jaune de MTN (Mobile Money) |
| Bleu vif | C'est le bleu de Moov, et il est proche de la couleur « eau » |
| Rouge / orange | Réservés aux alertes (« en retard », « bientôt ») |

C'est pour ces raisons que les trois propositions s'appuient sur l'**indigo**, le **bleu nuit** ou le **violet**.

---

## 3. Trois propositions de palette

### Proposition A – « Indigo & Sable » ⭐ recommandée
*Confiance et sérieux (indigo), avec la chaleur d'un fond sable plutôt qu'un blanc clinique.*

| Rôle | Couleur | Hex | Contraste |
|---|---|---|---|
| Principale (boutons, liens, total) | Indigo | `#4338CA` | 7,9:1 sur blanc · 7,5:1 sur sable |
| Principale foncée (survol, en-tête) | Indigo nuit | `#312E81` | 11,4:1 sur blanc |
| Principale claire (fonds de sélection) | Indigo brume | `#EEF2FF` | — |
| Fond de page | Sable | `#FBF8F3` | — |
| Cartes | Blanc | `#FFFFFF` | — |
| Texte | Encre | `#1C1917` | 16,5:1 sur sable |
| Texte secondaire | Pierre | `#57534E` | 7,2:1 sur sable |
| Bordures | Lin | `#E7E5E4` | — |

### Proposition B – « Nuit & Or »
*Haut de gamme, proche de l'univers bancaire. L'or donne une touche premium.*

| Rôle | Couleur | Hex | Contraste |
|---|---|---|---|
| Principale | Bleu nuit | `#0F1E3D` | 16,5:1 sur blanc |
| Accent (logo, badge premium, détails) | Or | `#E2B04A` sur nuit · `#B8862B` en décor | 8,3:1 sur nuit · ⚠️ 3,2:1 sur blanc |
| Principale claire | Brume | `#EEF1F7` | — |
| Fond de page | Ivoire | `#FAFAF7` | — |
| Texte / secondaire | `#0F172A` / `#475569` | | |

⚠️ L'or **ne doit jamais servir de texte sur fond clair**. Il est réservé aux fonds sombres et à la décoration, et il est assez proche de l'orange d'alerte.

### Proposition C – « Violet royal »
*Moderne, jeune et très reconnaissable : aucun acteur local n'utilise cette couleur.*

| Rôle | Couleur | Hex | Contraste |
|---|---|---|---|
| Principale | Violet | `#6D28D9` | 7,1:1 sur blanc |
| Principale foncée | Violet profond | `#5B21B6` | 9,0:1 sur blanc |
| Principale claire | Lavande | `#F5F3FF` | — |
| Fond de page | Gris chaud | `#FAFAF9` | — |
| Texte / secondaire | `#1C1917` / `#57534E` | | |

⚠️ Avec cette palette, la catégorie « TV » (violette) passe en **rose framboise** pour ne pas se confondre avec la marque.

### Comparaison

| | A – Indigo & Sable | B – Nuit & Or | C – Violet royal |
|---|---|---|---|
| Confiance / sérieux | ★★★ | ★★★ | ★★ |
| Chaleur / proximité | ★★★ | ★ | ★★ |
| Originalité | ★★ | ★★ | ★★★ |
| Lisibilité des états | ★★★ | ★★★ | ★★★ |
| Risque de confusion | Faible | Or ≈ orange d'alerte | Violet ≈ catégorie TV |

---

## 4. Couleurs d'état (communes aux trois palettes, non négociables)

| État | Texte | Fond | Contraste | Icône | Mot |
|---|---|---|---|---|---|
| Réglée | `#15803D` | `#DCFCE7` | 4,6:1 | ✅ / 🟢 | « Réglée » |
| À payer (normal) | couleur principale | principale claire | ≥ 7:1 | 🧾 | « À payer » |
| Bientôt (≤ 3 jours) | `#C2410C` | `#FFEDD5` | 4,5:1 | 🟠 | « Dans 3 jours » |
| En retard | `#B91C1C` | `#FEE2E2` | 5,3:1 | 🔴 / ⚠️ | « En retard » |
| Expiré (abonnement) | `#B91C1C` | `#FEE2E2` | 5,3:1 | ⛔ | « Expiré » |
| Indisponible (API) | `#57534E` | `#F5F5F4` | ≥ 7:1 | ⏳ | « Vérification impossible, nouvel essai bientôt » |

---

## 5. Couleurs par catégorie de service

Utilisées uniquement pour la **pastille d'icône** des cartes. Elles ne colorent jamais un montant ni un état.

| Catégorie | Emoji | Texte | Fond | Contraste |
|---|---|---|---|---|
| Électricité | 💡 | `#854D0E` | `#FEF9C3` | 6,4:1 |
| Eau | 💧 | `#075985` | `#E0F2FE` | 6,6:1 |
| TV | 📺 | `#6B21A8` | `#F3E8FF` | 7,4:1 |
| Internet | 🌐 | `#115E59` | `#CCFBF1` | 6,7:1 |
| Logement | 🏠 | `#334155` | `#F1F5F9` | 9,5:1 |
| École | 🎒 | `#9D174D` | `#FCE7F3` | 6,7:1 |
| Autre | 📌 | `#334155` | `#F1F5F9` | 9,5:1 |

---

## 6. Typographie

| Usage | Police | Taille mobile | Graisse |
|---|---|---|---|
| Total à payer | Plus Jakarta Sans | 36–40 px | 800 |
| Titres de page | Plus Jakarta Sans | 24 px | 700 |
| Titres de carte, montants de carte | Plus Jakarta Sans | 18 px | 700 |
| Texte courant | Inter | **16 px minimum** | 400 / 500 |
| Texte secondaire | Inter | 14 px (jamais moins) | 500 |
| Boutons | Inter | 16 px | 600 |

- Montants en **chiffres tabulaires** (`font-variant-numeric: tabular-nums`) et espace fine pour les milliers : `94 826 FCFA`.
- Dates courtes et familières : « avant le 07/12 », « dans 3 jours », « aujourd'hui à 06:12 ».

---

## 7. Formes, espacements, composants

| Élément | Valeur |
|---|---|
| Arrondi des cartes | 16 px |
| Arrondi des boutons et champs | 12 px |
| Hauteur des boutons | 48 px (52 px pour l'action principale) |
| Ombre des cartes | Très douce : `0 1px 2px rgb(0 0 0 / .04), 0 4px 12px rgb(0 0 0 / .04)` |
| Espacement de base | Grille de 4 px ; 16 px de marge latérale sur mobile |
| Navigation mobile | Barre du bas à 4 onglets, avec un bouton central ➕ en couleur principale |
| Icônes d'interface | Lucide (fourni avec shadcn/ui), trait de 2 px |

### Composants propres à Kpoda (`src/components/kpoda/`)
- **`TotalCard`** : total à payer, nombre de retards, bouton « Recevoir sur WhatsApp ».
- **`ServiceCard`** : pastille de catégorie, nom, libellé, montant, badge d'état, action rapide (Payer / J'ai payé).
- **`StatusBadge`** : couleur + icône + mot, toujours les trois.
- **`Amount`** : formatage FCFA, tailles prédéfinies.
- **`ProviderTile`** : grande tuile de choix de service (inscription et ajout).
- **`FieldWithHelp`** : champ + photo d'aide dépliable.
- **`SyncStamp`** : « Vérifié aujourd'hui à 06:12 » + bouton 🔄.
- **`BottomNav`**.

---

## 8. Variables de thème (proposition A, Tailwind v4 / shadcn)

```css
@theme {
  --color-brand-50:  #EEF2FF;
  --color-brand-600: #4338CA;
  --color-brand-800: #312E81;
  --color-sand:      #FBF8F3;
  --color-ink:       #1C1917;
  --color-ink-soft:  #57534E;
  --color-line:      #E7E5E4;

  --color-ok:        #15803D;  --color-ok-bg:     #DCFCE7;
  --color-soon:      #C2410C;  --color-soon-bg:   #FFEDD5;
  --color-late:      #B91C1C;  --color-late-bg:   #FEE2E2;

  --color-cat-electricity: #854D0E; --color-cat-electricity-bg: #FEF9C3;
  --color-cat-water:       #075985; --color-cat-water-bg:       #E0F2FE;
  --color-cat-tv:          #6B21A8; --color-cat-tv-bg:          #F3E8FF;
  --color-cat-internet:    #115E59; --color-cat-internet-bg:    #CCFBF1;
  --color-cat-housing:     #334155; --color-cat-housing-bg:     #F1F5F9;
  --color-cat-school:      #9D174D; --color-cat-school-bg:      #FCE7F3;

  --radius-card: 16px;
  --radius-control: 12px;
  --font-display: "Plus Jakarta Sans", system-ui, sans-serif;
  --font-sans: "Inter", system-ui, sans-serif;
}
```

Les variables shadcn (`--primary`, `--background`, `--card`…) pointent vers ces valeurs. Changer de palette revient à modifier ce seul bloc. Le mode sombre pourra être ajouté plus tard au même endroit.

---

## 9. Ton et style des messages WhatsApp

- **Tutoiement ou vouvoiement ?** Vouvoiement, chaleureux : « Bonjour Jean 👋 ».
- **Une idée par message**, 4 à 6 lignes au maximum, puis des boutons.
- **Le même emoji pour un même service** que sur le web (💡 SBEE, 💧 SONEB, 🏠 Loyer…).
- **États** : 🟢 réglée · 🟠 bientôt · 🔴 en retard (comme sur le web).
- **Toujours une suite proposée** : chaque message se termine par 1 à 3 boutons (« Payer », « Mes factures », « Menu »).
- **Jamais de reproche** : « Votre facture est en retard » plutôt que « Vous n'avez pas payé ».
- **Signature discrète** dans l'aide et le message d'accueil : « Kpoda, par lk.corp solution ».

---

## 10. À décider

- [ ] Choix de la palette : A, B ou C
- [ ] Logo (après le choix de la palette) : symbole simple, lisible en 32 px, utilisable comme photo de profil WhatsApp Business
- [ ] Photos d'aide : une facture SBEE et une facture SONEB anonymisées, avec la référence entourée
