/**
 * « 📅 Calendrier » dans le bot : les échéances d'un mois, jour par jour, comme la page du site
 * (src/core/calendar.ts). Les échéances réglées ne sont que comptées, pour garder un message court ;
 * boutons pour le mois d'avant et le mois d'après.
 */
import { DUE_STATUS_EMOJI } from "../due-display";
import { formatFcfa } from "../format";
import { type CalendarMonth, getCalendar } from "../use-cases";
import { MAIN_IDS } from "./router";
import { BACK_BUTTONS, withButtons, type Turn } from "./replies";
import type { BotButton, BotReply } from "./types";

/** Bouton d'un mois : « bot:cal:2027-01 ». */
export const CALENDAR_CHOICE = /^bot:cal:(\d{4}-(?:0[1-9]|1[0-2]))$/;
export const calendarChoice = (month: string) => `bot:cal:${month}`;

/** Au-delà, le message renvoie au site (WhatsApp coupe les messages trop longs). */
const MAX_LINES = 25;

const WEEKDAYS = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."] as const;
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"] as const;
const weekday = (day: string) => WEEKDAYS[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7]!;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const monthName = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1]!;

const STATUS_WORD = { late: "En retard", expired: "Expiré", soon: "Bientôt", due: "À payer", unavailable: "À vérifier", settled: "Réglée" } as const;

export function calendarText(cal: CalendarMonth, appUrl: string): string {
  const s = cal.summary;
  const head = [`📅 *Calendrier – ${cal.label}*`];
  if (s.openCount === 0) head.push("Rien à payer ce mois-ci pour vos services ✅");
  else head.push(`À payer ce mois, à vous : *${formatFcfa(s.toPay)}* (${s.openCount} ${s.openCount > 1 ? "échéances" : "échéance"}${s.lateCount > 0 ? `, ${s.lateCount} en retard` : ""})`);
  if (s.estimated > 0) head.push(`Et environ ${formatFcfa(s.estimated)} de factures estimées (≈).`);
  if (cal.lateBefore.count > 0) head.push(`⚠️ Et ${cal.lateBefore.count} en retard des mois précédents : ${formatFcfa(cal.lateBefore.amount)}.`);

  const open = cal.entries.filter((e) => e.status !== "settled");
  const settled = cal.entries.length - open.length;
  const lines: string[] = [];
  let day = "";
  for (const e of open) {
    if (e.date !== day) {
      day = e.date;
      lines.push(`*${capital(weekday(day))} ${Number(day.slice(8, 10))}*${day === cal.today ? " (aujourd'hui)" : ""}`);
    }
    const estimated = e.certainty === "estimated";
    const amount = e.amount === null ? "montant à définir" : `${estimated ? "≈ " : ""}${formatFcfa(e.amount)}`;
    const who = e.shared ? ` (${e.ownerName ?? "un proche"})` : "";
    lines.push(`${estimated ? "≈" : DUE_STATUS_EMOJI[e.status]} ${e.name}${who} · ${amount} – ${estimated ? "date estimée" : STATUS_WORD[e.status]}`);
  }
  const shown = lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), `…et la suite sur le site : ${appUrl}/calendrier?mois=${cal.month}`] : lines;

  const parts = [head.join("\n")];
  if (shown.length > 0) parts.push(shown.join("\n"));
  else if (s.openCount === 0 && !cal.entries.some((e) => e.shared)) parts.push("Aucune échéance à venir ce mois-ci.");
  const foot: string[] = [];
  if (settled > 0) foot.push(`✅ ${settled === 1 ? "1 déjà réglée" : `${settled} déjà réglées`} ce mois-ci.`);
  if (open.some((e) => e.certainty === "estimated")) foot.push("≈ : date estimée d'après vos mois précédents.");
  if (open.some((e) => e.shared)) foot.push("Entre parenthèses : le proche qui vous partage ce service (hors de votre total).");
  if (foot.length > 0) parts.push(foot.join("\n"));
  return parts.join("\n\n");
}

export async function calendarReplies(t: Turn, userId: string, month?: string): Promise<BotReply[]> {
  const cal = await getCalendar(t.deps.services, { userId, month, via: "whatsapp" });
  if (!cal.hasServices && !cal.hasShared) {
    return withButtons("📅 Votre calendrier est vide : ajoutez d'abord un service (compteur, loyer…).", [
      { id: MAIN_IDS.add, title: "➕ Ajouter" },
      { id: MAIN_IDS.menu, title: "🏠 Menu" },
    ]);
  }
  const buttons: BotButton[] = [
    ...(cal.previous ? [{ id: calendarChoice(cal.previous), title: `◀️ ${capital(monthName(cal.previous))}` }] : []),
    ...(cal.next ? [{ id: calendarChoice(cal.next), title: `${capital(monthName(cal.next))} ▶️` }] : []),
    BACK_BUTTONS[1]!,
  ];
  return withButtons(calendarText(cal, t.deps.appUrl), buttons);
}
