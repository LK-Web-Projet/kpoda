import { DEFAULT_TIMEZONE } from "@/core/format/date";

const DATE_TIME = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: DEFAULT_TIMEZONE });

/** « 09/12/2026 14:05 » (heure du Bénin) : lecture rapide dans les tableaux du back-office. */
export function formatAdminDateTime(date: Date): string {
  return DATE_TIME.format(date);
}

const DATE_ONLY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: DEFAULT_TIMEZONE });

/** « 29 décembre 2026 » (heure du Bénin) ; « — » sans date. */
export function formatAdminDate(date: Date | null): string {
  return date ? DATE_ONLY.format(date) : "—";
}

/** Durée en minutes → « 12 min », « 3 h », « 2 j ». */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${Math.max(0, minutes)} min`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h`;
  return `${Math.round(minutes / (24 * 60))} j`;
}

export const adminSelect =
  "h-10 w-full rounded-control border border-input bg-card px-3 text-[0.9375rem] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
