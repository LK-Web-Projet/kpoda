/**
 * Stockage PostgreSQL des notifications (contrat : src/core/notifications/types.ts).
 * Comportement de référence : src/core/notifications/memory-store.ts, couvert par
 * tests/core/notifications.test.ts.
 *
 * - Notification.messageText est chiffré par l'extension Prisma (🔒) ;
 * - recordDispatch : une transaction ; la clé primaire (événement, personne) d'EventDelivery
 *   et l'unicité de Notification.dedupeKey empêchent tout envoi en double.
 */
import "server-only";
import type { DueEventType, DueStatus } from "@/core/engines/types";
import { DuplicateDeliveryError, type NotificationStore, type PendingEvent, type RecipientRecord } from "@/core/notifications";
import type { DueType } from "@/core/providers/contract";
import { contactReceives, personKey } from "@/core/use-cases/types";
import { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/lib/db";
import { DUE_EVENT_TYPES, FOLLOW_SELECT, oneOf, toFollow, toSnapshot } from "./services";

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

type NotificationsDb = Pick<Db, "$transaction" | "dueEvent" | "eventDelivery" | "follow" | "user" | "notification" | "contact" | "due" | "serviceShare">;

const CONTACT_SERVICES = { allServices: true, services: { select: { followId: true } } } as const;

/** Échéances dont parle un message (Notification.payload.dueIds). */
function dueIdsOf(payload: unknown): string[] {
  const ids = payload !== null && typeof payload === "object" && "dueIds" in payload ? payload.dueIds : null;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

type MessageRef = { readonly id: string; readonly userId: string; readonly contactId: string | null; readonly payload: unknown };

/** Réponses des proches au partage, par clé de proche (personKey). */
async function shareStatuses(db: NotificationsDb, keys: readonly string[]): Promise<Map<string, string>> {
  if (keys.length === 0) return new Map();
  const rows = await db.serviceShare.findMany({ where: { contactId: { in: [...new Set(keys)] } }, select: { contactId: true, status: true } });
  return new Map(rows.map((s) => [s.contactId, s.status]));
}
/** Prévenu par son propre compte, ou ne veut plus l'être : plus de message à ce proche. */
const leftToAccount = (status: string | undefined) => status === "accepted" || status === "left";

/** Suivi (Follow.id) de la personne du message pour le compte de chaque échéance ; absent : plus suivi. */
async function followsByDue(db: NotificationsDb, messages: readonly MessageRef[]): Promise<(userId: string, dueId: string) => string | undefined> {
  const dueIds = [...new Set(messages.flatMap((m) => dueIdsOf(m.payload)))];
  const accountOf = new Map(
    (dueIds.length > 0 ? await db.due.findMany({ where: { id: { in: dueIds } }, select: { id: true, serviceAccountId: true } }) : []).map((d) => [
      d.id,
      d.serviceAccountId,
    ]),
  );
  const follows = new Map(
    (accountOf.size > 0
      ? await db.follow.findMany({
          where: { userId: { in: messages.map((m) => m.userId) }, serviceAccountId: { in: [...new Set(accountOf.values())] } },
          select: { id: true, userId: true, serviceAccountId: true },
        })
      : []
    ).map((f) => [`${f.userId}:${f.serviceAccountId}`, f.id]),
  );
  return (userId, dueId) => follows.get(`${userId}:${accountOf.get(dueId)}`);
}

/** Messages à la personne elle-même dont elle suit encore TOUS les services (service supprimé, partage terminé : non). */
async function stillFollowed(db: NotificationsDb, messages: readonly MessageRef[]): Promise<Set<string>> {
  const own = messages.filter((m) => !m.contactId);
  const followOf = await followsByDue(db, own);
  return new Set(own.filter((m) => dueIdsOf(m.payload).every((dueId) => followOf(m.userId, dueId) !== undefined)).map((m) => m.id));
}

/**
 * Adresse ACTUELLE du proche de chaque message, s'il est encore joignable et reçoit encore TOUS
 * les services dont parle le message (retirés entre-temps : le message ne part plus).
 * Clé : identifiant de la notification ; absente sinon.
 */
async function contactAddresses(db: NotificationsDb, messages: readonly MessageRef[]): Promise<Map<string, string>> {
  const contactIds = messages.flatMap((m) => (m.contactId ? [m.contactId] : []));
  const result = new Map<string, string>();
  if (contactIds.length === 0) return result;
  const rows = await db.contact.findMany({
    where: { id: { in: contactIds }, status: "ACTIVE" },
    select: { id: true, personId: true, address: true, ...CONTACT_SERVICES },
  });
  const shares = await shareStatuses(db, rows.map(personKey));
  const contacts = new Map(
    rows
      .filter((c) => shares.get(personKey(c)) !== "left")
      .map((c) => [c.id, { address: c.address, allServices: c.allServices, followIds: c.services.map((s) => s.followId) }]),
  );
  const followOf = await followsByDue(db, messages.filter((m) => m.contactId && contacts.get(m.contactId)?.allServices === false));
  for (const m of messages) {
    const contact = m.contactId ? contacts.get(m.contactId) : undefined;
    if (!contact) continue;
    const stillShared =
      contact.allServices ||
      dueIdsOf(m.payload).every((dueId) => {
        const followId = followOf(m.userId, dueId);
        return followId !== undefined && contactReceives(contact, followId);
      });
    if (stillShared) result.set(m.id, contact.address);
  }
  return result;
}

export function prismaNotificationStore(db: NotificationsDb): NotificationStore {
  return {
    async listPendingEvents(limit) {
      const rows = await db.dueEvent.findMany({
        where: { notifiedAt: null },
        orderBy: { occurredAt: "asc" },
        take: limit,
        select: {
          id: true,
          type: true,
          occurredAt: true,
          after: true,
          deliveries: { select: { userId: true } },
          due: {
            select: {
              id: true,
              serviceAccountId: true,
              type: true,
              status: true,
              title: true,
              amount: true,
              balance: true,
              dueDate: true,
              settledBy: true,
            },
          },
        },
      });
      return rows.flatMap((row): PendingEvent[] => {
        if (!(DUE_EVENT_TYPES as readonly string[]).includes(row.type)) return [];
        return [
          {
            id: row.id,
            type: row.type as DueEventType,
            occurredAt: row.occurredAt,
            after: toSnapshot(row.after),
            due: {
              ...row.due,
              type: row.due.type as DueType,
              status: row.due.status as DueStatus,
              settledBy: row.due.settledBy === null ? null : oneOf(row.due.settledBy, ["api", "user"] as const, "api"),
            },
            deliveredTo: row.deliveries.map((d) => d.userId),
          },
        ];
      });
    },

    async listFollowers(accountIds) {
      if (accountIds.length === 0) return [];
      const rows = await db.follow.findMany({ where: { serviceAccountId: { in: [...accountIds] } }, select: FOLLOW_SELECT });
      return rows.map(toFollow);
    },

    async getRecipients(userIds) {
      if (userIds.length === 0) return [];
      const rows = await db.user.findMany({
        where: { id: { in: [...userIds] } },
        select: {
          id: true,
          status: true,
          deletedAt: true,
          displayName: true,
          phone: true,
          phoneVerifiedAt: true,
          email: true,
          emailVerifiedAt: true,
          notifyByEmail: true,
          notifyByWhatsapp: true,
          reminderDay: true,
          reminderHour: true,
          timezone: true,
          preferences: { select: { eventType: true, enabled: true } },
          contacts: { where: { status: "ACTIVE" }, select: { id: true, personId: true, channel: true, address: true, ...CONTACT_SERVICES } },
        },
      });
      const shares = await shareStatuses(db, rows.flatMap((u) => u.contacts.map(personKey)));
      return rows.map(
        (u): RecipientRecord => ({
          userId: u.id,
          active: u.status === "active" && u.deletedAt === null,
          displayName: u.displayName,
          phone: u.phone && u.phoneVerifiedAt ? u.phone : null,
          email: u.email && u.emailVerifiedAt ? u.email : null,
          notifyByEmail: u.notifyByEmail,
          notifyByWhatsapp: u.notifyByWhatsapp,
          reminderDay: u.reminderDay,
          reminderHour: u.reminderHour,
          timezone: u.timezone,
          notifications: Object.fromEntries(u.preferences.map((p) => [p.eventType, p.enabled])),
          contacts: u.contacts.filter((c) => !leftToAccount(shares.get(personKey(c)))).map((c) => ({
            id: c.id,
            channel: c.channel === "email" ? ("email" as const) : ("whatsapp" as const),
            address: c.address,
            allServices: c.allServices,
            followIds: c.services.map((s) => s.followId),
          })),
        }),
      );
    },

    async listSummaryCandidates({ days, monthKey }) {
      if (days.length === 0) return [];
      const rows = await db.user.findMany({
        where: {
          deletedAt: null,
          status: "active",
          // Numéro ou email (chiffrés) : on filtre sur leur empreinte et leur date de vérification.
          OR: [
            { phoneHash: { not: null }, phoneVerifiedAt: { not: null } },
            { emailHash: { not: null }, emailVerifiedAt: { not: null } },
          ],
          reminderDay: { in: [...days] },
          follows: { some: { role: "owner" } },
          notifications: { none: { eventType: "monthly_summary", dedupeKey: { endsWith: `:${monthKey}` } } },
        },
        select: { id: true },
      });
      return rows.map((r) => r.id);
    },

    async recordDispatch({ notifications, deliveries }, now) {
      try {
        return await db.$transaction(async (tx) => {
          const ids = new Map<string, string>();
          for (const { key, payload, ...n } of notifications) {
            const created = await tx.notification.create({
              data: { ...n, payload: { eventIds: [...payload.eventIds], dueIds: [...payload.dueIds] }, createdAt: now },
              select: { id: true },
            });
            ids.set(key, created.id);
          }
          if (deliveries.length > 0) {
            await tx.eventDelivery.createMany({
              data: deliveries.map((d) => ({
                dueEventId: d.dueEventId,
                userId: d.userId,
                outcome: d.outcome,
                notificationId: d.notificationKey ? (ids.get(d.notificationKey) ?? null) : null,
                createdAt: now,
              })),
            });
          }
          return ids;
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new DuplicateDeliveryError("déjà traité");
        throw error;
      }
    },

    async markEventsNotified(eventIds, now) {
      if (eventIds.length === 0) return;
      await db.dueEvent.updateMany({ where: { id: { in: [...eventIds] }, notifiedAt: null }, data: { notifiedAt: now } });
    },

    async listUnsent({ since, maxAttempts, createdBefore }) {
      const rows = await db.notification.findMany({
        where: {
          createdAt: { gte: since },
          attempts: { lt: maxAttempts },
          OR: [{ status: "failed" }, { status: "queued", createdAt: { lt: createdBefore } }],
        },
        orderBy: { createdAt: "asc" },
        take: 500,
        select: {
          id: true,
          userId: true,
          contactId: true,
          channel: true,
          eventType: true,
          template: true,
          payload: true,
          messageText: true,
          attempts: true,
          createdAt: true,
          user: { select: { displayName: true, phone: true, phoneVerifiedAt: true, email: true, emailVerifiedAt: true, status: true, deletedAt: true } },
        },
      });
      const addresses = await contactAddresses(db, rows);
      const followed = await stillFollowed(db, rows);
      return rows.map((r) => {
        const userReachable = r.user.status === "active" && r.user.deletedAt === null;
        const channel = r.channel === "email" ? "email" : "whatsapp";
        const own =
          channel === "email"
            ? r.user.emailVerifiedAt ? r.user.email : null
            : r.user.phoneVerifiedAt ? r.user.phone : null;
        const to = !userReachable ? null : r.contactId ? (addresses.get(r.id) ?? null) : followed.has(r.id) ? own : null;
        return {
          id: r.id,
          userId: r.userId,
          contactId: r.contactId,
          channel,
          eventType: r.eventType,
          template: r.template,
          to,
          ownerName: r.user.displayName,
          messageText: r.messageText ?? "",
          attempts: r.attempts,
          createdAt: r.createdAt,
        };
      });
    },

    async markNotification(id, result, now) {
      await db.notification.update({
        where: { id },
        data: {
          status: result.status,
          error: result.error,
          attempts: { increment: 1 },
          ...(result.status === "sent" ? { sentAt: now } : {}),
          ...(result.providerMessageId ? { providerMessageId: result.providerMessageId } : {}),
          ...(result.template ? { kind: "template", template: result.template } : {}),
        },
      });
    },

    async findByProviderMessageId(providerMessageId) {
      return db.notification.findUnique({
        where: { providerMessageId },
        select: { id: true, userId: true, eventType: true, status: true, sentAt: true },
      });
    },

    async setDeliveryStatus(id, status, error) {
      await db.notification.update({ where: { id }, data: { status, error } });
    },

    async findForDetail(id) {
      const n = await db.notification.findUnique({
        where: { id },
        select: {
          id: true,
          userId: true,
          contactId: true,
          channel: true,
          eventType: true,
          payload: true,
          messageText: true,
          user: { select: { phone: true, phoneVerifiedAt: true, status: true, deletedAt: true } },
        },
      });
      if (!n) return null;
      const reachable = n.user.status === "active" && n.user.deletedAt === null;
      let to: string | null = null;
      if (reachable && n.contactId) {
        to = (await contactAddresses(db, [n])).get(n.id) ?? null;
      } else if (reachable && (await stillFollowed(db, [n])).has(n.id)) {
        to = n.user.phoneVerifiedAt ? n.user.phone : null;
      }
      return {
        id: n.id,
        userId: n.userId,
        contactId: n.contactId,
        channel: n.channel === "email" ? ("email" as const) : ("whatsapp" as const),
        eventType: n.eventType,
        messageText: n.messageText ?? "",
        to,
      };
    },

    async listInvitationsToSend({ limit, createdAfter, channels }) {
      const rows = await db.contact.findMany({
        where: {
          status: "PENDING",
          invitedAt: null,
          channel: { in: [...channels] },
          createdAt: { gte: createdAfter },
          user: { deletedAt: null, status: "active" },
        },
        orderBy: { createdAt: "asc" },
        take: limit,
        select: { id: true, personId: true, channel: true, address: true, user: { select: { displayName: true } } },
      });
      const shares = await shareStatuses(db, rows.map(personKey));
      return rows.filter((r) => !leftToAccount(shares.get(personKey(r)))).map((r) => ({
        contactId: r.id,
        channel: r.channel === "email" ? ("email" as const) : ("whatsapp" as const),
        address: r.address,
        inviterName: r.user.displayName,
      }));
    },

    async markInvited(contactId, now, options) {
      await db.contact.updateMany({ where: { id: contactId, invitedAt: null }, data: { invitedAt: now } });
      // Email : joignable dès ce premier email (sauf s'il a cliqué « Ne plus recevoir » entre-temps).
      if (options?.activate) await db.contact.updateMany({ where: { id: contactId, status: "PENDING" }, data: { status: "ACTIVE" } });
    },
  };
}
