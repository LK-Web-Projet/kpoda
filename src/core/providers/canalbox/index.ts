/**
 * CanalBox – Internet par fibre (famille SUBSCRIPTION : une date de fin, pas de facture).
 *
 * Il n'existe pas d'API publique : on lit la page de réabonnement, hébergée par la plateforme
 * de paiement pawaPay, `https://canalbox.ppay.link/<code>`. Le code (ex. « AB12cd34 ») est
 * propre à chaque box. La page porte toutes les informations dans une ligne de script :
 *
 *   <script>var globalData = {"user":{"status":"Active","endDate":"2027-01-01",…},…}</script>
 *
 * On extrait ce JSON (jamais exécuté), puis on le vérifie champ par champ.
 *
 * Réponses constatées (décembre 2026) :
 * - 200, page avec `var globalData = {…}`                      → abonnement
 * - 200, page avec `var errorType = "VERIFY_ERROR_WRONG_BOX_NO"` → code inconnu
 * Toute autre forme est une ProviderFormatError : rien n'est modifié et l'équipe est alertée.
 *
 * Données personnelles : la page donne aussi le NOM COMPLET du titulaire (currentAmount.accountName).
 * Il n'est jamais lu : seul le nom déjà masqué par CanalBox (user.name, « Awa K**** ») est gardé.
 * Le code donne accès à cette page (et au paiement) : il est chiffré en base comme toute
 * référence, et n'apparaît jamais dans un message WhatsApp ni dans les journaux.
 *
 * La date de fin ne change que lorsque l'abonné paie : une lecture par jour suffit
 * (rythme normal des synchronisations), en plus d'« Actualiser ».
 */
import { z } from "zod";
import { InvalidReferenceError, ProviderFormatError, ProviderUnavailableError } from "@/core/errors";
import { cleanHolderName } from "../_service-public-bj";
import { defineProvider, type FetchResult, type HttpResult, type Identifiers } from "../contract";

export const CANALBOX_PAGE = "https://canalbox.ppay.link";
const CODE = "CANALBOX";
const LABEL = "CanalBox";

/** Lettres et chiffres ; la casse est gardée telle que saisie (c'est celle du lien CanalBox). */
export const CANALBOX_CODE = /^[A-Za-z0-9]{6,12}$/;

/**
 * Accepte le code seul (« AB12cd34 ») ou le lien complet reçu de CanalBox
 * (« https://canalbox.ppay.link/AB12cd34 ») : on garde ce qui suit le dernier « / ».
 */
export function normalizeCanalBoxCode(value: string): string {
  const trimmed = value.trim().replace(/[?#].*$/, "").replace(/\/+$/, "");
  const last = trimmed.slice(trimmed.lastIndexOf("/") + 1);
  return last.replace(/[\s.-]+/g, "");
}

function requireCode(ids: Identifiers): string {
  const code = ids.reference;
  if (!code || !CANALBOX_CODE.test(code)) {
    throw new TypeError("Code CanalBox non normalisé : appeler parseIdentifiers() d'abord.");
  }
  return code;
}

export const canalBox = defineProvider({
  code: CODE,
  label: "CanalBox – Internet",
  shortLabel: LABEL,
  kind: "SUBSCRIPTION",
  category: "internet",
  icon: "🌐",
  version: "1.0.0",
  defaultSortOrder: 30,
  fields: [
    {
      key: "reference",
      // C'est le numéro de série de la box (CanalBox l'appelle ainsi) : au dos, après « ZTEG », et à la fin du lien de paiement.
      label: "Numéro de box",
      hint: "8 lettres et chiffres, au dos de votre box après « ZTEG », ou à la fin de votre lien CanalBox (canalbox.ppay.link/…). Vous pouvez coller le lien entier.",
      example: "AB12CD34",
      pattern: CANALBOX_CODE,
      maxLength: 12,
      // Le lien entier peut être collé (« https://canalbox.ppay.link/AB12cd34 ») : normalize garde le code.
      inputMaxLength: 120,
      normalize: normalizeCanalBoxCode,
      help: {
        text: "C'est le numéro de série de votre box. Retournez la box : sur l'étiquette, sous le 2e code-barres, recopiez les 8 caractères qui suivent « ZTEG ». C'est aussi le code à la fin du lien que vous utilisez pour payer (canalbox.ppay.link/…) : vous pouvez coller ce lien en entier.",
        caution: "Ne recopiez pas « ZTEG », seulement les 8 caractères qui suivent, exactement comme ils sont écrits.",
        seeLabel: "Voir sur la box",
        image: {
          src: "/aide/canalbox-reference.webp",
          width: 1200,
          height: 1156,
          alt: "Box d'exemple vue de dos : sur l'étiquette, le 2e code-barres et la ligne « N : ZTEG AB12CD34 » sont encadrés en rouge. En agrandi, « ZTEG » est barré et « AB12CD34 » encadré. En bas, le même code à la fin du lien canalbox.ppay.link/AB12CD34.",
        },
      },
      botQuestion:
        "Envoyez-moi le numéro de votre box CanalBox : 8 lettres et chiffres, au dos de la box après « ZTEG ». Vous pouvez aussi coller le lien canalbox.ppay.link/… que vous utilisez pour payer 🌐",
    },
  ],
  // Le même box, quelle que soit la casse saisie : deux personnes partagent le même compte.
  referenceKey: (ids) => requireCode(ids).toUpperCase(),
  // La page de réabonnement EST la page de paiement (Mobile Money), déjà remplie.
  paymentLink: (ids) => `${CANALBOX_PAGE}/${encodeURIComponent(requireCode(ids))}`,
  // Abonnement : J-7, J-3, J-1 et le jour J (documentation/idéé.md, section 9.2).
  reminders: { daysBefore: [7, 3, 1, 0] },

  async fetch(ids, ctx) {
    const code = requireCode(ids);
    return interpretCanalBoxPage(code, await ctx.http(`${CANALBOX_PAGE}/${encodeURIComponent(code)}`));
  },
});

// ───────────────────────────── Lecture de la page ─────────────────────────────

const amountSchema = z.union([z.number(), z.string()]);

/** Seuls les champs utiles sont lus ; les autres (dont accountName) sont ignorés. */
const globalDataSchema = z.object({
  user: z.object({
    status: z.string().optional(),
    previousOffer: z.string().max(60).optional(),
    name: z.string().max(120).optional(),
    endDate: z.string(),
    currentCurrency: z.string().optional(),
    boxNumber: z.string().max(60).optional(),
    freeDays: z.union([z.number(), z.string()]).optional(),
  }),
  offers: z
    .array(z.object({ price: amountSchema, name: z.string().max(60), description: z.string().max(60).optional() }))
    .optional(),
  currentAmount: z.object({ amount: amountSchema.optional() }).optional(),
});

const GLOBAL_DATA = /var\s+globalData\s*=/;
const ERROR_TYPE = /var\s+errorType\s*=/;

/** Valeur d'une déclaration `var <nom> = …` : jusqu'au « ; » de fin de ligne, ou jusqu'à `</script>`. */
function scriptValue(html: string, declaration: RegExp): string | null {
  const marker = html.search(declaration);
  if (marker === -1) return null;
  const start = html.indexOf("=", marker) + 1;
  const end = html.indexOf("</script>", start);
  if (end === -1) return null;
  const statement = html.slice(start, end).trim();
  // Le JSON tient sur une ligne : un « ; » suivi d'un retour à la ligne ne peut pas en faire partie.
  const semicolon = statement.search(/;[ \t]*\r?\n/);
  return (semicolon === -1 ? statement : statement.slice(0, semicolon)).replace(/;\s*$/, "").trim();
}

function parseAmount(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  if (typeof value === "string" && /^\d{1,9}$/.test(value.trim())) return Number(value.trim());
  return undefined;
}

/** « 2027-01-01 » → minuit UTC (même convention que les dates limites SBEE / SONEB). */
function parseEndDate(value: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return undefined;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < 2000 || year > 2100) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : undefined;
}

/** Traduit la page de réabonnement en résultat normalisé (exportée pour les tests). */
export function interpretCanalBoxPage(code: string, res: HttpResult): FetchResult {
  if (res.status === 429 || res.status >= 500) throw new ProviderUnavailableError(CODE, `HTTP ${res.status}`);
  if (res.status !== 200) throw new ProviderFormatError(CODE, `HTTP ${res.status}`);

  const errorType = scriptValue(res.body, ERROR_TYPE);
  if (errorType !== null) {
    if (errorType.includes("WRONG_BOX")) {
      throw new InvalidReferenceError(CODE, LABEL, "not_found", "au dos de votre box (les 8 caractères après « ZTEG ») ou à la fin de votre lien CanalBox");
    }
    throw new ProviderFormatError(CODE, `erreur inconnue : ${errorType.replace(/[^A-Z0-9_]/gi, "").slice(0, 60)}`);
  }

  const json = scriptValue(res.body, GLOBAL_DATA);
  if (json === null) throw new ProviderFormatError(CODE, "globalData absent de la page");
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new ProviderFormatError(CODE, "globalData n'est pas du JSON");
  }
  const parsed = globalDataSchema.safeParse(raw);
  if (!parsed.success) throw new ProviderFormatError(CODE, "globalData : champs inattendus");
  const { user, offers, currentAmount } = parsed.data;

  // La page doit être celle du box demandé (« ZTEG:AB12CD34 ») : sinon on n'affiche rien
  // plutôt que l'abonnement de quelqu'un d'autre.
  if (user.boxNumber !== undefined && !user.boxNumber.toUpperCase().endsWith(code.toUpperCase())) {
    throw new ProviderFormatError(CODE, "page d'un autre box");
  }
  if (user.currentCurrency !== undefined && user.currentCurrency !== "XOF") {
    throw new ProviderFormatError(CODE, "devise autre que le FCFA");
  }

  const expiresAt = parseEndDate(user.endDate);
  if (!expiresAt) throw new ProviderFormatError(CODE, "date de fin (endDate) invalide");

  const formula = user.previousOffer?.trim() || undefined;
  const offer = formula ? offers?.find((o) => o.name === formula) : undefined;
  // Prix d'un mois de la formule actuelle ; à défaut, celui de l'offre du même nom.
  const amount = parseAmount(currentAmount?.amount) ?? parseAmount(offer?.price);
  const active = user.status === "Active" ? true : user.status === "Inactive" ? false : null;
  const freeDays = parseAmount(user.freeDays);

  return {
    holderName: cleanHolderName(user.name),
    state: {
      expiresAt,
      ...(amount !== undefined ? { amount } : {}),
      title: formula ? `Réabonnement ${formula} (1 mois)` : "Réabonnement (1 mois)",
      ...(formula ? { formula } : {}),
      ...(offer?.description ? { speed: offer.description } : {}),
      active,
      ...(freeDays ? { freeDays } : {}),
    },
    dues: [],
  };
}
