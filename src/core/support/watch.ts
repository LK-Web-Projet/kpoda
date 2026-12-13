/**
 * Demandes qui attendent trop longtemps (tâche support-sla ; documentation/idéé.md, section 10).
 * L'équipe est prévenue une fois par attente, seulement en journée, sans le contenu des demandes.
 */
import { localParts } from "../format";
import { type SupportDeps, supportNow } from "./types";

export const SUPPORT_SLA_MS = 4 * 3600_000;
/** Heures d'alerte (heure du Bénin) : de 8 h à 20 h. */
const OPEN_HOUR = 8;
const CLOSE_HOUR = 20;

export async function alertOverdueTickets(
  deps: Pick<SupportDeps, "store" | "now">,
  notify: (input: { count: number; oldestHours: number }) => Promise<void>,
): Promise<{ overdue: number }> {
  const now = supportNow(deps);
  const { hour } = localParts(now);
  if (hour < OPEN_HOUR || hour >= CLOSE_HOUR) return { overdue: 0 };
  const overdue = await deps.store.overdue(new Date(now.getTime() - SUPPORT_SLA_MS));
  if (overdue.length === 0) return { overdue: 0 };
  const oldest = Math.min(...overdue.map((t) => t.waitingSince.getTime()));
  await notify({ count: overdue.length, oldestHours: Math.floor((now.getTime() - oldest) / 3600_000) });
  // Après l'envoi : s'il échoue, la tâche suivante réessaie.
  await deps.store.markAlerted(
    overdue.map((t) => t.id),
    now,
  );
  return { overdue: overdue.length };
}
