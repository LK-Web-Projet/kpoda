/**
 * Dates familières, dans le fuseau de l'utilisateur (Bénin par défaut, UTC+1 sans heure d'été) :
 * « 07/12 », « avant le 07/12 », « dans 3 jours », « aujourd'hui à 06:12 ».
 * Toutes les fonctions reçoivent `now` : résultat déterministe, testable.
 */

export const DEFAULT_TIMEZONE = "Africa/Porto-Novo";

export type LocalParts = { year: number; month: number; day: number; hour: number; minute: number };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("fr-FR", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** Date, heure et minute dans le fuseau donné. */
export function localParts(date: Date, timeZone: string = DEFAULT_TIMEZONE): LocalParts {
  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const part of formatterFor(timeZone).formatToParts(date)) parts[part.type] = part.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

const pad = (n: number) => n.toString().padStart(2, "0");
const DAY_MS = 86_400_000;

/** Nombre de jours calendaires entre `now` et `date` (positif si `date` est dans le futur). */
export function calendarDaysFrom(now: Date, date: Date, timeZone = DEFAULT_TIMEZONE): number {
  const a = localParts(now, timeZone);
  const b = localParts(date, timeZone);
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / DAY_MS);
}

/** « 07/12 » */
export function formatDayMonth(date: Date, timeZone = DEFAULT_TIMEZONE): string {
  const p = localParts(date, timeZone);
  return `${pad(p.day)}/${pad(p.month)}`;
}

/** « 07/12/2026 » */
export function formatFullDate(date: Date, timeZone = DEFAULT_TIMEZONE): string {
  const p = localParts(date, timeZone);
  return `${pad(p.day)}/${pad(p.month)}/${p.year}`;
}

/** « 06:12 » */
export function formatTime(date: Date, timeZone = DEFAULT_TIMEZONE): string {
  const p = localParts(date, timeZone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** « avant le 07/12 » */
export function formatBefore(date: Date, timeZone = DEFAULT_TIMEZONE): string {
  return `avant le ${formatDayMonth(date, timeZone)}`;
}

/** « aujourd'hui », « demain », « dans 3 jours », « hier », « il y a 3 jours » */
export function formatRelativeDays(date: Date, now: Date, timeZone = DEFAULT_TIMEZONE): string {
  const days = calendarDaysFrom(now, date, timeZone);
  if (days === 0) return "aujourd'hui";
  if (days === 1) return "demain";
  if (days === -1) return "hier";
  return days > 1 ? `dans ${days} jours` : `il y a ${-days} jours`;
}

/**
 * Libellé d'une échéance, pour les cartes et les rappels :
 * « en retard de 2 jours », « aujourd'hui », « demain », « dans 5 jours » (jusqu'à 7 jours),
 * puis « avant le 07/12 ».
 */
export function formatDueHint(due: Date, now: Date, timeZone = DEFAULT_TIMEZONE): string {
  const days = calendarDaysFrom(now, due, timeZone);
  if (days < 0) return -days === 1 ? "en retard d'un jour" : `en retard de ${-days} jours`;
  if (days <= 7) return formatRelativeDays(due, now, timeZone);
  return formatBefore(due, timeZone);
}

/** Horodatage d'une vérification : « aujourd'hui à 06:12 », « hier à 06:12 », « le 05/12 à 06:12 ». */
export function formatSyncStamp(at: Date, now: Date, timeZone = DEFAULT_TIMEZONE): string {
  const days = calendarDaysFrom(now, at, timeZone);
  const time = formatTime(at, timeZone);
  if (days === 0) return `aujourd'hui à ${time}`;
  if (days === -1) return `hier à ${time}`;
  return `le ${formatDayMonth(at, timeZone)} à ${time}`;
}

const MONTHS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
] as const;

/** « décembre 2026 » (historique, résumés mensuels) */
export function formatMonthYear(date: Date, timeZone = DEFAULT_TIMEZONE): string {
  const p = localParts(date, timeZone);
  return `${MONTHS[p.month - 1]} ${p.year}`;
}

/** Facture publiée avant sa date limite (fréquent chez SBEE et SONEB). */
export const DUE_DATE_PENDING = "Date limite pas encore communiquée";
