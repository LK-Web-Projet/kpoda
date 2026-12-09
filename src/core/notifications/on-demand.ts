/**
 * « M'envoyer mon résumé » : la personne reçoit tout de suite, par email, le point de ses factures
 * détaillé : le total, puis chaque service et chacune de ses factures (montant, date limite, état),
 * et les services à jour. Mise en page soignée par l'adaptateur email (sendSummaryReport).
 *
 * - seulement à SON adresse vérifiée (jamais une adresse saisie au moment de l'envoi) ;
 * - 3 fois par jour au plus ;
 * - hors des heures permises aussi : c'est la personne qui le demande.
 */
import { track } from "../analytics";
import { maskEmail } from "../auth/identity";
import { ValidationError } from "../errors";
import { formatFcfa } from "../format/money";
import { enforce } from "../security";
import { buildSummaryReport, summaryReportText } from "./summary-report";
import type { NotificationDeps } from "./types";

export const ON_DEMAND_SUMMARY_SUBJECT = "📊 Votre point factures détaillé";

export async function sendSummaryEmailNow(
  deps: Pick<NotificationDeps, "services" | "emailSender" | "appUrl">,
  input: {
    userId: string;
    /** Adresse VÉRIFIÉE du compte, ou null. */
    email: string | null;
    displayName: string | null;
    timeZone?: string;
  },
): Promise<{ sentTo: string; openDues: number }> {
  if (!input.email) {
    throw new ValidationError("Ajoutez et vérifiez votre adresse email (Réglages) pour recevoir votre résumé.");
  }
  if (!deps.emailSender) throw new ValidationError("L'envoi d'emails n'est pas disponible pour le moment. Réessayez plus tard.");
  const now = deps.services.now();
  const report = await buildSummaryReport(deps.services, {
    userId: input.userId,
    displayName: input.displayName,
    timeZone: input.timeZone,
    appUrl: deps.appUrl,
  });
  if (!report) throw new ValidationError("Ajoutez d'abord un service : votre résumé sera vide sinon.");
  await enforce(deps.services.rateLimits, [["summaryEmailPerUserDay", input.userId]], now);

  const subject =
    report.billCount > 0
      ? `${ON_DEMAND_SUMMARY_SUBJECT} · ${formatFcfa(report.total)} à payer`
      : `${ON_DEMAND_SUMMARY_SUBJECT} · tout est à jour`;
  if (deps.emailSender.sendSummaryReport) await deps.emailSender.sendSummaryReport(input.email, { subject, report });
  else await deps.emailSender.sendNotification(input.email, { subject, text: summaryReportText(report) });
  const openDues = report.billCount;
  await track(deps.services.analytics, "summary.requested", { channel: "email", openDues }, { source: "web", userId: input.userId, now });
  return { sentTo: maskEmail(input.email), openDues };
}
