/**
 * Chiffres de la rubrique « Données » (contrat : src/core/ops/insights.ts).
 * Lit seulement le schéma `analytics` (vues sans donnée nominative), plus le nom des fournisseurs.
 */
import "server-only";
import type { CohortRow, ConsentRow, InsightsStore, MessagesRow, ProviderDayRow, RemindedBillsRow, StartRow } from "@/core/ops";
import type { Db } from "@/lib/db";

export function prismaInsightsStore(db: Pick<Db, "$queryRaw" | "provider" | "user">): InsightsStore {
  return {
    async start(since) {
      const [row] = await db.$queryRaw<StartRow[]>`
        SELECT count(*) FILTER (WHERE NOT "deleted")::int AS "signedUp",
               count(*) FILTER (WHERE NOT "deleted" AND "has_service")::int AS "withService",
               count(*) FILTER (WHERE NOT "deleted" AND "onboarded")::int AS "onboarded",
               count(*) FILTER (WHERE NOT "deleted" AND "reminded")::int AS "reminded",
               count(*) FILTER (WHERE "deleted")::int AS "deleted"
        FROM analytics.accounts WHERE "signed_up_on" >= ${since}::date`;
      return row ?? { signedUp: 0, withService: 0, onboarded: 0, reminded: 0, deleted: 0 };
    },
    async remindedBills(since, today) {
      const [row] = await db.$queryRaw<RemindedBillsRow[]>`
        SELECT count(*)::int AS "reminded",
               count("settled_at")::int AS "settled",
               count(*) FILTER (WHERE "on_time")::int AS "onTime",
               count(*) FILTER (WHERE NOT "on_time")::int AS "late",
               count(*) FILTER (WHERE "status" IN ('OPEN', 'PARTIAL') AND ("due_on" IS NULL OR "due_on" >= ${today}::date))::int AS "stillInTime",
               (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM "settled_at" - "first_reminded_at")) / 3600)::float8 AS "medianHours"
        FROM analytics.reminded_bills WHERE "first_reminded_on" >= ${since}::date`;
      return row ?? { reminded: 0, settled: 0, onTime: 0, late: 0, stillInTime: 0, medianHours: null };
    },
    messages: (since) => db.$queryRaw<MessagesRow[]>`
      SELECT "channel", "status", sum("total")::int AS "total"
      FROM analytics.messages_daily WHERE "day" >= ${since}::date GROUP BY 1, 2`,
    async payClicks(since) {
      const [row] = await db.$queryRaw<Array<{ total: number }>>`
        SELECT COALESCE(sum("total"), 0)::int AS "total" FROM analytics.events_daily
        WHERE "name" = 'pay_link.clicked' AND "day" >= ${since}::date`;
      return row?.total ?? 0;
    },
    cohorts: (unit, since) => db.$queryRaw<CohortRow[]>`
      WITH seen AS (
        SELECT DISTINCT "person", date_trunc(${unit}, "day"::timestamp)::date AS "period" FROM analytics.activity
      ), first_seen AS (
        SELECT "person", min("period") AS "cohort" FROM seen GROUP BY 1
      )
      SELECT to_char(f."cohort", 'YYYY-MM-DD') AS "cohort", to_char(s."period", 'YYYY-MM-DD') AS "period", count(*)::int AS "people"
      FROM seen s JOIN first_seen f USING ("person")
      WHERE f."cohort" >= ${since}::date GROUP BY 1, 2`,
    providerDays: (since) => db.$queryRaw<ProviderDayRow[]>`
      SELECT "provider", to_char("day", 'YYYY-MM-DD') AS "day", "status", "total", "average_ms" AS "averageMs"
      FROM analytics.provider_daily WHERE "day" >= ${since}::date`,
    async consents() {
      const [accounts, rows] = await Promise.all([
        db.user.count({ where: { deletedAt: null } }),
        db.$queryRaw<ConsentRow[]>`SELECT "purpose", "granted", sum("accounts")::int AS "accounts" FROM analytics.consents GROUP BY 1, 2`,
      ]);
      return { accounts, rows };
    },
    async providerLabels() {
      const rows = await db.provider.findMany({ select: { code: true, label: true } });
      return Object.fromEntries(rows.map((r) => [r.code, r.label]));
    },
  };
}
