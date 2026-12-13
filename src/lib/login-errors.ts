/**
 * Erreurs affichées sur /connexion après une redirection (?erreur=<code>).
 * Seuls des codes connus passent par l'adresse : jamais un texte libre, qu'un lien piégé
 * pourrait utiliser pour afficher un faux message sur le site.
 */
import { AuthError, BlockedError, isDomainError, RateLimitedError } from "@/core/errors";

export const LOGIN_ERRORS = {
  google_indisponible: "La connexion avec Google n'est pas encore disponible. Utilisez WhatsApp ou le code par email.",
  google_annule: "Connexion avec Google annulée.",
  whatsapp_indisponible: "La connexion avec WhatsApp est temporairement indisponible. Utilisez votre email ou Google.",
  google_echec: "La connexion avec Google n'a pas abouti. Réessayez.",
  email_non_verifie: "Votre adresse Google n'est pas vérifiée. Utilisez plutôt le code par email ou WhatsApp.",
  inscriptions_fermees: "Les inscriptions sont fermées pour le moment. Réessayez dans quelques jours.",
  compte_inactif: "Ce compte n'est pas accessible pour le moment. Contactez le service client.",
  trop_essais: "Trop d'essais. Réessayez un peu plus tard.",
  bloque: "Cette action n'est pas possible pour le moment. Contactez le service client si besoin.",
  erreur: "Un problème est survenu. Réessayez dans un instant.",
} as const;

export type LoginErrorCode = keyof typeof LOGIN_ERRORS;

export function loginErrorMessage(code: unknown): string | null {
  return typeof code === "string" && Object.hasOwn(LOGIN_ERRORS, code) ? LOGIN_ERRORS[code as LoginErrorCode] : null;
}

/** Erreur du noyau → code à mettre dans l'adresse. */
export function loginErrorCode(error: unknown, fallback: LoginErrorCode = "erreur"): LoginErrorCode {
  if (error instanceof RateLimitedError) return "trop_essais";
  if (error instanceof BlockedError) return "bloque";
  if (error instanceof AuthError) {
    if (error.reason === "unverified_email") return "email_non_verifie";
    if (error.reason === "inactive_account") return "compte_inactif";
    if (error.reason === "signups_closed") return "inscriptions_fermees";
  }
  return isDomainError(error) ? fallback : "erreur";
}
