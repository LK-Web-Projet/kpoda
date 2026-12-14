/**
 * Textes des messages WhatsApp (documentation/idéé.md, sections 11.5 et 11.6), en mots simples.
 *
 * Plusieurs événements pour une même personne → UN SEUL message regroupé :
 *   Bonjour Awa 👋
 *   📊 Votre point factures – décembre 2026 …
 *   🔔 Maison : 12 500 FCFA à payer avant le 15/12/2026 (dans 3 jours).
 *      👉 Payer : https://kpoda.bj/p/…
 *   ✅ Chez maman : facture de 8 000 FCFA réglée.
 *
 * Jamais de référence abonné ni de nom de titulaire dans un message : seulement le nom
 * du service choisi par la personne, le montant et la date.
 *
 * Étape 8 : ces textes deviendront les modèles soumis à Meta (nouvelle_facture,
 * echeance_proche, facture_reglee, resume_pret…), obligatoires pour écrire en premier.
 */
import { type DueEventType, type DueStatus, isOpen } from "../engines/types";
import { calendarDaysFrom, DEFAULT_TIMEZONE, DUE_DATE_PENDING, formatFcfa, formatFullDate, formatMonthYear } from "../format";
import type { NotificationType } from "../profile";
import type { DueType } from "../providers/contract";

/** Au-delà, le message renvoie vers le site. */
export const MAX_LINES_PER_MESSAGE = 8;

/**
 * Type de message (réglages de la personne) dont dépend un événement ; null = jamais envoyé.
 * Un abonnement n'a pas de « facture disponible » : sa nouvelle période est annoncée par
 * « renouvelé jusqu'au … » (renewed), puis rappelée avant la date de fin.
 */
export function preferenceFor(type: DueEventType, dueType: DueType): NotificationType | null {
  switch (type) {
    case "appeared":
    case "created":
      return dueType === "RENEWAL" ? null : "new_due";
    case "due_soon":
    case "due_today":
    case "overdue":
    case "reopened":
      return dueType === "RENEWAL" ? "expiring" : "due_soon";
    case "expired":
      return "expiring";
    case "settled":
    case "partially_paid":
    case "renewed":
      return "settled";
  }
}

/**
 * Case cochée sur le service (Follow) dont dépend un événement :
 * - notifyNew : « Nouvelle facture disponible » ;
 * - notifyReminders : « Rappel avant la date » (bientôt, aujourd'hui, en retard, expiré) ;
 * - null : toujours envoyé si le type de message est activé (réglée, renouvelé).
 */
export function followSwitchFor(type: DueEventType): "notifyNew" | "notifyReminders" | null {
  switch (type) {
    case "appeared":
    case "created":
      return "notifyNew";
    case "due_soon":
    case "due_today":
    case "overdue":
    case "reopened":
    case "expired":
      return "notifyReminders";
    default:
      return null;
  }
}

/** Événements qui demandent de payer : ils n'ont de sens que si l'échéance est encore ouverte. */
export const ACTION_EVENTS: ReadonlySet<DueEventType> = new Set([
  "appeared",
  "created",
  "due_soon",
  "due_today",
  "overdue",
  "reopened",
  "partially_paid",
]);

/** L'événement dit-il encore vrai, vu l'état actuel de l'échéance ? (facture réglée, abonnement renouvelé entre-temps : non) */
export function isStillTrue(type: DueEventType, status: DueStatus): boolean {
  if (ACTION_EVENTS.has(type)) return isOpen(status);
  if (type === "settled") return !isOpen(status);
  return type !== "expired" || status === "EXPIRED";
}

/**
 * À l'ajout d'un service, ses factures déjà là ne sont pas des nouvelles : la personne vient de les voir.
 * Seul compte ce qui arrive ensuite.
 */
export const FOLLOW_GRACE_MS = 2 * 60_000;
export const isNewsFor = (event: { readonly occurredAt: Date }, follow: { readonly createdAt: Date }) =>
  event.occurredAt.getTime() >= follow.createdAt.getTime() + FOLLOW_GRACE_MS;

/** Ordre d'affichage : le plus urgent d'abord. */
const PRIORITY: Record<DueEventType, number> = {
  overdue: 0,
  due_today: 1,
  due_soon: 2,
  reopened: 3,
  expired: 4,
  appeared: 5,
  created: 6,
  partially_paid: 7,
  settled: 8,
  renewed: 9,
};

export type MessageLine = {
  readonly type: DueEventType;
  readonly dueType: DueType;
  /** Nom du service : « Maison », « SBEE », « Loyer Cotonou ». */
  readonly serviceName: string;
  /** Service partagé par un proche : « Awa ». Absent : service à soi. */
  readonly sharedBy?: string;
  readonly amount: number | null;
  /** Reste à payer (factures payées en partie). */
  readonly balance: number | null;
  readonly dueDate: Date | null;
  /** Lien /p/… vers la page de paiement (services automatiques, échéance ouverte). */
  readonly payUrl: string | null;
  /** Abonnement renouvelé : nouvelle date de fin. */
  readonly renewedUntil?: Date | null;
};

export type SummaryBlock = {
  readonly total: number;
  readonly items: readonly { readonly serviceName: string; readonly amount: number; readonly dueDate: Date | null }[];
};

const toPay = (line: Pick<MessageLine, "amount" | "balance">) => line.balance ?? line.amount;
const fcfa = (amount: number | null) => (amount === null ? null : formatFcfa(amount));

export function eventLine(line: MessageLine, now: Date, timeZone = DEFAULT_TIMEZONE): string {
  const name = `*${line.serviceName}*${line.sharedBy ? ` (partagé par ${line.sharedBy})` : ""}`;
  const amount = fcfa(toPay(line));
  const date = line.dueDate ? formatFullDate(line.dueDate, timeZone) : null;
  const renewal = line.dueType === "RENEWAL";
  switch (line.type) {
    case "appeared":
      return `🧾 ${name} : nouvelle facture${amount ? ` de ${amount}` : ""}${date ? `, à payer avant le ${date}.` : `. ${DUE_DATE_PENDING} : nous la vérifions chaque jour.`}`;
    case "created":
      return `📅 ${name} : prochaine échéance${amount ? ` de ${amount}` : ""}${date ? ` le ${date}` : ""}.`;
    case "due_soon": {
      const days = line.dueDate ? calendarDaysFrom(now, line.dueDate, timeZone) : null;
      const when = days === null ? "" : days <= 1 ? " (demain)" : ` (dans ${days} jours)`;
      const verb = renewal ? "à renouveler" : "à payer";
      return `🔔 ${name} : ${amount ? `${amount} ` : ""}${verb}${date ? ` avant le ${date}` : ""}${when}.`;
    }
    case "due_today":
      return `⏰ ${name} : ${amount ? `${amount} ` : ""}${renewal ? "à renouveler" : "à payer"} aujourd'hui.`;
    case "overdue":
      return `⚠️ ${name} : ${amount ? `${amount} ` : ""}en retard${date ? ` (date limite : ${date})` : ""}.`;
    case "reopened":
      return `↩️ ${name} : la facture${amount ? ` de ${amount}` : ""} est de nouveau à payer.`;
    case "partially_paid":
      return `💵 ${name} : paiement partiel reçu${amount ? `, il reste ${amount} à payer` : ""}.`;
    case "settled":
      return `✅ ${name} : facture${line.amount !== null ? ` de ${formatFcfa(line.amount)}` : ""} réglée. Merci !`;
    case "renewed":
      return `✅ ${name} : abonnement renouvelé${line.renewedUntil ? ` jusqu'au ${formatFullDate(line.renewedUntil, timeZone)}` : ""}. Merci !`;
    case "expired":
      return `⛔ ${name} : abonnement expiré${date ? ` le ${date}` : ""}. Renouvelez-le pour retrouver le service.`;
  }
}

export function summaryText(summary: SummaryBlock, now: Date, timeZone = DEFAULT_TIMEZONE): string {
  const title = `📊 *Votre point factures – ${formatMonthYear(now, timeZone)}*`;
  if (summary.items.length === 0) return `${title}\n✅ Rien à payer pour le moment.`;
  const count = summary.items.length;
  const lines = summary.items
    .slice(0, MAX_LINES_PER_MESSAGE)
    .map((i) => `• ${i.serviceName} : ${formatFcfa(i.amount)}${i.dueDate ? ` avant le ${formatFullDate(i.dueDate, timeZone)}` : ""}`);
  const more = count > MAX_LINES_PER_MESSAGE ? [`• … et ${count - MAX_LINES_PER_MESSAGE} autre(s)`] : [];
  return [title, `Total à payer : *${formatFcfa(summary.total)}* (${count} ${count > 1 ? "factures" : "facture"})`, ...lines, ...more].join("\n");
}

export const sortLines = (lines: readonly MessageLine[]) => [...lines].sort((a, b) => PRIORITY[a.type] - PRIORITY[b.type]);

function linesText(lines: readonly MessageLine[], now: Date, timeZone: string, appUrl: string): string[] {
  const sorted = sortLines(lines);
  const shown = sorted.slice(0, MAX_LINES_PER_MESSAGE).map((l) => (l.payUrl ? `${eventLine(l, now, timeZone)}\n   👉 Payer : ${l.payUrl}` : eventLine(l, now, timeZone)));
  if (sorted.length > MAX_LINES_PER_MESSAGE) shown.push(`… et ${sorted.length - MAX_LINES_PER_MESSAGE} autre(s) : ${appUrl}/accueil`);
  return shown;
}

/** Message à la personne qui suit les services. */
export function userMessage(input: {
  displayName: string | null;
  summary: SummaryBlock | null;
  lines: readonly MessageLine[];
  now: Date;
  timeZone?: string;
  appUrl: string;
}): string {
  const timeZone = input.timeZone ?? DEFAULT_TIMEZONE;
  const parts = [input.displayName ? `Bonjour ${input.displayName} 👋` : "Bonjour 👋"];
  if (input.summary) parts.push(summaryText(input.summary, input.now, timeZone));
  if (input.lines.length > 0) parts.push(linesText(input.lines, input.now, timeZone, input.appUrl).join("\n\n"));
  parts.push(`Vos factures : ${input.appUrl}/accueil\nChoisir vos messages : ${input.appUrl}/parametres/rappels`);
  return parts.join("\n\n");
}

/** Notification du téléphone dont on ne dit rien de précis. */
export const PUSH_DISCREET = "Du nouveau dans vos factures.";
/** Au-delà, l'écran du téléphone coupe le texte. */
const PUSH_LINES = 3;

/**
 * Notification du téléphone : un signal court, la suite est dans l'application.
 * Par défaut, rien de personnel : l'écran verrouillé peut être lu par quelqu'un d'autre.
 * Avec les détails (choix dans Réglages) : service, montant et date, sans lien ni mise en forme.
 */
export function pushText(input: {
  details: boolean;
  summary: SummaryBlock | null;
  lines: readonly MessageLine[];
  now: Date;
  timeZone?: string;
}): string {
  const { summary, now, timeZone = DEFAULT_TIMEZONE } = input;
  const sorted = sortLines(input.lines);
  if (!input.details) {
    if (summary) return "Votre point du mois est prêt.";
    const toSee = sorted.filter((l) => ACTION_EVENTS.has(l.type) || l.type === "expired").length;
    if (toSee > 0) return `${toSee} ${toSee > 1 ? "factures" : "facture"} à regarder.`;
    return sorted.length > 0 ? "Bonne nouvelle pour vos factures." : PUSH_DISCREET;
  }
  const shown = sorted.slice(0, PUSH_LINES).map((l) => eventLine(l, now, timeZone).replaceAll("*", ""));
  if (sorted.length > PUSH_LINES) shown.push(`… et ${sorted.length - PUSH_LINES} autre(s)`);
  if (summary) {
    const count = summary.items.length;
    shown.unshift(
      count === 0 ? "📊 Votre point du mois : rien à payer." : `📊 Votre point du mois : ${formatFcfa(summary.total)} à payer (${count} ${count > 1 ? "factures" : "facture"}).`,
    );
  }
  return shown.join("\n");
}

/** Invitation à découvrir Kpoda, à la fin des messages aux proches. */
const discoverKpoda = (appUrl: string) =>
  `Vous aussi, suivez vos factures (électricité, eau, abonnements…) et recevez vos rappels à temps : ${appUrl}`;

/** Fin d'un message à un proche : comment ne plus rien recevoir. */
const stopLine = (unsubscribeUrl: string | null) =>
  unsubscribeUrl ? `Ne plus recevoir ces emails : ${unsubscribeUrl}` : "Répondez STOP pour ne plus recevoir ces rappels.";

/**
 * Message à un proche : le résumé des rappels, une invitation à découvrir Kpoda, et comment
 * arrêter (STOP sur WhatsApp ; lien « Ne plus recevoir » par email).
 */
export function contactMessage(input: {
  displayName: string | null;
  lines: readonly MessageLine[];
  now: Date;
  timeZone?: string;
  appUrl: string;
  /** Email : lien « Ne plus recevoir » ; absent : WhatsApp (STOP). */
  unsubscribeUrl?: string | null;
}): string {
  const timeZone = input.timeZone ?? DEFAULT_TIMEZONE;
  return [
    `Bonjour 👋 Rappel Kpoda pour *${input.displayName ?? "votre proche"}* :`,
    linesText(input.lines, input.now, timeZone, input.appUrl).join("\n\n"),
    discoverKpoda(input.appUrl),
    stopLine(input.unsubscribeUrl ?? null),
  ].join("\n\n");
}

/** Objet de l'email envoyé à un proche. */
export const contactEmailSubject = (ownerName: string | null) =>
  ownerName ? `Rappel des factures de ${ownerName}` : "Rappel des factures d'un proche";

/** Premier email à un proche : qui l'a ajouté, ce qu'il va recevoir, comment arrêter. */
export function contactWelcomeEmail(input: { inviterName: string | null; appUrl: string; unsubscribeUrl: string }): {
  subject: string;
  text: string;
} {
  const who = input.inviterName ? `*${input.inviterName}*` : "Un de vos proches";
  return {
    subject: input.inviterName ? `${input.inviterName} vous a ajouté sur Kpoda` : "Un proche vous a ajouté sur Kpoda",
    text: [
      "Bonjour 👋",
      `${who} vous a ajouté sur Kpoda pour recevoir un résumé des rappels de ses factures (électricité, eau, abonnements…).`,
      "Vous recevrez un court email quand une facture arrive ou qu'une date limite approche. Kpoda ne vous demandera jamais d'argent ni de code.",
      discoverKpoda(input.appUrl),
      stopLine(input.unsubscribeUrl),
    ].join("\n\n"),
  };
}

/** Objet de l'email, selon le type principal du message (le même texte que sur WhatsApp suit). */
export function emailSubject(eventType: string): string {
  switch (eventType) {
    case "monthly_summary":
      return "Votre point factures du mois";
    case "new_due":
      return "Nouvelle facture disponible";
    case "due_soon":
      return "Rappel : une date limite approche";
    case "expiring":
      return "Rappel : fin de votre abonnement";
    case "settled":
      return "Paiement confirmé";
    default:
      return "Rappel de vos factures";
  }
}

/** Invitation d'un destinataire (modèle Meta `invitation_destinataire` à l'étape 8). */
export function invitationMessage(inviterName: string | null): string {
  const who = inviterName ? `*${inviterName}*` : "Un de vos proches";
  return [
    `Bonjour 👋 ${who} vous a ajouté sur Kpoda pour recevoir les rappels de ses factures (électricité, eau, loyer…).`,
    "Kpoda ne vous demandera jamais d'argent ni de code.",
    "Acceptez-vous de recevoir ces rappels ?",
  ].join("\n\n");
}

export const INVITATION_BUTTONS = (contactId: string) => [
  { id: `contact_invite:oui:${contactId}`, title: "Accepter" },
  { id: `contact_invite:non:${contactId}`, title: "Refuser" },
];
