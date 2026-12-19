/**
 * Fichier pour l'agenda du téléphone (format iCalendar, RFC 5545) : bouton « Ajouter à mon agenda ».
 *
 * - Une journée entière par échéance à payer, avec un rappel la veille à 9 h.
 * - Seulement les dates sûres (vraies échéances et échéances prévues) : une date estimée
 *   resterait dans l'agenda même quand la vraie facture arrive à un autre jour.
 * - Jamais de référence abonné ni de nom de titulaire : le nom du service, le montant, le lien Kpoda.
 * - Identifiant stable par échéance : ouvrir le fichier une deuxième fois met à jour au lieu de doubler.
 */
import type { CalendarEntry } from "./calendar";
import { formatFcfa } from "./format/money";

const escape = (value: string) => value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

const ENCODER = new TextEncoder();

/** Lignes de 75 octets au plus, la suite commence par une espace (RFC 5545, 3.1). */
function fold(line: string): string {
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = ENCODER.encode(char).length;
    if (bytes + size > (parts.length === 0 ? 75 : 74)) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += char;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const compact = (day: string) => day.replace(/-/g, "");
const nextDay = (day: string) => new Date(new Date(`${day}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);
const stamp = (now: Date) => now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** Échéances mises dans le fichier : à payer, à date sûre. */
export const agendaEntries = (entries: readonly CalendarEntry[]) => entries.filter((e) => e.status !== "settled" && e.certainty !== "estimated");

export function calendarIcs(entries: readonly CalendarEntry[], options: { now: Date; appUrl: string }): string {
  const base = options.appUrl.replace(/\/$/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//lk.corp solution//Kpoda//FR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Kpoda – échéances",
  ];
  for (const e of agendaEntries(entries)) {
    const amount = e.amount === null ? "" : ` – ${formatFcfa(e.amount)}`;
    const who = e.shared ? ` (${e.ownerName ?? "un proche"})` : "";
    const url = e.dueId ? `${base}/echeances/${e.dueId}` : `${base}/services/${e.followId}`;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.key.replace(/[^A-Za-z0-9-]/g, "-")}@kpoda`,
      `DTSTAMP:${stamp(options.now)}`,
      `DTSTART;VALUE=DATE:${compact(e.date)}`,
      `DTEND;VALUE=DATE:${compact(nextDay(e.date))}`,
      `SUMMARY:${escape(`${e.name}${who}${amount}`)}`,
      `DESCRIPTION:${escape(`${e.providerLabel}. À payer au plus tard ce jour. Le détail sur Kpoda : ${url}`)}`,
      `URL:${url}`,
      "TRANSP:TRANSPARENT",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escape(`${e.name} : à payer demain`)}`,
      // Début de la journée moins 15 heures : la veille à 9 h.
      "TRIGGER:-PT15H",
      "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
