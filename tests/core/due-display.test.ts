import { describe, expect, it } from "vitest";
import { DUE_STATUS_EMOJI, DUE_STATUS_LABELS, dueDisplayStatus, SOON_THRESHOLD_DAYS } from "@/core/due-display";

// 3 décembre 2026, 09:00 à Cotonou (UTC+1)
const NOW = new Date("2026-12-03T09:00:00+01:00");
const at = (iso: string) => new Date(iso);

describe("dueDisplayStatus", () => {
  it("réglée ou annulée → settled, même si la date est passée ou le fournisseur injoignable", () => {
    expect(dueDisplayStatus({ status: "SETTLED", dueDate: at("2026-11-01T00:00:00+01:00") }, NOW)).toBe("settled");
    expect(dueDisplayStatus({ status: "CANCELLED", dueDate: null }, NOW, { providerUnavailable: true })).toBe("settled");
  });

  it("fournisseur injoignable → unavailable (prioritaire sur retard et expiration)", () => {
    expect(
      dueDisplayStatus({ status: "OPEN", dueDate: at("2026-11-20T00:00:00+01:00") }, NOW, { providerUnavailable: true }),
    ).toBe("unavailable");
    expect(dueDisplayStatus({ status: "EXPIRED", dueDate: null }, NOW, { providerUnavailable: true })).toBe("unavailable");
  });

  it("abonnement expiré → expired", () => {
    expect(dueDisplayStatus({ status: "EXPIRED", dueDate: at("2026-12-10T00:00:00+01:00") }, NOW)).toBe("expired");
  });

  it("sans date d'échéance → due", () => {
    expect(dueDisplayStatus({ status: "OPEN", dueDate: null }, NOW)).toBe("due");
    expect(dueDisplayStatus({ status: "PARTIAL", dueDate: null }, NOW)).toBe("due");
  });

  it("date dépassée (hier) → late", () => {
    expect(dueDisplayStatus({ status: "OPEN", dueDate: at("2026-12-02T23:30:00+01:00") }, NOW)).toBe("late");
  });

  it("aujourd'hui et jusqu'à 3 jours → soon ; au-delà → due", () => {
    expect(dueDisplayStatus({ status: "OPEN", dueDate: at("2026-12-03T00:05:00+01:00") }, NOW)).toBe("soon");
    expect(dueDisplayStatus({ status: "OPEN", dueDate: at("2026-12-06T23:59:00+01:00") }, NOW)).toBe("soon");
    expect(dueDisplayStatus({ status: "OPEN", dueDate: at("2026-12-07T00:00:00+01:00") }, NOW)).toBe("due");
    expect(SOON_THRESHOLD_DAYS).toBe(3);
  });

  it("compte en jours calendaires du fuseau de l'utilisateur, pas en UTC", () => {
    // 23:30 UTC le 2/12 = 00:30 le 3/12 à Cotonou : c'est « aujourd'hui », pas « hier »
    const due = at("2026-12-02T23:30:00Z");
    expect(dueDisplayStatus({ status: "OPEN", dueDate: due }, NOW)).toBe("soon");
    expect(dueDisplayStatus({ status: "OPEN", dueDate: due }, NOW, { timeZone: "UTC" })).toBe("late");
  });

  it("chaque état a un mot et un emoji", () => {
    for (const s of ["settled", "due", "soon", "late", "expired", "unavailable"] as const) {
      expect(DUE_STATUS_LABELS[s].length).toBeGreaterThan(0);
      expect(DUE_STATUS_EMOJI[s].length).toBeGreaterThan(0);
    }
  });
});
