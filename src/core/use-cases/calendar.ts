/**
 * Calendrier des échéances (page « Calendrier », bot, agenda du téléphone) : lecture des services
 * de la personne et de ceux que ses proches lui partagent, puis calcul pur (src/core/calendar.ts).
 *
 * - Un mois à la fois, de 12 mois en arrière à 12 mois en avant ; un mois invalide donne le mois en cours.
 * - Les totaux ne comptent que ses propres services, comme partout.
 * - Rien n'est écrit : les dates prévues et estimées sont calculées à chaque lecture.
 */
import { track } from "../analytics";
import {
  CALENDAR_RANGE_MONTHS,
  type CalendarEntry,
  calendarEntries,
  type CalendarSource,
  type CalendarSummary,
  calendarSummary,
  monthIndex,
  monthKey,
  parseMonthKey,
  todayKey,
} from "../calendar";
import { dueDisplayStatus } from "../due-display";
import { readSubscriptionState } from "../engines/subscription";
import { isOpen } from "../engines/types";
import { agendaEntries } from "../calendar-ics";
import { DEFAULT_TIMEZONE, formatMonthYear, localParts } from "../format/date";
import { serviceName, serviceType } from "./services";
import { loadAccount } from "./sync";
import type { FollowRecord, ServiceDeps, Via } from "./types";

export type CalendarMonth = {
  /** « 2026-12 » */
  readonly month: string;
  /** « décembre 2026 » */
  readonly label: string;
  /** Mois d'avant et d'après, ou null au bout de la plage. */
  readonly previous: string | null;
  readonly next: string | null;
  /** Aujourd'hui, « AAAA-MM-JJ ». */
  readonly today: string;
  readonly isCurrent: boolean;
  readonly entries: readonly CalendarEntry[];
  readonly summary: CalendarSummary;
  /** Mois en cours : vos échéances encore en retard des mois précédents (hors de la grille). */
  readonly lateBefore: { readonly count: number; readonly amount: number };
  readonly hasServices: boolean;
  readonly hasShared: boolean;
};

/** Les services lus pour le calendrier : les siens, puis ceux de ses proches. */
export async function calendarSources(deps: ServiceDeps, userId: string): Promise<CalendarSource[]> {
  const follows: FollowRecord[] = [...(await deps.store.listFollows(userId)), ...(await deps.store.listSharedFollows(userId))];
  const sources: CalendarSource[] = [];
  for (const follow of follows) {
    const { account, provider } = await loadAccount(deps, follow.serviceAccountId);
    sources.push({
      followId: follow.id,
      name: serviceName(follow, account, provider),
      providerLabel: serviceType(account, provider),
      providerCode: provider.code,
      category: provider.category,
      kind: provider.kind,
      shared: follow.shared ? { ownerName: follow.shared.ownerName } : null,
      payable: Boolean(provider.paymentLink?.(account.identifiers)),
      providerUnavailable: account.lastSyncStatus === "unavailable" || account.lastSyncStatus === "format_error",
      dues: await deps.store.listDues(account.id),
      schedule: provider.kind === "MANUAL" ? await deps.store.getSchedule(account.id) : null,
      subscription: provider.kind === "SUBSCRIPTION" ? readSubscriptionState(account.state) : null,
    });
  }
  return sources;
}

/** Mois demandé, ramené dans la plage permise ; le mois en cours sinon. */
export function resolveMonth(value: unknown, now: Date, timeZone = DEFAULT_TIMEZONE): { month: number; current: number } {
  const p = localParts(now, timeZone);
  const current = monthIndex(p.year, p.month);
  const asked = parseMonthKey(value);
  const month = asked !== null && Math.abs(asked - current) <= CALENDAR_RANGE_MONTHS ? asked : current;
  return { month, current };
}

export function buildCalendarMonth(sources: readonly CalendarSource[], options: { month: number; current: number; now: Date; timeZone?: string }): CalendarMonth {
  const { month, current, now } = options;
  const timeZone = options.timeZone ?? DEFAULT_TIMEZONE;
  const entries = calendarEntries(sources, { month, now, timeZone });
  const first = `${monthKey(month)}-01`;

  let count = 0;
  let amount = 0;
  if (month === current) {
    for (const src of sources) {
      if (src.shared) continue;
      for (const due of src.dues) {
        if (!due.dueDate || !isOpen(due.status) || due.dueDate.toISOString().slice(0, 10) >= first) continue;
        const status = dueDisplayStatus({ status: due.status, dueDate: due.dueDate }, now, { providerUnavailable: src.providerUnavailable, timeZone });
        if (status !== "late" && status !== "expired") continue;
        count += 1;
        amount += due.balance ?? due.amount ?? 0;
      }
    }
  }

  return {
    month: monthKey(month),
    label: formatMonthYear(new Date(Date.UTC(Math.floor(month / 12), month % 12, 1)), "UTC"),
    previous: month - current > -CALENDAR_RANGE_MONTHS ? monthKey(month - 1) : null,
    next: month - current < CALENDAR_RANGE_MONTHS ? monthKey(month + 1) : null,
    today: todayKey(now, timeZone),
    isCurrent: month === current,
    entries,
    summary: calendarSummary(entries, month),
    lateBefore: { count, amount },
    hasServices: sources.some((s) => !s.shared),
    hasShared: sources.some((s) => s.shared),
  };
}

export async function getCalendar(
  deps: ServiceDeps,
  input: { userId: string; month?: unknown; via: Via; timeZone?: string },
): Promise<CalendarMonth> {
  const now = deps.now();
  const { month, current } = resolveMonth(input.month, now, input.timeZone);
  const sources = await calendarSources(deps, input.userId);
  await track(deps.analytics, "calendar.viewed", { via: input.via, offset: month - current }, { source: input.via, userId: input.userId, now });
  return buildCalendarMonth(sources, { month, current, now, timeZone: input.timeZone });
}

/** Mois mis dans le fichier pour l'agenda du téléphone : le mois en cours et les 11 suivants. */
export const AGENDA_MONTHS = 12;

/** Dates du fichier « Ajouter à mon agenda » : les siennes et celles de ses proches, à payer, à date sûre. */
export async function getAgenda(deps: ServiceDeps, input: { userId: string; via: Via; timeZone?: string }): Promise<CalendarEntry[]> {
  const now = deps.now();
  const { current } = resolveMonth(null, now, input.timeZone);
  const sources = await calendarSources(deps, input.userId);
  const today = todayKey(now, input.timeZone);
  const entries: CalendarEntry[] = [];
  for (let m = current; m < current + AGENDA_MONTHS; m += 1) {
    entries.push(...agendaEntries(calendarEntries(sources, { month: m, now, timeZone: input.timeZone })).filter((e) => e.date >= today));
  }
  await track(deps.analytics, "calendar.exported", { via: input.via, events: entries.length }, { source: input.via, userId: input.userId, now });
  return entries;
}
