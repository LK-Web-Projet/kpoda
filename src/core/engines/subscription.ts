/**
 * Moteur SUBSCRIPTION (Canal+, box internet…) : documentation/idéé.md, section 9.2.
 * PRÉPARÉ : aucun fournisseur automatique de cette famille n'existe encore. « Abonnement »
 * est aujourd'hui une échéance manuelle (moteur MANUAL).
 *
 * L'état du compte porte `expiresAt`. Une échéance RENEWAL « renew-AAAA-MM-JJ » est ouverte
 * pour chaque date d'expiration :
 * - la date avance → l'ancienne est réglée (renewed), la nouvelle est ouverte ;
 * - la date est dépassée sans renouvellement → EXPIRED (expired).
 */
import { calendarDaysFrom, DEFAULT_TIMEZONE } from "../format/date";
import { type EngineResult, isOpen, isoDay, type LocalDue, resultBuilder } from "./types";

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
    out.update(currentId, { lastSeenAt: now });
  }
  return out.build();
}
