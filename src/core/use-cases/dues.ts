/**
 * « J'ai payé » (web ou WhatsApp) : documentation/idéé.md, sections 9.1 et 9.3.
 *
 * - Échéance manuelle : réglée, c'est la seule façon de le savoir.
 * - Facture d'un fournisseur : réglée tout de suite pour la personne ; si le fournisseur la
 *   montre encore après USER_PAID_GRACE_DAYS jours, elle est rouverte (moteur BILLS).
 */
import { track } from "../analytics";
import { settleByUser } from "../engines/bills";
import { isOpen } from "../engines/types";
import { NotFoundError } from "../errors";
import { calendarDaysFrom } from "../format/date";
import { loadAccount } from "./sync";
import type { ServiceDeps, Via } from "./types";

export async function markDuePaid(
  deps: ServiceDeps,
  input: { userId: string; dueId: string; via: Via },
): Promise<{ alreadySettled: boolean }> {
  const due = await deps.store.getDue(input.dueId);
  // Échéance d'un compte que la personne ne suit pas : même réponse qu'une échéance inexistante.
  if (!due || !(await deps.store.findFollowOf(input.userId, due.serviceAccountId))) {
    throw new NotFoundError(`échéance ${input.dueId}`);
  }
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
