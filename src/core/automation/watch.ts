/**
 * Surveillance (tâches security-watch et provider-health ; securite.md, documentation/idéé.md section 10).
 *
 * Fonctions pures : à partir de comptages, elles disent s'il faut alerter l'équipe.
 * L'envoi de l'alerte (journal + WhatsApp au numéro d'astreinte) et la limite d'une alerte
 * par heure et par sujet sont faits par le worker.
 */
import type { AuditAction } from "../security";

/** Fenêtre observée par security-watch (lancée toutes les 5 minutes). */
export const SECURITY_WINDOW_MS = 15 * 60_000;

/** Seuils sur 15 minutes, toutes personnes confondues. */
export const SECURITY_THRESHOLDS = {
  "security.webhook_signature_invalid": 10,
  "security.otp_failed": 30,
  "security.login_refused": 30,
  "security.rate_limited": 50,
  "security.blocked": 5,
} as const satisfies Partial<Record<AuditAction, number>>;

export type WatchedAction = keyof typeof SECURITY_THRESHOLDS;
export const WATCHED_ACTIONS = Object.keys(SECURITY_THRESHOLDS) as WatchedAction[];

const LABELS: Record<WatchedAction, string> = {
  "security.webhook_signature_invalid": "signatures WhatsApp invalides (webhook)",
  "security.otp_failed": "codes de connexion erronés",
  "security.login_refused": "connexions refusées",
  "security.rate_limited": "limites de débit atteintes",
  "security.blocked": "identités bloquées",
};

export type Alert = { readonly key: string; readonly message: string };

export function securityAlerts(counts: Readonly<Partial<Record<WatchedAction, number>>>): Alert[] {
  return WATCHED_ACTIONS.flatMap((action) => {
    const count = counts[action] ?? 0;
    return count >= SECURITY_THRESHOLDS[action]
      ? [{ key: action, message: `${count} ${LABELS[action]} en 15 minutes (seuil : ${SECURITY_THRESHOLDS[action]}).` }]
      : [];
  });
}

/** provider-health : au-delà de 20 % d'échecs sur l'heure écoulée (au moins 5 appels), alerte. */
export const PROVIDER_FAILURE_RATE = 0.2;
export const PROVIDER_MIN_RUNS = 5;

export type ProviderRunStats = {
  readonly providerCode: string;
  readonly total: number;
  readonly failed: number;
  /** Réussies, mais avec une information secondaire illisible (FetchResult.warnings). */
  readonly warned: number;
};

export function providerAlerts(stats: readonly ProviderRunStats[]): Alert[] {
  const tooMany = (s: ProviderRunStats, count: number) => s.total >= PROVIDER_MIN_RUNS && count / s.total > PROVIDER_FAILURE_RATE;
  return stats.flatMap((s) => [
    ...(tooMany(s, s.failed)
      ? [{ key: `provider:${s.providerCode}`, message: `${s.providerCode} : ${s.failed} échecs sur ${s.total} vérifications en 1 heure.` }]
      : []),
    ...(tooMany(s, s.warned)
      ? [
          {
            key: `format:${s.providerCode}`,
            message: `${s.providerCode} : ${s.warned} vérifications sur ${s.total} avec une date ou une période illisible. Le fournisseur a peut-être changé son format : des rappels peuvent manquer.`,
          },
        ]
      : []),
  ]);
}
