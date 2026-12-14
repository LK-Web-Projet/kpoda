/**
 * Outils communs aux actions de l'espace client (documentation/idéé.md, section 12.5).
 *
 * Ordre de chaque action : session (+ conditions acceptées) → limite de débit par session →
 * validation → cas d'usage du noyau (qui contrôle l'autorisation et appelle track()).
 * Les erreurs prévues (DomainError) donnent un message en français simple ; les autres sont
 * journalisées et remplacées par un message générique.
 */
import "server-only";
import { unstable_rethrow } from "next/navigation";
import { isDomainError } from "@/core/errors";
import { enforce } from "@/core/security";
import type { ServiceChoice } from "@/core/use-cases";
import { logger } from "@/lib/logger";
import { requireMember } from "@/server/auth/session";
import { serviceDeps } from "@/server/services/deps";

/** État renvoyé à un formulaire (useActionState). */
export type ActionState = {
  readonly error?: string;
  /** Champ en faute, pour placer le message au bon endroit. */
  readonly field?: string;
  /** Message de réussite (« Enregistré »). */
  readonly ok?: string;
} | null;

export const GENERIC_ERROR = "Un problème est survenu. Réessayez dans un instant.";

const log = logger.child({ module: "actions" });

/** Session valide, conditions acceptées, et pas plus de 60 actions par minute. */
export async function memberSession() {
  const session = await requireMember();
  await enforce(serviceDeps().rateLimits, [["serverActionsPerSessionMinute", session.sessionId]], new Date());
  return session;
}

/** Erreur → message pour le formulaire. Les redirections de Next.js (session expirée…) passent. */
export function toActionState(error: unknown, context: string): ActionState {
  unstable_rethrow(error);
  if (isDomainError(error)) {
    return { error: error.userMessage, field: "field" in error ? (error.field as string | undefined) : undefined };
  }
  log.error(`Action « ${context} » : erreur inattendue`, { error: error instanceof Error ? error.message : String(error) });
  return { error: GENERIC_ERROR };
}

/** Valeur texte d'un formulaire, ou undefined (champ absent ou fichier). */
export function text(formData: FormData, name: string, max = 200): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" ? value.slice(0, max) : undefined;
}

/** Services à partager (ServiceChoice) : « Tous » (aussi quand le choix n'est pas affiché), ou les cases cochées ; null : identifiant mal formé. */
export function servicesFrom(formData: FormData): ServiceChoice | null {
  if (formData.get("services") !== "some") return "all";
  const ids = formData.getAll("serviceId").slice(0, 100);
  return ids.every((id): id is string => typeof id === "string" && /^[a-z0-9]{10,40}$/.test(id)) ? ids : null;
}

/** Identifiant interne (cuid) reçu d'un formulaire : forme stricte, sinon null. */
export function idFrom(formData: FormData, name: string): string | null {
  const value = formData.get(name);
  return typeof value === "string" && /^[a-z0-9]{10,40}$/.test(value) ? value : null;
}
