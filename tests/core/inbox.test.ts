/**
 * Cloche (étape 9 quater, partie 1) : une ligne par échéance, toujours vraie, selon les choix de la personne ;
 * « nouveau » jusqu'à l'ouverture de la liste ; marche sans aucun envoi ni travail planifié. Aucune donnée réelle.
 */
import { describe, expect, it } from "vitest";
import { createMemoryTracker } from "@/core/analytics";
import { isStillTrue } from "@/core/notifications";
import type { NotificationType } from "@/core/profile";
import type { HttpResult } from "@/core/providers";
import { findProvider } from "@/core/providers/registry";
import { createMemoryRateLimitStore } from "@/core/security";
import {
  addService,
  answerShareOffer,
  countNews,
  inviteContact,
  leaveShare,
  listInbox,
  listReceivedShares,
  listShareOffers,
  markDuePaid,
  markInboxSeen,
  refreshStaleAccounts,
  type ServiceDeps,
  unfollowService,
  updateFollow,
} from "@/core/use-cases";
import { createMemoryServiceStore } from "@/core/use-cases/memory-store";

const REF = "123456789012AB";
const bill = (piece: string, balance: number, limit: number) => ({
  piecab: piece,
  refeab: REF,
  periab: 202611,
  montab: 12_500,
  soldab: balance,
  dtliab: limit,
  nomaab: "TESTEUR KPODA   ",
  codrab: "001",
});
const ok = (...bills: object[]): HttpResult => ({ status: 200, contentType: "application/json", body: JSON.stringify({ result: bills }) });
const NOV = bill("FE800000000001", 12_500, 20261210);

/** Awa (u1) suit SONEB depuis le 1er décembre, sans facture à payer. Maman (u2) a un compte. */
async function setup() {
  let now = new Date("2026-12-01T09:00:00Z");
  let next = ok();
  let tokens = 0;
  const store = createMemoryServiceStore();
  const deps: ServiceDeps = {
    store,
    crypto: {
      index: (domain, value) => `${domain}|${value}`,
      randomToken: () => `jeton-de-test-${String(++tokens).padStart(6, "0")}`,
      tokenHash: (token) => `sha256|${token}`,
    },
    rateLimits: createMemoryRateLimitStore(),
    audit: { append: async () => undefined },
    analytics: createMemoryTracker().tracker,
    providerContext: () => ({ http: async () => next, now: () => now }),
    findProvider,
    now: () => now,
    allowedCallingCodes: ["229"],
  };
  store.people.set("u1", { displayName: "Awa", email: "awa@exemple.test", phone: null });
  store.people.set("u2", { displayName: "Maman", email: "maman@exemple.test", phone: null });
  next = ok(bill("FE800000000000", 9_000, 20261120));
  const soneb = (await addService(deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: "Maison", via: "web" })).followId;

  /** Espaces insécables des montants ramenées à des espaces simples. */
  const list = async (userId = "u1", preferences: Partial<Record<NotificationType, boolean>> = {}) =>
    (await listInbox(deps, { userId, preferences })).items.map((i) => ({ ...i, text: i.text.replace(/\s/g, " ") }));
  return {
    deps,
    store,
    soneb,
    list,
    lines: async (userId = "u1") => (await list(userId)).map((i) => `${i.title} : ${i.text}`),
    count: async (userId = "u1") => {
      const { unread, waiting } = await countNews(deps, { userId, preferences: {} });
      return [unread, waiting];
    },
    /** La personne ouvre l'app ce jour-là : c'est tout ce qui se passe (aucun travail planifié). */
    open: async (iso: string, response?: HttpResult, userId = "u1") => {
      now = new Date(iso);
      if (response) next = response;
      return refreshStaleAccounts(deps, { userId, via: "web" });
    },
    async share() {
      await inviteContact(deps, { userId: "u1", email: "maman@exemple.test", label: "Maman", services: [soneb], appAccess: true, via: "web" });
      const [offer] = await listShareOffers(deps, { userId: "u2" });
      return offer!;
    },
  };
}

describe("liste de la cloche", () => {
  it("à l'ajout d'un service, ses factures déjà là ne sont pas des nouvelles", async () => {
    const t = await setup();
    expect(await t.list()).toEqual([]);
    expect(await t.count()).toEqual([0, 0]);
  });

  it("une facture = une ligne, qui suit sa vie : nouvelle, bientôt, en retard, réglée", async () => {
    const t = await setup();
    const { changed } = await t.open("2026-12-03T09:00:00Z", ok(NOV));
    expect(changed).toBe(true);
    expect(await t.lines()).toEqual(["Maison : Nouvelle facture de 12 500 FCFA, à payer dans 7 jours", "Maison : Facture de 12 500 FCFA réglée"]);

    // Le rappel du jour est préparé à l'ouverture, sans travail planifié ; il remplace « nouvelle facture ».
    expect((await t.open("2026-12-07T09:00:00Z")).changed).toBe(true);
    expect((await t.lines())[0]).toMatch(/^Maison : Rappel : 12.500 FCFA, à payer dans 3 jours$/);
    expect((await t.list())[0]).toMatchObject({ tone: "soon", unread: true, target: { kind: "due" }, service: { providerCode: "SONEB" } });

    // Relue plus tard, la même ligne dit la vérité du jour.
    await t.open("2026-12-12T09:00:00Z");
    expect((await t.list())[0]).toMatchObject({ tone: "late", text: expect.stringMatching(/, en retard de 2 jours$/) });

    await t.open("2026-12-13T09:00:00Z", ok(bill("FE800000000001", 0, 20261210)));
    const items = await t.list();
    expect(items.filter((i) => i.tone !== "ok")).toEqual([]);
    expect(items[0]!.text).toMatch(/^Facture de 12.500 FCFA réglée$/);
  });

  it("les rappels du jour ne sont préparés qu'une fois par heure, sans doublon", async () => {
    const t = await setup();
    await t.open("2026-12-03T09:00:00Z", ok(NOV));
    await t.open("2026-12-07T09:00:00Z");
    const events = t.store.events.length;
    await t.open("2026-12-07T09:20:00Z");
    await t.open("2026-12-07T11:20:00Z");
    expect(t.store.events).toHaveLength(events);
  });

  it("service ajouté à la main : ses échéances et rappels arrivent aussi", async () => {
    const t = await setup();
    await addService(t.deps, {
      userId: "u1",
      providerCode: "LOYER",
      fields: { name: "Loyer" },
      via: "web",
      schedule: { amount: 50_000, frequency: "monthly", firstDueDate: "2026-12-10" },
    });
    await t.open("2026-12-10T09:00:00Z");
    expect((await t.lines())[0]).toMatch(/^Loyer : Rappel : 50.000 FCFA, à payer aujourd'hui$/);
  });

  it("« J'ai payé » : la ligne disparaît, rien à apprendre à la personne", async () => {
    const t = await setup();
    await t.open("2026-12-03T09:00:00Z", ok(NOV));
    const item = (await t.list()).find((i) => i.text.startsWith("Nouvelle facture"));
    if (item?.target.kind !== "due") throw new Error("échéance attendue");
    const { dueId } = item.target;
    await markDuePaid(t.deps, { userId: "u1", dueId, via: "web" });
    expect((await t.list()).filter((i) => i.target.kind === "due" && i.target.dueId === dueId)).toEqual([]);
  });

  it("mêmes choix que les messages : type décoché, case du service, sourdine, service retiré", async () => {
    const t = await setup();
    await t.open("2026-12-03T09:00:00Z", ok(bill("FE800000000000", 9_000, 20261120), NOV));
    const isNovember = (items: Awaited<ReturnType<typeof t.list>>) => items.some((i) => i.text.startsWith("Nouvelle facture"));
    expect(isNovember(await t.list())).toBe(true);
    expect(isNovember(await t.list("u1", { new_due: false }))).toBe(false);
    await updateFollow(t.deps, { userId: "u1", followId: t.soneb, notifyNew: false, via: "web" });
    expect(isNovember(await t.list())).toBe(false);
    await updateFollow(t.deps, { userId: "u1", followId: t.soneb, notifyNew: true, muted: true, via: "web" });
    expect(await t.list()).toEqual([]);
    await updateFollow(t.deps, { userId: "u1", followId: t.soneb, muted: false, via: "web" });
    expect(isNovember(await t.list())).toBe(true);
    await unfollowService(t.deps, { userId: "u1", followId: t.soneb, via: "web" });
    expect(await t.list()).toEqual([]);
  });

  it("au-delà de 30 jours, plus rien", async () => {
    const t = await setup();
    await t.open("2026-12-03T09:00:00Z", ok(bill("FE800000000000", 9_000, 20261120), NOV));
    expect((await t.list()).length).toBeGreaterThan(0);
    const later: ServiceDeps = { ...t.deps, now: () => new Date("2027-01-03T10:00:00Z") };
    expect((await listInbox(later, { userId: "u1", preferences: {} })).items).toEqual([]);
  });
});

it("cloche et messages : rien de faux sur une échéance qui a changé entre-temps", () => {
  expect(isStillTrue("due_soon", "OPEN")).toBe(true);
  expect(isStillTrue("overdue", "SETTLED")).toBe(false);
  expect(isStillTrue("settled", "SETTLED")).toBe(true);
  expect(isStillTrue("settled", "OPEN")).toBe(false);
  expect(isStillTrue("expired", "SETTLED")).toBe(false);
});

describe("pastille", () => {
  it("s'efface à l'ouverture de la liste ; ce qui arrive ensuite est nouveau", async () => {
    const t = await setup();
    await t.open("2026-12-03T09:00:00Z", ok(bill("FE800000000000", 9_000, 20261120), NOV));
    const [unread] = await t.count();
    expect(unread).toBeGreaterThan(0);
    await markInboxSeen(t.deps, { userId: "u1", upTo: new Date("2026-12-03T09:00:00Z") });
    expect(await t.count()).toEqual([0, 0]);
    expect((await t.list()).every((i) => !i.unread)).toBe(true);
    await t.open("2026-12-07T09:00:00Z");
    expect((await t.count())[0]).toBeGreaterThan(0);
  });

  it("une heure dans le futur ou plus ancienne ne cache rien", async () => {
    const t = await setup();
    await t.open("2026-12-03T09:00:00Z", ok(bill("FE800000000000", 9_000, 20261120), NOV));
    await markInboxSeen(t.deps, { userId: "u1", upTo: new Date("2030-01-01T00:00:00Z") });
    expect(await t.deps.store.inboxSeenAt("u1")).toEqual(new Date("2026-12-03T09:00:00Z"));
    await markInboxSeen(t.deps, { userId: "u1", upTo: new Date("2026-12-01T00:00:00Z") });
    expect(await t.deps.store.inboxSeenAt("u1")).toEqual(new Date("2026-12-03T09:00:00Z"));
  });
});

describe("proches", () => {
  it("partage proposé : compté jusqu'à la réponse ; l'autre est prévenu de la réponse, puis du départ", async () => {
    const t = await setup();
    const offer = await t.share();
    expect(await t.count("u2")).toEqual([0, 1]);
    expect((await t.list("u2"))[0]).toMatchObject({ title: "Awa", target: { kind: "offer" }, at: null, unread: true });
    await markInboxSeen(t.deps, { userId: "u2", upTo: t.deps.now() });
    expect(await t.count("u2")).toEqual([0, 1]);

    await answerShareOffer(t.deps, { userId: "u2", offerId: offer.id, accept: true, via: "web" });
    expect(await t.count("u2")).toEqual([0, 0]);
    expect((await t.list())[0]).toMatchObject({ title: "Maman", target: { kind: "contacts" }, tone: "ok", unread: true });

    const [share] = await listReceivedShares(t.deps, { userId: "u2" });
    await leaveShare(t.deps, { userId: "u2", shareId: share!.id, via: "web" });
    expect((await t.list())[0]!.text).toMatch(/^A quitté le partage/);
  });

  it("service partagé : mêmes nouvelles, avec le nom du proche ; « marquée comme payée » s'il l'a dit", async () => {
    const t = await setup();
    const offer = await t.share();
    await answerShareOffer(t.deps, { userId: "u2", offerId: offer.id, accept: true, via: "web" });
    await t.open("2026-12-03T09:00:00Z", ok(bill("FE800000000000", 9_000, 20261120), NOV), "u2");
    const items = await t.list("u2");
    const item = items.find((i) => i.text.startsWith("Nouvelle facture"));
    expect(item).toMatchObject({ note: "Partagé par Awa", unread: true });
    if (item?.target.kind !== "due") throw new Error("échéance attendue");
    const { dueId } = item.target;
    await markDuePaid(t.deps, { userId: "u1", dueId, via: "web" });
    const paid = (await t.list("u2")).find((i) => i.target.kind === "due" && i.target.dueId === dueId);
    expect(paid).toMatchObject({ tone: "ok", text: expect.stringMatching(/marquée comme payée$/) });
  });
});
