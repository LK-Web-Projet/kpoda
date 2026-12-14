/**
 * Stockage PostgreSQL des cas d'usage (contrat : src/core/use-cases/types.ts).
 * Comportement de référence : src/core/use-cases/memory-store.ts, couvert par tests/core/use-cases.test.ts.
 *
 * - Champs chiffrés (identifiers, holderName, address) : chiffrés et déchiffrés par l'extension
 *   Prisma ; les recherches passent par les empreintes (referenceKey, addressHash).
 * - applyChanges : une seule transaction ; les événements à clé de déduplication déjà connue
 *   sont ignorés par la contrainte unique (skipDuplicates), sans course possible.
 */
import "server-only";
import type { SyncCycleStats } from "@/core/engines/circuit-breaker";
import type { ManualFrequency } from "@/core/engines/manual";
import type { DueEventType, DueSource, DueStatus, EventSnapshot, LocalDue, SettledBy } from "@/core/engines/types";
import type { DueType, Identifiers } from "@/core/providers/contract";
import {
  type AccountRecord,
  type AccountStatus,
  type ContactRecord,
  type ContactStatus,
  type DueNews,
  DuplicateContactError,
  DuplicateFollowError,
  DuplicateShareError,
  type FollowRecord,
  type ScheduleRecord,
  type ServiceStore,
  type ShareRecord,
  type ShareStatus,
  type SyncStatus,
} from "@/core/use-cases/types";
import { Prisma } from "@/generated/prisma/client";
import { emailIndex, phoneIndex } from "@/lib/crypto";
import type { Db } from "@/lib/db";

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/** Valeur JSON pour Prisma : null devient une vraie valeur NULL en base. */
/** Valeur JSON pour PostgreSQL ; les dates deviennent des chaînes ISO (ex. state.expiresAt d'un abonnement). */
const json = (value: unknown) =>
  value === null || value === undefined ? Prisma.DbNull : (JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue);

export function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function parseIdentifiers(value: string): Identifiers {
  const parsed: unknown = JSON.parse(value);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("Identifiants illisibles");
  return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === "string"));
}

const SYNC_STATUSES: readonly SyncStatus[] = ["ok", "unavailable", "format_error", "invalid"];

export const DUE_EVENT_TYPES: readonly DueEventType[] = [
  "appeared",
  "created",
  "partially_paid",
  "settled",
  "reopened",
  "due_soon",
  "due_today",
  "overdue",
  "renewed",
  "expired",
];

/** Instantané d'événement : seules les valeurs simples sont gardées. */
export function toSnapshot(value: Prisma.JsonValue | null): EventSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return Object.fromEntries(
    Object.entries(value).filter(
      (e): e is [string, string | number | boolean | null] => e[1] === null || ["string", "number", "boolean"].includes(typeof e[1]),
    ),
  );
}

type AccountRow = {
  id: string;
  providerCode: string;
  referenceKey: string;
  identifiers: string;
  holderName: string | null;
  state: Prisma.JsonValue | null;
  status: AccountStatus;
  lastSyncedAt: Date | null;
  lastSyncStatus: string | null;
  nextSyncAt: Date | null;
  createdAt: Date;
};

function toAccount(row: AccountRow): AccountRecord {
  return {
    ...row,
    identifiers: parseIdentifiers(row.identifiers),
    state: row.state && typeof row.state === "object" && !Array.isArray(row.state) ? (row.state as Record<string, unknown>) : null,
    lastSyncStatus: row.lastSyncStatus === null ? null : oneOf(row.lastSyncStatus, SYNC_STATUSES, "format_error"),
  };
}

const ACCOUNT_SELECT = {
  id: true,
  providerCode: true,
  referenceKey: true,
  identifiers: true,
  holderName: true,
  state: true,
  status: true,
  lastSyncedAt: true,
  lastSyncStatus: true,
  nextSyncAt: true,
  createdAt: true,
} as const;

const DUE_SELECT = {
  id: true,
  serviceAccountId: true,
  externalId: true,
  type: true,
  source: true,
  status: true,
  title: true,
  amount: true,
  balance: true,
  dueDate: true,
  periodStart: true,
  periodEnd: true,
  settledAt: true,
  settledBy: true,
  firstSeenAt: true,
  lastSeenAt: true,
} as const;

type DueRow = {
  id: string;
  serviceAccountId: string;
  externalId: string;
  type: DueType;
  source: string;
  status: DueStatus;
  title: string | null;
  amount: number | null;
  balance: number | null;
  dueDate: Date | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  settledAt: Date | null;
  settledBy: string | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
};

function toDue(row: DueRow): LocalDue & { serviceAccountId: string; periodEnd: Date | null } {
  return {
    ...row,
    source: oneOf<DueSource>(row.source, ["api", "manual"], "api"),
    settledBy: row.settledBy === null ? null : oneOf<SettledBy>(row.settledBy, ["api", "user"], "api"),
  };
}

/** Événement avec l'état actuel de son échéance (cloche, messages). */
export const NEWS_SELECT = {
  id: true,
  type: true,
  occurredAt: true,
  after: true,
  due: {
    select: { id: true, serviceAccountId: true, type: true, status: true, title: true, amount: true, balance: true, dueDate: true, settledBy: true },
  },
} as const;
type NewsRow = Omit<DueNews, "type" | "after" | "due"> & {
  type: string;
  after: Prisma.JsonValue;
  due: Omit<DueNews["due"], "settledBy"> & { settledBy: string | null };
};
/** Liste vide : type d'événement inconnu de cette version. */
export const toNews = (row: NewsRow): DueNews[] =>
  DUE_EVENT_TYPES.includes(row.type as DueEventType)
    ? [
        {
          ...row,
          type: row.type as DueEventType,
          after: toSnapshot(row.after),
          due: { ...row.due, settledBy: row.due.settledBy === null ? null : oneOf<SettledBy>(row.due.settledBy, ["api", "user"], "api") },
        },
      ]
    : [];

export const FOLLOW_SELECT = {
  id: true,
  userId: true,
  serviceAccountId: true,
  label: true,
  role: true,
  muted: true,
  notifyNew: true,
  notifyReminders: true,
  createdAt: true,
  shareId: true,
  // Service partagé : le nom et la personne sont relus chez celle qui partage, jamais recopiés.
  source: { select: { id: true, label: true, user: { select: { displayName: true } } } },
} as const;
type FollowRow = Omit<FollowRecord, "role" | "shared"> & {
  role: string;
  shareId: string | null;
  source: { id: string; label: string | null; user: { displayName: string | null } } | null;
};
/** Tout ce qui n'est pas explicitement « owner » est en lecture seule. */
export const toFollow = ({ shareId, source, ...row }: FollowRow): FollowRecord => {
  const role = oneOf(row.role, ["owner", "viewer"] as const, "viewer");
  if (role === "owner") return { ...row, role, shared: null };
  return {
    ...row,
    role,
    label: source?.label ?? null,
    shared: shareId && source ? { shareId, sourceFollowId: source.id, ownerName: source.user.displayName } : null,
  };
};

const SHARE_SELECT = {
  id: true,
  ownerId: true,
  viewerId: true,
  contactId: true,
  status: true,
  answeredAt: true,
  owner: { select: { displayName: true } },
} as const;
const SHARE_STATUSES: readonly ShareStatus[] = ["accepted", "declined", "left"];
const toShare = ({ owner, ...row }: Omit<ShareRecord, "status" | "ownerName"> & { status: string; owner: { displayName: string | null } }): ShareRecord => ({
  ...row,
  ownerName: owner.displayName,
  status: oneOf(row.status, SHARE_STATUSES, "declined"),
});

const CONTACT_SELECT = {
  id: true,
  userId: true,
  channel: true,
  personId: true,
  address: true,
  addressHash: true,
  label: true,
  status: true,
  consentAt: true,
  answeredAt: true,
  createdAt: true,
  allServices: true,
  appAccess: true,
  services: { select: { followId: true } },
} as const;
const toContact = ({
  services,
  ...row
}: Omit<ContactRecord, "channel" | "followIds"> & { channel: string; services: ReadonlyArray<{ followId: string }> }): ContactRecord => ({
  ...row,
  channel: row.channel === "email" || row.channel === "account" ? row.channel : "whatsapp",
  followIds: services.map((s) => s.followId),
});

const FREQUENCIES: readonly ManualFrequency[] = ["once", "monthly", "quarterly", "yearly"];

type ServicesDb = Pick<
  Db,
  | "$transaction"
  | "provider"
  | "user"
  | "serviceAccount"
  | "follow"
  | "due"
  | "dueEvent"
  | "syncRun"
  | "manualSchedule"
  | "contact"
  | "contactService"
  | "serviceShare"
  | "paymentLink"
  | "supportTicket"
  | "message"
>;

export function prismaServiceStore(db: ServicesDb): ServiceStore {
  const store: ServiceStore = {
    // ── Catalogue ──
    async isProviderOpenTo(providerCode, userId) {
      const provider = await db.provider.findUnique({ where: { code: providerCode }, select: { status: true } });
      if (!provider || provider.status === "DISABLED") return false;
      if (provider.status === "ACTIVE") return true;
      const user = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
      return user?.role === "tester";
    },

    // ── Comptes ──
    async findAccountByKey(providerCode, referenceKey) {
      const row = await db.serviceAccount.findUnique({
        where: { providerCode_referenceKey: { providerCode, referenceKey } },
        select: ACCOUNT_SELECT,
      });
      return row ? toAccount(row) : null;
    },
    async createAccount(data, now) {
      try {
        const row = await db.serviceAccount.create({
          data: {
            providerCode: data.providerCode,
            referenceKey: data.referenceKey,
            identifiers: JSON.stringify(data.identifiers),
            status: data.status,
            nextSyncAt: now,
            createdAt: now,
          },
          select: ACCOUNT_SELECT,
        });
        return toAccount(row);
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // Créé au même instant par une autre requête : on suit celui-là.
        const existing = await store.findAccountByKey(data.providerCode, data.referenceKey);
        if (!existing) throw error;
        return existing;
      }
    },
    async getAccount(id) {
      const row = await db.serviceAccount.findUnique({ where: { id }, select: ACCOUNT_SELECT });
      return row ? toAccount(row) : null;
    },
    async updateAccount(id, patch) {
      const { state, identifiers, ...rest } = patch;
      await db.serviceAccount.updateMany({
        where: { id },
        data: { ...rest, ...(identifiers !== undefined ? { identifiers: JSON.stringify(identifiers) } : {}), ...(state !== undefined ? { state: json(state) } : {}) },
      });
    },

    // ── Suivis ──
    async getFollow(id) {
      const row = await db.follow.findUnique({ where: { id }, select: FOLLOW_SELECT });
      return row ? toFollow(row) : null;
    },
    async findFollowOf(userId, accountId) {
      const row = await db.follow.findUnique({
        where: { userId_serviceAccountId: { userId, serviceAccountId: accountId } },
        select: FOLLOW_SELECT,
      });
      return row ? toFollow(row) : null;
    },
    async listFollows(userId) {
      const rows = await db.follow.findMany({ where: { userId, role: "owner" }, select: FOLLOW_SELECT, orderBy: { createdAt: "asc" }, take: 100 });
      return rows.map(toFollow);
    },
    async listSharedFollows(userId) {
      const rows = await db.follow.findMany({ where: { userId, role: "viewer" }, select: FOLLOW_SELECT, orderBy: { createdAt: "asc" }, take: 100 });
      return rows.map(toFollow);
    },
    async createFollow(data, now) {
      try {
        return toFollow(await db.follow.create({ data: { ...data, createdAt: now }, select: FOLLOW_SELECT }));
      } catch (error) {
        if (isUniqueViolation(error)) throw new DuplicateFollowError("Déjà suivi");
        throw error;
      }
    },
    async updateFollow(id, patch) {
      return toFollow(await db.follow.update({ where: { id }, data: patch, select: FOLLOW_SELECT }));
    },
    async deleteFollow(id) {
      await db.follow.deleteMany({ where: { id } });
    },
    async countFollowers(accountId) {
      return db.follow.count({ where: { serviceAccountId: accountId } });
    },

    // ── Partage ──
    async verifiedAddresses(userId) {
      const user = await db.user.findFirst({
        where: { id: userId, deletedAt: null },
        select: { email: true, emailVerifiedAt: true, phone: true, phoneVerifiedAt: true },
      });
      return { email: user?.emailVerifiedAt ? user.email : null, phone: user?.phoneVerifiedAt ? user.phone : null };
    },
    async displayNameOf(userId) {
      return (await db.user.findUnique({ where: { id: userId }, select: { displayName: true } }))?.displayName ?? null;
    },
    async findUserIdByAddress(channel, address) {
      const proof = channel === "email" ? { emailHash: emailIndex(address), emailVerifiedAt: { not: null } } : { phoneHash: phoneIndex(address), phoneVerifiedAt: { not: null } };
      return (await db.user.findFirst({ where: { ...proof, status: "active", deletedAt: null }, select: { id: true } }))?.id ?? null;
    },
    async listSharesGiven(ownerId) {
      const rows = await db.serviceShare.findMany({ where: { ownerId }, select: SHARE_SELECT, orderBy: { answeredAt: "asc" }, take: 100 });
      return rows.map(toShare);
    },
    async listSharesReceived(viewerId) {
      const rows = await db.serviceShare.findMany({ where: { viewerId }, select: SHARE_SELECT, orderBy: { answeredAt: "asc" }, take: 100 });
      return rows.map(toShare);
    },
    async createShare(data, now) {
      try {
        return toShare(await db.serviceShare.create({ data: { ...data, answeredAt: now }, select: SHARE_SELECT }));
      } catch (error) {
        if (isUniqueViolation(error)) throw new DuplicateShareError(data.contactId);
        throw error;
      }
    },
    async setShareStatus(id, status, now) {
      await db.serviceShare.updateMany({ where: { id }, data: { status, answeredAt: now } });
    },
    async deleteShare(id) {
      // Les suivis partagés partent avec lui (ON DELETE CASCADE).
      await db.serviceShare.deleteMany({ where: { id } });
    },
    async replaceSharedFollows(viewerId, { remove, create }, now) {
      await db.$transaction(async (tx) => {
        if (remove.length > 0) await tx.follow.deleteMany({ where: { id: { in: [...remove] }, userId: viewerId, role: "viewer" } });
        if (create.length > 0) {
          await tx.follow.createMany({
            data: create.map((c) => ({ ...c, userId: viewerId, role: "viewer", createdAt: now })),
            skipDuplicates: true, // contrainte unique (personne, compte) : un service à soi reste à soi
          });
        }
      });
    },

    // ── Échéances ──
    async listDues(accountId) {
      const rows = await db.due.findMany({ where: { serviceAccountId: accountId }, select: DUE_SELECT, orderBy: { firstSeenAt: "asc" } });
      return rows.map(toDue);
    },
    async getDue(id) {
      const row = await db.due.findUnique({ where: { id }, select: DUE_SELECT });
      return row ? toDue(row) : null;
    },
    async listDueEvents(dueId) {
      const rows = await db.dueEvent.findMany({
        where: { dueId },
        select: { id: true, type: true, before: true, after: true, occurredAt: true },
        orderBy: { occurredAt: "asc" },
        take: 200,
      });
      return rows.flatMap((row) =>
        DUE_EVENT_TYPES.includes(row.type as DueEventType)
          ? [{ ...row, type: row.type as DueEventType, before: toSnapshot(row.before), after: toSnapshot(row.after) }]
          : [],
      );
    },
    async listNews(accountIds, since, limit) {
      if (accountIds.length === 0) return [];
      const rows = await db.dueEvent.findMany({
        where: { occurredAt: { gte: since }, due: { serviceAccountId: { in: [...accountIds] } } },
        select: NEWS_SELECT,
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
        take: limit,
      });
      return rows.flatMap(toNews);
    },

    // ── Cloche ──
    async inboxSeenAt(userId) {
      return (await db.user.findUnique({ where: { id: userId }, select: { inboxSeenAt: true } }))?.inboxSeenAt ?? null;
    },
    async markInboxSeen(userId, at) {
      await db.user.updateMany({ where: { id: userId, OR: [{ inboxSeenAt: null }, { inboxSeenAt: { lt: at } }] }, data: { inboxSeenAt: at } });
    },
    async listSupportReplies(userId, since) {
      const tickets = await db.supportTicket.findMany({ where: { userId }, select: { id: true, subject: true }, orderBy: { createdAt: "desc" }, take: 20 });
      if (tickets.length === 0) return [];
      const last = await db.message.groupBy({
        by: ["ticketId"],
        // Une réponse qui n'est pas partie n'est pas montrée non plus sur la page Aide.
        where: { ticketId: { in: tickets.map((t) => t.id) }, author: "staff", direction: "out", status: { notIn: ["queued", "failed"] }, createdAt: { gte: since } },
        _max: { createdAt: true },
      });
      return last.flatMap(({ ticketId, _max }) => {
        const ticket = tickets.find((t) => t.id === ticketId);
        return ticket && _max.createdAt ? [{ ticketId: ticket.id, subject: ticket.subject, at: _max.createdAt }] : [];
      });
    },
    async applyChanges(accountId, result, extra, now) {
      return db.$transaction(async (tx) => {
        if (result.creates.length > 0) {
          await tx.due.createMany({
            data: result.creates.map((d) => ({
              serviceAccountId: accountId,
              externalId: d.externalId,
              type: d.type,
              source: d.source,
              status: d.status,
              title: d.title,
              amount: d.amount,
              balance: d.balance,
              dueDate: d.dueDate,
              periodStart: d.periodStart,
              periodEnd: d.periodEnd,
              data: json(d.data),
              raw: json(d.raw),
              firstSeenAt: now,
              lastSeenAt: now,
            })),
            skipDuplicates: true, // contrainte unique (compte, externalId) : jamais de doublon
          });
        }
        const ids = new Map(
          (await tx.due.findMany({ where: { serviceAccountId: accountId }, select: { id: true, externalId: true } })).map((d) => [
            d.externalId,
            d.id,
          ]),
        );
        const idOf = (externalId: string) => {
          const id = ids.get(externalId);
          if (!id) throw new Error(`Échéance inconnue : ${externalId}`);
          return id;
        };

        for (const { externalId, patch } of result.updates) {
          const { raw, ...rest } = patch;
          await tx.due.update({ where: { id: idOf(externalId) }, data: { ...rest, ...(raw !== undefined ? { raw: json(raw) } : {}) } });
        }

        let eventsCreated = 0;
        if (result.events.length > 0) {
          const { count } = await tx.dueEvent.createMany({
            data: result.events.map((e) => ({
              dueId: idOf(e.externalId),
              type: e.type,
              before: json(e.before),
              after: json(e.after),
              dedupeKey: e.dedupeKey ?? null,
              occurredAt: now,
            })),
            skipDuplicates: true, // dedupeKey unique : un rappel n'est jamais produit deux fois
          });
          eventsCreated = count;
        }

        if (extra.account) {
          const { state, ...rest } = extra.account;
          await tx.serviceAccount.update({
            where: { id: accountId },
            data: { ...rest, ...(state !== undefined ? { state: json(state) } : {}) },
          });
        }
        if (extra.schedule) {
          await tx.manualSchedule.updateMany({
            where: { serviceAccountId: accountId },
            data: {
              nextDueDate: extra.schedule.nextDueDate,
              ...(extra.schedule.endsAt !== undefined ? { endsAt: extra.schedule.endsAt } : {}),
            },
          });
        }
        if (extra.syncRun) {
          await tx.syncRun.create({ data: { ...extra.syncRun, serviceAccountId: accountId } });
        }
        return { eventsCreated };
      });
    },
    async syncStats(providerCode, since): Promise<SyncCycleStats> {
      // Dernière synchronisation réussie de chaque compte sur la période.
      const runs = await db.syncRun.findMany({
        where: { providerCode, status: "ok", startedAt: { gte: since } },
        orderBy: [{ serviceAccountId: "asc" }, { startedAt: "desc" }],
        distinct: ["serviceAccountId"],
        select: { openBefore: true, duesCount: true },
      });
      return {
        accountsSynced: runs.length,
        accountsCleared: runs.filter((r) => (r.openBefore ?? 0) > 0 && r.duesCount === 0).length,
      };
    },

    // ── Liens de paiement ──
    async createPaymentLink(data, now) {
      // La colonne « token » reçoit l'EMPREINTE du jeton : le jeton lui-même n'est jamais stocké.
      await db.paymentLink.create({
        data: { token: data.tokenHash, serviceAccountId: data.serviceAccountId, dueId: data.dueId, expiresAt: data.expiresAt, createdAt: now },
      });
    },
    async findPaymentLink(tokenHash) {
      const row = await db.paymentLink.findUnique({ where: { token: tokenHash } });
      return row ? { tokenHash: row.token, serviceAccountId: row.serviceAccountId, dueId: row.dueId, createdAt: row.createdAt, expiresAt: row.expiresAt } : null;
    },

    // ── Échéancier ──
    async createSchedule(data) {
      await db.manualSchedule.create({ data });
    },
    async getSchedule(accountId) {
      const row = await db.manualSchedule.findUnique({
        where: { serviceAccountId: accountId },
        select: { serviceAccountId: true, amount: true, frequency: true, dayOfMonth: true, nextDueDate: true, endsAt: true },
      });
      return row ? ({ ...row, frequency: oneOf(row.frequency, FREQUENCIES, "once") } satisfies ScheduleRecord) : null;
    },

    // ── Destinataires ──
    async listContacts(userId) {
      const rows = await db.contact.findMany({ where: { userId }, select: CONTACT_SELECT, orderBy: { createdAt: "asc" }, take: 50 });
      return rows.map(toContact);
    },
    async getContact(id) {
      const row = await db.contact.findUnique({ where: { id }, select: CONTACT_SELECT });
      return row ? toContact(row) : null;
    },
    async findContact(userId, channel, addressHash) {
      const row = await db.contact.findUnique({
        where: { userId_channel_addressHash: { userId, channel, addressHash } },
        select: CONTACT_SELECT,
      });
      return row ? toContact(row) : null;
    },
    async createContact({ followIds, ...data }, now) {
      try {
        const row = await db.contact.create({
          data: { ...data, createdAt: now, services: { create: followIds.map((followId) => ({ followId })) } },
          select: CONTACT_SELECT,
        });
        return toContact(row);
      } catch (error) {
        if (isUniqueViolation(error)) throw new DuplicateContactError(data.channel);
        throw error;
      }
    },
    async setContactServices(ids, { allServices, followIds }) {
      await db.$transaction(async (tx) => {
        await tx.contactService.deleteMany({ where: { contactId: { in: [...ids] } } });
        await tx.contact.updateMany({ where: { id: { in: [...ids] } }, data: { allServices } });
        await tx.contactService.createMany({ data: ids.flatMap((contactId) => followIds.map((followId) => ({ contactId, followId }))), skipDuplicates: true });
      });
    },
    async setContactAccess(ids, appAccess) {
      await db.contact.updateMany({ where: { id: { in: [...ids] } }, data: { appAccess } });
    },
    async listContactsByAddress(addressHash) {
      const rows = await db.contact.findMany({ where: { addressHash }, select: CONTACT_SELECT, take: 200 });
      return rows.map(toContact);
    },
    async setContactStatus(ids, status: ContactStatus, { consentAt, answeredAt }) {
      await db.contact.updateMany({ where: { id: { in: [...ids] } }, data: { status, consentAt, answeredAt } });
    },
    async deleteContact(id) {
      await db.contact.deleteMany({ where: { id } });
    },
  };
  return store;
}

/** Événements analytics : table AnalyticsEvent, en ajout seul. */
export function prismaAnalyticsStore(db: Pick<Db, "analyticsEvent">) {
  return {
    async append(record: {
      name: string;
      occurredAt: Date;
      source: string;
      subjectId: string | null;
      sessionId: string | null;
      properties: Record<string, unknown>;
    }) {
      await db.analyticsEvent.create({
        data: { ...record, properties: record.properties as Prisma.InputJsonValue },
      });
    },
    async detach(subjectId: string) {
      await db.analyticsEvent.updateMany({ where: { subjectId }, data: { subjectId: null } });
    },
  };
}
