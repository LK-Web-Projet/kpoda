/**
 * Contrat commun à tous les fournisseurs (documentation/idéé.md, section 7.2).
 *
 * Un fournisseur décrit :
 * - les champs à demander (ils génèrent le formulaire web ET les questions du bot) ;
 * - comment calculer sa clé de compte (referenceKey) ;
 * - pour les familles automatiques, comment lire ses échéances (fetch).
 *
 * Il ne connaît ni la base, ni les files, ni le réseau : il reçoit un `ctx.http` déjà limité
 * en débit et en durée (src/lib/providers/http.ts), ce qui le rend testable avec des
 * réponses enregistrées (fixtures).
 */
import { ValidationError } from "@/core/errors";

export type ProviderKind = "BILLS" | "SUBSCRIPTION" | "PREPAID" | "MANUAL";

export type ProviderCategory =
  | "electricity"
  | "water"
  | "tv"
  | "internet"
  | "subscription"
  | "housing"
  | "school"
  | "other";

/** Aide d'un champ : où trouver la valeur sur son document (formulaire web, page Aide). */
export type ProviderFieldHelp = {
  /** Où regarder, en une ou deux phrases simples. */
  readonly text: string;
  /** Ce qu'il ne faut pas confondre avec la bonne valeur (numéro de facture, n° de police…). */
  readonly caution?: string;
  /** Fin du lien d'aide : « Voir sur la box » ; par défaut « Voir sur une facture » (avec image). */
  readonly seeLabel?: string;
  /**
   * Document d'EXEMPLE (facture, box… ; données fictives, sans logo), la valeur encadrée en rouge.
   * Chemin dans public/aide ; dimensions réelles du fichier, pour réserver la place à l'affichage.
   */
  readonly image?: { readonly src: string; readonly width: number; readonly height: number; readonly alt: string };
};

export type ProviderField = {
  /** Clé dans les identifiants : "reference", "subscriberNumber", "name". */
  readonly key: string;
  /** Libellé du formulaire : « Référence abonné ». */
  readonly label: string;
  /** Aide courte sous le champ : « 12 chiffres + 2 lettres, case « Numéro d'abonné » de votre facture ». */
  readonly hint: string;
  /** Exemple FICTIF, au bon format (jamais une vraie référence). */
  readonly example?: string;
  /** « Où trouver ma référence ? » : explication, et facture d'exemple avec la valeur encadrée en rouge. */
  readonly help?: ProviderFieldHelp;
  /** Format attendu, vérifié APRÈS normalisation. */
  readonly pattern?: RegExp;
  readonly normalize?: (value: string) => string;
  /**
   * Lettres toujours en majuscules (références SBEE, SONEB) : le champ les affiche ainsi pendant
   * la saisie. L'enregistrement, lui, passe toujours par `normalize`. Jamais pour un code
   * sensible à la casse (CanalBox).
   */
  readonly uppercase?: boolean;
  /** Longueur maximale de la valeur APRÈS normalisation (vérifiée par parseField). */
  readonly maxLength?: number;
  /**
   * Longueur du champ de saisie, si l'on peut taper plus que la valeur finale : référence SBEE recopiée
   * avec ses points (19 caractères), lien CanalBox collé en entier. Par défaut : maxLength.
   */
  readonly inputMaxLength?: number;
  /** Peut rester vide : alors absent des identifiants. */
  readonly optional?: boolean;
  /** Réponses proposées, à toucher (site) ou à choisir dans une liste (bot, 9 au plus) ; on peut aussi écrire la sienne. */
  readonly suggestions?: readonly string[];
  /** Question posée par le bot WhatsApp. */
  readonly botQuestion: string;
};

export type Identifiers = Readonly<Record<string, string>>;

export type DueType = "BILL" | "RENEWAL" | "TOPUP" | "MANUAL";

/** Une échéance telle que lue chez le fournisseur, avant toute comparaison avec la base. */
export type NormalizedDue = {
  /** N° de facture, ou "renew-2027-01-15" : unique pour un compte. */
  readonly externalId: string;
  readonly type: DueType;
  readonly title?: string;
  readonly periodStart?: Date;
  readonly periodEnd?: Date;
  /** Montants en FCFA (XOF), entiers. */
  readonly amount?: number;
  readonly balance?: number;
  readonly dueDate?: Date;
  readonly data?: Readonly<Record<string, unknown>>;
  /** Réponse d'origine, SANS donnée personnelle : Due.raw n'est pas chiffré. */
  readonly raw?: unknown;
};

export type FetchResult = {
  /** Nom du titulaire, nettoyé (sera chiffré : ServiceAccount.holderName). */
  readonly holderName?: string;
  /** Propre au fournisseur : formule, date d'expiration, solde… */
  readonly state?: Readonly<Record<string, unknown>>;
  /** Pour BILLS : uniquement les factures NON soldées. */
  readonly dues: readonly NormalizedDue[];
  /** Informations secondaires illisibles (jamais un montant) : rien n'est bloqué, l'équipe est avertie. Sans donnée personnelle. */
  readonly warnings?: readonly string[];
};

/** Réponse HTTP déjà lue (taille bornée) : le fournisseur n'a pas à gérer le flux. */
export type HttpResult = {
  readonly status: number;
  readonly contentType: string | null;
  readonly body: string;
};

export type ProviderContext = {
  /**
   * GET limité en débit et en durée. Erreur réseau ou délai dépassé :
   * ProviderUnavailableError, déjà levée par cette fonction.
   */
  readonly http: (url: string) => Promise<HttpResult>;
  readonly now: () => Date;
};

export type ProviderDefinition = {
  /** "SBEE" : majuscules, chiffres et _ ; stocké dans Provider.code. */
  readonly code: string;
  /** « SBEE – Électricité » */
  readonly label: string;
  /** « SBEE » */
  readonly shortLabel: string;
  readonly kind: ProviderKind;
  readonly category: ProviderCategory;
  /** Emoji, utilisé aussi dans WhatsApp. */
  readonly icon: string;
  readonly fields: readonly ProviderField[];
  /** Clé canonique d'un compte (avant HMAC) : deux personnes qui suivent la même facture la partagent. */
  readonly referenceKey: (ids: Identifiers) => string;
  readonly fetch?: (ids: Identifiers, ctx: ProviderContext) => Promise<FetchResult>;
  /** Page officielle de paiement. */
  readonly paymentLink?: (ids: Identifiers) => string;
  readonly reminders?: { readonly daysBefore: readonly number[] };
  /** Ordre proposé à la première création en base ; ensuite réglé depuis l'administration. */
  readonly defaultSortOrder: number;
  /** Enregistrée dans SyncRun : à changer à chaque modification de `fetch`. */
  readonly version: string;
};

/** Aide au typage : `export const canalPlus = defineProvider({ … })`. */
export function defineProvider<const T extends ProviderDefinition>(definition: T): T {
  return definition;
}

const DEFAULT_MAX_LENGTH = 120;

/** Un champ rempli, vérifié et normalisé ; null : laissé vide, et il peut l'être. */
export function parseField(field: ProviderField, value: unknown): string | null {
  if (typeof value !== "string" || value.trim() === "") {
    if (field.optional) return null;
    throw new ValidationError(`${field.label} : à remplir.`, field.key);
  }
  const normalized = (field.normalize ? field.normalize(value) : value).trim();
  if (normalized.length > (field.maxLength ?? DEFAULT_MAX_LENGTH)) {
    throw new ValidationError(`${field.label} : trop long.`, field.key);
  }
  if (field.pattern && !field.pattern.test(normalized)) {
    throw new ValidationError(`${field.label} : format incorrect (${field.hint}).`, field.key);
  }
  return normalized === "" ? null : normalized;
}

/**
 * Vérifie et normalise les identifiants saisis (web ou WhatsApp) avant tout appel au fournisseur.
 * Les champs inconnus sont ignorés ; un champ manquant ou mal formé lève une ValidationError.
 */
export function parseIdentifiers(provider: ProviderDefinition, input: Readonly<Record<string, unknown>>): Identifiers {
  const ids: Record<string, string> = {};
  for (const field of provider.fields) {
    const value = parseField(field, Object.hasOwn(input, field.key) ? input[field.key] : undefined);
    if (value !== null) ids[field.key] = value;
  }
  return ids;
}

/** Peut-on lire ses échéances automatiquement ? (sinon : saisie manuelle) */
export function isAutomatic(provider: ProviderDefinition): provider is ProviderDefinition & {
  fetch: NonNullable<ProviderDefinition["fetch"]>;
} {
  return typeof provider.fetch === "function";
}
