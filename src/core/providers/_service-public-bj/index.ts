/**
 * Base commune aux fournisseurs servis par service-public.bj (SBEE postpayé, SONEB).
 * Documentation : documentation/idéé.md, sections 3 et 7.3.
 *
 * Réponses constatées (décembre 2026, références fictives) :
 * - 200 { result: [...] }                                   → factures (soldées ou non)
 * - 200 { result: [], error: { code: "SUBSCRIBER_NOT_EXIST" } } → référence inconnue
 * - 200 { result: [], error: { code: "SUBSCRIBER_HAS_NO_BILLS" } } → rien à payer (toutes réglées)
 * - 400 { code: "INVALID_SUBSCRIBER" }                      → référence refusée (format)
 * SONEB renvoie des clés en minuscules et des nombres ; SBEE des clés en MAJUSCULES et du texte.
 *
 * Ce qui ne se devine pas (n° de facture, référence, montants, forme de la réponse) : ProviderFormatError,
 * on ne touche à rien plutôt que de conclure à tort qu'une facture est réglée.
 * Ce qui est secondaire (date limite, période) : la facture est gardée sans cette information, et un
 * avertissement est noté pour l'équipe (FetchResult.warnings).
 */
import { InvalidReferenceError, ProviderFormatError, ProviderUnavailableError } from "@/core/errors";
import type {
  FetchResult,
  HttpResult,
  Identifiers,
  NormalizedDue,
  ProviderCategory,
  ProviderDefinition,
  ProviderFieldHelp,
} from "../contract";

export const SERVICE_PUBLIC_BJ_API = "https://soneb-api.service-public.bj";

/** 12 chiffres + 2 lettres (les minuscules sont acceptées par l'API : on normalise en majuscules). */
export const SERVICE_PUBLIC_BJ_REFERENCE = /^\d{12}[A-Z]{2}$/;

/** Champs portant une donnée personnelle : jamais conservés dans Due.raw (non chiffré). */
const PERSONAL_KEYS = new Set(["nomaab", "refeab"]);

const MONTHS = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
] as const;

export type ServicePublicBJOptions = {
  readonly code: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly icon: string;
  readonly category: Extract<ProviderCategory, "electricity" | "water">;
  /** Chemin de l'API : "/sbee/postpaid/bill". */
  readonly path: string;
  /** Page officielle (pas de préremplissage possible : la référence est affichée avec « Copier »). */
  readonly paymentUrl: string;
  readonly defaultSortOrder: number;
  /** Où lire la référence sur la facture, après « 12 chiffres + 2 lettres, » (formulaire et bot). */
  readonly whereOnBill: string;
  readonly help: ProviderFieldHelp;
};

export function servicePublicBJ(opts: ServicePublicBJOptions): ProviderDefinition {
  return {
    code: opts.code,
    label: opts.label,
    shortLabel: opts.shortLabel,
    icon: opts.icon,
    category: opts.category,
    kind: "BILLS",
    version: "1.1.0",
    defaultSortOrder: opts.defaultSortOrder,
    fields: [
      {
        key: "reference",
        label: "Référence abonné",
        hint: `12 chiffres + 2 lettres, ${opts.whereOnBill}`,
        example: "123456789012AB",
        help: opts.help,
        pattern: SERVICE_PUBLIC_BJ_REFERENCE,
        maxLength: 14,
        // Recopiée telle qu'imprimée : « 0000.111.2222.3.X.X » (points, espaces), nettoyée par normalize.
        inputMaxLength: 24,
        normalize: (v) => v.replace(/[\s.-]+/g, "").toUpperCase(),
        uppercase: true,
        botQuestion: `Envoyez-moi votre référence ${opts.shortLabel} (12 chiffres + 2 lettres, ${opts.whereOnBill}) ${opts.icon}`,
      },
    ],
    referenceKey: (ids) => requireReference(ids),
    paymentLink: () => opts.paymentUrl,
    reminders: { daysBefore: [3] },

    async fetch(ids, ctx) {
      const reference = requireReference(ids);
      const url = `${SERVICE_PUBLIC_BJ_API}${opts.path}?subscriber=${encodeURIComponent(reference)}`;
      return interpretResponse(opts, reference, await ctx.http(url));
    },
  };
}

function requireReference(ids: Identifiers): string {
  const reference = ids.reference;
  if (!reference || !SERVICE_PUBLIC_BJ_REFERENCE.test(reference)) {
    // parseIdentifiers() doit avoir été appelé avant : c'est une erreur de programmation.
    throw new TypeError("Référence non normalisée : appeler parseIdentifiers() d'abord.");
  }
  return reference;
}

type Labels = Pick<ServicePublicBJOptions, "code" | "shortLabel">;

/** Traduit une réponse brute de l'API en résultat normalisé (exportée pour les tests). */
export function interpretResponse(opts: Labels, reference: string, res: HttpResult): FetchResult {
  const { code } = opts;
  if (res.status === 429 || res.status >= 500) throw new ProviderUnavailableError(code, `HTTP ${res.status}`);

  const body = parseJson(code, res.body);

  if (res.status === 400) {
    if (isObject(body) && body.code === "INVALID_SUBSCRIBER") {
      throw new InvalidReferenceError(code, opts.shortLabel, "rejected");
    }
    throw new ProviderFormatError(code, "HTTP 400 sans code connu");
  }
  if (res.status !== 200) throw new ProviderFormatError(code, `HTTP ${res.status}`);
  if (!isObject(body) || !Array.isArray(body.result)) throw new ProviderFormatError(code, "champ result absent");

  if (body.error !== undefined && body.error !== null) {
    const errorCode = isObject(body.error) ? body.error.code : undefined;
    if (errorCode === "SUBSCRIBER_NOT_EXIST") throw new InvalidReferenceError(code, opts.shortLabel, "not_found");
    // Toutes les factures sont réglées : l'API répond par ce code au lieu d'une liste vide
    // (constaté sur SBEE le 2026-12-08). Ce n'est pas une panne : il n'y a rien à payer, et les
    // échéances encore ouvertes chez nous passeront « réglées ». Seulement avec une liste vide.
    if (errorCode === "SUBSCRIBER_HAS_NO_BILLS" && body.result.length === 0) return { dues: [] };
    throw new ProviderFormatError(code, `erreur inconnue : ${typeof errorCode === "string" ? errorCode : "?"}`);
  }

  const seen = new Set<string>();
  const dues: NormalizedDue[] = [];
  const warnings = new Set<string>();
  let holderName: string | undefined;
  for (const item of body.result) {
    const { due, holder } = normalizeItem(code, reference, item, warnings);
    holderName ??= holder;
    if (seen.has(due.externalId)) continue; // même facture répétée : on la garde une fois
    seen.add(due.externalId);
    if ((due.balance ?? 0) > 0) dues.push(due);
  }
  return { holderName, dues, ...(warnings.size > 0 ? { warnings: [...warnings] } : {}) };
}

function normalizeItem(
  code: string,
  reference: string,
  item: unknown,
  warnings: Set<string>,
): { due: NormalizedDue; holder?: string } {
  if (!isObject(item)) throw new ProviderFormatError(code, "facture qui n'est pas un objet");
  const f = new Map(Object.entries(item).map(([k, v]) => [k.toLowerCase(), v]));

  const externalId = typeof f.get("piecab") === "string" ? (f.get("piecab") as string).trim() : "";
  if (!/^[A-Z0-9-]{4,40}$/i.test(externalId)) throw new ProviderFormatError(code, "n° de facture (piecab) invalide");

  // La facture doit appartenir à la référence demandée : sinon, on n'affiche rien plutôt
  // que de montrer la facture de quelqu'un d'autre.
  const refeab = f.get("refeab");
  if (refeab !== undefined && String(refeab).trim().toUpperCase() !== reference) {
    throw new ProviderFormatError(code, "facture d'une autre référence");
  }

  // Période AAAAMM : sert seulement au titre. Illisible, la facture porte son numéro.
  const period = parseDigits(f.get("periab"), 6);
  const year = Number(period?.slice(0, 4));
  const month = Number(period?.slice(4, 6));
  const periodStart = period ? utcDate(year, month, 1) : undefined;
  if (!periodStart) warnings.add(`période (periab) illisible : « ${String(f.get("periab") ?? "").slice(0, 20)} »`);

  const amount = parseAmount(f.get("montab"));
  const balance = parseAmount(f.get("soldab"));
  if (amount === null || balance === null) throw new ProviderFormatError(code, "montant (montab/soldab) invalide");

  const dueDate = parseDueDate(f.get("dtliab"), warnings);

  const raw = Object.fromEntries(Object.entries(item).filter(([k]) => !PERSONAL_KEYS.has(k.toLowerCase())));

  return {
    due: {
      externalId,
      type: "BILL",
      title: periodStart ? billTitle(year, month) : `Facture n° ${externalId}`,
      periodStart,
      amount,
      balance,
      dueDate,
      raw,
    },
    holder: cleanHolderName(f.get("nomaab")),
  };
}

/** « Facture d'octobre 2026 », « Facture de mars 2026 ». */
export function billTitle(year: number, month: number): string {
  const name = MONTHS[month - 1] ?? "";
  return `Facture ${/^[aeiouéè]/.test(name) ? "d'" : "de "}${name} ${year}`;
}

/** Nom du titulaire nettoyé : espaces superflus et caractères de contrôle retirés. */
export function cleanHolderName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return cleaned === "" ? undefined : cleaned;
}

/** Entier positif ou nul, en nombre (SONEB) ou en texte (SBEE). */
function parseAmount(value: unknown): number | null {
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 ? value : null;
  if (typeof value === "string" && /^\d{1,12}$/.test(value.trim())) return Number(value.trim());
  return null;
}

function parseDigits(value: unknown, length: number): string | null {
  const text = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  return trimmed.length === length && /^\d+$/.test(trimmed) ? trimmed : null;
}

/**
 * Date limite AAAAMMJJ. La facture du mois paraît souvent AVANT sa date limite (vide ou 0, constaté sur
 * SONEB le 2026-12-13) : elle s'affiche alors sans date, qui sera complétée à une prochaine vérification.
 * Une date écrite autrement ne bloque pas non plus la facture, mais l'équipe en est avertie.
 */
function parseDueDate(value: unknown, warnings: Set<string>): Date | undefined {
  const text = value === undefined || value === null ? "" : String(value).trim();
  if (/^(0*|9{8})$/.test(text)) return undefined;
  const digits = parseDigits(value, 8);
  const date = digits ? utcDate(Number(digits.slice(0, 4)), Number(digits.slice(4, 6)), Number(digits.slice(6, 8))) : undefined;
  if (!date) warnings.add(`date limite (dtliab) illisible : « ${text.slice(0, 20)} »`);
  return date;
}

/** Date UTC à minuit, ou undefined si elle n'existe pas (ex. 31 février). */
function utcDate(year: number, month: number, day: number): Date | undefined {
  if (year < 2000 || year > 2100) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date
    : undefined;
}

function parseJson(code: string, body: string): unknown {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new ProviderFormatError(code, "réponse qui n'est pas du JSON");
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
