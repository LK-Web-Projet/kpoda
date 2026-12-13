/**
 * Envoi des notifications (tâche dispatch-notifications, toutes les 15 minutes ;
 * documentation/idéé.md, sections 10 et 11.6).
 *
 * Pour chaque personne qui suit un compte ayant de nouveaux événements :
 * 1. décider, événement par événement : envoyer, ou écarter (service coupé, type de message
 *    désactivé, aucun numéro, plus d'actualité…), ou attendre (hors de son créneau d'envoi) ;
 * 2. regrouper ce qui part en UN message (plus le résumé du mois si c'est le jour) ; chaque proche
 *    a le sien, avec les seuls services choisis pour lui (rien à dire sur eux : aucun message) ;
 * 3. enregistrer, EN UNE TRANSACTION, la notification et une trace par (événement, personne) :
 *    la clé primaire de cette trace garantit qu'une personne n'est jamais prévenue deux fois
 *    du même événement, même si la tâche est relancée ;
 * 4. envoyer, puis noter le résultat. Un envoi en échec est réessayé (3 fois au plus, dans les 24 h).
 *
 * Service partagé (étape 9 bis) : un proche qui a accepté le partage suit le service avec son propre
 * compte (rôle « viewer »). Il est prévenu comme tout le monde, selon SES réglages ; il n'est alors
 * plus prévenu comme proche, et ses propres proches ne reçoivent jamais un service partagé avec lui.
 *
 * Un événement est « traité » (DueEvent.notifiedAt) quand tous ses suiveurs l'ont été.
 * Quelqu'un qui commence à suivre un compte ne reçoit pas les événements d'avant
 * (sinon : « nouvelle facture » pour une facture qu'il vient de voir en ajoutant le service).
 */
import { track } from "../analytics";
import { isOpen } from "../engines/types";
import { DEFAULT_TIMEZONE } from "../format/date";
import { type E164, isAllowedPhoneCountry } from "../format/phone";
import { enforce } from "../security";
import { isAutomatic, type ProviderDefinition } from "../providers/contract";
import { contactUnsubscribeUrl } from "../use-cases/contacts";
import { PAYMENT_LINK_TTL_DAYS } from "../use-cases/payments";
import { serviceName } from "../use-cases/services";
import { settledNotificationsHeld } from "../use-cases/sync";
import { type AccountRecord, contactReceives, type ContactServices, type FollowRecord } from "../use-cases/types";
import {
  ACTION_EVENTS,
  contactEmailSubject,
  contactMessage,
  emailSubject,
  followSwitchFor,
  isNewsFor,
  isStillTrue,
  type MessageLine,
  preferenceFor,
  PUSH_DISCREET,
  pushText,
  sortLines,
  type SummaryBlock,
  userMessage,
} from "./compose";
import { DEFAULT_WINDOW, isInWindow, isSummaryDue, monthKey, summaryDaysFor, windowFor } from "./schedule";
import { reminderTemplate } from "./templates";
import {
  type Channel,
  type DeliveryInput,
  type DeliveryOutcome,
  DuplicateDeliveryError,
  type NewNotification,
  type NotificationDeps,
  type PendingEvent,
  type RecipientRecord,
} from "./types";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** Au-delà de 3 jours, un événement n'est plus envoyé (pas de message périmé après une panne). */
export const STALE_AFTER_MS = 3 * DAY_MS;
export const MAX_SEND_ATTEMPTS = 3;
/** Une notification restée « queued » plus de 5 minutes (arrêt brutal) est renvoyée. */
const STUCK_AFTER_MS = 5 * MINUTE_MS;
const PENDING_LIMIT = 5000;

export type DispatchReport = {
  readonly events: number;
  readonly messagesSent: number;
  readonly messagesFailed: number;
  readonly eventsCompleted: number;
};

/** Ce proche reçoit-il ce service ? Jamais un service que la personne reçoit elle-même en partage. */
const contactGets = (contact: ContactServices, follow: FollowRecord) => follow.role === "owner" && contactReceives(contact, follow.id);

/** Type principal d'un message : celui de sa ligne la plus importante ; null s'il n'a rien à dire. */
function mainTypeOf(lines: readonly MessageLine[]): string | null {
  const first = sortLines(lines)[0];
  return first ? (preferenceFor(first.type, first.dueType) ?? first.type) : null;
}

type Decision = { readonly outcome: DeliveryOutcome } | { readonly outcome: "wait" };

/**
 * Où écrire à la personne : chaque moyen qu'elle a coché (« Recevoir mes rappels par »),
 * s'il est vérifié et disponible. WhatsApp et email cochés : le même rappel part des deux côtés.
 * Les notifications du téléphone s'y ajoutent, en dernier : ce sont des signaux courts, pas le message.
 */
export function userChannelsFor(
  recipient: Pick<RecipientRecord, "userId" | "phone" | "email" | "notifyByEmail" | "notifyByWhatsapp" | "pushDevices">,
  deps: Pick<NotificationDeps, "whatsappEnabled" | "emailSender" | "push">,
): ReadonlyArray<{ readonly channel: Channel; readonly to: string }> {
  const channels: Array<{ channel: Channel; to: string }> = [];
  if (deps.whatsappEnabled !== false && recipient.notifyByWhatsapp && recipient.phone) channels.push({ channel: "whatsapp", to: recipient.phone });
  if (deps.emailSender && recipient.notifyByEmail && recipient.email) channels.push({ channel: "email", to: recipient.email });
  if (deps.push && recipient.pushDevices > 0) channels.push({ channel: "push", to: recipient.userId });
  return channels;
}

/** Proches joignables : sur WhatsApp (sauf pendant la pause) ou par email (si l'envoi d'emails est branché). */
const reachableContacts = (recipient: RecipientRecord, deps: Pick<NotificationDeps, "whatsappEnabled" | "emailSender">) =>
  recipient.contacts.filter((c) => (c.channel === "email" ? Boolean(deps.emailSender) : deps.whatsappEnabled !== false));

export async function dispatchNotifications(deps: NotificationDeps): Promise<DispatchReport> {
  const { store, services } = deps;
  const now = services.now();
  const retried = await retryUnsent(deps, now);

  const events = await store.listPendingEvents(PENDING_LIMIT);
  const accountIds = [...new Set(events.map((e) => e.due.serviceAccountId))];
  const follows = await store.listFollowers(accountIds);
  const followsByAccount = groupBy(follows, (f) => f.serviceAccountId);

  const summaryUsers = new Set(
    await store.listSummaryCandidates({ days: summaryDaysFor(now, DEFAULT_TIMEZONE), monthKey: monthKey(now, DEFAULT_TIMEZONE) }),
  );
  const userIds = [...new Set([...follows.map((f) => f.userId), ...summaryUsers])];
  const recipients = new Map((await store.getRecipients(userIds)).map((r) => [r.userId, r]));

  // Caches de la passe : comptes, fournisseurs, disjoncteur « réglée », liens de paiement.
  const accounts = new Map<string, { account: AccountRecord; provider: ProviderDefinition } | null>();
  async function accountOf(id: string) {
    if (!accounts.has(id)) {
      const account = await services.store.getAccount(id);
      const provider = account ? services.findProvider(account.providerCode) : undefined;
      accounts.set(id, account && provider ? { account, provider } : null);
    }
    return accounts.get(id) ?? null;
  }
  const breaker = new Map<string, boolean>();
  async function settledHeld(providerCode: string) {
    if (!breaker.has(providerCode)) breaker.set(providerCode, (await settledNotificationsHeld(services, providerCode)).hold);
    return breaker.get(providerCode) ?? false;
  }
  const payUrls = new Map<string, string>();
  async function payUrlFor(event: PendingEvent, provider: ProviderDefinition) {
    if (!isAutomatic(provider) || !isOpen(event.due.status)) return null;
    let url = payUrls.get(event.due.id);
    if (!url) {
      const token = services.crypto.randomToken();
      await services.store.createPaymentLink(
        {
          tokenHash: services.crypto.tokenHash(token),
          serviceAccountId: event.due.serviceAccountId,
          dueId: event.due.id,
          expiresAt: new Date(now.getTime() + PAYMENT_LINK_TTL_DAYS * DAY_MS),
        },
        now,
      );
      url = `${deps.appUrl}/p/${token}`;
      payUrls.set(event.due.id, url);
    }
    return url;
  }

  async function decide(event: PendingEvent, follow: FollowRecord, recipient: RecipientRecord | undefined): Promise<Decision> {
    const resolved = await accountOf(event.due.serviceAccountId);
    if (!recipient?.active || !resolved) return { outcome: "no_channel" };
    const preference = preferenceFor(event.type, event.due.type);
    if (now.getTime() - event.occurredAt.getTime() > STALE_AFTER_MS) return { outcome: "stale" };
    // Réglée, rouverte ou renouvelée entre-temps : ce n'est plus vrai.
    if (!isStillTrue(event.type, event.due.status)) return { outcome: "stale" };
    if (event.type === "settled" && event.due.settledBy === "user") return { outcome: "self" };
    if (event.type === "settled" && (await settledHeld(resolved.account.providerCode))) return { outcome: "wait" };
    if (follow.muted) return { outcome: "muted" };
    if (preference === null || recipient.notifications[preference] === false) return { outcome: "preference" };
    // Cases du service : « Nouvelle facture disponible », « Rappel avant la date ».
    const serviceSwitch = followSwitchFor(event.type);
    if (serviceSwitch && !follow[serviceSwitch]) return { outcome: "preference" };
    const someoneToTell = userChannelsFor(recipient, deps).length > 0 || reachableContacts(recipient, deps).some((c) => contactGets(c, follow));
    if (!someoneToTell) return { outcome: "no_channel" };
    if (!isInWindow(now, windowFor(recipient.reminderHour), recipient.timezone)) return { outcome: "wait" };
    return { outcome: "sent" };
  }

  // Ce qui est décidé pendant la passe (pour savoir quels événements sont complètement traités).
  const handled = new Set<string>(events.flatMap((e) => e.deliveredTo.map((u) => `${e.id}:${u}`)));
  let messagesSent = retried.sent;
  let messagesFailed = retried.failed;

  const eventsByUser = new Map<string, Array<{ event: PendingEvent; follow: FollowRecord }>>();
  for (const event of events) {
    for (const follow of followsByAccount.get(event.due.serviceAccountId) ?? []) {
      if (!isNewsFor(event, follow) || event.deliveredTo.includes(follow.userId)) continue;
      const list = eventsByUser.get(follow.userId) ?? [];
      list.push({ event, follow });
      eventsByUser.set(follow.userId, list);
    }
  }
  for (const userId of summaryUsers) if (!eventsByUser.has(userId)) eventsByUser.set(userId, []);

  for (const [userId, items] of eventsByUser) {
    const recipient = recipients.get(userId);
    const deliveries: DeliveryInput[] = [];
    const included: Array<{ event: PendingEvent; follow: FollowRecord }> = [];
    for (const item of items) {
      const decision = await decide(item.event, item.follow, recipient);
      if (decision.outcome === "wait") continue;
      if (decision.outcome === "sent") included.push(item);
      else deliveries.push({ dueEventId: item.event.id, userId, outcome: decision.outcome, notificationKey: null });
    }

    const userChannels = recipient ? userChannelsFor(recipient, deps) : [];
    const summary =
      recipient?.active && userChannels.length > 0 && summaryUsers.has(userId) && recipient.notifications.monthly_summary !== false &&
      isSummaryDue(now, recipient.reminderDay, recipient.reminderHour, recipient.timezone)
        ? await summaryFor(deps, userId)
        : null;

    const notifications: NewNotification[] = [];
    if (recipient && (included.length > 0 || summary)) {
      // Un même échéance peut avoir plusieurs événements en attente : seul le plus récent est dit.
      const latestByDue = new Map<string, { event: PendingEvent; follow: FollowRecord }>();
      for (const item of included) {
        const current = latestByDue.get(item.event.due.id);
        if (!current || current.event.occurredAt.getTime() <= item.event.occurredAt.getTime()) latestByDue.set(item.event.due.id, item);
      }
      const entries: Array<{ follow: FollowRecord; dueId: string; line: MessageLine }> = [];
      for (const { event, follow } of latestByDue.values()) {
        const resolved = await accountOf(event.due.serviceAccountId);
        if (!resolved) continue;
        entries.push({
          follow,
          dueId: event.due.id,
          line: {
            type: event.type,
            dueType: event.due.type,
            serviceName: serviceName(follow, resolved.account, resolved.provider),
            ...(follow.role === "viewer" ? { sharedBy: follow.shared?.ownerName ?? "un proche" } : {}),
            amount: event.due.amount,
            balance: event.due.balance,
            dueDate: event.due.dueDate,
            payUrl: ACTION_EVENTS.has(event.type) ? await payUrlFor(event, resolved.provider) : null,
            renewedUntil: event.type === "renewed" ? dayOf(event.after?.expiresAt) : null,
          },
        });
      }
      const lines = entries.map((e) => e.line);
      const eventIds = included.map((i) => i.event.id);
      const dueIds = [...latestByDue.keys()];
      const mainType: string = summary ? "monthly_summary" : (mainTypeOf(lines) ?? "monthly_summary");
      const tz = recipient.timezone;

      const text = userMessage({ displayName: recipient.displayName, summary: summary?.block ?? null, lines, now, timeZone: tz, appUrl: deps.appUrl });
      const short = pushText({ details: recipient.pushDetails, summary: summary?.block ?? null, lines, now, timeZone: tz });
      for (const { channel } of userChannels) {
        notifications.push({
          key: `user:${userId}:${channel}`,
          userId,
          contactId: null,
          channel,
          eventType: mainType,
          kind: "freeform",
          template: null,
          payload: { eventIds, dueIds },
          messageText: channel === "push" ? short : text,
          // Un résumé par personne, par canal et par mois (le mois reste à la fin : listSummaryCandidates).
          dedupeKey: summary ? `monthly_summary:${userId}:${channel}:${monthKey(now, tz)}` : null,
        });
      }
      for (const contact of reachableContacts(recipient, deps)) {
        // Seulement les services choisis pour ce proche.
        const own = entries.filter((e) => contactGets(contact, e.follow));
        const ownType = mainTypeOf(own.map((e) => e.line));
        if (ownType === null) continue;
        const ownDues = new Set(own.map((e) => e.dueId));
        notifications.push({
          key: `contact:${contact.id}`,
          userId,
          contactId: contact.id,
          channel: contact.channel,
          eventType: ownType,
          kind: "freeform",
          template: null,
          payload: { eventIds: included.filter((i) => ownDues.has(i.event.due.id)).map((i) => i.event.id), dueIds: [...ownDues] },
          messageText: contactMessage({
            displayName: recipient.displayName,
            lines: own.map((e) => e.line),
            now,
            timeZone: tz,
            appUrl: deps.appUrl,
            unsubscribeUrl: contact.channel === "email" ? contactUnsubscribeUrl(deps.appUrl, services.crypto, contact.id) : null,
          }),
          dedupeKey: null,
        });
      }
      // Trace de chaque événement : le message de la personne, sinon celui du premier proche qui en parle.
      const userKey = notifications.find((n) => n.contactId === null)?.key;
      for (const { event } of included) {
        const key = userKey ?? notifications.find((n) => n.payload.eventIds.includes(event.id))?.key ?? null;
        deliveries.push({ dueEventId: event.id, userId, outcome: key ? "sent" : "no_channel", notificationKey: key });
      }
    }

    if (deliveries.length === 0 && notifications.length === 0) continue;
    let created: ReadonlyMap<string, string>;
    try {
      created = await store.recordDispatch({ notifications, deliveries }, now);
    } catch (error) {
      // Déjà traité par une autre passe : rien n'est envoyé une deuxième fois.
      if (error instanceof DuplicateDeliveryError) continue;
      throw error;
    }
    for (const d of deliveries) handled.add(`${d.dueEventId}:${d.userId}`);

    for (const notification of notifications) {
      const id = created.get(notification.key);
      if (!id) continue;
      const to =
        notification.contactId === null
          ? userChannels.find((c) => c.channel === notification.channel)?.to
          : recipient?.contacts.find((c) => c.id === notification.contactId)?.address;
      const ok = await sendOne(
        deps,
        {
          id,
          channel: notification.channel,
          to: to ?? null,
          messageText: notification.messageText,
          eventType: notification.eventType,
          template: notification.template,
          userId,
          contactId: notification.contactId,
          ownerName: recipient?.displayName ?? null,
        },
        now,
      );
      if (ok) messagesSent += 1;
      else messagesFailed += 1;
    }
  }

  // Événements entièrement traités : chaque suiveur concerné a sa trace.
  const completed = events
    .filter((event) =>
      (followsByAccount.get(event.due.serviceAccountId) ?? [])
        .filter((f) => isNewsFor(event, f))
        .every((f) => handled.has(`${event.id}:${f.userId}`)),
    )
    .map((e) => e.id);
  if (completed.length > 0) await store.markEventsNotified(completed, now);

  return { events: events.length, messagesSent, messagesFailed, eventsCompleted: completed.length };
}

/** Résumé du mois : toutes les échéances ouvertes de SES services (services coupés compris, services partagés non). */
export async function summaryFor(deps: Pick<NotificationDeps, "services">, userId: string): Promise<{ block: SummaryBlock } | null> {
  const { services } = deps;
  const follows = await services.store.listFollows(userId);
  if (follows.length === 0) return null;
  const items: Array<{ serviceName: string; amount: number; dueDate: Date | null }> = [];
  for (const follow of follows) {
    const account = await services.store.getAccount(follow.serviceAccountId);
    const provider = account ? services.findProvider(account.providerCode) : undefined;
    if (!account || !provider) continue;
    for (const due of await services.store.listDues(account.id)) {
      if (!isOpen(due.status)) continue;
      items.push({ serviceName: serviceName(follow, account, provider), amount: due.balance ?? due.amount ?? 0, dueDate: due.dueDate });
    }
  }
  items.sort((a, b) => (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity));
  return { block: { total: items.reduce((sum, i) => sum + i.amount, 0), items } };
}

async function sendOne(
  deps: NotificationDeps,
  n: {
    id: string;
    channel: Channel;
    to: string | null;
    messageText: string;
    eventType: string;
    template: string | null;
    userId: string;
    /** Message à un proche : objet et lien « Ne plus recevoir » propres. */
    contactId: string | null;
    ownerName: string | null;
  },
  now: Date,
): Promise<boolean> {
  if (!n.to) {
    await deps.store.markNotification(n.id, { status: "failed", error: "destinataire injoignable" }, now);
    return false;
  }
  let providerMessageId: string | null = null;
  let template: string | null = null;
  try {
    if (n.channel === "push") {
      if (!deps.push) throw new Error("notifications du téléphone non branchées");
      // La marque est celle du message : un réessai remplace, sans s'ajouter.
      const { delivered, error } = await deps.push(n.to, { title: "Kpoda", body: n.messageText, path: "/notifications", tag: n.id }, now);
      if (delivered === 0) throw new Error(error ?? "aucun appareil joignable");
    } else if (n.channel === "email") {
      if (!deps.emailSender) throw new Error("envoi d'emails non configuré");
      await deps.emailSender.sendNotification(
        n.to,
        n.contactId
          ? {
              subject: contactEmailSubject(n.ownerName),
              text: n.messageText,
              unsubscribeUrl: contactUnsubscribeUrl(deps.appUrl, deps.services.crypto, n.contactId),
            }
          : { subject: emailSubject(n.eventType), text: n.messageText },
      );
    } else {
      // Réessai d'un message WhatsApp alors que WhatsApp vient d'être mis en pause : il attend.
      if (deps.whatsappEnabled === false) throw new Error("WhatsApp en pause");
      // Anti-fraude et coûts : seulement les pays ouverts, même pour un numéro déjà enregistré.
      if (!isAllowedPhoneCountry(n.to as E164, deps.services.allowedCallingCodes)) throw new Error("pays non ouvert");
      const windowOpen = deps.whatsappWindowOpen ? await deps.whatsappWindowOpen(n.to, now) : true;
      if (!windowOpen && deps.sender.sendTemplate) {
        // Hors fenêtre de 24 h : modèle validé, puis le texte complet quand la personne touche [Voir le message].
        await enforce(deps.services.rateLimits, [["waTemplatePerUserDay", n.userId]], now);
        const message = reminderTemplate({ notificationId: n.id, eventType: n.eventType, ownerName: n.ownerName, toContact: n.contactId !== null });
        providerMessageId = (await deps.sender.sendTemplate(n.to, message)) ?? null;
        template = message.name;
      } else {
        providerMessageId = (await deps.sender.sendText(n.to, n.messageText)) ?? null;
      }
    }
  } catch (error) {
    await deps.store.markNotification(n.id, { status: "failed", error: (error instanceof Error ? error.message : String(error)).slice(0, 300) }, now);
    return false;
  }
  await deps.store.markNotification(n.id, { status: "sent", error: null, providerMessageId, template }, now);
  const usedTemplate = template ?? n.template;
  await track(
    deps.services.analytics,
    "reminder.sent",
    { type: n.eventType, channel: n.channel, ...(usedTemplate ? { template: usedTemplate } : {}) },
    { source: "worker", userId: n.userId, now },
  );
  return true;
}

/** Réessaie les envois en échec, et ceux restés en attente après un arrêt brutal (dans les heures permises). */
async function retryUnsent(deps: NotificationDeps, now: Date): Promise<{ sent: number; failed: number }> {
  if (!isInWindow(now, DEFAULT_WINDOW, DEFAULT_TIMEZONE)) return { sent: 0, failed: 0 };
  const unsent = await deps.store.listUnsent({
    since: new Date(now.getTime() - DAY_MS),
    maxAttempts: MAX_SEND_ATTEMPTS,
    createdBefore: new Date(now.getTime() - STUCK_AFTER_MS),
  });
  let sent = 0;
  let failed = 0;
  for (const n of unsent) {
    // Détails refusés depuis le premier essai : le réessai ne dit plus rien de précis.
    const messageText = n.channel === "push" && !n.pushDetails ? PUSH_DISCREET : n.messageText;
    if (await sendOne(deps, { ...n, messageText }, now)) sent += 1;
    else failed += 1;
  }
  return { sent, failed };
}

/** « 2027-01-01 » (instantané d'événement) → date ; sinon null. */
function dayOf(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const list = map.get(key(item)) ?? [];
    list.push(item);
    map.set(key(item), list);
  }
  return map;
}

