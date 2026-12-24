/**
 * Scénarios complets des cas d'usage, sans interface ni base (documentation/pipeline.md, étape 5) :
 * vrais fournisseurs du registre (SONEB, LOYER…), réponses HTTP simulées, stockage en mémoire.
 */
import { describe, expect, it } from "vitest";
import { createMemoryTracker, track } from "@/core/analytics";
import { ConflictError, InvalidReferenceError, NotFoundError, RateLimitedError, ValidationError } from "@/core/errors";
import { formatFcfa } from "@/core/format";
import type { HttpResult } from "@/core/providers";
import { findProvider } from "@/core/providers/registry";
import { createMemoryRateLimitStore } from "@/core/security";
import {
  addService,
  answerContactInvitation,
  categoryKind,
  customCategories,
  listCustomCategories,
  mergeSuggestions,
  contactUnsubscribeToken,
  createPaymentLink,
  describeDueEvent,
  getDueDetail,
  getServiceHistory,
  getSummary,
  inviteContact,
  listContacts,
  listShareableServices,
  markDuePaid,
  openPaymentLink,
  previewService,
  readContactUnsubscribe,
  refreshAccount,
  refreshStaleAccounts,
  removeContact,
  revealHolderName,
  runManualSchedule,
  scanReminders,
  type ServiceDeps,
  settledNotificationsHeld,
  setContactServices,
  sharedServicesLabel,
  stopContact,
  syncAccount,
  unfollowService,
  unsubscribeContact,
  updateFollow,
} from "@/core/use-cases";
import { createMemoryServiceStore } from "@/core/use-cases/memory-store";

const REF = "123456789012AB";

/** Facture au format SONEB (clés en minuscules, nombres). */
const bill = (piece: string, period: number, balance: number, limit: number, amount = balance) => ({
  piecab: piece,
  refeab: REF,
  periab: period,
  montab: amount,
  soldab: balance,
  dtliab: limit,
  nomaab: "TESTEUR KPODA   ",
  codrab: "001",
});
const ok = (...bills: object[]): HttpResult => ({ status: 200, contentType: "application/json", body: JSON.stringify({ result: bills }) });
const NOT_EXIST: HttpResult = {
  status: 200,
  contentType: "application/json",
  body: JSON.stringify({ result: [], error: { code: "SUBSCRIBER_NOT_EXIST", message: "…" } }),
};
const DOWN: HttpResult = { status: 503, contentType: "text/html", body: "Service Unavailable" };

function setup(start = "2026-12-01T09:00:00Z") {
  let now = new Date(start);
  let next: HttpResult = ok();
  const calls: string[] = [];
  const store = createMemoryServiceStore();
  const { tracker, records } = createMemoryTracker({ optedOut: new Set(["opposant"]) });
  const audits: unknown[] = [];
  let tokens = 0;
  const deps: ServiceDeps = {
    store,
    crypto: {
      index: (domain, value) => `${domain}|${value}`,
      randomToken: () => `jeton-de-test-${String(++tokens).padStart(6, "0")}`,
      tokenHash: (token) => `sha256|${token}`,
    },
    rateLimits: createMemoryRateLimitStore(),
    audit: { append: async (entry) => void audits.push(entry) },
    analytics: tracker,
    providerContext: () => ({
      http: async (url) => {
        calls.push(url);
        return next;
      },
      now: () => now,
    }),
    findProvider,
    now: () => now,
    allowedCallingCodes: ["229"],
  };
  return {
    deps,
    store,
    records,
    calls,
    audits,
    respond(result: HttpResult) {
      next = result;
    },
    at(iso: string) {
      now = new Date(iso);
    },
    names: () => records.map((r) => r.name),
  };
}

const addSoneb = (deps: ServiceDeps, userId = "u1", label: string | null = "Maison Calavi") =>
  addService(deps, { userId, providerCode: "SONEB", fields: { reference: REF }, label, via: "web" });

describe("scénario BILLS : nouvelle facture → réglée → facture suivante", () => {
  it("suit le cycle complet et garde l'historique", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 6354, 20261218)));
    const added = await addSoneb(t.deps);
    expect(added).toMatchObject({ shared: false, syncStatus: "ok", openDues: 1 });

    let summary = await getSummary(t.deps, { userId: "u1", via: "web" });
    expect(summary.amountDue).toBe(6354);
    expect(summary.services[0]).toMatchObject({
      name: "Maison Calavi",
      reference: REF,
      holderNameMasked: "T•••••• K••••",
      providerUnavailable: false,
      paymentUrl: "https://soneb.service-public.bj/soneb/info",
    });
    expect(summary.services[0]?.openDues[0]).toMatchObject({ title: "Facture d'octobre 2026", display: "due", displayLabel: "À payer" });

    // Payée sur le site officiel : elle disparaît de l'API.
    t.at("2026-12-10T09:00:00Z");
    t.respond(ok());
    expect(await refreshAccount(t.deps, { userId: "u1", followId: added.followId, via: "web" })).toEqual({
      status: "ok",
      openDues: 0,
      message: null,
    });

    // Le mois suivant, une nouvelle facture.
    t.at("2026-12-28T06:00:00Z");
    t.respond(ok(bill("FE800000000002", 202611, 6120, 20270118)));
    expect(await syncAccount(t.deps, { accountId: added.accountId, trigger: "schedule" })).toMatchObject({ status: "ok", openDues: 1 });

    const history = await getServiceHistory(t.deps, { userId: "u1", followId: added.followId });
    expect(history.service.openDues.map((d) => d.title)).toEqual(["Facture de novembre 2026"]);
    expect(history.history).toEqual([expect.objectContaining({ title: "Facture d'octobre 2026", status: "SETTLED", settledBy: "api" })]);
    expect(history.averageAmount).toBe(Math.round((6354 + 6120) / 2));

    expect(t.store.events.map((e) => e.type)).toEqual(["appeared", "settled", "appeared"]);
    expect(t.names()).toEqual(
      expect.arrayContaining(["service.added", "due.appeared", "service.refreshed", "due.settled", "sync.completed", "summary.viewed"]),
    );
    summary = await getSummary(t.deps, { userId: "u1", via: "whatsapp" });
    expect(summary.openDues).toBe(1);
  });

  it("« aucune facture » (SUBSCRIBER_HAS_NO_BILLS) : la facture est réglée, le service reste à jour (pas « indisponible »)", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 6354, 20261218)));
    const added = await addSoneb(t.deps);
    t.at("2026-12-10T09:00:00Z");
    t.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ result: [], error: { code: "SUBSCRIBER_HAS_NO_BILLS" } }) });
    expect(await syncAccount(t.deps, { accountId: added.accountId, trigger: "schedule" })).toMatchObject({ status: "ok", openDues: 0 });
    expect(t.store.events.map((e) => e.type)).toEqual(["appeared", "settled"]);
    const summary = await getSummary(t.deps, { userId: "u1", via: "web" });
    expect(summary.services[0]).toMatchObject({ providerUnavailable: false, amountDue: 0 });
  });

  it("paiement partiel puis solde", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 10_000, 20261218)));
    const added = await addSoneb(t.deps);
    t.at("2026-12-05T09:00:00Z");
    t.respond(ok(bill("FE800000000001", 202610, 4_000, 20261218, 10_000)));
    await syncAccount(t.deps, { accountId: added.accountId, trigger: "schedule" });
    const [due] = await t.store.listDues(added.accountId);
    expect(due).toMatchObject({ status: "PARTIAL", balance: 4_000 });
    expect(t.records.find((r) => r.name === "due.partially_paid")?.properties).toEqual({ provider: "SONEB", paid: 6_000 });
  });
});

describe("garde-fou : un échec n'est jamais un paiement", () => {
  it("panne, référence soudain inconnue ou réponse inattendue : aucune échéance ne change", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 6354, 20261218)));
    const added = await addSoneb(t.deps);

    for (const [response, status] of [
      [DOWN, "unavailable"],
      [NOT_EXIST, "invalid"],
      [{ status: 200, contentType: "text/html", body: "<html>" }, "format_error"],
    ] as const) {
      t.respond(response);
      const outcome = await syncAccount(t.deps, { accountId: added.accountId, trigger: "schedule" });
      expect(outcome.status).toBe(status);
      expect(outcome.openDues).toBe(1);
      const [due] = await t.store.listDues(added.accountId);
      expect(due?.status).toBe("OPEN");
    }
    expect(t.store.events.map((e) => e.type)).toEqual(["appeared"]);
    expect(t.store.syncRuns.map((r) => r.status)).toEqual(["ok", "unavailable", "invalid", "format_error"]);
    expect(t.store.accounts.get(added.accountId)?.lastSyncStatus).toBe("format_error");

    const summary = await getSummary(t.deps, { userId: "u1", via: "web" });
    expect(summary.services[0]?.providerUnavailable).toBe(true);
    expect(summary.services[0]?.openDues[0]?.display).toBe("unavailable");
  });

  it("actualisation pendant une panne : message clair, puis limite de 10 min", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 6354, 20261218)));
    const added = await addSoneb(t.deps);
    t.at("2026-12-01T10:00:00Z");
    t.respond(DOWN);
    const refreshed = await refreshAccount(t.deps, { userId: "u1", followId: added.followId, via: "web" });
    expect(refreshed.status).toBe("unavailable");
    expect(refreshed.message).toMatch(/Vérification impossible/);
    await expect(refreshAccount(t.deps, { userId: "u1", followId: added.followId, via: "web" })).rejects.toBeInstanceOf(RateLimitedError);
  });

  it("résultat récent (< 30 min) : pas de nouvel appel au fournisseur", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 6354, 20261218)));
    const added = await addSoneb(t.deps);
    const before = t.calls.length;
    expect((await refreshAccount(t.deps, { userId: "u1", followId: added.followId, via: "web" })).status).toBe("cached");
    expect(t.calls.length).toBe(before);
  });
});

describe("actualisation à l'ouverture de l'app", () => {
  it("revérifie ce qui date de plus d'une heure ; rien si c'est récent ; jamais plus d'une fois par 10 min", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 6354, 20261218)));
    const added = await addSoneb(t.deps);
    await addService(t.deps, {
      userId: "u1",
      providerCode: "LOYER",
      fields: { name: "Loyer" },
      label: null,
      via: "web",
      schedule: { amount: 50000, frequency: "monthly", firstDueDate: "2026-12-12" },
    });
    const callsAfterAdd = t.calls.length;

    // 30 min après l'ajout : tout est récent, aucun appel au fournisseur.
    t.at("2026-12-01T09:30:00Z");
    expect(await refreshStaleAccounts(t.deps, { userId: "u1", via: "web" })).toEqual({ checked: 0, changed: false, errors: [] });
    expect(t.calls.length).toBe(callsAfterAdd);

    // Payée sur le site officiel le lendemain : à l'ouverture, elle passe « réglée » (le loyer, manuel, n'est pas interrogé).
    t.at("2026-12-02T08:00:00Z");
    t.respond(ok());
    expect(await refreshStaleAccounts(t.deps, { userId: "u1", via: "web" })).toEqual({ checked: 1, changed: true, errors: [] });
    expect(t.calls.length).toBe(callsAfterAdd + 1);
    expect(t.store.events.map((e) => e.type)).toEqual(["appeared", "settled"]);
    expect(t.store.syncRuns.at(-1)?.trigger).toBe("open_web");

    // Fournisseur en panne à l'ouverture suivante : rien ne change, rien n'est levé.
    t.at("2026-12-02T09:30:00Z");
    t.respond(DOWN);
    expect(await refreshStaleAccounts(t.deps, { userId: "u1", via: "web" })).toEqual({ checked: 1, changed: true, errors: [] });
    expect(t.store.accounts.get(added.accountId)?.lastSyncStatus).toBe("unavailable");
    // Rechargements répétés dans les 10 minutes : pas de nouvel appel, même en échec.
    t.at("2026-12-02T09:35:00Z");
    t.respond(ok());
    expect(await refreshStaleAccounts(t.deps, { userId: "u1", via: "web" })).toEqual({ checked: 0, changed: false, errors: [] });
    // Passé 10 minutes, l'échec est retenté et l'état redevient « à jour ».
    t.at("2026-12-02T09:41:00Z");
    expect(await refreshStaleAccounts(t.deps, { userId: "u1", via: "web" })).toEqual({ checked: 1, changed: true, errors: [] });
    expect(t.store.accounts.get(added.accountId)?.lastSyncStatus).toBe("ok");

    // Base momentanément indisponible pendant l'enregistrement : l'erreur est rendue, jamais levée.
    t.at("2026-12-02T11:00:00Z");
    const busy = new Error("Transaction API error: Unable to start a transaction in the given time.");
    const applyChanges = t.store.applyChanges;
    t.store.applyChanges = async () => {
      throw busy;
    };
    expect(await refreshStaleAccounts(t.deps, { userId: "u1", via: "web" })).toEqual({ checked: 0, changed: false, errors: [busy] });
    t.store.applyChanges = applyChanges;
  });
});

describe("ajouter un service", () => {
  it("référence inconnue : refusée, rien n'est enregistré", async () => {
    const t = setup();
    t.respond(NOT_EXIST);
    await expect(addSoneb(t.deps)).rejects.toBeInstanceOf(InvalidReferenceError);
    expect(t.store.accounts.size).toBe(0);
    expect(t.store.follows.size).toBe(0);
  });

  it("format de référence faux : refusé avant tout appel", async () => {
    const t = setup();
    await expect(addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: "123" }, via: "web" })).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(t.calls).toEqual([]);
  });

  it("fournisseur en panne : ajouté quand même, vérifié plus tard", async () => {
    const t = setup();
    t.respond(DOWN);
    const added = await addSoneb(t.deps);
    expect(added).toMatchObject({ syncStatus: "unavailable", openDues: 0 });
    expect(t.calls).toHaveLength(1); // un seul appel, pas de second essai immédiat
  });

  it("même compteur suivi par deux personnes : un seul compte, pas de nouvel appel", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 6354, 20261218)));
    const first = await addSoneb(t.deps, "u1");
    const second = await addSoneb(t.deps, "u2", "Chez maman");
    expect(second).toMatchObject({ accountId: first.accountId, shared: true, syncStatus: "cached", openDues: 1 });
    expect(t.calls).toHaveLength(1);
    await expect(addSoneb(t.deps, "u2")).rejects.toBeInstanceOf(ConflictError);

    // Ne plus suivre : le compte n'est mis en pause qu'au départ du dernier.
    await unfollowService(t.deps, { userId: "u2", followId: second.followId, via: "web" });
    expect(t.store.accounts.get(first.accountId)?.status).toBe("ACTIVE");
    await unfollowService(t.deps, { userId: "u1", followId: first.followId, via: "web" });
    expect(t.store.accounts.get(first.accountId)?.status).toBe("PAUSED");

    // Revenir sur un compte en pause le réactive.
    t.at("2026-12-02T09:00:00Z");
    await addSoneb(t.deps, "u1");
    expect(t.store.accounts.get(first.accountId)?.status).toBe("ACTIVE");
  });

  it("fournisseur non proposé (désactivé, ou BETA pour un non-testeur) : refusé", async () => {
    const t = setup();
    t.store.closedProviders.add("SONEB");
    await expect(addSoneb(t.deps)).rejects.toThrow(/pas encore disponible/);
  });

  it("nombre de services limité par personne", async () => {
    const t = setup();
    const deps = { ...t.deps, limits: { maxServicesPerUser: 1, maxContactsPerUser: 5 } };
    t.respond(ok());
    await addSoneb(deps);
    await expect(
      addService(deps, {
        userId: "u1",
        providerCode: "LOYER",
        fields: { name: "Loyer" },
        via: "web",
        schedule: { frequency: "monthly", firstDueDate: "2026-12-05" },
      }),
    ).rejects.toThrow(/1 services/);
  });

  it("vérifier sans enregistrer : nom masqué, rien en base, 30 par jour", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 6354, 20261218)));
    const preview = await previewService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, via: "web" });
    expect(preview).toMatchObject({ holderNameMasked: "T•••••• K••••", total: 6354 });
    expect(t.store.accounts.size).toBe(0);
    for (let i = 0; i < 29; i += 1) await previewService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, via: "web" });
    await expect(previewService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, via: "web" })).rejects.toBeInstanceOf(
      RateLimitedError,
    );
  });
});

describe("scénario MANUAL : loyer mensuel", () => {
  const addRent = (deps: ServiceDeps, firstDueDate = "2026-12-05") =>
    addService(deps, {
      userId: "u1",
      providerCode: "LOYER",
      fields: { name: "Loyer maison" },
      via: "web",
      schedule: { amount: 50_000, frequency: "monthly", firstDueDate },
    });

  it("échéance créée, rappel J-3 une seule fois, « J'ai payé », mois suivant", async () => {
    const t = setup("2026-12-01T09:00:00Z");
    const added = await addRent(t.deps);
    expect(added).toMatchObject({ shared: false, syncStatus: null, openDues: 1 });
    expect(t.calls).toEqual([]);

    // J-3 (le 2 pour le 5) : un rappel, jamais deux.
    t.at("2026-12-02T06:30:00Z");
    expect(await scanReminders(t.deps, added.accountId)).toEqual({ eventsCreated: 1 });
    expect(await scanReminders(t.deps, added.accountId)).toEqual({ eventsCreated: 0 });
    // Jour J : LOYER demande aussi un rappel le jour même.
    t.at("2026-12-05T06:30:00Z");
    expect(await scanReminders(t.deps, added.accountId)).toEqual({ eventsCreated: 1 });

    const summary = await getSummary(t.deps, { userId: "u1", via: "web" });
    const due = summary.services[0]!.openDues[0]!;
    expect(summary.services[0]).toMatchObject({ name: "Loyer maison", reference: null, paymentUrl: null });
    expect(due).toMatchObject({ title: "Loyer maison – décembre 2026", amount: 50_000, display: "soon" });

    expect(await markDuePaid(t.deps, { userId: "u1", dueId: due.id, via: "whatsapp" })).toEqual({ alreadySettled: false });
    expect(await markDuePaid(t.deps, { userId: "u1", dueId: due.id, via: "web" })).toEqual({ alreadySettled: true });
    expect(t.records.find((r) => r.name === "due.settled")?.properties).toMatchObject({ provider: "LOYER", by: "user", daysLate: 0 });

    // Tâche quotidienne fin décembre : l'échéance de janvier apparaît à 7 jours.
    t.at("2026-12-29T03:00:00Z");
    expect(await runManualSchedule(t.deps, added.accountId)).toEqual({ created: 1 });
    expect(await runManualSchedule(t.deps, added.accountId)).toEqual({ created: 0 });
    expect(t.store.schedules.get(added.accountId)?.nextDueDate).toEqual(new Date("2027-02-05T00:00:00Z"));

    const history = await getServiceHistory(t.deps, { userId: "u1", followId: added.followId });
    expect(history.service.openDues.map((d) => d.title)).toEqual(["Loyer maison – janvier 2027"]);
    expect(history.history.map((d) => d.title)).toEqual(["Loyer maison – décembre 2026"]);
    expect(t.store.events.map((e) => e.type)).toEqual(["created", "due_soon", "due_today", "settled", "created"]);
  });

  it("en retard : rappels J+1 puis J+8, sans doublon", async () => {
    const t = setup("2026-12-01T09:00:00Z");
    const added = await addRent(t.deps);
    t.at("2026-12-06T07:00:00Z");
    await scanReminders(t.deps, added.accountId);
    t.at("2026-12-07T07:00:00Z");
    await scanReminders(t.deps, added.accountId);
    t.at("2026-12-13T07:00:00Z");
    await scanReminders(t.deps, added.accountId);
    expect(t.store.events.map((e) => e.dedupeKey).filter(Boolean)).toEqual([
      expect.stringMatching(/:overdue:1$/),
      expect.stringMatching(/:overdue:2$/),
    ]);
  });

  it("refuse un jour > 28 pour une échéance qui revient, une date impossible, une échéance sans date", async () => {
    const t = setup();
    await expect(addRent(t.deps, "2026-12-30")).rejects.toThrow(/entre le 1er et le 28/);
    await expect(addService(t.deps, { userId: "u1", providerCode: "LOYER", fields: { name: "Loyer" }, via: "web" })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(addRent(t.deps, "2026-02-30")).rejects.toThrow(/Date invalide/);
    expect(t.store.accounts.size).toBe(0);
  });

  it("abonnement sans API : échéance manuelle « Abonnement »", async () => {
    const t = setup();
    const added = await addService(t.deps, {
      userId: "u1",
      providerCode: "ABONNEMENT",
      fields: { name: "Abonnement télé" },
      via: "whatsapp",
      schedule: { amount: 15_000, frequency: "monthly", firstDueDate: "2026-12-03" },
    });
    const summary = await getSummary(t.deps, { userId: "u1", via: "whatsapp" });
    expect(summary.services[0]).toMatchObject({ followId: added.followId, icon: "🔁", name: "Abonnement télé", amountDue: 15_000 });
  });
});

describe("« Autre échéance » : un nom, et une catégorie facultative", () => {
  const addOther = (deps: ServiceDeps, fields: Record<string, string>) =>
    addService(deps, {
      userId: "u1",
      providerCode: "AUTRE",
      fields,
      via: "web",
      schedule: { amount: 25_000, frequency: "monthly", firstDueDate: "2026-12-05" },
    });
  const first = async (deps: ServiceDeps) => (await getSummary(deps, { userId: "u1", via: "web" })).services[0]!;

  it("la catégorie choisie prend la place de « Autre échéance »", async () => {
    const t = setup();
    await addOther(t.deps, { category: " location  véhicule ", name: "Toyota de Koffi" });
    const service = await first(t.deps);
    expect(service).toMatchObject({
      name: "Toyota de Koffi",
      providerLabel: "Location véhicule",
      typeLabel: "Location véhicule",
      customCategory: "Location véhicule",
    });
    expect(service.openDues[0]!.title).toBe("Toyota de Koffi – décembre 2026");
  });

  it("sans catégorie : « Autre échéance » ; trop longue ou sans nom : refusée", async () => {
    const t = setup();
    await addOther(t.deps, { category: "", name: "Toyota" });
    expect(await first(t.deps)).toMatchObject({ name: "Toyota", providerLabel: "Autre échéance", customCategory: null });
    await expect(addOther(t.deps, { category: "x".repeat(31), name: "Toyota" })).rejects.toMatchObject({ field: "category" });
    await expect(addOther(t.deps, { category: "Assurance", name: " " })).rejects.toMatchObject({ field: "name" });
  });

  it("renommer et changer de catégorie : l'échéance déjà créée suit ; vide = sans catégorie", async () => {
    const t = setup();
    const { followId } = await addOther(t.deps, { name: "Toyota" });
    await updateFollow(t.deps, { userId: "u1", followId, label: "Camion", category: "assurance", via: "web" });
    const service = await first(t.deps);
    expect(service).toMatchObject({ name: "Camion", providerLabel: "Assurance" });
    expect(service.openDues[0]!.title).toBe("Camion – décembre 2026");

    await updateFollow(t.deps, { userId: "u1", followId, category: "", via: "web" });
    expect(await first(t.deps)).toMatchObject({ name: "Camion", providerLabel: "Autre échéance", customCategory: null });
  });

  it("pas de catégorie à choisir pour un loyer, ni pour le service d'un autre", async () => {
    const t = setup();
    const rent = await addService(t.deps, {
      userId: "u1",
      providerCode: "LOYER",
      fields: { name: "Loyer", category: "Assurance" },
      via: "web",
      schedule: { amount: 1000, frequency: "monthly", firstDueDate: "2026-12-05" },
    });
    expect(await first(t.deps)).toMatchObject({ providerLabel: "Loyer", customCategory: undefined });
    await expect(updateFollow(t.deps, { userId: "u1", followId: rent.followId, category: "Assurance", via: "web" })).rejects.toBeInstanceOf(
      ValidationError,
    );
    const other = await addOther(t.deps, { name: "Toyota" });
    await expect(updateFollow(t.deps, { userId: "intrus", followId: other.followId, category: "Assurance", via: "web" })).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("« Vos catégories » : relues de ses propres services, sans doublon, les plus utilisées d'abord", async () => {
    const t = setup();
    await addOther(t.deps, { category: "location véhicule", name: "Toyota de Koffi" });
    await addOther(t.deps, { category: "Location  Vehicule", name: "Moto de Afi" });
    await addOther(t.deps, { category: "Assurance", name: "Assurance maison" });
    await addOther(t.deps, { name: "Sans catégorie" });
    await addService(t.deps, { userId: "u1", providerCode: "LOYER", fields: { name: "Loyer" }, via: "web", schedule: { amount: 1, frequency: "monthly", firstDueDate: "2026-12-05" } });
    await addService(t.deps, { userId: "u2", providerCode: "AUTRE", fields: { category: "Tontine du quartier", name: "X" }, via: "web", schedule: { amount: 1, frequency: "monthly", firstDueDate: "2026-12-05" } });
    expect(await listCustomCategories(t.deps, "u1")).toEqual([
      { label: "Location véhicule", count: 2, kind: "vehicle" },
      { label: "Assurance", count: 1, kind: "insurance" },
    ]);
    // Supprimer le dernier service d'une catégorie la retire de la liste ; chacun ne voit que les siennes.
    expect(await listCustomCategories(t.deps, "u3")).toEqual([]);
  });

  it("suggestions : les siennes d'abord, sans répéter celles qui existent déjà ; icône devinée", () => {
    const mine = customCategories(["Assurance", "Gardiennage villa", null, " ", "assurance"]);
    expect(mine.map((c) => [c.label, c.count])).toEqual([["Assurance", 2], ["Gardiennage villa", 1]]);
    expect(mergeSuggestions(mine, ["Location véhicule", "Assurance", "Crédit"])).toEqual(["Assurance", "Gardiennage villa", "Location véhicule", "Crédit"]);
    expect(customCategories(Array.from({ length: 12 }, (_, i) => `Catégorie ${i}`))).toHaveLength(8);
    expect(["Moto", "Prêt Orabank", "Pharmacie", "Taxe foncière", "Cotisation église", "Cours de piano"].map(categoryKind)).toEqual([
      "vehicle",
      "credit",
      "health",
      "tax",
      "group",
      "other",
    ]);
  });
});

describe("autorisation : chacun ne voit et ne touche que ses suivis", () => {
  it("le suivi ou l'échéance d'un autre = introuvable", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 6354, 20261218)));
    const added = await addSoneb(t.deps, "u1");
    const [due] = await t.store.listDues(added.accountId);

    await expect(refreshAccount(t.deps, { userId: "intrus", followId: added.followId, via: "web" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(revealHolderName(t.deps, { userId: "intrus", followId: added.followId, via: "web" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(markDuePaid(t.deps, { userId: "intrus", dueId: due!.id, via: "web" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateFollow(t.deps, { userId: "intrus", followId: added.followId, label: "x", via: "web" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(unfollowService(t.deps, { userId: "intrus", followId: added.followId, via: "web" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(getServiceHistory(t.deps, { userId: "intrus", followId: added.followId })).rejects.toBeInstanceOf(NotFoundError);
    expect((await getSummary(t.deps, { userId: "intrus", via: "web" })).services).toEqual([]);
  });

  it("bouton « œil » : nom complet pour la personne qui suit le compteur", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 6354, 20261218)));
    const added = await addSoneb(t.deps);
    expect(await revealHolderName(t.deps, { userId: "u1", followId: added.followId, via: "web" })).toBe("TESTEUR KPODA");
    expect(t.names()).toContain("service.holder_revealed");
  });

  it("renommer et mettre en sourdine son suivi", async () => {
    const t = setup();
    t.respond(ok());
    const added = await addSoneb(t.deps);
    const updated = await updateFollow(t.deps, { userId: "u1", followId: added.followId, label: "  Boutique  ", muted: true, via: "web" });
    expect(updated).toMatchObject({ label: "Boutique", muted: true });
    await expect(updateFollow(t.deps, { userId: "u1", followId: added.followId, label: "x".repeat(41), via: "web" })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});

describe("destinataires", () => {
  const PHONE = "+229 01 97 00 00 01";
  const OTHER = "+229 01 97 00 00 02";

  it("invitation, réponse, STOP, et respect du refus", async () => {
    const t = setup();
    const contact = await inviteContact(t.deps, { userId: "u1", phone: PHONE, label: "Mon épouse", via: "web" });
    expect(contact).toMatchObject({ label: "Mon épouse", email: null, whatsapp: { status: "PENDING" } });
    expect(contact.whatsapp?.masked).not.toContain("97 00 00");
    expect(t.audits).toHaveLength(1);
    await expect(inviteContact(t.deps, { userId: "u1", phone: PHONE, via: "web" })).rejects.toBeInstanceOf(ConflictError);
    const wa = contact.whatsapp!.id;

    // Seul le numéro invité peut répondre.
    await expect(answerContactInvitation(t.deps, { contactId: wa, senderPhone: OTHER, accept: true })).rejects.toBeInstanceOf(NotFoundError);
    expect(await answerContactInvitation(t.deps, { contactId: wa, senderPhone: PHONE, accept: true })).toEqual({ status: "ACTIVE" });

    // STOP : plus personne ne peut l'inviter, et le refus reste visible.
    expect(await stopContact(t.deps, { senderPhone: PHONE })).toEqual({ stopped: 1 });
    await expect(inviteContact(t.deps, { userId: "u2", phone: PHONE, via: "web" })).rejects.toMatchObject({ userMessage: expect.stringMatching(/choisi de ne pas recevoir/) });
    await expect(removeContact(t.deps, { userId: "u1", personId: contact.id, via: "web" })).rejects.toBeInstanceOf(ConflictError);
    expect((await listContacts(t.deps, { userId: "u1" }))[0]?.whatsapp?.status).toBe("STOPPED");
  });

  it("refus : pas de réinvitation par la même personne", async () => {
    const t = setup();
    const contact = await inviteContact(t.deps, { userId: "u1", phone: PHONE, via: "web" });
    await answerContactInvitation(t.deps, { contactId: contact.whatsapp!.id, senderPhone: PHONE, accept: false });
    await expect(inviteContact(t.deps, { userId: "u1", phone: PHONE, via: "web" })).rejects.toBeInstanceOf(ConflictError);
  });

  it("numéro invalide ou d'un pays non pris en charge, suppression", async () => {
    const t = setup();
    await expect(inviteContact(t.deps, { userId: "u1", phone: "12", via: "web" })).rejects.toBeInstanceOf(ValidationError);
    await expect(inviteContact(t.deps, { userId: "u1", phone: "+33 6 12 34 56 78", via: "web" })).rejects.toBeInstanceOf(ValidationError);
    const contact = await inviteContact(t.deps, { userId: "u1", phone: PHONE, via: "web" });
    await expect(removeContact(t.deps, { userId: "u2", personId: contact.id, via: "web" })).rejects.toBeInstanceOf(NotFoundError);
    await removeContact(t.deps, { userId: "u1", personId: contact.id, via: "web" });
    expect(await listContacts(t.deps, { userId: "u1" })).toEqual([]);
  });
});

describe("services choisis pour un proche", () => {
  it("le choix vaut pour son email et son WhatsApp ; modifiable, journalisé, limité à ses propres services", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202611, 6354, 20261210)));
    const mine = (await addSoneb(t.deps)).followId;
    const other = (await addSoneb(t.deps, "u2", "Chez Koffi")).followId;
    const person = await inviteContact(t.deps, { userId: "u1", email: "maman@exemple.test", phone: "+229 01 97 00 00 01", via: "web" });
    expect(person).toMatchObject({ allServices: true, followIds: [] });

    await setContactServices(t.deps, { userId: "u1", personId: person.id, services: [mine, mine], via: "web" });
    expect((await t.store.listContacts("u1")).map((c) => [c.allServices, c.followIds])).toEqual([
      [false, [mine]],
      [false, [mine]],
    ]);
    expect(t.audits.at(-1)).toMatchObject({ action: "contact.services", targetId: person.id });
    const services = await listShareableServices(t.deps, { userId: "u1" });
    expect(sharedServicesLabel((await listContacts(t.deps, { userId: "u1" }))[0]!, services)).toBe("Maison Calavi");

    // Le service d'un autre, le proche d'un autre, ou aucun service : refusé, rien ne change.
    await expect(setContactServices(t.deps, { userId: "u1", personId: person.id, services: [other], via: "web" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(setContactServices(t.deps, { userId: "u2", personId: person.id, services: "all", via: "web" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(setContactServices(t.deps, { userId: "u1", personId: person.id, services: [], via: "web" })).rejects.toBeInstanceOf(ValidationError);
    await expect(inviteContact(t.deps, { userId: "u1", email: "papa@exemple.test", services: [other], via: "web" })).rejects.toBeInstanceOf(NotFoundError);
    expect(await listContacts(t.deps, { userId: "u1" })).toMatchObject([{ allServices: false, followIds: [mine] }]);

    await setContactServices(t.deps, { userId: "u1", personId: person.id, services: "all", via: "web" });
    expect(await listContacts(t.deps, { userId: "u1" })).toMatchObject([{ allServices: true, followIds: [] }]);
  });
});

describe("proches par email", () => {
  const EMAIL = "Proche.Un@Exemple.test";
  const PHONE = "+229 01 97 00 00 01";

  it("email et numéro : un seul proche, deux moyens ; rien sans l'un ou l'autre", async () => {
    const t = setup();
    await expect(inviteContact(t.deps, { userId: "u1", via: "web" })).rejects.toBeInstanceOf(ValidationError);
    await expect(inviteContact(t.deps, { userId: "u1", email: "pas-une-adresse", via: "web" })).rejects.toBeInstanceOf(ValidationError);
    // Un moyen refusé : rien n'est créé.
    await expect(inviteContact(t.deps, { userId: "u1", email: EMAIL, phone: "12", via: "web" })).rejects.toBeInstanceOf(ValidationError);
    expect(await listContacts(t.deps, { userId: "u1" })).toEqual([]);

    const contact = await inviteContact(t.deps, { userId: "u1", email: EMAIL, phone: PHONE, label: "Maman", via: "web" });
    expect(contact).toMatchObject({ label: "Maman", email: { status: "PENDING" }, whatsapp: { status: "PENDING" } });
    expect(contact.email?.masked).not.toContain("proche.un");
    expect(await listContacts(t.deps, { userId: "u1" })).toHaveLength(1);
    expect(t.records.at(-1)).toMatchObject({ name: "contact.invited", properties: { channels: ["email", "whatsapp"] } });
    // Adresse normalisée : la même en majuscules est un doublon.
    await expect(inviteContact(t.deps, { userId: "u1", email: EMAIL.toUpperCase(), via: "web" })).rejects.toMatchObject({
      userMessage: expect.stringMatching(/déjà dans vos proches/),
    });

    // Retirer le proche retire ses deux moyens.
    await removeContact(t.deps, { userId: "u1", personId: contact.id, via: "web" });
    expect(await listContacts(t.deps, { userId: "u1" })).toEqual([]);
  });

  it("2 proches au plus (un proche avec email et numéro compte pour un)", async () => {
    const t = setup();
    await inviteContact(t.deps, { userId: "u1", email: "a@exemple.test", phone: PHONE, via: "web" });
    await inviteContact(t.deps, { userId: "u1", email: "b@exemple.test", via: "web" });
    await expect(inviteContact(t.deps, { userId: "u1", email: "c@exemple.test", via: "web" })).rejects.toMatchObject({
      userMessage: expect.stringMatching(/2 proches au plus/),
    });
  });

  it("« Ne plus recevoir » : jeton signé, plus aucun email à cette adresse, de la part de personne", async () => {
    const t = setup();
    const mine = await inviteContact(t.deps, { userId: "u1", email: EMAIL, via: "web" });
    const other = await inviteContact(t.deps, { userId: "u2", email: EMAIL, via: "web" });
    const token = contactUnsubscribeToken(t.deps.crypto, mine.email!.id);

    // Jeton modifié, ou celui d'une autre ligne : refusé.
    expect(await readContactUnsubscribe(t.deps, { token: `${token}x` })).toBeNull();
    expect(await readContactUnsubscribe(t.deps, { token: `${other.email!.id}.${token.split(".").slice(1).join(".")}` })).toBeNull();
    await expect(unsubscribeContact(t.deps, { token: "abc" })).rejects.toBeInstanceOf(NotFoundError);

    expect(await readContactUnsubscribe(t.deps, { token })).toEqual({ emailMasked: expect.stringContaining("@exemple.test"), stopped: false });
    expect(await unsubscribeContact(t.deps, { token })).toEqual({ stopped: 2 });
    expect(await readContactUnsubscribe(t.deps, { token })).toMatchObject({ stopped: true });
    expect((await listContacts(t.deps, { userId: "u2" }))[0]?.email?.status).toBe("STOPPED");

    // Plus personne ne peut réinviter cette adresse ; le refus reste affiché.
    await expect(inviteContact(t.deps, { userId: "u3", email: EMAIL, via: "web" })).rejects.toMatchObject({
      userMessage: expect.stringMatching(/ne plus recevoir/),
    });
    await expect(removeContact(t.deps, { userId: "u1", personId: mine.id, via: "web" })).rejects.toBeInstanceOf(ConflictError);
    // Un jeton WhatsApp n'existe pas : le lien ne vaut que pour un email.
    const wa = await inviteContact(t.deps, { userId: "u1", phone: PHONE, via: "web" });
    expect(await readContactUnsubscribe(t.deps, { token: contactUnsubscribeToken(t.deps.crypto, wa.whatsapp!.id) })).toBeNull();
  });
});

describe("disjoncteur sur un vrai cycle", () => {
  it("10 compteurs qui se vident d'un coup : messages « réglée » retenus", async () => {
    const t = setup();
    const ids: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      const reference = `1234567890${String(i).padStart(2, "0")}AB`;
      t.respond(ok({ ...bill(`FE80000000001${i}`, 202610, 5000, 20261218), refeab: reference }));
      ids.push((await addService(t.deps, { userId: `u${i}`, providerCode: "SONEB", fields: { reference }, via: "web" })).accountId);
    }
    expect((await settledNotificationsHeld(t.deps, "SONEB")).hold).toBe(false);
    t.at("2026-12-02T06:00:00Z");
    t.respond(ok());
    for (const id of ids) await syncAccount(t.deps, { accountId: id, trigger: "schedule" });
    expect(await settledNotificationsHeld(t.deps, "SONEB")).toEqual({ hold: true, ratio: 1 });
  });
});

describe("analytics", () => {
  it("pseudonyme, sauf opposition ; jamais de référence ni de nom dans les propriétés", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 6354, 20261218)));
    await addSoneb(t.deps, "u1");
    await addSoneb(t.deps, "opposant");
    const added = t.records.filter((r) => r.name === "service.added");
    expect(added.map((r) => r.subjectId)).toEqual(["pseudo:u1", null]);
    const all = JSON.stringify(t.records.map((r) => r.properties));
    expect(all).not.toContain(REF);
    expect(all).not.toContain("TESTEUR");
  });

  it("propriété non déclarée ou mal formée : erreur immédiate (attrapée par les tests)", async () => {
    const { tracker } = createMemoryTracker();
    await expect(
      // @ts-expect-error -- propriété inconnue du plan de suivi
      track(tracker, "service.removed", { provider: "SONEB", via: "web", lastFollower: true, reference: REF }, { source: "web", now: new Date() }),
    ).rejects.toThrow();
    await expect(
      // @ts-expect-error -- valeur invalide
      track(tracker, "service.removed", { provider: "SONEB", via: "fax", lastFollower: true }, { source: "web", now: new Date() }),
    ).rejects.toThrow();
  });

  it("une panne du stockage analytics ne fait pas échouer l'action", async () => {
    const errors: unknown[] = [];
    const tracker = {
      store: { append: async () => Promise.reject(new Error("base indisponible")), detach: async () => undefined },
      pseudonymize: (id: string) => id,
      allowsAnalytics: async () => true,
      onError: (e: unknown) => void errors.push(e),
    };
    await track(tracker, "contact.stopped", {}, { source: "whatsapp", now: new Date() });
    expect(errors).toHaveLength(1);
  });
});

describe("détail d'une échéance (étape 6)", () => {
  it("montant, période, chronologie en mots simples ; l'échéance d'un autre est introuvable", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 6354, 20261218)));
    const added = await addSoneb(t.deps);
    t.at("2026-12-05T09:00:00Z");
    t.respond(ok(bill("FE800000000001", 202610, 2354, 20261218, 6354)));
    await refreshAccount(t.deps, { userId: "u1", followId: added.followId, via: "web" });

    const summary = await getSummary(t.deps, { userId: "u1", via: "web" });
    expect(summary.services[0]).toMatchObject({ category: "water", providerCode: "SONEB" });
    const dueId = summary.services[0]!.openDues[0]!.id;

    const detail = await getDueDetail(t.deps, { userId: "u1", dueId });
    expect(detail.service.name).toBe("Maison Calavi");
    expect(detail.due).toMatchObject({ amount: 6354, balance: 2354, status: "PARTIAL", source: "api", type: "BILL" });
    expect(detail.events.map((e) => e.label)).toEqual([
      "Facture trouvée chez le fournisseur",
      `Paiement partiel : ${formatFcfa(4000)} réglés, reste ${formatFcfa(2354)}`,
    ]);

    await expect(getDueDetail(t.deps, { userId: "u2", dueId })).rejects.toBeInstanceOf(NotFoundError);
    await expect(getDueDetail(t.deps, { userId: "u1", dueId: "inexistante" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("chaque type d'événement a sa phrase", () => {
    expect(describeDueEvent({ type: "settled", before: null, after: { by: "user" } })).toBe("Réglée : vous avez indiqué l'avoir payée");
    expect(describeDueEvent({ type: "settled", before: null, after: { by: "api" } })).toBe("Réglée : le paiement a été constaté");
    expect(describeDueEvent({ type: "due_soon", before: null, after: { daysLeft: 3 } })).toBe("Rappel : à payer dans 3 jours");
    expect(describeDueEvent({ type: "overdue", before: null, after: { daysLeft: -1 } })).toBe("Rappel : en retard de 1 jour");
    expect(describeDueEvent({ type: "due_today", before: null, after: null })).toBe("Rappel : dernier jour pour payer");
  });
});

describe("liens de paiement /p/[jeton] (étape 6)", () => {
  it("référence et montant, sans nom ; jeton haché ; expiré ou inconnu = introuvable", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 6354, 20261218), bill("FE800000000002", 202611, 6120, 20270118)));
    const added = await addSoneb(t.deps);

    const all = await createPaymentLink(t.deps, { userId: "u1", followId: added.followId });
    expect([...t.store.paymentLinks.keys()]).toEqual([`sha256|${all.token}`]);
    const info = await openPaymentLink(t.deps, { token: all.token, from: "whatsapp" });
    expect(info).toMatchObject({
      providerCode: "SONEB",
      reference: REF,
      amount: 6354 + 6120,
      settled: false,
      dueTitle: null,
      paymentUrl: "https://soneb.service-public.bj/soneb/info",
    });
    expect(JSON.stringify(info)).not.toContain("TESTEUR");
    expect(JSON.stringify(info)).not.toContain("Maison Calavi");
    expect(t.records.find((r) => r.name === "pay_link.clicked")).toMatchObject({ subjectId: null, properties: { provider: "SONEB", from: "whatsapp" } });

    const dueId = (await getSummary(t.deps, { userId: "u1", via: "web" })).services[0]!.openDues[1]!.id;
    const one = await createPaymentLink(t.deps, { userId: "u1", followId: added.followId, dueId });
    expect(await openPaymentLink(t.deps, { token: one.token, from: "web" })).toMatchObject({ amount: 6120, dueTitle: "Facture de novembre 2026" });

    await expect(openPaymentLink(t.deps, { token: "jeton-de-test-999999", from: "web" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(openPaymentLink(t.deps, { token: "../../etc", from: "web" })).rejects.toBeInstanceOf(NotFoundError);
    t.at("2027-01-01T09:00:01Z");
    await expect(openPaymentLink(t.deps, { token: all.token, from: "web" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("seulement pour ses propres suivis et échéances", async () => {
    const t = setup();
    t.respond(ok(bill("FE800000000001", 202610, 6354, 20261218)));
    const added = await addSoneb(t.deps);
    await expect(createPaymentLink(t.deps, { userId: "u2", followId: added.followId })).rejects.toBeInstanceOf(NotFoundError);
    await expect(createPaymentLink(t.deps, { userId: "u1", followId: added.followId, dueId: "autre" })).rejects.toBeInstanceOf(NotFoundError);
  });
});
