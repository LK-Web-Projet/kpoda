/**
 * Stockage PostgreSQL des tâches planifiées (contrat : src/core/automation/index.ts).
 * Comportement de référence des sélections : src/core/automation/memory-store.ts.
 *
 * Purge (donnees-et-ia.md, section 6) : le contenu des messages est effacé par une requête SQL
 * directe (« SET … = NULL »), car un filtre sur un champ chiffré est refusé par l'extension Prisma.
 * Le journal d'audit n'est jamais touché (la base refuse d'ailleurs sa modification).
 */
import "server-only";
import type { AutomationStore, ProviderRunStats, PurgeReport, RetentionCutoffs, WatchedAction } from "@/core/automation";
import type { Db } from "@/lib/db";
import { purgeUnfollowedAccounts } from "./anonymize";

type AutomationDb = Pick<Db, "serviceAccount" | "manualSchedule">;

export function prismaAutomationStore(db: AutomationDb): AutomationStore {
  return {
    async listAccountsToSync(now, limit) {
      return db.serviceAccount.findMany({
        where: {
          status: { in: ["ACTIVE", "INVALID"] },
          provider: { status: { not: "DISABLED" }, kind: { not: "MANUAL" } },
          follows: { some: {} },
          OR: [{ nextSyncAt: null }, { nextSyncAt: { lte: now } }],
        },
        orderBy: { nextSyncAt: "asc" },
        take: limit,
        select: { id: true, providerCode: true },
      });
    },
    async listManualAccounts() {
      const rows = await db.manualSchedule.findMany({
        where: { serviceAccount: { follows: { some: {} } } },
        select: { serviceAccountId: true },
      });
      return rows.map((r) => r.serviceAccountId);
    },
    async listAccountsWithOpenDues() {
      const rows = await db.serviceAccount.findMany({
        where: { follows: { some: {} }, dues: { some: { status: { in: ["OPEN", "PARTIAL"] }, dueDate: { not: null } } } },
        select: { id: true },
      });
      return rows.map((r) => r.id);
    },
  };
}

type PurgeDb = Pick<
  Db,
  | "$executeRaw"
  | "$queryRaw"
  | "$transaction"
  | "authToken"
  | "session"
  | "botSession"
  | "syncRun"
  | "ticketNote"
  | "paymentLink"
  | "rateLimitBucket"
  | "blockedIdentity"
  | "siteVisit"
>;

/** retention-purge : applique les durées de conservation. Renvoie le nombre de lignes touchées par règle. */
export async function purgeExpiredData(db: PurgeDb, cutoffs: RetentionCutoffs, now: Date): Promise<PurgeReport> {
  const report: Record<string, number> = {};
  report.authTokens = (await db.authToken.deleteMany({ where: { expiresAt: { lt: cutoffs.authTokensMs } } })).count;
  report.botSessions = (await db.botSession.deleteMany({ where: { expiresAt: { lt: cutoffs.authTokensMs } } })).count;
  report.sessions = (await db.session.deleteMany({ where: { expiresAt: { lt: cutoffs.sessionsMs } } })).count;
  report.messageContents = await db.$executeRaw`
    UPDATE "Message" SET "body" = NULL WHERE "createdAt" < ${cutoffs.messageContentMs} AND "body" IS NOT NULL`;
  report.notificationContents = await db.$executeRaw`
    UPDATE "Notification" SET "messageText" = NULL WHERE "createdAt" < ${cutoffs.messageContentMs} AND "messageText" IS NOT NULL`;
  report.syncRuns = (await db.syncRun.deleteMany({ where: { startedAt: { lt: cutoffs.syncRunsMs } } })).count;
  report.ticketNotes = (await db.ticketNote.deleteMany({ where: { ticket: { createdAt: { lt: cutoffs.supportTicketsMs } } } })).count;
  report.supportTickets = await db.$executeRaw`
    UPDATE "SupportTicket" SET "firstMessage" = NULL, "subject" = NULL, "userId" = NULL
    WHERE "createdAt" < ${cutoffs.supportTicketsMs}
      AND ("firstMessage" IS NOT NULL OR "subject" IS NOT NULL OR "userId" IS NOT NULL)`;
  // Compter et supprimer ensemble : un événement n'est ni perdu, ni compté deux fois.
  report.analyticsEvents = await db.$executeRaw`
    WITH old AS (
      DELETE FROM "AnalyticsEvent" WHERE "occurredAt" < ${cutoffs.analyticsEventsMs} RETURNING "name", "source", "occurredAt"
    )
    INSERT INTO analytics.event_archive ("day", "name", "source", "total")
    SELECT analytics.jour("occurredAt"), "name", "source", count(*) FROM old GROUP BY 1, 2, 3
    ON CONFLICT ("day", "name", "source") DO UPDATE SET "total" = event_archive."total" + EXCLUDED."total"`;
  report.siteVisits = (await db.siteVisit.deleteMany({ where: { occurredAt: { lt: cutoffs.siteVisitsMs } } })).count;
  report.unfollowedAccounts = await db.$transaction((tx) => purgeUnfollowedAccounts(tx, cutoffs.unfollowedAccountsMs, now));
  report.paymentLinks = (await db.paymentLink.deleteMany({ where: { expiresAt: { lt: cutoffs.paymentLinksMs } } })).count;
  report.rateLimits = (await db.rateLimitBucket.deleteMany({ where: { resetAt: { lt: cutoffs.rateLimitsMs } } })).count;
  report.blocks = (await db.blockedIdentity.deleteMany({ where: { until: { lt: now } } })).count;
  return report;
}

/** security-watch : nombre d'entrées du journal d'audit par action depuis `since`. */
export async function countAuditActions(
  db: Pick<Db, "auditLog">,
  actions: readonly WatchedAction[],
  since: Date,
): Promise<Partial<Record<WatchedAction, number>>> {
  const rows = await db.auditLog.groupBy({
    by: ["action"],
    where: { action: { in: [...actions] }, createdAt: { gte: since } },
    _count: { _all: true },
  });
  return Object.fromEntries(rows.map((r) => [r.action, r._count._all]));
}

/** provider-health : synchronisations et échecs par fournisseur depuis `since`. */
export async function providerRunStats(db: Pick<Db, "syncRun">, since: Date): Promise<ProviderRunStats[]> {
  const rows = await db.syncRun.groupBy({
    by: ["providerCode", "status"],
    where: { startedAt: { gte: since } },
    _count: { _all: true, error: true },
  });
  const stats = new Map<string, { total: number; failed: number; warned: number }>();
  for (const row of rows) {
    const s = stats.get(row.providerCode) ?? { total: 0, failed: 0, warned: 0 };
    s.total += row._count._all;
    // « invalid » = référence refusée : ce n'est pas une panne du fournisseur.
    if (row.status === "unavailable" || row.status === "format_error") s.failed += row._count._all;
    if (row.status === "ok") s.warned += row._count.error;
    stats.set(row.providerCode, s);
  }
  return [...stats.entries()].map(([providerCode, s]) => ({ providerCode, ...s }));
}
