/**
 * Moteur MANUAL (loyer, scolarité, tontine, abonnement…) : documentation/idéé.md, section 9.3.
 *
 * La récurrence est décrite par ManualSchedule ; chaque jour, les échéances des
 * MANUAL_HORIZON_DAYS prochains jours sont créées (une seule fois : externalId déterministe
 * « manual-AAAA-MM-JJ ») et la prochaine date avance. La personne confirme ensuite d'un
 * bouton « J'ai payé » (settleByUser, moteur BILLS).
 *
 * Les dates d'échéance sont des JOURS : stockées à minuit UTC du jour choisi.
 */
import { calendarDaysFrom, DEFAULT_TIMEZONE, formatMonthYear } from "../format/date";
import { type EngineResult, resultBuilder } from "./types";

export const MANUAL_HORIZON_DAYS = 7;
export const MANUAL_FREQUENCIES = ["once", "monthly", "quarterly", "yearly"] as const;
export type ManualFrequency = (typeof MANUAL_FREQUENCIES)[number];

/** Un jour de 1 à 28 existe tous les mois : pas de « 31 février ». */
export const MAX_RECURRING_DAY = 28;

export type ManualScheduleInput = {
  readonly amount: number | null;
  readonly frequency: ManualFrequency;
  readonly dayOfMonth: number | null;
  readonly nextDueDate: Date;
  readonly endsAt: Date | null;
};

const MONTHS_STEP: Record<Exclude<ManualFrequency, "once">, number> = { monthly: 1, quarterly: 3, yearly: 12 };

/** Minuit UTC du jour donné. */
export const dayUtc = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day));

/** Échéance suivante, ou null pour une échéance unique. */
export function nextOccurrence(date: Date, frequency: ManualFrequency, dayOfMonth: number | null): Date | null {
  if (frequency === "once") return null;
  const day = Math.min(dayOfMonth ?? date.getUTCDate(), MAX_RECURRING_DAY);
  const monthIndex = date.getUTCMonth() + MONTHS_STEP[frequency];
  return new Date(Date.UTC(date.getUTCFullYear(), monthIndex, day));
}

export const manualExternalId = (date: Date) => `manual-${date.toISOString().slice(0, 10)}`;

export type ManualPlan = {
  readonly result: EngineResult;
  /** Nouvelle valeur de ManualSchedule.nextDueDate. */
  readonly nextDueDate: Date;
  /** Plus rien à générer (échéance unique faite, ou date de fin dépassée). */
  readonly finished: boolean;
};

/** Crée les échéances à venir dans l'horizon et avance la prochaine date. */
export function planManualDues(input: {
  schedule: ManualScheduleInput;
  name: string;
  existingExternalIds: ReadonlySet<string>;
  now: Date;
  horizonDays?: number;
  timeZone?: string;
}): ManualPlan {
  const { schedule, now } = input;
  const horizon = input.horizonDays ?? MANUAL_HORIZON_DAYS;
  const timeZone = input.timeZone ?? DEFAULT_TIMEZONE;
  const out = resultBuilder();
  let next: Date | null = schedule.nextDueDate;

  // Garde-fou : jamais plus de 24 échéances d'un coup (reprise après une longue panne).
  for (let i = 0; i < 24 && next; i += 1) {
    if (schedule.endsAt && next.getTime() > schedule.endsAt.getTime()) break;
    if (calendarDaysFrom(now, next, timeZone) > horizon) break;
    const externalId = manualExternalId(next);
    if (!input.existingExternalIds.has(externalId)) {
      out.create({
        externalId,
        type: "MANUAL",
        source: "manual",
        status: "OPEN",
        title: `${input.name} – ${formatMonthYear(next, "UTC")}`,
        amount: schedule.amount,
        balance: schedule.amount,
        dueDate: next,
        periodStart: null,
        periodEnd: null,
        data: null,
        raw: null,
      });
      out.event({
        externalId,
        type: "created",
        before: null,
        after: { amount: schedule.amount, dueDate: externalId.slice("manual-".length) },
      });
    }
    const following = nextOccurrence(next, schedule.frequency, schedule.dayOfMonth);
    if (!following) {
      return { result: out.build(), nextDueDate: next, finished: true };
    }
    next = following;
  }

  const finished = Boolean(schedule.endsAt && next && next.getTime() > schedule.endsAt.getTime());
  return { result: out.build(), nextDueDate: next ?? schedule.nextDueDate, finished };
}
