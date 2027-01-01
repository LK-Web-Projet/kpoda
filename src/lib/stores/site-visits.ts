/**
 * Visites de la vitrine (contrats : src/core/analytics/site-visit.ts et src/core/ops/site-traffic.ts).
 * Écriture dans la table SiteVisit ; lecture par la vue analytics.site_visits, sans donnée nominative.
 */
import "server-only";
import type { SiteVisitStore } from "@/core/analytics/site-visit";
import type { AppInstallRow, HeardFromRow, SignupPeriodRow, SiteTrafficStore, TrafficBreakdownRow, TrafficPeriodRow, TrafficTotalsRow } from "@/core/ops";
import type { Db } from "@/lib/db";

export function prismaSiteVisitStore(db: Pick<Db, "siteVisit">): SiteVisitStore {
  return {
    async append(visit) {
      await db.siteVisit.create({ data: { ...visit } });
    },
  };
}

export function prismaSiteTrafficStore(db: Pick<Db, "$queryRaw">): SiteTrafficStore {
  return {
    async totals(since, until) {
      const [row] = await db.$queryRaw<TrafficTotalsRow[]>`
        SELECT count(*)::int AS "visits", count(DISTINCT ("day", "visitor"))::int AS "visitors"
        FROM analytics.site_visits WHERE "day" >= ${since}::date AND "day" < ${until}::date`;
      return row ?? { visits: 0, visitors: 0 };
    },
    async liveVisitors(since) {
      const [row] = await db.$queryRaw<Array<{ total: number }>>`
        SELECT count(DISTINCT "visitor")::int AS "total" FROM analytics.site_visits WHERE "occurred_at" >= ${since}`;
      return row?.total ?? 0;
    },
    periods: (unit, since) => db.$queryRaw<TrafficPeriodRow[]>`
      SELECT to_char(date_trunc(${unit}, "day"::timestamp), 'YYYY-MM-DD') AS "period",
             count(*)::int AS "visits", count(DISTINCT ("day", "visitor"))::int AS "visitors"
      FROM analytics.site_visits WHERE "day" >= ${since}::date GROUP BY 1`,
    breakdown: (since) => db.$queryRaw<TrafficBreakdownRow[]>`
      WITH v AS (SELECT * FROM analytics.site_visits WHERE "day" >= ${since}::date)
      SELECT 'source' AS "dimension", "source" AS "key", count(*)::int AS "visits", count(DISTINCT ("day", "visitor"))::int AS "visitors" FROM v GROUP BY 2
      UNION ALL
      SELECT 'referrer', "referrer", count(*)::int, count(DISTINCT ("day", "visitor"))::int FROM v WHERE "referrer" IS NOT NULL GROUP BY 2
      UNION ALL
      SELECT 'campaign', "campaign", count(*)::int, count(DISTINCT ("day", "visitor"))::int FROM v WHERE "campaign" IS NOT NULL GROUP BY 2
      UNION ALL
      SELECT 'device', "device", count(*)::int, count(DISTINCT ("day", "visitor"))::int FROM v GROUP BY 2
      UNION ALL
      SELECT 'country', COALESCE("country", '?'), count(*)::int, count(DISTINCT ("day", "visitor"))::int FROM v GROUP BY 2
      UNION ALL
      SELECT 'path', "path", count(*)::int, count(DISTINCT ("day", "visitor"))::int FROM v GROUP BY 2`,
    signups: (unit, since) => db.$queryRaw<SignupPeriodRow[]>`
      SELECT to_char(date_trunc(${unit}, "signed_up_on"::timestamp), 'YYYY-MM-DD') AS "period", count(*)::int AS "signups"
      FROM analytics.accounts WHERE "channel" = 'web' AND NOT "deleted" AND "signed_up_on" >= ${since}::date GROUP BY 1`,
    heardFrom: (since) => db.$queryRaw<HeardFromRow[]>`
      SELECT "heard_from" AS "source", count(*)::int AS "accounts"
      FROM analytics.accounts WHERE "channel" = 'web' AND NOT "deleted" AND "signed_up_on" >= ${since}::date GROUP BY 1`,
    appInstalls: (since, activeSince) => db.$queryRaw<AppInstallRow[]>`
      SELECT "platform", count(*)::int AS "total",
             count(*) FILTER (WHERE "installed_on" >= ${since}::date)::int AS "recent",
             count(*) FILTER (WHERE "last_opened_on" >= ${activeSince}::date)::int AS "active"
      FROM analytics.app_installs GROUP BY 1`,
  };
}
