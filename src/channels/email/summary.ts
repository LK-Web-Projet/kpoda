/**
 * Mise en page de l'email « Votre point factures détaillé » (bouton « M'envoyer mon résumé »).
 *
 * HTML d'email : tableaux et styles en ligne (Gmail, Outlook, téléphones), largeur 600 px au plus.
 * - tout texte vient du résumé et est échappé (le nom d'un service est une saisie libre) ;
 * - les liens ne pointent que vers Kpoda (appUrl), construits par le cœur.
 */
import { DUE_DATE_PENDING, formatFcfa } from "@/core/format";
import { sharedCountLabel, sharedMoreLabel, sharedStatusLabel, type SharedDigest } from "@/core/shared-digest";
import { reportHeadline, type ReportBill, type ReportService, type SummaryReport } from "@/core/notifications";
import type { DueDisplayStatus } from "@/core/due-display";

const INK = "#1C1917";
const MUTED = "#57534E";
const LINE = "#E7E5E4";
const BRAND = "#312E81";
const BRAND_LIGHT = "#4338CA";
const FONT = "Arial,Helvetica,sans-serif";

const PILL: Record<DueDisplayStatus, { fg: string; bg: string }> = {
  late: { fg: "#991B1B", bg: "#FEE2E2" },
  expired: { fg: "#991B1B", bg: "#FEE2E2" },
  soon: { fg: "#92400E", bg: "#FEF3C7" },
  due: { fg: "#3730A3", bg: "#E0E7FF" },
  unavailable: { fg: MUTED, bg: "#F5F5F4" },
  settled: { fg: "#166534", bg: "#DCFCE7" },
};

function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Lien seulement vers Kpoda ; sinon, pas de lien. */
function kpodaHref(url: string, base: string): string | null {
  return url === base || url.startsWith(`${base}/`) ? esc(url) : null;
}

function pill(bill: ReportBill): string {
  const { fg, bg } = PILL[bill.status];
  return `<span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${bg};color:${fg};font-size:12px;font-weight:700;white-space:nowrap">${esc(bill.emoji)} ${esc(bill.statusLabel)}</span>`;
}

function billRow(bill: ReportBill, last: boolean): string {
  const when = bill.dueDate
    ? `Avant le <strong>${esc(bill.dueDate)}</strong>${bill.hint ? ` · ${esc(bill.hint)}` : ""}`
    : DUE_DATE_PENDING;
  const partial = bill.paidPartOf !== null ? `<br><span style="font-size:12px;color:${MUTED}">Payée en partie, sur ${esc(formatFcfa(bill.paidPartOf))}</span>` : "";
  const border = last ? "" : `border-bottom:1px dashed ${LINE};`;
  return `<tr>
<td style="padding:12px 0;${border}vertical-align:top">
<div style="font-size:15px;font-weight:600;color:${INK}">${esc(bill.title)}</div>
<div style="font-size:13px;color:${MUTED};margin-top:4px">${when}</div>
<div style="margin-top:8px">${pill(bill)}</div>
</td>
<td align="right" style="padding:12px 0 12px 12px;${border}vertical-align:top;white-space:nowrap">
<div style="font-size:16px;font-weight:800;color:${INK}">${esc(formatFcfa(bill.toPay))}</div>${partial}
</td>
</tr>`;
}

function serviceCard(service: ReportService, base: string): string {
  const href = kpodaHref(service.url, base);
  const count = `${service.bills.length} ${service.bills.length > 1 ? "factures" : "facture"}`;
  const warning = service.providerUnavailable
    ? `<div style="margin-top:10px;padding:10px 12px;border-radius:10px;background:#F5F5F4;font-size:13px;color:${MUTED}">⏳ ${esc(service.providerLabel)} n'a pas répondu à la dernière vérification : montant à confirmer.</div>`
    : "";
  const checked = service.checkedAt ? `Vérifié ${esc(service.checkedAt)}` : "";
  const link = href ? `<a href="${href}" style="color:${BRAND_LIGHT};font-weight:700;text-decoration:none">Voir le détail →</a>` : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-radius:14px;margin:0 0 16px;border-collapse:separate">
<tr><td style="padding:16px 18px 6px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="vertical-align:middle">
<span style="font-size:22px;line-height:1">${esc(service.icon)}</span>
<span style="font-size:17px;font-weight:800;color:${INK};margin-left:6px">${esc(service.name)}</span>
<div style="font-size:12px;color:${MUTED};margin-top:4px">${esc(service.providerLabel)} · ${count}</div>
</td>
<td align="right" style="vertical-align:middle;white-space:nowrap">
<div style="font-size:11px;color:${MUTED};text-transform:uppercase;letter-spacing:1px">Sous-total</div>
<div style="font-size:18px;font-weight:800;color:${BRAND}">${esc(formatFcfa(service.amountDue))}</div>
</td>
</tr></table>
</td></tr>
<tr><td style="padding:0 18px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${service.bills.map((b, i) => billRow(b, i === service.bills.length - 1)).join("\n")}
</table>
${warning}
</td></tr>
<tr><td style="padding:10px 18px 14px;border-top:1px solid ${LINE}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-size:12px;color:${MUTED}">${checked}</td>
<td align="right" style="font-size:13px">${link}</td>
</tr></table>
</td></tr>
</table>`;
}

function upToDateBlock(services: readonly ReportService[]): string {
  if (services.length === 0) return "";
  const rows = services
    .map(
      (s) => `<tr><td style="padding:8px 0;font-size:15px;color:${INK}">${esc(s.icon)} <strong>${esc(s.name)}</strong> <span style="color:${MUTED};font-size:13px">· ${esc(s.providerLabel)}</span></td>
<td align="right" style="padding:8px 0;font-size:13px;color:#166534;font-weight:700;white-space:nowrap">✅ Rien à payer</td></tr>`,
    )
    .join("\n");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-radius:14px;background:#F0FDF4;border:1px solid #BBF7D0;margin:0 0 16px;border-collapse:separate">
<tr><td style="padding:14px 18px">
<div style="font-size:14px;font-weight:800;color:#166534;margin-bottom:4px">✅ À jour</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
</td></tr></table>`;
}

/** « Chez vos proches » : une ligne par personne, hors du total. */
function sharedBlock(shared: SharedDigest): string {
  if (shared.lines.length === 0) return "";
  const rows = shared.lines
    .map((l) => {
      const { fg, bg } = PILL[l.status];
      const detail = `${sharedCountLabel(l)}${l.openCount > 0 && l.amount !== null ? ` · ${formatFcfa(l.amount)}` : ""}`;
      return `<tr><td style="padding:8px 0;font-size:15px;color:${INK}"><strong>${esc(l.who)}</strong> <span style="color:${MUTED};font-size:13px">· ${esc(detail)}</span></td>
<td align="right" style="padding:8px 0;white-space:nowrap"><span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${bg};color:${fg};font-size:12px;font-weight:700">${esc(sharedStatusLabel(l))}</span></td></tr>`;
    })
    .join("\n");
  const more = sharedMoreLabel(shared.more);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-radius:14px;background:#EEF2FF;border:1px solid #C7D2FE;margin:0 0 16px;border-collapse:separate">
<tr><td style="padding:14px 18px">
<div style="font-size:14px;font-weight:800;color:${BRAND}">👥 Chez vos proches</div>
<div style="font-size:13px;color:${MUTED};margin-bottom:4px">Pour information : pas compté dans votre total.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
${more ? `<div style="font-size:13px;color:${MUTED};margin-top:4px">${esc(more)}</div>` : ""}
</td></tr></table>`;
}

function statChip(label: string, value: string): string {
  return `<td align="center" style="padding:0 6px"><div style="font-size:20px;font-weight:800;color:#ffffff">${esc(value)}</div><div style="font-size:11px;color:#C7D2FE;text-transform:uppercase;letter-spacing:1px;margin-top:2px">${esc(label)}</div></td>`;
}

export function summaryReportHtml(report: SummaryReport, appUrl: string): string {
  const base = appUrl.replace(/\/$/, "");
  const home = kpodaHref(report.homeUrl, base) ?? esc(base);
  const settings = kpodaHref(report.settingsUrl, base);
  const stats =
    report.billCount > 0
      ? `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:18px auto 0"><tr>
${statChip(report.billCount > 1 ? "factures" : "facture", String(report.billCount))}
${statChip("en retard", String(report.lateCount))}
${statChip("bientôt", String(report.soonCount))}
</tr></table>`
      : "";
  const hero = `<tr><td style="background:${BRAND};background-image:linear-gradient(135deg,${BRAND} 0%,${BRAND_LIGHT} 100%);padding:28px 28px 26px;text-align:center">
<div style="font-size:12px;color:#C7D2FE;text-transform:uppercase;letter-spacing:2px">${report.billCount > 0 ? "Total à payer" : "Votre situation"}</div>
<div style="font-size:${report.billCount > 0 ? "36px" : "26px"};font-weight:800;color:#ffffff;margin-top:6px">${report.billCount > 0 ? esc(formatFcfa(report.total)) : "🎉 Tout est à jour"}</div>
${stats}
</td></tr>`;

  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Votre point factures</title></head>
<body style="margin:0;padding:0;background:#FBF8F3;font-family:${FONT};color:${INK}">
<div style="display:none;max-height:0;overflow:hidden">${esc(reportHeadline(report))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF8F3"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid ${LINE};border-collapse:separate">
<tr><td style="padding:22px 28px;border-bottom:1px solid ${LINE}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-size:24px;font-weight:800;color:${INK}">Kpoda<span style="color:${BRAND_LIGHT}">.</span></td>
<td align="right" style="font-size:12px;color:${MUTED}">📊 Point factures<br>${esc(report.period)}</td>
</tr></table>
</td></tr>
${hero}
<tr><td style="padding:26px 28px 8px">
<p style="font-size:17px;font-weight:700;margin:0 0 8px">${esc(report.greeting)}</p>
<p style="font-size:15px;line-height:1.6;margin:0 0 6px">Voici le point complet de vos factures, établi le <strong>${esc(report.generatedAt)}</strong>.</p>
<p style="font-size:15px;line-height:1.6;margin:0 0 22px">${esc(reportHeadline(report))}</p>
${report.toPay.length > 0 ? `<div style="font-size:13px;font-weight:800;color:${MUTED};text-transform:uppercase;letter-spacing:1px;margin:0 0 12px">🧾 Le détail, service par service</div>` : ""}
${report.toPay.map((s) => serviceCard(s, base)).join("\n")}
${upToDateBlock(report.upToDate)}
${sharedBlock(report.shared)}
</td></tr>
<tr><td align="center" style="padding:8px 28px 28px">
<a href="${home}" style="display:inline-block;background:${BRAND_LIGHT};color:#ffffff;font-size:16px;font-weight:700;text-decoration:none;padding:14px 28px;border-radius:12px">👉 Voir et payer mes factures</a>
</td></tr>
<tr><td style="padding:18px 28px;background:#FAFAF9;border-top:1px solid ${LINE}">
<p style="font-size:13px;line-height:1.55;color:${MUTED};margin:0 0 6px">🔒 Kpoda ne vous demandera jamais votre code de connexion ni de l'argent par email ou WhatsApp. Payez toujours sur le site officiel de votre fournisseur.</p>
<p style="font-size:13px;line-height:1.55;color:${MUTED};margin:0">Vous recevez cet email parce que vous l'avez demandé depuis votre espace Kpoda.${settings ? ` <a href="${settings}" style="color:${BRAND_LIGHT}">Choisir vos messages</a>` : ""}</p>
</td></tr>
</table>
<p style="text-align:center;font-size:12px;color:${MUTED};margin:16px 0 0">Kpoda – développé par lk.corp solution</p>
</td></tr></table>
</body></html>`;
}
