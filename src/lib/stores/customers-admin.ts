/**
 * Stockage PostgreSQL de la fiche client du back-office (contrat : src/core/staff/customers.ts).
 * Lecture seule, sauf : statut du compte, membre testeur, suppression des sessions, levée de blocage.
 * Les champs 🔒 sont déchiffrés par l'extension Prisma ; la recherche passe par les empreintes.
 */
import "server-only";
import type { CustomerAdminStore, CustomerRow } from "@/core/staff/customers";
import type { Db } from "@/lib/db";

/** Identifiants déchiffrés par l'extension ; illisibles (compte anonymisé…) : aucun. */
function readIdentifiers(value: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === "string"));
  } catch {
    return {};
  }
}

const OPEN_STATUSES = ["OPEN", "PARTIAL"] as const;

type CustomerDb = Pick<Db, "user" | "follow" | "message" | "blockedIdentity" | "session">;

export function prismaCustomerAdminStore(db: CustomerDb): CustomerAdminStore {
  return {
    async findIdByPhoneHash(hash) {
      return (await db.user.findUnique({ where: { phoneHash: hash }, select: { id: true } }))?.id ?? null;
    },
    async findIdByEmailHash(hash) {
      return (await db.user.findUnique({ where: { emailHash: hash }, select: { id: true } }))?.id ?? null;
    },
    async findIdsByAccountKey(providerCode, referenceKey) {
      const rows = await db.follow.findMany({
        where: { serviceAccount: { providerCode, referenceKey } },
        select: { userId: true },
        take: 50,
      });
      return [...new Set(rows.map((r) => r.userId))];
    },
    async findIdsByName(text, limit) {
      const rows = await db.user.findMany({
        where: { displayName: { contains: text, mode: "insensitive" } },
        select: { id: true },
        orderBy: { createdAt: "desc" },
        take: limit,
      });
      return rows.map((r) => r.id);
    },
    async hits(ids) {
      const rows = await db.user.findMany({
        where: { id: { in: [...ids] } },
        select: {
          id: true,
          displayName: true,
          phone: true,
          email: true,
          status: true,
          createdAt: true,
          deletedAt: true,
          role: true,
          testerSince: true,
          appInstalledAt: true,
          appPlatform: true,
          _count: { select: { follows: { where: { role: "owner" } } } },
        },
      });
      return rows.map(({ _count, ...row }) => ({ ...row, servicesCount: _count.follows }));
    },
    async findIdsByTester(kind, limit) {
      const rows = await db.user.findMany({
        where:
          kind === "current"
            ? { role: "tester", deletedAt: null }
            : { role: { not: "tester" }, testerSince: { not: null }, deletedAt: null },
        select: { id: true },
        orderBy: [{ testerSince: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
        take: limit,
      });
      return rows.map((r) => r.id);
    },
    async findIdsWithApp(limit) {
      const rows = await db.user.findMany({
        where: { appInstalledAt: { not: null }, deletedAt: null },
        select: { id: true },
        orderBy: { appInstalledAt: "desc" },
        take: limit,
      });
      return rows.map((r) => r.id);
    },
    async pageOfIds(offset, limit) {
      const rows = await db.user.findMany({
        where: { deletedAt: null },
        select: { id: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: offset,
        take: limit,
      });
      return rows.map((r) => r.id);
    },
    countCustomers() {
      return db.user.count({ where: { deletedAt: null } });
    },
    async setTester(userId, tester, now) {
      if (!tester) {
        await db.user.update({ where: { id: userId }, data: { role: "user" } });
        return;
      }
      // La date du PREMIER passage reste : un ancien membre testeur qui revient garde son ancienneté.
      await db.user.updateMany({ where: { id: userId, testerSince: null }, data: { testerSince: now } });
      await db.user.update({ where: { id: userId }, data: { role: "tester" } });
    },

    async record(userId, now): Promise<CustomerRow | null> {
      const user = await db.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          displayName: true,
          phone: true,
          phoneHash: true,
          phoneVerifiedAt: true,
          email: true,
          emailHash: true,
          emailVerifiedAt: true,
          status: true,
          role: true,
          testerSince: true,
          signupChannel: true,
          notifyByEmail: true,
          notifyByWhatsapp: true,
          _count: { select: { pushDevices: true } },
          appInstalledAt: true,
          appOpenedAt: true,
          appPlatform: true,
          reminderDay: true,
          reminderHour: true,
          commune: true,
          createdAt: true,
          onboardedAt: true,
          deletedAt: true,
          identities: { select: { method: true } },
          consents: {
            select: { purpose: true, version: true, granted: true, channel: true, createdAt: true },
            orderBy: { createdAt: "desc" },
            take: 50,
          },
          follows: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              label: true,
              role: true,
              source: { select: { label: true, user: { select: { id: true, displayName: true } } } },
              muted: true,
              createdAt: true,
              serviceAccount: {
                select: {
                  id: true,
                  providerCode: true,
                  identifiers: true,
                  status: true,
                  lastSyncedAt: true,
                  lastSyncStatus: true,
                  nextSyncAt: true,
                  dues: { where: { status: { in: [...OPEN_STATUSES] } }, select: { amount: true, balance: true } },
                  syncRuns: {
                    orderBy: { startedAt: "desc" },
                    take: 5,
                    select: { trigger: true, status: true, startedAt: true, durationMs: true, duesCount: true, error: true },
                  },
                },
              },
            },
          },
          contacts: {
            orderBy: { createdAt: "asc" },
            select: { id: true, channel: true, address: true, label: true, status: true, createdAt: true, allServices: true, appAccess: true, personId: true, services: { select: { followId: true } } },
          },
          sharesGiven: { select: { contactId: true, status: true } },
          sharesReceived: {
            orderBy: { answeredAt: "desc" },
            take: 20,
            select: { id: true, ownerId: true, status: true, answeredAt: true, owner: { select: { displayName: true } } },
          },
          notifications: {
            orderBy: { createdAt: "desc" },
            take: 20,
            select: { id: true, eventType: true, channel: true, status: true, error: true, createdAt: true, sentAt: true },
          },
          tickets: {
            orderBy: { createdAt: "desc" },
            take: 10,
            select: { id: true, channel: true, status: true, category: true, subject: true, createdAt: true, resolvedAt: true },
          },
          sessions: {
            where: { expiresAt: { gt: now } },
            orderBy: { lastSeenAt: "desc" },
            select: { id: true, method: true, device: true, lastSeenAt: true, createdAt: true, expiresAt: true },
          },
        },
      });
      if (!user) return null;

      const messages = await db.message.findMany({
        where: user.phoneHash ? { OR: [{ userId }, { phoneHash: user.phoneHash }] } : { userId },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: { id: true, direction: true, author: true, kind: true, body: true, status: true, createdAt: true },
      });
      const hashes = [
        ...(user.phoneHash ? [{ type: "phone", valueHash: user.phoneHash }] : []),
        ...(user.emailHash ? [{ type: "email", valueHash: user.emailHash }] : []),
      ];
      const blocks =
        hashes.length > 0
          ? await db.blockedIdentity.findMany({
              where: { OR: hashes, AND: [{ OR: [{ until: null }, { until: { gt: now } }] }] },
              select: { type: true, reason: true, until: true },
            })
          : [];

      const latestConsents = new Map<string, (typeof user.consents)[number]>();
      for (const consent of user.consents) if (!latestConsents.has(consent.purpose)) latestConsents.set(consent.purpose, consent);

      const { identities, consents: _consents, follows, contacts, sharesGiven, sharesReceived, _count, ...profile } = user;
      void _consents;
      return {
        ...profile,
        pushDevices: _count.pushDevices,
        authMethods: [...new Set(identities.map((i) => i.method))],
        consents: [...latestConsents.values()],
        services: follows.map((follow) => ({
          followId: follow.id,
          label: follow.source ? follow.source.label : follow.label,
          role: follow.role,
          sharedBy: follow.source?.user ?? null,
          muted: follow.muted,
          createdAt: follow.createdAt,
          accountId: follow.serviceAccount.id,
          providerCode: follow.serviceAccount.providerCode,
          accountStatus: follow.serviceAccount.status,
          lastSyncedAt: follow.serviceAccount.lastSyncedAt,
          lastSyncStatus: follow.serviceAccount.lastSyncStatus,
          nextSyncAt: follow.serviceAccount.nextSyncAt,
          openDues: follow.serviceAccount.dues.length,
          openAmount: follow.serviceAccount.dues.reduce((sum, due) => sum + (due.balance ?? due.amount ?? 0), 0),
          identifiers: readIdentifiers(follow.serviceAccount.identifiers),
          runs: follow.serviceAccount.syncRuns,
        })),
        contacts: contacts.map(({ services, personId, ...contact }) => ({
          ...contact,
          serviceCount: services.length,
          share: sharesGiven.find((s) => s.contactId === (personId ?? contact.id))?.status ?? null,
        })),
        sharesReceived: sharesReceived.map(({ owner, ...share }) => ({ ...share, ownerName: owner.displayName })),
        messages: messages.reverse(),
        blocks,
      };
    },

    async contactValues(userId) {
      return db.user.findUnique({ where: { id: userId }, select: { phone: true, email: true } });
    },
    async setStatus(userId, status) {
      await db.user.update({ where: { id: userId }, data: { status } });
    },
    async deleteSessions(userId) {
      const { count } = await db.session.deleteMany({ where: { userId } });
      return count;
    },
    async unblock(identities) {
      const { count } = await db.blockedIdentity.deleteMany({
        where: { OR: identities.map(([type, valueHash]) => ({ type, valueHash })) },
      });
      return count;
    },
  };
}
