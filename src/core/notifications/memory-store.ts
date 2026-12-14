/**
 * Stockage en mémoire des notifications : tests, et comportement de référence que le stockage
 * PostgreSQL (src/lib/stores/notifications.ts) doit reproduire à l'identique.
 * Il s'appuie sur le stockage mémoire des cas d'usage (comptes, suivis, échéances, événements).
 */
import { DEFAULT_TIMEZONE } from "../format/date";
import { DEFAULT_REMINDER_DAY, DEFAULT_REMINDER_HOUR } from "../profile";
import type { MemoryServiceStore } from "../use-cases/memory-store";
import { type ContactChannel, type ContactRecord, contactReceives, personKey } from "../use-cases/types";
import {
  type DeliveryOutcome,
  DuplicateDeliveryError,
  type NewNotification,
  type NotificationKind,
  type NotificationStore,
  type RecipientRecord,
} from "./types";

/** Un proche connu par son compte (« account ») n'est prévenu que par lui : aucun message ne part d'ici. */
const isReachable = (c: ContactRecord): c is ContactRecord & { readonly channel: ContactChannel } => c.channel !== "account";

export type MemoryUser = {
  active: boolean;
  displayName: string | null;
  /** Numéro vérifié, ou null. */
  phone: string | null;
  /** Adresse email vérifiée, ou null. */
  email: string | null;
  notifyByEmail: boolean;
  notifyByWhatsapp: boolean;
  /** Appareils abonnés aux notifications. */
  pushDevices: number;
  pushDetails: boolean;
  reminderDay: number;
  reminderHour: number;
  timezone: string;
  notifications: Partial<Record<string, boolean>>;
};

export type MemoryNotification = Omit<NewNotification, "key" | "kind" | "template"> & {
  /** Devient « template » si le message est parti hors de la fenêtre de 24 h. */
  kind: NotificationKind;
  template: string | null;
  id: string;
  status: "queued" | "sent" | "delivered" | "read" | "failed";
  attempts: number;
  providerMessageId: string | null;
  error: string | null;
  createdAt: Date;
  sentAt: Date | null;
};

export type MemoryNotificationStore = NotificationStore & {
  readonly users: Map<string, MemoryUser>;
  readonly notifications: MemoryNotification[];
  readonly deliveries: Map<string, { outcome: DeliveryOutcome; notificationId: string | null }>;
  readonly notified: Map<string, Date>;
  readonly invited: Map<string, Date>;
  /** Ajoute une personne (valeurs par défaut des réglages). */
  addUser(userId: string, user?: Partial<MemoryUser>): MemoryUser;
};

export function createMemoryNotificationStore(services: MemoryServiceStore): MemoryNotificationStore {
  let seq = 0;
  const users = new Map<string, MemoryUser>();
  const notifications: MemoryNotification[] = [];
  const deliveries = new Map<string, { outcome: DeliveryOutcome; notificationId: string | null }>();
  const notified = new Map<string, Date>();
  const invited = new Map<string, Date>();

  const shareStatusOf = (c: ContactRecord) => [...services.shares.values()].find((s) => s.contactId === personKey(c))?.status;
  /** Prévenu par son propre compte, ou ne veut plus l'être : plus de message à ce proche. */
  const leftToAccount = (c: ContactRecord) => ["accepted", "left"].includes(shareStatusOf(c) ?? "");

  const recipientOf = (userId: string, user: MemoryUser): RecipientRecord => ({
    userId,
    active: user.active,
    displayName: user.displayName,
    phone: user.phone,
    email: user.email,
    notifyByEmail: user.notifyByEmail,
    notifyByWhatsapp: user.notifyByWhatsapp,
    pushDevices: user.pushDevices,
    pushDetails: user.pushDetails,
    reminderDay: user.reminderDay,
    reminderHour: user.reminderHour,
    timezone: user.timezone,
    notifications: { ...user.notifications },
    contacts: [...services.contacts.values()]
      .filter(isReachable)
      .filter((c) => c.userId === userId && c.status === "ACTIVE" && !leftToAccount(c))
      .map((c) => ({ id: c.id, channel: c.channel, address: c.address, allServices: c.allServices, followIds: c.followIds })),
  });

  /** Adresse actuelle du proche, s'il reçoit encore TOUS les services dont parle ce message. */
  const contactAddress = (n: MemoryNotification): string | null => {
    const contact = n.contactId ? services.contacts.get(n.contactId) : undefined;
    if (contact?.status !== "ACTIVE" || !isReachable(contact) || shareStatusOf(contact) === "left") return null;
    const stillShared = n.payload.dueIds.every((dueId) => {
      const accountId = services.dues.get(dueId)?.serviceAccountId;
      const follow = [...services.follows.values()].find((f) => f.userId === n.userId && f.serviceAccountId === accountId);
      return contact.allServices || (follow !== undefined && contactReceives(contact, follow.id));
    });
    return stillShared ? contact.address : null;
  };
  /** La personne suit encore tous les services dont parle ce message (service supprimé, partage terminé : non). */
  const stillFollowed = (n: MemoryNotification) =>
    n.payload.dueIds.every((dueId) => {
      const accountId = services.dues.get(dueId)?.serviceAccountId;
      return [...services.follows.values()].some((f) => f.userId === n.userId && f.serviceAccountId === accountId);
    });

  return {
    users,
    notifications,
    deliveries,
    notified,
    invited,

    addUser(userId, user = {}) {
      const record: MemoryUser = {
        active: true,
        displayName: null,
        phone: null,
        email: null,
        notifyByEmail: true,
        notifyByWhatsapp: true,
        pushDevices: 0,
        pushDetails: false,
        reminderDay: DEFAULT_REMINDER_DAY,
        reminderHour: DEFAULT_REMINDER_HOUR,
        timezone: DEFAULT_TIMEZONE,
        notifications: {},
        ...user,
      };
      users.set(userId, record);
      services.people.set(userId, { displayName: record.displayName, email: record.email, phone: record.phone });
      return record;
    },

    async listPendingEvents(limit) {
      return services.events
        .filter((e) => !notified.has(e.id))
        .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())
        .slice(0, limit)
        .flatMap((e) =>
          services.newsOf(e).map((news) => ({
            ...news,
            deliveredTo: [...deliveries.keys()].filter((k) => k.startsWith(`${e.id}:`)).map((k) => k.slice(e.id.length + 1)),
          })),
        );
    },

    async listFollowers(accountIds) {
      const ids = new Set(accountIds);
      const found = [...services.follows.values()].filter((f) => ids.has(f.serviceAccountId));
      return (await Promise.all(found.map((f) => services.getFollow(f.id)))).filter((f) => f !== null);
    },

    async getRecipients(userIds) {
      return userIds.flatMap((id) => {
        const user = users.get(id);
        return user ? [recipientOf(id, user)] : [];
      });
    },

    async listSummaryCandidates({ days, monthKey }) {
      return [...users.entries()]
        .filter(([, u]) => u.active && (u.phone !== null || u.email !== null) && days.includes(u.reminderDay))
        // Clé « monthly_summary:<personne>:<canal>:<mois> » : déjà reçu ce mois-ci, sur un canal au moins.
        .filter(([id]) => !notifications.some((n) => n.dedupeKey?.startsWith(`monthly_summary:${id}:`) && n.dedupeKey.endsWith(`:${monthKey}`)))
        .map(([id]) => id);
    },

    async recordDispatch({ notifications: news, deliveries: traces }, now) {
      // « Transaction » : tout est vérifié avant la moindre écriture.
      for (const d of traces) if (deliveries.has(`${d.dueEventId}:${d.userId}`)) throw new DuplicateDeliveryError(d.dueEventId);
      for (const n of news) if (n.dedupeKey && notifications.some((x) => x.dedupeKey === n.dedupeKey)) throw new DuplicateDeliveryError(n.dedupeKey);
      const ids = new Map<string, string>();
      for (const { key, ...n } of news) {
        const id = `ntf_${++seq}`;
        notifications.push({ ...n, id, status: "queued", attempts: 0, providerMessageId: null, error: null, createdAt: now, sentAt: null });
        ids.set(key, id);
      }
      for (const d of traces) {
        deliveries.set(`${d.dueEventId}:${d.userId}`, { outcome: d.outcome, notificationId: d.notificationKey ? (ids.get(d.notificationKey) ?? null) : null });
      }
      return ids;
    },

    async markEventsNotified(eventIds, now) {
      for (const id of eventIds) notified.set(id, now);
    },

    async listUnsent({ since, maxAttempts, createdBefore }) {
      return notifications
        .filter((n) => n.createdAt >= since && n.attempts < maxAttempts)
        .filter((n) => n.status === "failed" || (n.status === "queued" && n.createdAt < createdBefore))
        .map((n) => {
          const user = users.get(n.userId);
          const own = n.channel === "push" ? (user?.pushDevices ? n.userId : null) : n.channel === "email" ? user?.email : user?.phone;
          const to = !user?.active ? null : n.contactId ? contactAddress(n) : stillFollowed(n) ? (own ?? null) : null;
          return {
            id: n.id,
            userId: n.userId,
            contactId: n.contactId,
            channel: n.channel,
            eventType: n.eventType,
            template: n.template,
            to,
            ownerName: user?.displayName ?? null,
            pushDetails: user?.pushDetails ?? false,
            messageText: n.messageText,
            attempts: n.attempts,
            createdAt: n.createdAt,
          };
        });
    },

    async markNotification(id, result, now) {
      const n = notifications.find((x) => x.id === id);
      if (!n) return;
      n.status = result.status;
      n.error = result.error;
      n.attempts += 1;
      n.sentAt = result.status === "sent" ? now : n.sentAt;
      if (result.providerMessageId) n.providerMessageId = result.providerMessageId;
      if (result.template) {
        n.kind = "template";
        n.template = result.template;
      }
    },

    async findByProviderMessageId(providerMessageId) {
      const n = notifications.find((x) => x.providerMessageId === providerMessageId);
      return n ? { id: n.id, userId: n.userId, eventType: n.eventType, status: n.status, sentAt: n.sentAt } : null;
    },

    async setDeliveryStatus(id, status, error) {
      const n = notifications.find((x) => x.id === id);
      if (!n) return;
      n.status = status;
      n.error = error;
    },

    async findForDetail(id) {
      const n = notifications.find((x) => x.id === id);
      if (!n) return null;
      const user = users.get(n.userId);
      const to = !user?.active ? null : n.contactId ? contactAddress(n) : stillFollowed(n) ? (user.phone ?? null) : null;
      return { id: n.id, userId: n.userId, contactId: n.contactId, channel: n.channel, eventType: n.eventType, messageText: n.messageText, to };
    },

    async listInvitationsToSend({ limit, createdAfter, channels }) {
      return [...services.contacts.values()]
        .filter(isReachable)
        .filter((c) => c.status === "PENDING" && !leftToAccount(c) && !invited.has(c.id) && channels.includes(c.channel) && c.createdAt >= createdAfter)
        .slice(0, limit)
        .map((c) => ({ contactId: c.id, channel: c.channel, address: c.address, inviterName: users.get(c.userId)?.displayName ?? null }));
    },

    async markInvited(contactId, now, options) {
      if (invited.has(contactId)) return;
      invited.set(contactId, now);
      const contact = services.contacts.get(contactId);
      if (options?.activate && contact?.status === "PENDING") services.contacts.set(contactId, { ...contact, status: "ACTIVE" });
    },
  };
}

