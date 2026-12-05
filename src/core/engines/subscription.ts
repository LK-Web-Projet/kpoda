/**
 * Moteur SUBSCRIPTION (Canal+, box internet…) : documentation/idéé.md, section 9.2.
 * Premier fournisseur : CanalBox (src/core/providers/canalbox). « Abonnement » (saisi à la
 * main) reste une échéance manuelle (moteur MANUAL).
 *
 * L'état du compte porte `expiresAt`. Une échéance RENEWAL « renew-AAAA-MM-JJ » est ouverte
 * pour chaque date d'expiration :
 * - la date avance → l'ancienne est réglée (renewed), la nouvelle est ouverte ;
 * - la date est dépassée sans renouvellement → EXPIRED (expired).
 */
import { calendarDaysFrom, DEFAULT_TIMEZONE } from "../format/date";
import { type EngineResult, isOpen, isoDay, type LocalDue, resultBuilder } from "./types";

/** État d'un abonnement, tel qu'affiché (ServiceAccount.state, ou résultat d'une vérification). */
export type SubscriptionInfo = {
  readonly expiresAt: Date;
  /** Connexion active chez le fournisseur ; null si inconnu. */
  readonly active: boolean | null;
  readonly formula: string | null;
  readonly speed: string | null;
  /** Prix d'un mois de la formule actuelle, en FCFA. */
  readonly amount: number | null;
  readonly freeDays: number | null;
};

const textOrNull = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);
const intOrNull = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null);

/**
 * Lit l'état d'un abonnement. En base (JSON), la date de fin est une chaîne ISO ;
 * juste après une vérification, c'est une Date. Sans date de fin valide : null.
 */
export function readSubscriptionState(state: Readonly<Record<string, unknown>> | null | undefined): SubscriptionInfo | null {
  const raw = state?.expiresAt;
  const expiresAt = raw instanceof Date ? raw : typeof raw === "string" ? new Date(raw) : null;
  if (!state || !expiresAt || Number.isNaN(expiresAt.getTime())) return null;
  return {
    expiresAt,
    active: typeof state.active === "boolean" ? state.active : null,
    formula: textOrNull(state.formula),
    speed: textOrNull(state.speed),
    amount: intOrNull(state.amount),
    freeDays: intOrNull(state.freeDays),
  };
}

export const renewalExternalId = (expiresAt: Date) => `renew-${expiresAt.toISOString().slice(0, 10)}`;

export function diffSubscription(
  local: readonly LocalDue[],
  state: { readonly expiresAt: Date; readonly amount?: number; readonly title?: string },
  now: Date,
  timeZone = DEFAULT_TIMEZONE,
): EngineResult {
  const out = resultBuilder();
  const currentId = renewalExternalId(state.expiresAt);
  const current = local.find((d) => d.externalId === currentId);

  for (const due of local) {
    if (due.type !== "RENEWAL" || due.externalId === currentId) continue;
    if (isOpen(due.status) || due.status === "EXPIRED") {
      out.update(due.externalId, { status: "SETTLED", settledAt: now, settledBy: "api", balance: 0 });
      out.event({
        externalId: due.externalId,
        type: "renewed",
        before: { expiresAt: isoDay(due.dueDate) },
        after: { expiresAt: isoDay(state.expiresAt) },
      });
    }
  }

  const expired = calendarDaysFrom(now, state.expiresAt, timeZone) < 0;
  if (!current) {
    out.create({
      externalId: currentId,
      type: "RENEWAL",
      source: "api",
      status: "OPEN",
      title: state.title ?? "Renouvellement",
      amount: state.amount ?? null,
      balance: state.amount ?? null,
      dueDate: state.expiresAt,
      periodStart: null,
      periodEnd: null,
      data: null,
      raw: null,
    });
    out.event({ externalId: currentId, type: "appeared", before: null, after: { expiresAt: isoDay(state.expiresAt) } });
    if (expired) {
      out.update(currentId, { status: "EXPIRED" });
      out.event({ externalId: currentId, type: "expired", before: null, after: { expiresAt: isoDay(state.expiresAt) } });
    }
  } else if (expired && isOpen(current.status)) {
    out.update(currentId, { status: "EXPIRED" });
    out.event({ externalId: currentId, type: "expired", before: null, after: { expiresAt: isoDay(state.expiresAt) } });
  } else {
    // Formule changée (Start → Premium) avant le paiement : le montant à payer suit.
    const patch: { lastSeenAt: Date; amount?: number; balance?: number; title?: string } = { lastSeenAt: now };
    if (isOpen(current.status) && state.amount !== undefined && state.amount !== current.amount) {
      patch.amount = state.amount;
      patch.balance = state.amount;
    }
    if (isOpen(current.status) && state.title !== undefined && state.title !== current.title) patch.title = state.title;
    out.update(currentId, patch);
  }
  return out.build();
}
