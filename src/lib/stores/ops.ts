/**
 * Stockage PostgreSQL de l'exploitation (contrats : src/core/ops). Lecture de chiffres agrégés,
 * statut des fournisseurs, réglages système.
 */
import "server-only";
import type { NotificationStat, OpsStore, RunStat, SettingChange, SettingsStore } from "@/core/ops";
import type { Db } from "@/lib/db";

const DAY_MS = 86_400_000;
/** Clé de Provider.config : le disjoncteur ne regarde que ce qui s'est passé après cette date. */
const BREAKER_RESET = "breakerResetAt";

type OpsDb = Pick<Db, "$queryRaw" | "provider" | "syncRun" | "notification" | "user" | "analyticsEvent" | "supportTicket" | "auditLog" | "dataRequest">;

const asObject = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** Date de réarmement du disjoncteur d'un fournisseur (src/server/services/deps.ts). */
export async function breakerResetAt(db: Pick<Db, "provider">, code: string): Promise<Date | null> {
  const row = await db.provider.findUnique({ where: { code }, select: { config: true } });
  const raw = asObject(row?.config)[BREAKER_RESET];
  const date = typeof raw === "string" ? new Date(raw) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

export function prismaOpsStore(db: OpsDb): OpsStore {
  return {
    async providers() {
      const rows = await db.provider.findMany({
        select: { code: true, label: true, status: true, sortOrder: true, _count: { select: { accounts: { where: { follows: { some: {} } } } } } },
      });
      return rows.map(({ _count, ...row }) => ({ ...row, accounts: _count.accounts }));
    },
    async updateProvider(code, patch) {
      await db.provider.update({ where: { code }, data: patch });
    },
    async setBreakerReset(code, at) {
      const row = await db.provider.findUniqueOrThrow({ where: { code }, select: { config: true } });
      await db.provider.update({ where: { code }, data: { config: { ...asObject(row.config), [BREAKER_RESET]: at.toISOString() } as object } });
    },

    async runStats(since): Promise<RunStat[]> {
      const rows = await db.syncRun.groupBy({
        by: ["providerCode", "status"],
        where: { startedAt: { gte: since } },
        _count: { _all: true, error: true },
        _avg: { durationMs: true },
      });
      return rows.map((r) => ({ providerCode: r.providerCode, status: r.status, count: r._count._all, averageMs: r._avg.durationMs, withNote: r._count.error }));
    },
    async lastSuccess() {
      const rows = await db.syncRun.groupBy({ by: ["providerCode"], where: { status: "ok" }, _max: { startedAt: true } });
      return Object.fromEntries(rows.flatMap((r) => (r._max.startedAt ? [[r.providerCode, r._max.startedAt]] : [])));
    },
    async runs({ providerCode, status, before }, limit) {
      return db.syncRun.findMany({
        where: { providerCode, ...(status ? { status } : {}), ...(before ? { startedAt: { lt: before } } : {}) },
        orderBy: { startedAt: "desc" },
        take: limit,
        select: { id: true, trigger: true, status: true, startedAt: true, durationMs: true, duesCount: true, openBefore: true, providerVersion: true, error: true },
      });
    },

    async notificationStats(since): Promise<NotificationStat[]> {
      return db.$queryRaw<NotificationStat[]>`
        SELECT "channel", "status", ("template" IS NOT NULL) AS "template", count(*)::int AS "count"
        FROM "Notification" WHERE "createdAt" >= ${since}
        GROUP BY 1, 2, 3`;
    },
    async notifications({ status, channel, eventType, before }, limit) {
      const rows = await db.notification.findMany({
        where: {
          ...(status ? { status } : {}),
          ...(channel ? { channel } : {}),
          ...(eventType ? { eventType } : {}),
          ...(before ? { createdAt: { lt: before } } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: limit,
        select: {
          id: true,
          userId: true,
          contactId: true,
          eventType: true,
          channel: true,
          template: true,
          status: true,
          attempts: true,
          error: true,
          createdAt: true,
          sentAt: true,
          user: { select: { displayName: true } },
        },
      });
      return rows.map(({ user, contactId, ...row }) => ({ ...row, customerName: user.displayName, toContact: contactId !== null }));
    },
    async notification(id) {
      return db.notification.findUnique({ where: { id }, select: { id: true, status: true, createdAt: true, userId: true } });
    },
    async resetNotificationAttempts(id) {
      await db.notification.updateMany({ where: { id, status: "failed" }, data: { attempts: 0 } });
    },

    async dashboard(now) {
      const ago = (days: number) => new Date(now.getTime() - days * DAY_MS);
      const alive = { deletedAt: null };
      const [total, new7, new30, new30Whatsapp, suspended, [active], [open], [settled], payClicks30, openTickets, waiting, dataRequests, alerts] = await Promise.all([
        db.user.count({ where: alive }),
        db.user.count({ where: { ...alive, createdAt: { gte: ago(7) } } }),
        db.user.count({ where: { ...alive, createdAt: { gte: ago(30) } } }),
        db.user.count({ where: { ...alive, createdAt: { gte: ago(30) }, signupChannel: "whatsapp" } }),
        db.user.count({ where: { ...alive, status: "suspended" } }),
        // Actif = vu sur le site, ou a écrit au bot.
        db.$queryRaw<Array<{ d1: number; d7: number; d30: number }>>`
          SELECT count(DISTINCT "userId") FILTER (WHERE "at" >= ${ago(1)})::int AS "d1",
                 count(DISTINCT "userId") FILTER (WHERE "at" >= ${ago(7)})::int AS "d7",
                 count(DISTINCT "userId")::int AS "d30"
          FROM (
            SELECT "userId", "lastSeenAt" AS "at" FROM "Session" WHERE "lastSeenAt" >= ${ago(30)}
            UNION ALL
            SELECT "userId", "createdAt" FROM "Message" WHERE "createdAt" >= ${ago(30)} AND "author" = 'user' AND "userId" IS NOT NULL
          ) seen`,
        db.$queryRaw<Array<{ count: number; amount: number }>>`
          SELECT count(*)::int AS "count", COALESCE(sum(COALESCE(d."balance", d."amount", 0)), 0)::float8 AS "amount"
          FROM "Due" d
          WHERE d."status" IN ('OPEN', 'PARTIAL') AND EXISTS (SELECT 1 FROM "Follow" f WHERE f."serviceAccountId" = d."serviceAccountId")`,
        db.$queryRaw<Array<{ count: number; amount: number }>>`
          SELECT count(*)::int AS "count", COALESCE(sum(COALESCE(d."amount", 0)), 0)::float8 AS "amount"
          FROM "Due" d WHERE d."settledAt" >= ${ago(30)}`,
        db.analyticsEvent.count({ where: { name: "pay_link.clicked", occurredAt: { gte: ago(30) } } }),
        db.supportTicket.count({ where: { status: "open" } }),
        db.supportTicket.aggregate({ where: { status: "open" }, _min: { waitingSince: true } }),
        db.dataRequest.aggregate({ where: { status: "pending" }, _count: { _all: true }, _min: { createdAt: true } }),
        db.auditLog.findMany({
          where: { action: "security.alert", createdAt: { gte: ago(1) } },
          orderBy: { createdAt: "desc" },
          take: 10,
          select: { metadata: true, createdAt: true },
        }),
      ]);
      return {
        users: { total, new7, new30, new30Whatsapp, suspended, active1: active?.d1 ?? 0, active7: active?.d7 ?? 0, active30: active?.d30 ?? 0 },
        openDues: open ?? { count: 0, amount: 0 },
        settled30: settled ?? { count: 0, amount: 0 },
        payClicks30,
        tickets: { open: openTickets, oldestWaitingSince: waiting._min.waitingSince },
        dataRequests: { pending: dataRequests._count._all, oldestAt: dataRequests._min.createdAt },
        alerts24: alerts.map((a) => ({ key: String(asObject(a.metadata).key ?? "alerte"), at: a.createdAt })),
      };
    },
  };
}

export function prismaSettingsStore(db: Pick<Db, "systemSetting" | "staffUser">): SettingsStore {
  return {
    async values() {
      const rows = await db.systemSetting.findMany({ select: { key: true, value: true } });
      return Object.fromEntries(rows.map((r) => [r.key, r.value]));
    },
    async changes() {
      const rows = await db.systemSetting.findMany({ select: { key: true, updatedAt: true, updatedBy: true } });
      const ids = [...new Set(rows.flatMap((r) => (r.updatedBy ? [r.updatedBy] : [])))];
      const names = new Map((await db.staffUser.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
      return Object.fromEntries(
        rows.map((r): [string, SettingChange] => [r.key, { updatedAt: r.updatedAt, staffName: r.updatedBy ? (names.get(r.updatedBy) ?? null) : null }]),
      );
    },
    async save(key, value, staffId) {
      const data = { value: value as string | number | boolean, updatedBy: staffId };
      await db.systemSetting.upsert({ where: { key }, create: { key, ...data }, update: data });
    },
  };
}
