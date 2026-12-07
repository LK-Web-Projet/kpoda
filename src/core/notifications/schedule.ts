/**
 * Quand un message peut partir (documentation/idéé.md, section 10, « Heures silencieuses »).
 *
 * - Chaque personne choisit l'« heure des messages » (Réglages, 6 h à 21 h) : ses messages
 *   partent à partir de cette heure, et jusqu'à 20 h. Ce qui arrive après 20 h attend le
 *   lendemain, à son heure. (Heure choisie à 20 h ou 21 h : une heure d'envoi, celle-là.)
 * - Messages sans heure choisie (invitation d'un destinataire) : de 8 h à 20 h.
 * - Le résumé du mois part le jour choisi, à la même heure ; s'il n'a pas pu partir
 *   (panne), il est rattrapé les 2 jours suivants, jamais au-delà.
 * Les heures sont celles du fuseau de la personne (Bénin par défaut).
 */
import { DEFAULT_TIMEZONE, localParts } from "../format/date";

/** Aucun message de 20 h à 8 h, sauf l'heure choisie par la personne elle-même. */
export const QUIET_HOURS = { start: 20, end: 8 } as const;
/** Jours de rattrapage du résumé mensuel après le jour choisi. */
export const SUMMARY_CATCH_UP_DAYS = 2;

export type SendWindow = { readonly start: number; readonly end: number };

/** Créneau d'envoi d'une personne : [heure choisie, 20 h), au moins une heure. */
export function windowFor(reminderHour: number): SendWindow {
  return { start: reminderHour, end: Math.max(QUIET_HOURS.start, reminderHour + 1) };
}

export const DEFAULT_WINDOW: SendWindow = { start: QUIET_HOURS.end, end: QUIET_HOURS.start };

export function isInWindow(now: Date, window: SendWindow, timeZone = DEFAULT_TIMEZONE): boolean {
  const { hour } = localParts(now, timeZone);
  return hour >= window.start && hour < window.end;
}

/** « 2026-12 » : mois du résumé, dans le fuseau de la personne. */
export function monthKey(now: Date, timeZone = DEFAULT_TIMEZONE): string {
  const p = localParts(now, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
}

/** Jours du mois choisis pour le résumé qui tombent aujourd'hui ou dans la période de rattrapage. */
export function summaryDaysFor(now: Date, timeZone = DEFAULT_TIMEZONE): number[] {
  const { day } = localParts(now, timeZone);
  const days: number[] = [];
  for (let back = 0; back <= SUMMARY_CATCH_UP_DAYS; back += 1) if (day - back >= 1) days.push(day - back);
  return days;
}

/** Le résumé du mois est-il dû maintenant pour cette personne ? (le doublon est exclu par la clé) */
export function isSummaryDue(now: Date, reminderDay: number, reminderHour: number, timeZone = DEFAULT_TIMEZONE): boolean {
  const { day } = localParts(now, timeZone);
  if (day < reminderDay || day > reminderDay + SUMMARY_CATCH_UP_DAYS) return false;
  return isInWindow(now, windowFor(reminderHour), timeZone);
}
