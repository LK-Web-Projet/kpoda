import { describe, expect, it } from "vitest";
import {
  diffBills,
  diffSubscription,
  type LocalDue,
  manualExternalId,
  nextOccurrence,
  planManualDues,
  reminderFor,
  settleByUser,
  settledBreaker,
  USER_PAID_GRACE_DAYS,
} from "@/core/engines";
import type { NormalizedDue } from "@/core/providers";

const NOW = new Date("2026-12-04T09:00:00Z");
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const daysAfter = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000);

function local(overrides: Partial<LocalDue> & { externalId: string }): LocalDue {
  return {
    id: `id-${overrides.externalId}`,
    type: "BILL",
    source: "api",
    status: "OPEN",
    title: null,
    amount: 10_000,
    balance: 10_000,
    dueDate: day("2026-12-18"),
    periodStart: day("2026-10-01"),
    settledAt: null,
    settledBy: null,
    firstSeenAt: day("2026-11-01"),
    lastSeenAt: day("2026-11-01"),
    ...overrides,
  };
}

const remote = (externalId: string, balance = 10_000, amount = 10_000): NormalizedDue => ({
  externalId,
  type: "BILL",
  title: "Facture d'octobre 2026",
  amount,
  balance,
  dueDate: day("2026-12-18"),
  periodStart: day("2026-10-01"),
  raw: { PIECAB: externalId },
});

describe("moteur BILLS", () => {
  it("nouvelle facture : créée OPEN + appeared", () => {
    const r = diffBills([], [remote("FE1")], NOW);
    expect(r.creates).toHaveLength(1);
    expect(r.creates[0]).toMatchObject({ externalId: "FE1", status: "OPEN", source: "api", balance: 10_000 });
    expect(r.events.map((e) => e.type)).toEqual(["appeared"]);
  });

  it("nouvelle facture déjà payée en partie : PARTIAL dès la création", () => {
    const r = diffBills([], [remote("FE1", 4_000, 10_000)], NOW);
    expect(r.creates[0]?.status).toBe("PARTIAL");
  });

  it("solde qui baisse : PARTIAL + partially_paid", () => {
    const r = diffBills([local({ externalId: "FE1" })], [remote("FE1", 6_000)], NOW);
    expect(r.updates).toEqual([{ externalId: "FE1", patch: expect.objectContaining({ status: "PARTIAL", balance: 6_000, lastSeenAt: NOW }) }]);
    expect(r.events).toEqual([expect.objectContaining({ type: "partially_paid", before: { balance: 10_000 }, after: { balance: 6_000 } })]);
  });

  it("date limite absente : facture créée, puis complétée, et jamais effacée ensuite", () => {
    const undated = { ...remote("FE1"), dueDate: undefined };
    expect(diffBills([], [undated], NOW).creates[0]).toMatchObject({ status: "OPEN", balance: 10_000, dueDate: null });
    const later = diffBills([local({ externalId: "FE1", dueDate: null })], [remote("FE1")], NOW);
    expect(later.updates[0]?.patch.dueDate).toEqual(day("2026-12-18"));
    expect(later.events).toEqual([]);
    expect(diffBills([local({ externalId: "FE1" })], [undated], NOW).updates[0]?.patch.dueDate).toEqual(day("2026-12-18"));
  });

  it("solde identique ou en hausse : mise à jour silencieuse", () => {
    expect(diffBills([local({ externalId: "FE1" })], [remote("FE1")], NOW).events).toEqual([]);
    const up = diffBills([local({ externalId: "FE1" })], [remote("FE1", 12_000, 12_000)], NOW);
    expect(up.events).toEqual([]);
    expect(up.updates[0]?.patch.balance).toBe(12_000);
  });

  it("disparue de l'API après une synchro réussie : SETTLED par l'API", () => {
    const r = diffBills([local({ externalId: "FE1" })], [], NOW);
    expect(r.updates[0]?.patch).toMatchObject({ status: "SETTLED", balance: 0, settledAt: NOW, settledBy: "api" });
    expect(r.events.map((e) => e.type)).toEqual(["settled"]);
  });

  it("réglée puis réapparue : reopened", () => {
    const settled = local({ externalId: "FE1", status: "SETTLED", balance: 0, settledAt: day("2026-11-20"), settledBy: "api" });
    const r = diffBills([settled], [remote("FE1")], NOW);
    expect(r.updates[0]?.patch).toMatchObject({ status: "OPEN", settledAt: null, settledBy: null, balance: 10_000 });
    expect(r.events.map((e) => e.type)).toEqual(["reopened"]);
  });

  it(`« J'ai payé » récent (< ${USER_PAID_GRACE_DAYS} j) encore visible chez le fournisseur : reste réglée, sans bruit`, () => {
    const declared = local({ externalId: "FE1", status: "SETTLED", settledAt: daysAfter(NOW, -2), settledBy: "user" });
    const r = diffBills([declared], [remote("FE1")], NOW);
    expect(r.events).toEqual([]);
    expect(r.updates[0]?.patch.status).toBeUndefined();
  });

  it(`« J'ai payé » ancien (≥ ${USER_PAID_GRACE_DAYS} j) toujours chez le fournisseur : rouverte`, () => {
    const declared = local({ externalId: "FE1", status: "SETTLED", settledAt: daysAfter(NOW, -USER_PAID_GRACE_DAYS), settledBy: "user" });
    expect(diffBills([declared], [remote("FE1")], NOW).events.map((e) => e.type)).toEqual(["reopened"]);
  });

  it("une facture déjà réglée et absente ne produit rien", () => {
    const settled = local({ externalId: "FE0", status: "SETTLED", balance: 0, settledAt: day("2026-10-01"), settledBy: "api" });
    expect(diffBills([settled], [], NOW)).toEqual({ creates: [], updates: [], events: [] });
  });

  it("settleByUser : réglée par la personne ; sans effet si déjà réglée", () => {
    const r = settleByUser(local({ externalId: "M1" }), NOW);
    expect(r.updates[0]?.patch).toMatchObject({ status: "SETTLED", settledBy: "user", balance: 0 });
    expect(r.events[0]?.after).toEqual({ by: "user" });
    expect(settleByUser(local({ externalId: "M1", status: "SETTLED" }), NOW).updates).toEqual([]);
  });
});

describe("moteur MANUAL", () => {
  const schedule = { amount: 50_000, frequency: "monthly" as const, dayOfMonth: 5, nextDueDate: day("2026-12-05"), endsAt: null };

  it("échéance suivante : mensuelle, trimestrielle, annuelle, unique", () => {
    expect(nextOccurrence(day("2026-12-05"), "monthly", 5)).toEqual(day("2027-01-05"));
    expect(nextOccurrence(day("2026-11-28"), "quarterly", 28)).toEqual(day("2027-02-28"));
    expect(nextOccurrence(day("2026-12-05"), "yearly", 5)).toEqual(day("2027-12-05"));
    expect(nextOccurrence(day("2026-12-05"), "once", null)).toBeNull();
  });

  it("crée l'échéance à 7 jours, avance la date, titre lisible", () => {
    const plan = planManualDues({ schedule, name: "Loyer maison", existingExternalIds: new Set(), now: NOW });
    expect(plan.result.creates).toHaveLength(1);
    expect(plan.result.creates[0]).toMatchObject({
      externalId: "manual-2026-12-05",
      type: "MANUAL",
      source: "manual",
      title: "Loyer maison – décembre 2026",
      amount: 50_000,
      dueDate: day("2026-12-05"),
    });
    expect(plan.result.events.map((e) => e.type)).toEqual(["created"]);
    expect(plan.nextDueDate).toEqual(day("2027-01-05"));
    expect(plan.finished).toBe(false);
  });

  it("rien avant l'horizon de 7 jours", () => {
    const plan = planManualDues({ schedule: { ...schedule, nextDueDate: day("2026-12-20") }, name: "Loyer", existingExternalIds: new Set(), now: NOW });
    expect(plan.result.creates).toEqual([]);
    expect(plan.nextDueDate).toEqual(day("2026-12-20"));
  });

  it("relancé : ne recrée jamais une échéance existante", () => {
    const plan = planManualDues({ schedule, name: "Loyer", existingExternalIds: new Set([manualExternalId(day("2026-12-05"))]), now: NOW });
    expect(plan.result.creates).toEqual([]);
    expect(plan.nextDueDate).toEqual(day("2027-01-05"));
  });

  it("échéance unique : terminée une fois créée", () => {
    const plan = planManualDues({ schedule: { ...schedule, frequency: "once", dayOfMonth: null }, name: "Frais", existingExternalIds: new Set(), now: NOW });
    expect(plan.result.creates).toHaveLength(1);
    expect(plan.finished).toBe(true);
  });

  it("date de fin : plus rien au-delà", () => {
    const plan = planManualDues({
      schedule: { ...schedule, endsAt: day("2026-12-31") },
      name: "Scolarité",
      existingExternalIds: new Set(),
      now: daysAfter(NOW, 40),
    });
    expect(plan.result.creates.map((d) => d.externalId)).toEqual(["manual-2026-12-05"]);
    expect(plan.finished).toBe(true);
  });

  it("reprise après une longue panne : rattrape, au plus 24 échéances", () => {
    const plan = planManualDues({ schedule: { ...schedule, nextDueDate: day("2020-01-05") }, name: "Loyer", existingExternalIds: new Set(), now: NOW });
    expect(plan.result.creates).toHaveLength(24);
  });
});

describe("rappels", () => {
  const open = (dueDate: string) => local({ externalId: "FE1", dueDate: day(dueDate) });

  it("J-3 : due_soon (une seule clé) ; avant : rien", () => {
    expect(reminderFor(open("2026-12-08"), NOW)).toBeNull();
    expect(reminderFor(open("2026-12-07"), NOW)).toMatchObject({ type: "due_soon", dedupeKey: "id-FE1:due_soon:3" });
    expect(reminderFor(open("2026-12-05"), NOW)?.dedupeKey).toBe("id-FE1:due_soon:3");
  });

  it("jour J : seulement si 0 est demandé", () => {
    expect(reminderFor(open("2026-12-04"), NOW)).toBeNull();
    expect(reminderFor(open("2026-12-04"), NOW, { daysBefore: [3, 0] })).toMatchObject({ type: "due_today" });
  });

  it("seuils multiples : le plus serré atteint (abonnement J-7, J-3, J-1)", () => {
    expect(reminderFor(open("2026-12-10"), NOW, { daysBefore: [7, 3, 1] })?.dedupeKey).toBe("id-FE1:due_soon:7");
    expect(reminderFor(open("2026-12-05"), NOW, { daysBefore: [7, 3, 1] })?.dedupeKey).toBe("id-FE1:due_soon:1");
  });

  it("retard : J+1, J+8, J+15, puis plus rien de nouveau", () => {
    expect(reminderFor(open("2026-12-03"), NOW)?.dedupeKey).toBe("id-FE1:overdue:1");
    expect(reminderFor(open("2026-11-26"), NOW)?.dedupeKey).toBe("id-FE1:overdue:2");
    expect(reminderFor(open("2026-11-19"), NOW)?.dedupeKey).toBe("id-FE1:overdue:3");
    expect(reminderFor(open("2026-10-01"), NOW)?.dedupeKey).toBe("id-FE1:overdue:3");
  });

  it("réglée ou sans date : aucun rappel", () => {
    expect(reminderFor(local({ externalId: "FE1", status: "SETTLED", dueDate: day("2026-12-05") }), NOW)).toBeNull();
    expect(reminderFor(local({ externalId: "FE1", dueDate: null }), NOW)).toBeNull();
  });

  it("le jour suit l'heure du Bénin (UTC+1), pas l'UTC", () => {
    // 23 h 30 UTC le 3 décembre = 0 h 30 le 4 décembre au Bénin : J-3 pour le 7.
    expect(reminderFor(open("2026-12-07"), new Date("2026-12-03T23:30:00Z"))?.type).toBe("due_soon");
  });
});

describe("moteur SUBSCRIPTION (préparé)", () => {
  it("première lecture : RENEWAL ouverte", () => {
    const r = diffSubscription([], { expiresAt: day("2027-01-15"), amount: 15_000 }, NOW);
    expect(r.creates[0]).toMatchObject({ externalId: "renew-2027-01-15", type: "RENEWAL", amount: 15_000 });
    expect(r.events.map((e) => e.type)).toEqual(["appeared"]);
  });

  it("renouvelé : l'ancienne réglée (renewed), la nouvelle ouverte", () => {
    const old = local({ externalId: "renew-2026-12-15", type: "RENEWAL", dueDate: day("2026-12-15") });
    const r = diffSubscription([old], { expiresAt: day("2027-01-15") }, NOW);
    expect(r.updates.find((u) => u.externalId === "renew-2026-12-15")?.patch.status).toBe("SETTLED");
    expect(r.events.map((e) => e.type)).toEqual(["renewed", "appeared"]);
  });

  it("date dépassée sans renouvellement : expired", () => {
    const current = local({ externalId: "renew-2026-12-01", type: "RENEWAL", dueDate: day("2026-12-01") });
    const r = diffSubscription([current], { expiresAt: day("2026-12-01") }, NOW);
    expect(r.updates[0]?.patch.status).toBe("EXPIRED");
    expect(r.events.map((e) => e.type)).toEqual(["expired"]);
  });
});

describe("disjoncteur", () => {
  it("retient les « réglée » au-delà de 30 % de comptes vidés (échantillon suffisant)", () => {
    expect(settledBreaker({ accountsSynced: 100, accountsCleared: 31 }).hold).toBe(true);
    expect(settledBreaker({ accountsSynced: 100, accountsCleared: 30 }).hold).toBe(false);
    expect(settledBreaker({ accountsSynced: 5, accountsCleared: 5 }).hold).toBe(false);
    expect(settledBreaker({ accountsSynced: 0, accountsCleared: 0 })).toEqual({ hold: false, ratio: 0 });
  });
});
