/**
 * État AFFICHÉ d'une échéance (documentation/charte-graphique.md, section 4).
 * Règle unique, partagée par le web, le bot et les rappels : jamais deux calculs différents.
 *
 *   SETTLED / CANCELLED      → « Réglée »          (vert)
 *   EXPIRED                  → « Expiré »          (rouge, abonnement)
 *   échéance dépassée        → « En retard »       (rouge)
 *   échéance ≤ 3 jours       → « Bientôt »         (orange)
 *   sinon                    → « À payer »         (couleur principale)
 *   fournisseur injoignable  → « Indisponible »    (gris) — prioritaire, sauf si réglée
 */
import { calendarDaysFrom, DEFAULT_TIMEZONE } from "./format/date";

export type DueDisplayStatus = "settled" | "due" | "soon" | "late" | "expired" | "unavailable";

export const SOON_THRESHOLD_DAYS = 3;

export type DueForDisplay = {
  readonly status: "OPEN" | "PARTIAL" | "SETTLED" | "EXPIRED" | "CANCELLED";
  readonly dueDate: Date | null;
};

export function dueDisplayStatus(
  due: DueForDisplay,
  now: Date,
  options: { providerUnavailable?: boolean; timeZone?: string } = {},
): DueDisplayStatus {
  if (due.status === "SETTLED" || due.status === "CANCELLED") return "settled";
  if (options.providerUnavailable) return "unavailable";
  if (due.status === "EXPIRED") return "expired";
  if (!due.dueDate) return "due";
  const days = calendarDaysFrom(now, due.dueDate, options.timeZone ?? DEFAULT_TIMEZONE);
  if (days < 0) return "late";
  if (days <= SOON_THRESHOLD_DAYS) return "soon";
  return "due";
}

/** Mot affiché par défaut pour chaque état (toujours accompagné d'une couleur et d'une icône). */
export const DUE_STATUS_LABELS: Record<DueDisplayStatus, string> = {
  settled: "Réglée",
  due: "À payer",
  soon: "Bientôt",
  late: "En retard",
  expired: "Expiré",
  unavailable: "Indisponible",
};

/** Emoji équivalent, pour WhatsApp (charte, section 9). */
export const DUE_STATUS_EMOJI: Record<DueDisplayStatus, string> = {
  settled: "🟢",
  due: "🧾",
  soon: "🟠",
  late: "🔴",
  expired: "⛔",
  unavailable: "⏳",
};
