/**
 * Statistiques de dépenses (« Mes dépenses » et récap d'un service) : vraies règles de
 * synchronisation SONEB, réponses simulées, stockage en mémoire. Données fictives.
 */
import { describe, expect, it } from "vitest";
import { createMemoryTracker } from "@/core/analytics";
import { NotFoundError } from "@/core/errors";
import type { HttpResult } from "@/core/providers";
import { findProvider } from "@/core/providers/registry";
import { createMemoryRateLimitStore } from "@/core/security";
import { addService, getSpendingStats, periodMonths, type ServiceDeps, syncAccount } from "@/core/use-cases";
import { createMemoryServiceStore } from "@/core/use-cases/memory-store";

const REF = "123456789012AB";
const bill = (piece: string, period: number, amount: number, limit: number) => ({
  piecab: piece,
  refeab: REF,
  periab: period,
  montab: amount,
  soldab: amount,
  dtliab: limit,
  nomaab: "TESTEUR KPODA",
  codrab: "001",
});
const ok = (...bills: object[]): HttpResult => ({ status: 200, contentType: "application/json", body: JSON.stringify({ result: bills }) });

function setup(start: string) {
  let now = new Date(start);
  let next: HttpResult = ok();
  const store = createMemoryServiceStore();
  const { tracker, records } = createMemoryTracker({ optedOut: new Set() });
  let tokens = 0;
  const deps: ServiceDeps = {
    store,
    crypto: {
      index: (domain, value) => `${domain}|${value}`,
      randomToken: () => `jeton-de-test-${String(++tokens).padStart(6, "0")}`,
      tokenHash: (token) => `sha256|${token}`,
    },
    rateLimits: createMemoryRateLimitStore(),
    audit: { append: async () => undefined },
    analytics: tracker,
    providerContext: () => ({ http: async () => next, now: () => now }),
    findProvider,
    now: () => now,
    allowedCallingCodes: ["229"],
  };
  return {
    deps,
    records,
    respond: (result: HttpResult) => void (next = result),
    at: (iso: string) => void (now = new Date(iso)),
  };
}

/**
 * Un compteur SONEB suivi depuis septembre :
 * - août (6 000 F, limite 20/09) : payé le 25/09 → après la date limite ;
 * - septembre (7 000 F, limite 20/10) : payé le 10/10 → à temps ;
 * - octobre (5 000 F, limite 20/11) : toujours pas payé au 01/12 → en retard.
 */
async function history() {
  const t = setup("2026-09-05T09:00:00Z");
  t.respond(ok(bill("FE800000000008", 202608, 6000, 20260920)));
  const added = await addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: "Maison", via: "web" });
  const sync = (iso: string, ...bills: object[]) => {
    t.at(iso);
    t.respond(ok(...bills));
    return syncAccount(t.deps, { accountId: added.accountId, trigger: "schedule" });
  };
  await sync("2026-09-25T09:00:00Z");
  await sync("2026-10-05T09:00:00Z", bill("FE800000000009", 202609, 7000, 20261020));
  await sync("2026-10-10T09:00:00Z");
  await sync("2026-11-05T09:00:00Z", bill("FE800000000010", 202610, 5000, 20261120));
  t.at("2026-12-01T09:00:00Z");
  return { ...t, followId: added.followId };
}

describe("statistiques de dépenses", () => {
  it("6 derniers mois : total, reste à payer, moyenne, plus haute / plus basse, mois par mois, ponctualité", async () => {
    const t = await history();
    const stats = await getSpendingStats(t.deps, { userId: "u1", period: "6m", via: "web" });

    expect(stats).toMatchObject({
      periodLabel: "6 derniers mois",
      followId: null,
      total: 18_000,
      toPay: 5000,
      bills: 3,
      monthsWithData: 3,
      averagePerMonth: 6000,
      trend: null, // rien avant juillet : pas de comparaison inventée
      since: "août 2026",
    });
    expect(stats.months.map((m) => [m.key, m.total])).toEqual([
      ["2026-07", 0],
      ["2026-08", 6000],
      ["2026-09", 7000],
      ["2026-10", 5000],
      ["2026-11", 0],
      ["2026-12", 0],
    ]);
    expect(stats.highest).toMatchObject({ amount: 7000, month: "septembre 2026", serviceName: "Maison" });
    expect(stats.lowest).toMatchObject({ amount: 5000, month: "octobre 2026" });
    expect(stats.punctuality).toEqual({ onTime: 1, late: 1, overdue: 1, averageDaysToPay: 13 });
    expect(stats.byService).toMatchObject([{ followId: t.followId, name: "Maison", total: 18_000, share: 1, bills: 3 }]);
    expect(t.records.filter((r) => r.name === "spending.viewed").map((r) => r.properties)).toEqual([
      { via: "web", place: "page", period: "6m", filtered: false, services: 1 },
    ]);
  });

  it("3 derniers mois : tendance de la moyenne mensuelle par rapport aux 3 mois d'avant", async () => {
    const t = await history();
    const stats = await getSpendingStats(t.deps, { userId: "u1", period: "3m", via: "web" });
    expect(stats).toMatchObject({ total: 5000, monthsWithData: 1, averagePerMonth: 5000 });
    // Avant : (6 000 + 7 000) / 2 = 6 500 F par mois → 5 000 F, soit −23 %.
    expect(stats.trend).toBeCloseTo(-0.2308, 3);
  });

  it("filtre sur un service : seulement le sien ; celui d'un autre = introuvable", async () => {
    const t = await history();
    const mine = await getSpendingStats(t.deps, { userId: "u1", followId: t.followId, period: "12m", via: "web", place: "service" });
    expect(mine).toMatchObject({ followId: t.followId, scopeName: "Maison", total: 18_000 });
    expect(mine.services).toHaveLength(1);
    await expect(getSpendingStats(t.deps, { userId: "u2", followId: t.followId, period: "12m", via: "web" })).rejects.toBeInstanceOf(NotFoundError);
    const other = await getSpendingStats(t.deps, { userId: "u2", period: "12m", via: "web" });
    expect(other).toMatchObject({ total: 0, bills: 0, services: [] });
  });

  it("périodes : 3, 6, 12 mois glissants (mois en cours compris) ; « année » depuis janvier", () => {
    const now = new Date("2026-03-15T12:00:00Z");
    const label = (p: "3m" | "6m" | "12m" | "year") => {
      const { from, to } = periodMonths(p, now);
      return [`${Math.floor(from / 12)}-${(from % 12) + 1}`, `${Math.floor(to / 12)}-${(to % 12) + 1}`];
    };
    expect(label("3m")).toEqual(["2026-1", "2026-3"]);
    expect(label("6m")).toEqual(["2025-10", "2026-3"]);
    expect(label("12m")).toEqual(["2025-4", "2026-3"]);
    expect(label("year")).toEqual(["2026-1", "2026-3"]);
  });
});
