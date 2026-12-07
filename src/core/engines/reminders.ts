/**
 * Rappels quotidiens (tâche daily-reminders, documentation/idéé.md, sections 9.3 et 10).
 *
 * Pour une échéance ouverte avec une date limite, produit AU PLUS UN rappel par passage :
 * - « bientôt » (due_soon) : le seuil le plus serré atteint parmi `daysBefore` (ex. J-3) ;
 * - « aujourd'hui » (due_today) : le jour J, si 0 figure dans `daysBefore` ;
 * - « en retard » (overdue) : J+1, J+8, J+15 (3 fois au plus) ; jamais pour un abonnement
 *   (RENEWAL) : la synchronisation le passe en EXPIRED et produit « expiré » (expired).
 *
 * Chaque rappel a une clé de déduplication (DueEvent.dedupeKey, unique en base) :
 * relancer la tâche, ou la lancer après une panne, ne renvoie jamais deux fois le même rappel.
 * Après une longue panne, seul le rappel le plus récent est produit (pas de rafale).
 */
import { calendarDaysFrom, DEFAULT_TIMEZONE } from "../format/date";
import { type EngineEvent, isOpen, isoDay, type LocalDue } from "./types";

export const DEFAULT_DAYS_BEFORE: readonly number[] = [3];
export const OVERDUE_STEPS: readonly number[] = [1, 8, 15];

export function reminderFor(
  due: LocalDue,
  now: Date,
  options: { daysBefore?: readonly number[]; timeZone?: string } = {},
): EngineEvent | null {
  if (!isOpen(due.status) || !due.dueDate) return null;
  const daysLeft = calendarDaysFrom(now, due.dueDate, options.timeZone ?? DEFAULT_TIMEZONE);
  const after = { dueDate: isoDay(due.dueDate), balance: due.balance, daysLeft };

  if (daysLeft < 0) {
    if (due.type === "RENEWAL") return null;
    const late = -daysLeft;
    const step = OVERDUE_STEPS.filter((d) => late >= d).length; // 1, 2 ou 3
    if (step === 0) return null;
    return { externalId: due.externalId, type: "overdue", before: null, after, dedupeKey: `${due.id}:overdue:${step}` };
  }

  const thresholds = [...(options.daysBefore ?? DEFAULT_DAYS_BEFORE)].sort((a, b) => a - b);
  if (daysLeft === 0) {
    return thresholds.includes(0)
      ? { externalId: due.externalId, type: "due_today", before: null, after, dedupeKey: `${due.id}:due_today` }
      : null;
  }
  const reached = thresholds.find((d) => d > 0 && daysLeft <= d);
  if (reached === undefined) return null;
  return { externalId: due.externalId, type: "due_soon", before: null, after, dedupeKey: `${due.id}:due_soon:${reached}` };
}

export function reminderEvents(
  dues: readonly LocalDue[],
  now: Date,
  options: { daysBefore?: readonly number[]; timeZone?: string } = {},
): EngineEvent[] {
  return dues.flatMap((due) => {
    const event = reminderFor(due, now, options);
    return event ? [event] : [];
  });
}
