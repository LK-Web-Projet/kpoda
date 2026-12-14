import { describe, expect, it } from "vitest";
import { ForbiddenError } from "@/core/errors";
import {
  beninDay,
  cohortUnit,
  consentShares,
  getInsights,
  insightDays,
  type InsightsStore,
  messagesByChannel,
  percent,
  periodStart,
  providerTrends,
  retention,
  shiftPeriod,
} from "@/core/ops";

const now = new Date("2026-12-14T10:00:00Z"); // lundi

describe("périodes", () => {
  it("le jour est celui du Bénin (UTC+1)", () => {
    expect(beninDay(new Date("2026-12-14T22:59:00Z"))).toBe("2026-12-14");
    expect(beninDay(new Date("2026-12-14T23:00:00Z"))).toBe("2026-12-15");
  });

  it("semaines du lundi et mois, y compris au changement d'année", () => {
    expect(periodStart("2026-12-14", "week")).toBe("2026-12-14");
    expect(periodStart("2026-12-20", "week")).toBe("2026-12-14");
    expect(periodStart("2027-01-01", "week")).toBe("2026-12-28");
    expect(periodStart("2026-12-31", "month")).toBe("2026-12-01");
    expect(shiftPeriod("2026-11-01", "month", 3)).toBe("2027-02-01");
    expect(shiftPeriod("2027-01-01", "month", -1)).toBe("2026-12-01");
    expect(shiftPeriod("2026-12-28", "week", 1)).toBe("2027-01-04");
  });

  it("un choix inconnu dans l'adresse donne le choix par défaut", () => {
    expect([insightDays("90"), insightDays("365"), insightDays("7"), insightDays(["90"])]).toEqual([90, 365, 30, 30]);
    expect([cohortUnit("semaine"), cohortUnit(undefined), cohortUnit("jour")]).toEqual(["week", "month", "month"]);
  });

  it("rien à mesurer : pas de pourcentage inventé", () => {
    expect(percent(0, 0)).toBeNull();
    expect(percent(1, 3)).toBe(33);
  });
});

describe("rétention", () => {
  it("période en cours marquée, périodes à venir vides, groupe sans personne absent", () => {
    const { cohorts } = retention(
      [
        { cohort: "2026-10-01", period: "2026-10-01", people: 10 },
        { cohort: "2026-10-01", period: "2026-12-01", people: 4 },
        { cohort: "2026-12-01", period: "2026-12-01", people: 3 },
      ],
      "month",
      now,
    );
    expect(cohorts.map((c) => [c.start, c.size])).toEqual([["2026-10-01", 10], ["2026-12-01", 3]]);
    expect(cohorts[0]!.cells).toEqual([
      { people: 10, percent: 100, running: false },
      { people: 0, percent: 0, running: false },
      { people: 4, percent: 40, running: true },
      null,
      null,
      null,
    ]);
    expect(cohorts[1]!.cells.slice(1).every((c) => c === null)).toBe(true);
  });
});

describe("fournisseurs, messages, consentements", () => {
  it("une référence refusée n'est pas une panne ; les jours sans vérification restent vides", () => {
    const [trend] = providerTrends(
      [
        { provider: "SONEB", day: "2026-12-14", status: "ok", total: 8, averageMs: 1000 },
        { provider: "SONEB", day: "2026-12-14", status: "invalid", total: 1, averageMs: 1000 },
        { provider: "SONEB", day: "2026-12-14", status: "format_error", total: 1, averageMs: 2000 },
        { provider: "SONEB", day: "2026-12-12", status: "unavailable", total: 2, averageMs: null },
      ],
      { SONEB: "SONEB – Eau" },
      now,
    );
    expect(trend).toMatchObject({ label: "SONEB – Eau", checks: 12, percent: 75, averageMs: 1100, formatErrors: 1 });
    expect(trend!.days).toHaveLength(30);
    expect(trend!.days.slice(-3)).toEqual([
      { day: "2026-12-12", checks: 2, failed: 2, percent: 0 },
      { day: "2026-12-13", checks: 0, failed: 0, percent: null },
      { day: "2026-12-14", checks: 10, failed: 1, percent: 90 },
    ]);
  });

  it("seul WhatsApp dit si un message est lu", () => {
    expect(
      messagesByChannel([
        { channel: "whatsapp", status: "read", total: 3 },
        { channel: "whatsapp", status: "delivered", total: 2 },
        { channel: "email", status: "sent", total: 5 },
        { channel: "email", status: "failed", total: 1 },
        { channel: "email", status: "queued", total: 4 },
      ]),
    ).toEqual([
      { channel: "email", sent: 5, failed: 1, read: null },
      { channel: "whatsapp", sent: 5, failed: 0, read: 3 },
    ]);
  });

  it("sans réponse, le choix par défaut vaut : mesure d'usage oui, IA et offres non", () => {
    expect(
      consentShares(10, [
        { purpose: "analytics", granted: false, accounts: 2 },
        { purpose: "analytics", granted: true, accounts: 1 },
        { purpose: "model_training", granted: true, accounts: 3 },
        { purpose: "model_training", granted: false, accounts: 7 },
      ]).map((c) => [c.purpose, c.accepted, c.percent]),
    ).toEqual([["analytics", 8, 80], ["model_training", 3, 30], ["marketing", 0, 0]]);
  });
});

describe("accès", () => {
  const asked: string[] = [];
  const store: InsightsStore = {
    start: async (since) => (asked.push(since), { signedUp: 0, withService: 0, onboarded: 0, reminded: 0, deleted: 0 }),
    remindedBills: async () => ({ reminded: 0, settled: 0, onTime: 0, late: 0, stillInTime: 0, medianHours: null }),
    messages: async () => [],
    payClicks: async () => 0,
    cohorts: async (_unit, since) => (asked.push(since), []),
    providerDays: async (since) => (asked.push(since), []),
    consents: async () => ({ accounts: 0, rows: [] }),
    providerLabels: async () => ({}),
  };
  const deps = { insights: store, now: () => now };

  it("l'analyste lit les tableaux de bord, le service client non", async () => {
    await expect(getInsights(deps, { id: "s1", role: "SUPPORT" }, { days: 30, unit: "month" })).rejects.toBeInstanceOf(ForbiddenError);
    expect(asked).toEqual([]);
    await expect(getInsights(deps, { id: "s2", role: "ANALYST" }, { days: 30, unit: "month" })).resolves.toMatchObject({ payClicks: 0 });
    expect(asked).toEqual(["2026-11-15", "2026-07-01", "2026-11-15"]);
  });
});
