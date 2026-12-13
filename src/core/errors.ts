/**
 * Erreurs métier typées. Chacune porte :
 * - un `code` stable (journaux, tests, traduction en réponse HTTP ou en message du bot) ;
 * - un `userMessage` en français simple, montrable tel quel à l'utilisateur,
 *   qui ne révèle jamais d'information sur un autre compte.
 * Le `message` technique, lui, reste dans les journaux.
 */

export type DomainErrorCode =
  | "VALIDATION"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "BLOCKED"
  | "AUTH"
  | "PROVIDER_UNAVAILABLE"
  | "PROVIDER_FORMAT"
  | "INVALID_REFERENCE";

export abstract class DomainError extends Error {
  abstract readonly code: DomainErrorCode;
  abstract readonly userMessage: string;
}

export class ValidationError extends DomainError {
  override readonly name = "ValidationError";
  readonly code = "VALIDATION";
  constructor(
    readonly userMessage: string,
    readonly field?: string,
  ) {
    super(field ? `${userMessage} (champ : ${field})` : userMessage);
  }
}

/** Ressource absente, ou appartenant à quelqu'un d'autre : même réponse dans les deux cas. */
export class NotFoundError extends DomainError {
  override readonly name = "NotFoundError";
  readonly code = "NOT_FOUND";
  readonly userMessage = "Élément introuvable.";
  constructor(resource: string) {
    super(`Introuvable : ${resource}`);
  }
}

export class ForbiddenError extends DomainError {
  override readonly name = "ForbiddenError";
  readonly code = "FORBIDDEN";
  constructor(
    reason: string,
    readonly userMessage = "Vous n'avez pas accès à cette action.",
  ) {
    super(`Accès refusé : ${reason}`);
  }
}

export class ConflictError extends DomainError {
  override readonly name = "ConflictError";
  readonly code = "CONFLICT";
  constructor(
    readonly userMessage: string,
    detail: string,
  ) {
    super(`Conflit : ${detail}`);
  }
}

export class RateLimitedError extends DomainError {
  override readonly name = "RateLimitedError";
  readonly code = "RATE_LIMITED";
  readonly userMessage: string;
  constructor(
    readonly rule: string,
    readonly retryAfterSeconds: number,
  ) {
    super(`Limite atteinte : ${rule}`);
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    this.userMessage =
      minutes >= 60
        ? `Trop d'essais. Réessayez dans ${Math.ceil(minutes / 60)} h.`
        : `Trop d'essais. Réessayez dans ${minutes} minute${minutes > 1 ? "s" : ""}.`;
  }
}

export class BlockedError extends DomainError {
  override readonly name = "BlockedError";
  readonly code = "BLOCKED";
  readonly userMessage = "Cette action n'est pas possible pour le moment. Contactez le service client si besoin.";
  constructor(type: string) {
    super(`Identité bloquée : ${type}`);
  }
}

/**
 * Échec d'une preuve de connexion (code faux ou expiré, lien WhatsApp périmé, compte Google non vérifié).
 * Le message reste générique : il ne dit jamais si un compte existe pour cette adresse ou ce numéro.
 */
export class AuthError extends DomainError {
  override readonly name = "AuthError";
  readonly code = "AUTH";
  constructor(
    readonly reason: "invalid_code" | "expired" | "unverified_email" | "inactive_account" | "oauth_failed" | "signups_closed",
    readonly userMessage: string,
  ) {
    super(`Connexion refusée : ${reason}`);
  }
}

export class ProviderUnavailableError extends DomainError {
  override readonly name = "ProviderUnavailableError";
  readonly code = "PROVIDER_UNAVAILABLE";
  readonly userMessage = "Vérification impossible pour le moment. Nouvel essai bientôt.";
  constructor(providerCode: string, detail?: string) {
    super(`Fournisseur indisponible : ${providerCode}${detail ? ` (${detail})` : ""}`);
  }
}

/**
 * Le fournisseur a répondu, mais pas comme prévu (champ manquant, type changé, statut inconnu) :
 * on ne touche à rien et l'équipe est alertée. Pour l'utilisateur, c'est une indisponibilité.
 */
export class ProviderFormatError extends DomainError {
  override readonly name = "ProviderFormatError";
  readonly code = "PROVIDER_FORMAT";
  readonly userMessage = "Vérification impossible pour le moment. Nouvel essai bientôt.";
  constructor(
    readonly providerCode: string,
    detail: string,
  ) {
    super(`Réponse inattendue de ${providerCode} : ${detail}`);
  }
}

/** Référence inconnue du fournisseur (ou refusée par lui) : à corriger par la personne. */
export class InvalidReferenceError extends DomainError {
  override readonly name = "InvalidReferenceError";
  readonly code = "INVALID_REFERENCE";
  readonly userMessage: string;
  constructor(
    readonly providerCode: string,
    providerLabel: string,
    readonly reason: "not_found" | "rejected",
    /** Où la personne peut retrouver sa référence (« sur votre facture » par défaut). */
    where = "sur votre facture",
  ) {
    super(`Référence ${reason === "not_found" ? "inconnue" : "refusée"} par ${providerCode}`);
    this.userMessage = `Cette référence est introuvable chez ${providerLabel}. Vérifiez-la ${where}.`;
  }
}

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}
