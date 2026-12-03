/**
 * Consentements (documentation/donnees-et-ia.md ; table ConsentRecord, en ajout seul).
 *
 * Chaque choix est enregistré avec la version du texte affiché. Quand un texte change
 * (nouvelle version), l'acceptation est redemandée à la prochaine connexion.
 */
import { recordAudit, type AuditStore } from "../security";

/** Versions en vigueur des textes. Changer la version redemande l'acceptation à tous. */
export const CONSENT_VERSIONS = {
  terms: "2026-12",
  privacy: "2026-12",
  model_training: "2026-12",
} as const;

export type ConsentPurpose = "terms" | "privacy" | "analytics" | "model_training" | "marketing";

export type ConsentChoice = { readonly purpose: ConsentPurpose; readonly version: string; readonly granted: boolean };

export interface ConsentStore {
  /** Dernier choix enregistré pour chaque finalité demandée. */
  latest(userId: string, purposes: readonly ConsentPurpose[]): Promise<ConsentChoice[]>;
  append(userId: string, choices: readonly ConsentChoice[], channel: "web" | "whatsapp"): Promise<void>;
}

/** Vrai si les conditions ET la politique de confidentialité en vigueur sont acceptées. */
export async function hasAcceptedCurrentTerms(store: ConsentStore, userId: string): Promise<boolean> {
  const latest = await store.latest(userId, ["terms", "privacy"]);
  const ok = (purpose: "terms" | "privacy") =>
    latest.some((c) => c.purpose === purpose && c.granted && c.version === CONSENT_VERSIONS[purpose]);
  return ok("terms") && ok("privacy");
}

/** Acceptation à l'inscription : conditions + confidentialité (obligatoires), IA (facultatif, décoché par défaut). */
export async function acceptSignupConsents(
  deps: { consents: ConsentStore; audit: AuditStore },
  input: { userId: string; modelTraining: boolean; channel: "web" | "whatsapp" },
): Promise<void> {
  const choices: ConsentChoice[] = [
    { purpose: "terms", version: CONSENT_VERSIONS.terms, granted: true },
    { purpose: "privacy", version: CONSENT_VERSIONS.privacy, granted: true },
    { purpose: "model_training", version: CONSENT_VERSIONS.model_training, granted: input.modelTraining },
  ];
  await deps.consents.append(input.userId, choices, input.channel);
  await recordAudit(deps.audit, {
    action: "consent.update",
    actorType: "user",
    actorId: input.userId,
    metadata: Object.fromEntries(choices.map((c) => [c.purpose, `${c.version}:${c.granted ? "oui" : "non"}`])),
  });
}
