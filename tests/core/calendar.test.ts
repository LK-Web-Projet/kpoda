/**
 * Calendrier des échéances : vraies règles de synchronisation SONEB, échéances manuelles,
 * réponses simulées, stockage en mémoire ; puis le calcul pur et le fichier d'agenda. Données fictives.
 */
import { describe, expect, it } from "vitest";
import { createMemoryTracker } from "@/core/analytics";
import { type CalendarSource, calendarEntries, calendarSummary, monthIndex, parseMonthKey } from "@/core/calendar";
import { calendarIcs } from "@/core/calendar-ics";
import type { LocalDue } from "@/core/engines/types";
import { formatFcfa } from "@/core/format";
import type { HttpResult } from "@/core/providers";
import { findProvider } from "@/core/providers/registry";
import { createMemoryRateLimitStore } from "@/core/security";
import { addService, getAgenda, getCalendar, runManualSchedule, type ServiceDeps, syncAccount } from "@/core/use-cases";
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
  return { deps, records, respond: (r: HttpResult) => void (next = r), at: (iso: string) => void (now = new Date(iso)) };
}

/**
 * Un compteur SONEB suivi depuis septembre (limites le 20 : 6 000, 7 000, 5 000 F ; octobre impayé)
 * et un loyer de 1 000 F le 10 de chaque mois à partir de décembre. Nous sommes le 1er décembre.
 */
async function history() {
  const t = setup("2026-09-05T09:00:00Z");
  t.respond(ok(bill("FE800000000008", 202608, 6000, 20260920)));
  const soneb = await addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: "Maison", via: "web" });
  const sync = (iso: string, ...bills: object[]) => {
    t.at(iso);
    t.respond(ok(...bills));
    return syncAccount(t.deps, { accountId: soneb.accountId, trigger: "schedule" });
  };
  await sync("2026-09-25T09:00:00Z");
  await sync("2026-10-05T09:00:00Z", bill("FE800000000009", 202609, 7000, 20261020));
  await sync("2026-10-10T09:00:00Z");
  await sync("2026-11-05T09:00:00Z", bill("FE800000000010", 202610, 5000, 20261120));
  t.at("2026-12-01T09:00:00Z");
  const loyer = await addService(t.deps, {
    userId: "u1",
    providerCode: "LOYER",
    fields: { name: "Boutique" },
    via: "web",
    schedule: { amount: 1000, frequency: "monthly", firstDueDate: "2026-12-10" },
  });
  return { ...t, soneb, loyer };
}

describe("calendrier : services réels", () => {
  it("décembre : loyer prévu, facture SONEB estimée, retard d'avant rappelé ; totaux à vous", async () => {
    const t = await history();
    const cal = await getCalendar(t.deps, { userId: "u1", via: "web" });
    expect(cal).toMatchObject({ month: "2026-12", label: "décembre 2026", previous: "2026-11", next: "2027-01", today: "2026-12-01", isCurrent: true });
    expect(cal.entries.map((e) => [e.date, e.name, e.amount, e.certainty, e.status])).toEqual([
      ["2026-12-10", "Boutique", 1000, "planned", "due"],
      ["2026-12-20", "Maison", 6000, "estimated", "due"],
    ]);
    expect(cal.lateBefore).toEqual({ count: 1, amount: 5000 });
    expect(cal.summary).toMatchObject({ toPay: 1000, estimated: 6000, openCount: 2, lateCount: 0, paid: 0 });
    expect(t.records.filter((r) => r.name === "calendar.viewed").map((r) => r.properties)).toEqual([{ via: "web", offset: 0 }]);
  });

  it("novembre : la facture d'octobre, en retard, avec [Payer] ; septembre : réglées", async () => {
    const t = await history();
    const nov = await getCalendar(t.deps, { userId: "u1", month: "2026-11", via: "web" });
    expect(nov.entries.map((e) => [e.date, e.amount, e.status, e.certainty, e.action])).toEqual([["2026-11-20", 5000, "late", "confirmed", "pay"]]);
    expect(nov.lateBefore.count).toBe(0);
    const sep = await getCalendar(t.deps, { userId: "u1", month: "2026-09", via: "web" });
    expect(sep.entries.map((e) => [e.date, e.status, e.action])).toEqual([["2026-09-20", "settled", null]]);
    expect(sep.summary).toMatchObject({ toPay: 0, paid: 6000, busiest: null });
  });

  it("le loyer créé (7 jours avant) devient réel, avec « J'ai payé » ; pas de doublon", async () => {
    const t = await history();
    t.at("2026-12-05T09:00:00Z");
    expect(await runManualSchedule(t.deps, t.loyer.accountId)).toEqual({ created: 1 });
    const cal = await getCalendar(t.deps, { userId: "u1", via: "web" });
    const loyer = cal.entries.filter((e) => e.name === "Boutique");
    expect(loyer.map((e) => [e.date, e.certainty, e.action])).toEqual([["2026-12-10", "confirmed", "paid"]]);
    const jan = await getCalendar(t.deps, { userId: "u1", month: "2027-01", via: "web" });
    expect(jan.entries.map((e) => [e.date, e.name, e.certainty])).toEqual([
      ["2027-01-10", "Boutique", "planned"],
      ["2027-01-20", "Maison", "estimated"],
    ]);
  });

  it("mois hors plage ou invalide : le mois en cours ; au bout de la plage, plus de bouton", async () => {
    const t = await history();
    expect((await getCalendar(t.deps, { userId: "u1", month: "2030-01", via: "web" })).month).toBe("2026-12");
    expect((await getCalendar(t.deps, { userId: "u1", month: "décembre", via: "web" })).month).toBe("2026-12");
    expect((await getCalendar(t.deps, { userId: "u1", month: "2027-12", via: "web" })).next).toBeNull();
    expect((await getCalendar(t.deps, { userId: "u1", month: "2025-12", via: "web" })).previous).toBeNull();
    // Les estimations s'arrêtent à 3 mois après le mois en cours.
    expect((await getCalendar(t.deps, { userId: "u1", month: "2027-03", via: "web" })).entries.map((e) => e.certainty)).toEqual(["planned", "estimated"]);
    expect((await getCalendar(t.deps, { userId: "u1", month: "2027-04", via: "web" })).entries.map((e) => e.certainty)).toEqual(["planned"]);
  });

  it("agenda : 12 mois de dates sûres, sans estimation ni date passée", async () => {
    const t = await history();
    const entries = await getAgenda(t.deps, { userId: "u1", via: "web" });
    expect(entries).toHaveLength(12);
    expect(entries.every((e) => e.name === "Boutique" && e.certainty === "planned")).toBe(true);
    expect(entries[0]!.date).toBe("2026-12-10");
    expect(entries.at(-1)!.date).toBe("2027-11-10");
    expect(t.records.filter((r) => r.name === "calendar.exported").map((r) => r.properties)).toEqual([{ via: "web", events: 12 }]);
  });
});

const due = (over: Partial<LocalDue>): LocalDue => ({
  id: "d1",
  externalId: "x",
  type: "BILL",
  source: "api",
  status: "OPEN",
  title: null,
  amount: 10_000,
  balance: 10_000,
  dueDate: new Date("2026-12-15T00:00:00Z"),
  periodStart: null,
  settledAt: null,
  settledBy: null,
  firstSeenAt: new Date("2026-12-01T00:00:00Z"),
  lastSeenAt: new Date("2026-12-01T00:00:00Z"),
  ...over,
});

const source = (over: Partial<CalendarSource>): CalendarSource => ({
  followId: "f1",
  name: "Maison",
  providerLabel: "SBEE – Électricité",
  providerCode: "SBEE",
  category: "electricity",
  kind: "BILLS",
  shared: null,
  payable: true,
  providerUnavailable: false,
  dues: [],
  schedule: null,
  subscription: null,
  ...over,
});

const NOW = new Date("2026-12-14T09:00:00Z");
const DEC = monthIndex(2026, 12);

describe("calendrier : calcul", () => {
  it("lit un mois « AAAA-MM »", () => {
    expect(parseMonthKey("2026-12")).toBe(DEC);
    expect(parseMonthKey("2026-13")).toBeNull();
    expect(parseMonthKey(["2026-12"])).toBeNull();
  });

  it("service d'un proche : visible, sans « J'ai payé », hors des totaux", () => {
    const entries = calendarEntries(
      [
        source({ dues: [due({ id: "a" })] }),
        source({ followId: "f2", name: "Loyer de maman", kind: "MANUAL", category: "housing", providerCode: "LOYER", payable: false, shared: { ownerName: "Nadia" }, dues: [due({ id: "b", amount: 50_000, balance: 50_000 })] }),
      ],
      { month: DEC, now: NOW },
    );
    expect(entries.map((e) => [e.name, e.shared, e.ownerName, e.action, e.status])).toEqual([
      ["Maison", false, null, "pay", "soon"],
      ["Loyer de maman", true, "Nadia", null, "soon"],
    ]);
    const summary = calendarSummary(entries, DEC);
    expect(summary).toMatchObject({ toPay: 10_000, openCount: 1, paid: 0 });
    // Semaines du lundi : 30 nov., 7, 14, 21, 28 déc. ; la plus chargée est celle du 14.
    expect(summary.weeks.map((w) => [w.start, w.total])).toEqual([
      ["2026-11-30", 0],
      ["2026-12-07", 0],
      ["2026-12-14", 10_000],
      ["2026-12-21", 0],
      ["2026-12-28", 0],
    ]);
    expect(summary.busiest).toBe(2);
  });

  it("partiellement payée : le reste ; annulée : absente ; fournisseur injoignable : « À vérifier »", () => {
    const entries = calendarEntries(
      [
        source({
          providerUnavailable: true,
          dues: [due({ id: "p", status: "PARTIAL", balance: 4000 }), due({ id: "c", status: "CANCELLED", dueDate: new Date("2026-12-20T00:00:00Z") })],
        }),
      ],
      { month: DEC, now: NOW },
    );
    expect(entries.map((e) => [e.dueId, e.amount, e.status])).toEqual([["p", 4000, "unavailable"]]);
  });

  it("une seule facture connue : rien d'estimé ; abonnement : la fin, puis un réabonnement par mois", () => {
    expect(calendarEntries([source({ dues: [due({ dueDate: new Date("2026-11-15T00:00:00Z"), status: "SETTLED" })] })], { month: DEC, now: NOW })).toEqual([]);
    const canal = source({
      name: "CanalBox",
      kind: "SUBSCRIPTION",
      category: "internet",
      providerCode: "CANALBOX",
      subscription: { expiresAt: new Date("2026-12-22T10:00:00Z"), active: true, formula: "Essentiel", speed: null, amount: 15_000, freeDays: null },
    });
    expect(calendarEntries([canal], { month: DEC, now: NOW }).map((e) => [e.date, e.certainty, e.amount])).toEqual([["2026-12-22", "planned", 15_000]]);
    expect(calendarEntries([canal], { month: DEC + 1, now: NOW }).map((e) => [e.date, e.certainty])).toEqual([["2027-01-22", "estimated"]]);
    // Réabonnement déjà créé : il remplace la date prévue.
    const withDue = { ...canal, dues: [due({ type: "RENEWAL", dueDate: new Date("2026-12-22T00:00:00Z"), amount: 15_000, balance: 15_000 })] };
    expect(calendarEntries([withDue], { month: DEC, now: NOW }).map((e) => e.certainty)).toEqual(["confirmed"]);
  });

  it("fichier d'agenda : journées entières, rappel la veille, textes échappés, lignes de 75 octets", () => {
    const entries = calendarEntries(
      [
        source({ name: "Boutique; Cotonou, centre", dues: [due({ id: "a" })] }),
        source({ followId: "f2", dues: [due({ id: "b", status: "SETTLED" })] }),
        source({ followId: "f3", name: "Un nom de service vraiment très long pour vérifier le pliage des lignes", dues: [due({ id: "c" })] }),
      ],
      { month: DEC, now: NOW },
    );
    const ics = calendarIcs(entries, { now: NOW, appUrl: "https://kpoda.test/" });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain("UID:due-a@kpoda");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261215\r\nDTEND;VALUE=DATE:20261216");
    expect(ics).toContain(`SUMMARY:Boutique\\; Cotonou\\, centre – ${formatFcfa(10_000)}`);
    expect(ics).toContain("TRIGGER:-PT15H");
    expect(ics).not.toContain(REF);
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    // Une ligne pliée se recolle à l'identique.
    expect(ics.replace(/\r\n /g, "")).toContain("SUMMARY:Un nom de service vraiment très long pour vérifier le pliage des lignes");
  });
});
