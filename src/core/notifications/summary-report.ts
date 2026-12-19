/**
 * Résumé détaillé « M'envoyer mon résumé » : le point complet, service par service,
 * facture par facture, avec le total. Données pures : l'adaptateur email en fait un
 * HTML soigné (src/channels/email/summary.ts) ; `summaryReportText` en donne la version texte.
 *
 * Comme pour tous les messages : jamais de référence abonné ni de nom de titulaire,
 * seulement le nom du service choisi par la personne, le fournisseur, les montants et les dates.
 */
import { type DueDisplayStatus, DUE_STATUS_EMOJI } from "../due-display";
import { DEFAULT_TIMEZONE, DUE_DATE_PENDING, formatDueHint, formatFcfa, formatFullDate, formatMonthYear, formatSyncStamp, formatTime } from "../format";
import { sharedDigest, sharedDigestText, type SharedDigest } from "../shared-digest";
import { loadAccount } from "../use-cases/sync";
import { serviceView } from "../use-cases/services";
import type { ServiceDeps } from "../use-cases/types";

export type ReportBill = {
  /** « Facture de novembre 2026 », « Réabonnement Essentiel (1 mois) »… ou « Échéance ». */
  readonly title: string;
  /** Reste à payer, en FCFA. */
  readonly toPay: number;
  /** Montant d'origine si une partie est déjà payée, sinon null. */
  readonly paidPartOf: number | null;
  readonly dueDate: string | null;
  /** « dans 3 jours », « aujourd'hui », « en retard de 2 jours », « avant le 07/12 ». */
  readonly hint: string | null;
  readonly status: DueDisplayStatus;
  readonly statusLabel: string;
  readonly emoji: string;
};

export type ReportService = {
  readonly name: string;
  readonly providerLabel: string;
  readonly icon: string;
  /** Lien vers la page du service sur Kpoda. */
  readonly url: string;
  readonly amountDue: number;
  readonly bills: readonly ReportBill[];
  /** Le fournisseur n'a pas répondu à la dernière vérification : montants peut-être pas à jour. */
  readonly providerUnavailable: boolean;
  /** « aujourd'hui à 06:12 », ou null (jamais vérifié / échéance manuelle). */
  readonly checkedAt: string | null;
};

export type SummaryReport = {
  readonly greeting: string;
  /** « décembre 2026 » */
  readonly period: string;
  /** « 09/12/2026 à 11:24 » */
  readonly generatedAt: string;
  readonly total: number;
  readonly billCount: number;
  readonly lateCount: number;
  readonly soonCount: number;
  /** Services avec au moins une facture à payer, le plus urgent d'abord. */
  readonly toPay: readonly ReportService[];
  /** Services à jour : rien à payer. */
  readonly upToDate: readonly ReportService[];
  /** « Chez vos proches » : une ligne par personne qui vous partage ses services, hors du total. */
  readonly shared: SharedDigest;
  readonly homeUrl: string;
  readonly settingsUrl: string;
};

const URGENCY: Record<DueDisplayStatus, number> = { late: 0, expired: 1, soon: 2, due: 3, unavailable: 4, settled: 5 };

const STATUS_LABEL: Record<DueDisplayStatus, string> = {
  late: "En retard",
  expired: "Expiré",
  soon: "Bientôt",
  due: "À payer",
  unavailable: "À vérifier",
  settled: "Réglée",
};

export async function buildSummaryReport(
  deps: ServiceDeps,
  input: { userId: string; displayName: string | null; timeZone?: string; appUrl: string },
): Promise<SummaryReport | null> {
  const follows = await deps.store.listFollows(input.userId);
  if (follows.length === 0) return null;
  const now = deps.now();
  const tz = input.timeZone ?? DEFAULT_TIMEZONE;
  const base = input.appUrl.replace(/\/$/, "");

  const ranked: Array<{ service: ReportService; urgency: number; firstDue: number }> = [];
  for (const follow of follows) {
    const { account, provider } = await loadAccount(deps, follow.serviceAccountId);
    const view = serviceView(follow, account, provider, await deps.store.listDues(account.id), now);
    const bills: ReportBill[] = view.openDues
      .map((d) => {
        const toPay = d.balance ?? d.amount ?? 0;
        // « avant le 07/12 » répéterait la date : seul un délai proche (« dans 3 jours »…) est ajouté.
        const hint = d.dueDate ? formatDueHint(d.dueDate, now, tz) : null;
        return {
          title: d.title ?? "Échéance",
          toPay,
          paidPartOf: d.amount !== null && d.balance !== null && d.balance < d.amount ? d.amount : null,
          dueDate: d.dueDate ? formatFullDate(d.dueDate, tz) : null,
          hint: hint && !hint.startsWith("avant le") ? hint : null,
          status: d.display,
          statusLabel: STATUS_LABEL[d.display],
          emoji: DUE_STATUS_EMOJI[d.display],
        };
      })
      .sort((a, b) => URGENCY[a.status] - URGENCY[b.status]);
    ranked.push({
      service: {
        name: view.name,
        providerLabel: view.providerLabel,
        icon: view.icon,
        url: `${base}/services/${encodeURIComponent(view.followId)}`,
        amountDue: view.amountDue,
        bills,
        providerUnavailable: view.providerUnavailable,
        checkedAt: view.lastSyncedAt ? formatSyncStamp(view.lastSyncedAt, now, tz) : null,
      },
      urgency: bills.length > 0 ? Math.min(...bills.map((b) => URGENCY[b.status])) : 99,
      firstDue: Math.min(...view.openDues.map((d) => d.dueDate?.getTime() ?? Infinity), Infinity),
    });
  }
  const sharedViews = [];
  for (const follow of await deps.store.listSharedFollows(input.userId)) {
    const { account, provider } = await loadAccount(deps, follow.serviceAccountId);
    sharedViews.push(serviceView(follow, account, provider, await deps.store.listDues(account.id), now));
  }
  const services = ranked.sort((a, b) => a.urgency - b.urgency || a.firstDue - b.firstDue).map((r) => r.service);
  const bills = services.flatMap((s) => s.bills);

  return {
    greeting: input.displayName ? `Bonjour ${input.displayName} 👋` : "Bonjour 👋",
    period: formatMonthYear(now, tz),
    generatedAt: `${formatFullDate(now, tz)} à ${formatTime(now, tz)}`,
    total: services.reduce((sum, s) => sum + s.amountDue, 0),
    billCount: bills.length,
    lateCount: bills.filter((b) => b.status === "late" || b.status === "expired").length,
    soonCount: bills.filter((b) => b.status === "soon").length,
    toPay: services.filter((s) => s.bills.length > 0),
    upToDate: services.filter((s) => s.bills.length === 0),
    shared: sharedDigest(sharedViews),
    homeUrl: `${base}/accueil`,
    settingsUrl: `${base}/parametres/rappels`,
  };
}

/** Phrase d'accroche selon la situation. */
export function reportHeadline(report: SummaryReport): string {
  if (report.billCount === 0) return "🎉 Tout est à jour : vous n'avez aucune facture à payer pour le moment.";
  const count = `${report.billCount} ${report.billCount > 1 ? "factures" : "facture"}`;
  if (report.lateCount > 0) {
    return `⚠️ ${count} à payer, dont ${report.lateCount} en retard. Mieux vaut s'en occuper vite pour éviter une coupure.`;
  }
  if (report.soonCount > 0) return `⏳ ${count} à payer, dont ${report.soonCount} à régler dans les prochains jours.`;
  return `🧾 ${count} à payer. Vous avez encore un peu de temps, mais pensez-y.`;
}

/** Version texte (WhatsApp, terminal en développement, partie texte de l'email). */
export function summaryReportText(report: SummaryReport): string {
  const parts: string[] = [
    report.greeting,
    `📊 *Votre point factures – ${report.period}*\nÉtabli le ${report.generatedAt}.`,
    reportHeadline(report),
  ];
  if (report.billCount > 0) {
    parts.push(`💰 *Total à payer : ${formatFcfa(report.total)}*`);
    for (const service of report.toPay) {
      const lines = [`${service.icon} *${service.name}* (${service.providerLabel}) – ${formatFcfa(service.amountDue)}`];
      for (const bill of service.bills) {
        const date = bill.dueDate ? ` · avant le ${bill.dueDate}${bill.hint ? ` (${bill.hint})` : ""}` : ` · ${DUE_DATE_PENDING.toLowerCase()}`;
        const partial = bill.paidPartOf !== null ? ` (payée en partie, sur un total de ${formatFcfa(bill.paidPartOf)})` : "";
        lines.push(`   ${bill.emoji} ${bill.title} : ${formatFcfa(bill.toPay)}${partial}${date} – ${bill.statusLabel}`);
      }
      if (service.providerUnavailable) lines.push("   ⏳ Le fournisseur n'a pas répondu à la dernière vérification : montant à confirmer.");
      lines.push(`   👉 Détail : ${service.url}`);
      parts.push(lines.join("\n"));
    }
  }
  if (report.upToDate.length > 0) {
    parts.push(["✅ *À jour, rien à payer*", ...report.upToDate.map((s) => `   ${s.icon} ${s.name} (${s.providerLabel})`)].join("\n"));
  }
  const shared = sharedDigestText(report.shared);
  if (shared) parts.push(shared);
  parts.push(`Voir et payer vos factures : ${report.homeUrl}\nChoisir vos messages : ${report.settingsUrl}`);
  return parts.join("\n\n");
}
