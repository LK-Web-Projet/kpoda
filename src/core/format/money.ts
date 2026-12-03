/**
 * Montants en francs CFA (XOF, sans centimes), affichés comme dans la charte :
 * `94 826 FCFA`, avec une espace fine insécable entre les milliers
 * et une espace insécable avant « FCFA » (jamais de retour à la ligne au milieu).
 */

const THIN_NBSP = " ";
const NBSP = " ";

function groupThousands(digits: string): string {
  const groups: string[] = [];
  for (let end = digits.length; end > 0; end -= 3) {
    groups.unshift(digits.slice(Math.max(0, end - 3), end));
  }
  return groups.join(THIN_NBSP);
}

/** `94826` → `94 826` (arrondi à l'unité : le franc CFA n'a pas de centimes). */
export function formatAmount(amount: number): string {
  if (!Number.isFinite(amount)) throw new RangeError("Montant invalide.");
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? "-" : "";
  return sign + groupThousands(Math.abs(rounded).toString());
}

/** `94826` → `94 826 FCFA` */
export function formatFcfa(amount: number): string {
  return `${formatAmount(amount)}${NBSP}FCFA`;
}

const AMOUNT_NOISE = /[\s  .,']/g;
const CURRENCY_SUFFIX = /(f\s*cfa|fcfa|cfa|xof|f)$/i;

/**
 * Lit un montant saisi par une personne : « 94 826 », « 94.826 », « 94826 FCFA », « 15 000 F ».
 * Renvoie null si la saisie n'est pas un montant entier positif.
 */
export function parseAmount(input: string): number | null {
  const compact = input.trim().replace(CURRENCY_SUFFIX, "").replace(AMOUNT_NOISE, "");
  if (!/^[0-9]{1,12}$/.test(compact)) return null;
  const value = Number(compact);
  return Number.isSafeInteger(value) ? value : null;
}
