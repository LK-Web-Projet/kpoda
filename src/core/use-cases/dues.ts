/**
 * « J'ai payé » (web ou WhatsApp) : documentation/idéé.md, sections 9.1 et 9.3.
 *
 * - Échéance manuelle : réglée, c'est la seule façon de le savoir.
 * - Facture d'un fournisseur : réglée tout de suite pour la personne ; si le fournisseur la
 *   montre encore après USER_PAID_GRACE_DAYS jours, elle est rouverte (moteur BILLS).
 */
import { track } from "../analytics";
import { settleByUser } from "../engines/bills";
import { type EventSnapshot, isOpen, type LocalDue } from "../engines/types";
import { NotFoundError } from "../errors";
import { calendarDaysFrom } from "../format/date";
import { formatFcfa } from "../format/money";
import { assertOwn, dueView, type DueView, serviceView, type ServiceView } from "./services";
import { loadAccount } from "./sync";
import type { DueEventRecord, ServiceDeps, Via } from "./types";

export async function markDuePaid(
  deps: ServiceDeps,
  input: { userId: string; dueId: string; via: Via },
): Promise<{ alreadySettled: boolean }> {
  const due = await deps.store.getDue(input.dueId);
  const follow = due ? await deps.store.findFollowOf(input.userId, due.serviceAccountId) : null;
  // Échéance d'un compte que la personne ne suit pas : même réponse qu'une échéance inexistante.
  if (!due || !follow) throw new NotFoundError(`échéance ${input.dueId}`);
  // Service partagé : seule la personne à qui il est peut dire qu'il est payé.
  assertOwn(follow);
  if (!isOpen(due.status)) return { alreadySettled: true };

  const { provider } = await loadAccount(deps, due.serviceAccountId);
  const now = deps.now();
  await deps.store.applyChanges(due.serviceAccountId, settleByUser(due, now), {}, now);
  await track(
    deps.analytics,
    "due.settled",
    {
      provider: provider.code,
      amount: due.amount,
      daysLate: due.dueDate ? calendarDaysFrom(due.dueDate, now) : null,
      by: "user",
    },
    { source: input.via, userId: input.userId, now },
  );
  return { alreadySettled: false };
}

// ───────────────────────────── Détail d'une échéance ─────────────────────────────

export type DueEventView = {
  readonly id: string;
  readonly type: DueEventRecord["type"];
  readonly occurredAt: Date;
  /** Phrase simple, la même sur le web et dans WhatsApp. */
  readonly label: string;
};

const num = (snapshot: EventSnapshot | null, key: string): number | null => {
  const value = snapshot?.[key];
  return typeof value === "number" ? value : null;
};

/** Chronologie en mots simples (documentation/idéé.md, section 12.2 « Échéance »). `own` : faux pour un service partagé. */
export function describeDueEvent(event: Pick<DueEventRecord, "type" | "before" | "after">, own = true): string {
  switch (event.type) {
    case "appeared":
      return "Facture trouvée chez le fournisseur";
    case "created":
      return "Échéance ajoutée au calendrier";
    case "partially_paid": {
      const before = num(event.before, "balance");
      const after = num(event.after, "balance");
      return before !== null && after !== null && before > after
        ? `Paiement partiel : ${formatFcfa(before - after)} réglés, reste ${formatFcfa(after)}`
        : "Paiement partiel";
    }
    case "settled":
      if (event.after?.by !== "user") return "Réglée : le paiement a été constaté";
      return own ? "Réglée : vous avez indiqué l'avoir payée" : "Réglée : marquée comme payée";
    case "reopened":
      return "De nouveau à payer : le fournisseur la montre encore impayée";
    case "due_soon": {
      const days = num(event.after, "daysLeft");
      return days === null ? "Rappel : bientôt à payer" : `Rappel : à payer dans ${days === 1 ? "1 jour" : `${days} jours`}`;
    }
    case "due_today":
      return "Rappel : dernier jour pour payer";
    case "overdue": {
      const days = num(event.after, "daysLeft");
      return days === null ? "Rappel : en retard" : `Rappel : en retard de ${-days === 1 ? "1 jour" : `${-days} jours`}`;
    }
    case "renewed":
      return "Abonnement renouvelé";
    case "expired":
      return "Abonnement expiré";
  }
}

export type DueDetail = {
  readonly service: ServiceView;
  readonly due: DueView & {
    readonly type: LocalDue["type"];
    readonly source: LocalDue["source"];
    readonly periodStart: Date | null;
    readonly periodEnd: Date | null;
    readonly firstSeenAt: Date;
  };
  readonly events: readonly DueEventView[];
};

/** Échéance d'un service suivi par la personne (sinon : introuvable, comme pour « J'ai payé »). */
export async function getDueDetail(deps: ServiceDeps, input: { userId: string; dueId: string }): Promise<DueDetail> {
  const due = await deps.store.getDue(input.dueId);
  const follow = due ? await deps.store.findFollowOf(input.userId, due.serviceAccountId) : null;
  if (!due || !follow) throw new NotFoundError(`échéance ${input.dueId}`);

  const { account, provider } = await loadAccount(deps, due.serviceAccountId);
  const now = deps.now();
  const service = serviceView(follow, account, provider, await deps.store.listDues(account.id), now);
  const events = (await deps.store.listDueEvents(due.id))
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())
    .map((e) => ({ id: e.id, type: e.type, occurredAt: e.occurredAt, label: describeDueEvent(e, follow.role === "owner") }));
  return {
    service,
    due: {
      ...dueView(due, now, service.providerUnavailable && isOpen(due.status), service.name),
      type: due.type,
      source: due.source,
      periodStart: due.periodStart,
      periodEnd: due.periodEnd,
      firstSeenAt: due.firstSeenAt,
    },
    events,
  };
}
