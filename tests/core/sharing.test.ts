/**
 * Partage de services avec un proche qui a un compte (étape 9 bis, partie 2) :
 * reconnu par son adresse vérifiée, accord demandé, lecture seule, jamais deux fois le même rappel,
 * accès perdu dès que le partage s'arrête. Aucune donnée réelle.
 */
import { describe, expect, it } from "vitest";
import { createMemoryTracker } from "@/core/analytics";
import { ConflictError, ForbiddenError, NotFoundError } from "@/core/errors";
import { dispatchNotifications, sendContactInvitations } from "@/core/notifications";
import { createMemoryNotificationStore } from "@/core/notifications/memory-store";
import type { HttpResult } from "@/core/providers";
import { findProvider } from "@/core/providers/registry";
import { createMemoryRateLimitStore } from "@/core/security";
import {
  addService,
  answerShareOffer,
  createPaymentLink,
  runManualSchedule,
  scanReminders,
  getDueDetail,
  getServiceHistory,
  getSpendingStats,
  getSummary,
  inviteContact,
  leaveShare,
  listContacts,
  listInbox,
  listReceivedPeople,
  listReceivedShares,
  listShareableServices,
  listShareOffers,
  markDuePaid,
  reconcileViewer,
  refreshAccount,
  removeContact,
  revealHolderName,
  type ServiceDeps,
  setContactAccess,
  setContactServices,
  shareBack,
  shareBackBlock,
  stopContact,
  unfollowService,
  updateFollow,
} from "@/core/use-cases";
import { createMemoryServiceStore } from "@/core/use-cases/memory-store";

const MAMAN = "maman@exemple.test";
const MAMAN_PHONE = "+2290197000011";
const REF = "123456789012AB";

const bill = (piece: string, balance: number, limit: number) => ({
  piecab: piece,
  refeab: REF,
  periab: 202611,
  montab: balance,
  soldab: balance,
  dtliab: limit,
  nomaab: "TESTEUR KPODA   ",
  codrab: "001",
});
const ok = (...bills: object[]): HttpResult => ({ status: 200, contentType: "application/json", body: JSON.stringify({ result: bills }) });

/** Awa (u1) suit SONEB, un loyer et une tontine ; Maman (u2) a un compte avec un email et un numéro vérifiés. */
async function setup() {
  let now = new Date("2026-12-01T09:00:00Z");
  let next = ok(bill("FE800000000001", 12_500, 20261210));
  let tokens = 0;
  const store = createMemoryServiceStore();
  const { tracker, records } = createMemoryTracker();
  const audits: string[] = [];
  const deps: ServiceDeps = {
    store,
    crypto: {
      index: (domain, value) => `${domain}|${value}`,
      randomToken: () => `jeton-de-test-${String(++tokens).padStart(6, "0")}`,
      tokenHash: (token) => `sha256|${token}`,
    },
    rateLimits: createMemoryRateLimitStore(),
    audit: { append: async (entry) => void audits.push(entry.action) },
    analytics: tracker,
    providerContext: () => ({ http: async () => next, now: () => now }),
    findProvider,
    now: () => now,
    allowedCallingCodes: ["229"],
  };
  const notifications = createMemoryNotificationStore(store);
  notifications.addUser("u1", { displayName: "Awa", email: "awa@exemple.test" });
  notifications.addUser("u2", { displayName: "Maman", email: MAMAN, phone: null });
  notifications.addUser("u3", { displayName: "Koffi", email: "koffi@exemple.test" });
  const emails: Array<{ to: string; text: string }> = [];
  const notificationDeps = {
    store: notifications,
    services: deps,
    sender: { sendText: async () => undefined, sendButtons: async () => undefined },
    emailSender: { sendNotification: async (to: string, m: { text: string }) => void emails.push({ to, text: m.text }) },
    whatsappEnabled: false,
    appUrl: "https://kpoda.test",
  };

  const manual = async (userId: string, providerCode: string, name: string) =>
    (
      await addService(deps, {
        userId,
        providerCode,
        fields: { name },
        via: "web",
        schedule: { amount: 50_000, frequency: "monthly", firstDueDate: "2026-12-10" },
      })
    ).followId;
  const soneb = (await addService(deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: "Maison", via: "web" })).followId;
  const loyer = await manual("u1", "LOYER", "Loyer");
  const tontine = await manual("u1", "TONTINE", "Tontine");

  const view = async (userId = "u2") => (await getSummary(deps, { userId, via: "web" })).shared.map((s) => s.name).sort();
  /** Awa ajoute Maman avec ces services, accès ouvert ; Maman accepte. */
  async function share(services: "all" | string[] = [soneb, loyer]) {
    const person = await inviteContact(deps, { userId: "u1", email: MAMAN, label: "Maman", services, appAccess: true, via: "web" });
    await sendContactInvitations(notificationDeps);
    const [offer] = await listShareOffers(deps, { userId: "u2" });
    await answerShareOffer(deps, { userId: "u2", offerId: offer!.id, accept: true, via: "web" });
    return person;
  }
  /** Les rappels « à payer bientôt » du 7 décembre partent à 8 h. */
  async function remindersOn7th() {
    emails.length = 0;
    now = new Date("2026-12-07T07:00:00Z");
    for (const accountId of new Set([...store.follows.values()].map((f) => f.serviceAccountId))) {
      if (store.schedules.has(accountId)) await runManualSchedule(deps, accountId);
      await scanReminders(deps, accountId);
    }
    await dispatchNotifications(notificationDeps);
  }
  return {
    deps,
    store,
    notifications,
    notificationDeps,
    emails,
    audits,
    records,
    soneb,
    loyer,
    tontine,
    manual,
    view,
    share,
    remindersOn7th,
    respond: (r: HttpResult) => void (next = r),
    at: (iso: string) => void (now = new Date(iso)),
    sharedFollow: async (name = "Maison") => (await getSummary(deps, { userId: "u2", via: "web" })).shared.find((s) => s.name === name)!,
  };
}

describe("reconnaissance et accord", () => {
  it("rien n'est proposé tant que l'accès n'est pas ouvert, ni à quelqu'un d'autre", async () => {
    const t = await setup();
    const person = await inviteContact(t.deps, { userId: "u1", email: MAMAN, via: "web" });
    expect(person).toMatchObject({ appAccess: false, share: null });
    expect(await listShareOffers(t.deps, { userId: "u2" })).toEqual([]);

    await setContactAccess(t.deps, { userId: "u1", personId: person.id, appAccess: true, via: "web" });
    expect(await listShareOffers(t.deps, { userId: "u2" })).toEqual([{ id: person.id, ownerName: "Awa", services: 3 }]);
    expect(await listShareOffers(t.deps, { userId: "u3" })).toEqual([]);
    expect(await listShareOffers(t.deps, { userId: "u1" })).toEqual([]);
    // Un identifiant deviné n'ouvre rien ; avant l'accord, rien n'est visible.
    await expect(answerShareOffer(t.deps, { userId: "u3", offerId: person.id, accept: true, via: "web" })).rejects.toBeInstanceOf(NotFoundError);
    expect(await t.view()).toEqual([]);
  });

  it("reconnu aussi par son numéro vérifié ; un email sans preuve ne suffit pas", async () => {
    const t = await setup();
    await inviteContact(t.deps, { userId: "u1", phone: MAMAN_PHONE, appAccess: true, via: "web" });
    expect(await listShareOffers(t.deps, { userId: "u2" })).toEqual([]);
    t.store.people.set("u2", { displayName: "Maman", email: null, phone: MAMAN_PHONE });
    expect(await listShareOffers(t.deps, { userId: "u2" })).toHaveLength(1);
  });

  it("accepte : voit 2 services sur 3, en lecture seule, hors de ses totaux et de sa limite", async () => {
    const t = await setup();
    const person = await t.share();
    expect(await t.view()).toEqual(["Loyer", "Maison"]);
    const summary = await getSummary(t.deps, { userId: "u2", via: "web" });
    expect(summary).toMatchObject({ services: [], openDues: 0, amountDue: 0 });
    expect(summary.shared[0]!.shared).toMatchObject({ ownerName: "Awa" });
    expect(await t.store.listFollows("u2")).toEqual([]);
    expect((await listContacts(t.deps, { userId: "u1" }))[0]).toMatchObject({ id: person.id, share: "accepted", appAccess: true });
    expect(await listShareOffers(t.deps, { userId: "u2" })).toEqual([]);
    await expect(answerShareOffer(t.deps, { userId: "u2", offerId: person.id, accept: true, via: "web" })).rejects.toBeInstanceOf(NotFoundError);
    expect(t.audits).toContain("share.accept");
    expect(t.records.find((r) => r.name === "share.answered")?.properties).toMatchObject({ accepted: true, services: 2 });
  });

  it("deux réponses au même instant : une seule est gardée", async () => {
    const t = await setup();
    const person = await inviteContact(t.deps, { userId: "u1", email: MAMAN, appAccess: true, via: "web" });
    const answer = () => answerShareOffer(t.deps, { userId: "u2", offerId: person.id, accept: true, via: "web" });
    const results = await Promise.allSettled([answer(), answer()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(refused.reason instanceof ConflictError || refused.reason instanceof NotFoundError).toBe(true);
    expect(t.store.shares.size).toBe(1);
  });

  it("refuse : ne voit rien, n'est plus sollicité, même si l'accès est fermé puis rouvert", async () => {
    const t = await setup();
    const person = await inviteContact(t.deps, { userId: "u1", email: MAMAN, appAccess: true, via: "web" });
    await answerShareOffer(t.deps, { userId: "u2", offerId: person.id, accept: false, via: "web" });
    for (const appAccess of [false, true]) await setContactAccess(t.deps, { userId: "u1", personId: person.id, appAccess, via: "web" });
    expect(await t.view()).toEqual([]);
    expect(await listShareOffers(t.deps, { userId: "u2" })).toEqual([]);
    expect((await listContacts(t.deps, { userId: "u1" }))[0]!.share).toBe("declined");
  });
});

describe("lecture seule", () => {
  it("consulte, actualise, ouvre le lien de paiement, règle ses propres alertes", async () => {
    const t = await setup();
    await t.share();
    const { followId, openDues } = await t.sharedFollow();
    expect((await getServiceHistory(t.deps, { userId: "u2", followId })).service.name).toBe("Maison");
    expect((await getDueDetail(t.deps, { userId: "u2", dueId: openDues[0]!.id })).service.followId).toBe(followId);
    expect((await getSpendingStats(t.deps, { userId: "u2", followId, period: "12m", via: "web" })).total).toBe(12_500);
    expect((await getSpendingStats(t.deps, { userId: "u2", period: "12m", via: "web" })).total).toBe(0);
    expect((await refreshAccount(t.deps, { userId: "u2", followId, via: "web" })).status).toBe("cached");
    expect((await createPaymentLink(t.deps, { userId: "u2", followId })).token).toBeTruthy();
    await updateFollow(t.deps, { userId: "u2", followId, muted: true, notifyNew: false, via: "web" });
    // Ses réglages ne touchent pas ceux d'Awa.
    expect(await t.store.getFollow(t.soneb)).toMatchObject({ muted: false, notifyNew: true });
  });

  it("refuse tout le reste : payé, renommer, supprimer, titulaire, transmettre", async () => {
    const t = await setup();
    await t.share();
    const { followId, openDues } = await t.sharedFollow();
    const forbidden = [
      markDuePaid(t.deps, { userId: "u2", dueId: openDues[0]!.id, via: "web" }),
      updateFollow(t.deps, { userId: "u2", followId, label: "À moi", via: "web" }),
      unfollowService(t.deps, { userId: "u2", followId, via: "web" }),
      revealHolderName(t.deps, { userId: "u2", followId, via: "web" }),
      createPaymentLink(t.deps, { userId: "u2", followId, forward: true }),
    ];
    for (const attempt of forbidden) await expect(attempt).rejects.toBeInstanceOf(ForbiddenError);
    expect(await t.view()).toEqual(["Loyer", "Maison"]);
    expect((await getSummary(t.deps, { userId: "u1", via: "web" })).openDues).toBe(1);
  });

  it("ne peut pas repartager : ni dans la liste à cocher, ni par un identifiant, ni par « Tous »", async () => {
    const t = await setup();
    await t.share();
    const { followId } = await t.sharedFollow();
    expect(await listShareableServices(t.deps, { userId: "u2" })).toEqual([]);
    await expect(inviteContact(t.deps, { userId: "u2", email: "koffi@exemple.test", services: [followId], via: "web" })).rejects.toBeInstanceOf(NotFoundError);
    await inviteContact(t.deps, { userId: "u2", email: "koffi@exemple.test", services: "all", appAccess: true, via: "web" });
    await sendContactInvitations(t.notificationDeps);
    expect(await listShareOffers(t.deps, { userId: "u3" })).toEqual([]);
    await t.remindersOn7th();
    expect(t.emails.filter((m) => m.to === "koffi@exemple.test")).toEqual([]);
  });
});

describe("rappels", () => {
  it("chaque rappel une seule fois, avec ses 2 services, par son compte", async () => {
    const t = await setup();
    await t.share();
    await t.remindersOn7th();
    const toMaman = t.emails.filter((m) => m.to === MAMAN);
    expect(toMaman).toHaveLength(1);
    expect(toMaman[0]!.text).toMatch(/\*Maison\* \(partagé par Awa\)/);
    expect(toMaman[0]!.text).toMatch(/\*Loyer\* \(partagé par Awa\)/);
    expect(toMaman[0]!.text).not.toContain("Tontine");
    const toAwa = t.emails.filter((m) => m.to === "awa@exemple.test");
    expect(toAwa).toHaveLength(1);
    expect(toAwa[0]!.text).not.toContain("partagé par");
  });

  it("refus dans l'app : les rappels de la liste des proches continuent", async () => {
    const t = await setup();
    const person = await inviteContact(t.deps, { userId: "u1", email: MAMAN, services: [t.soneb], appAccess: true, via: "web" });
    await sendContactInvitations(t.notificationDeps);
    await answerShareOffer(t.deps, { userId: "u2", offerId: person.id, accept: false, via: "web" });
    await t.remindersOn7th();
    expect(t.emails.filter((m) => m.to === MAMAN)).toHaveLength(1);
  });

  it("partage accepté avant l'invitation : elle ne part plus", async () => {
    const t = await setup();
    const person = await inviteContact(t.deps, { userId: "u1", email: MAMAN, appAccess: true, via: "web" });
    await answerShareOffer(t.deps, { userId: "u2", offerId: person.id, accept: true, via: "web" });
    expect(await sendContactInvitations(t.notificationDeps)).toEqual({ sent: 0, failed: 0 });
    // Accès fermé ensuite : les rappels reprennent par la liste des proches, son accord est déjà donné.
    await setContactAccess(t.deps, { userId: "u1", personId: person.id, appAccess: false, via: "web" });
    await t.remindersOn7th();
    expect(t.emails.filter((m) => m.to === MAMAN)).toHaveLength(1);
  });

  it("envoi en échec, puis partage retiré : le message ne repart pas", async () => {
    const t = await setup();
    const person = await t.share([t.soneb]);
    const sender = t.notificationDeps.emailSender.sendNotification;
    t.notificationDeps.emailSender.sendNotification = async () => {
      throw new Error("panne");
    };
    await t.remindersOn7th();
    t.notificationDeps.emailSender.sendNotification = sender;
    await removeContact(t.deps, { userId: "u1", personId: person.id, via: "web" });
    t.at("2026-12-07T07:15:00Z");
    await dispatchNotifications(t.notificationDeps);
    expect(t.emails.map((m) => m.to)).toEqual(["awa@exemple.test"]);
  });

  it("STOP : les services partagés restent visibles mais n'alertent plus, ceux ajoutés ensuite non plus", async () => {
    const t = await setup();
    t.store.people.set("u2", { displayName: "Maman", email: null, phone: MAMAN_PHONE });
    const person = await inviteContact(t.deps, { userId: "u1", phone: MAMAN_PHONE, services: [t.soneb], appAccess: true, via: "web" });
    await answerShareOffer(t.deps, { userId: "u2", offerId: person.id, accept: true, via: "web" });
    await stopContact(t.deps, { senderPhone: MAMAN_PHONE });
    await setContactServices(t.deps, { userId: "u1", personId: person.id, services: "all", via: "web" });
    const { shared } = await getSummary(t.deps, { userId: "u2", via: "web" });
    expect(shared.map((s) => s.muted)).toEqual([true, true, true]);
    await t.remindersOn7th();
    expect(t.emails.filter((m) => m.to === MAMAN)).toEqual([]);
  });
});

describe("le partage suit les choix d'Awa", () => {
  it("une seule liste : ajouter ou retirer un service change aussi ce que Maman voit ; le nouveau nom aussi", async () => {
    const t = await setup();
    const person = await t.share([t.soneb]);
    const before = (await t.sharedFollow()).followId;
    await setContactServices(t.deps, { userId: "u1", personId: person.id, services: [t.soneb, t.tontine], via: "web" });
    expect(await t.view()).toEqual(["Maison", "Tontine"]);
    expect((await t.sharedFollow()).followId).toBe(before); // le suivi gardé n'est pas recréé
    await updateFollow(t.deps, { userId: "u1", followId: t.soneb, label: "Chez nous", via: "web" });
    await setContactServices(t.deps, { userId: "u1", personId: person.id, services: [t.soneb], via: "web" });
    expect(await t.view()).toEqual(["Chez nous"]);
  });

  it("« Tous » : un service ajouté plus tard est partagé ; un service supprimé disparaît", async () => {
    const t = await setup();
    await t.share("all");
    await t.manual("u1", "SCOLARITE", "École");
    expect(await t.view()).toEqual(["Loyer", "Maison", "Tontine", "École"]);
    await unfollowService(t.deps, { userId: "u1", followId: t.loyer, via: "web" });
    expect(await t.view()).toEqual(["Maison", "Tontine", "École"]);
  });

  it("accès fermé, proche retiré : tout est perdu aussitôt ; rouvert, l'accord est redemandé", async () => {
    const t = await setup();
    const person = await t.share();
    const { followId, openDues } = await t.sharedFollow();
    await setContactAccess(t.deps, { userId: "u1", personId: person.id, appAccess: false, via: "web" });
    expect(await t.view()).toEqual([]);
    await expect(getServiceHistory(t.deps, { userId: "u2", followId })).rejects.toBeInstanceOf(NotFoundError);
    await expect(getDueDetail(t.deps, { userId: "u2", dueId: openDues[0]!.id })).rejects.toBeInstanceOf(NotFoundError);

    await setContactAccess(t.deps, { userId: "u1", personId: person.id, appAccess: true, via: "web" });
    expect(await t.view()).toEqual([]);
    await answerShareOffer(t.deps, { userId: "u2", offerId: person.id, accept: true, via: "web" });
    expect(await t.view()).toEqual(["Loyer", "Maison"]);
    await removeContact(t.deps, { userId: "u1", personId: person.id, via: "web" });
    expect(await t.view()).toEqual([]);
    expect(t.store.shares.size).toBe(0);
    expect(t.audits).toEqual(expect.arrayContaining(["contact.access", "contact.remove"]));
  });

  it("Maman quitte : ne voit plus rien, n'est plus prévenue, n'est plus sollicitée", async () => {
    const t = await setup();
    await t.share();
    const [received] = await listReceivedShares(t.deps, { userId: "u2" });
    await expect(leaveShare(t.deps, { userId: "u3", shareId: received!.id, via: "web" })).rejects.toBeInstanceOf(NotFoundError);
    await leaveShare(t.deps, { userId: "u2", shareId: received!.id, via: "web" });
    expect(await t.view()).toEqual([]);
    expect(await listShareOffers(t.deps, { userId: "u2" })).toEqual([]);
    expect((await listContacts(t.deps, { userId: "u1" }))[0]!.share).toBe("left");
    await t.remindersOn7th();
    expect(t.emails.filter((m) => m.to === MAMAN)).toEqual([]);
    await expect(leaveShare(t.deps, { userId: "u2", shareId: received!.id, via: "web" })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("partage en retour", () => {
  /** Maman a accepté le partage d'Awa, et a elle-même une tontine et une scolarité. */
  async function mutual() {
    const t = await setup();
    await t.share([t.soneb, t.loyer]);
    const tontine = await t.manual("u2", "TONTINE", "Tontine de Maman");
    const ecole = await t.manual("u2", "SCOLARITE", "École");
    const [awa] = await listReceivedPeople(t.deps, { userId: "u2" });
    return { ...t, tontine, ecole, awa: awa! };
  }

  it("accepter montre Awa à Maman, sans rien partager en retour", async () => {
    const t = await setup();
    const person = await inviteContact(t.deps, { userId: "u1", email: MAMAN, label: "Maman", appAccess: true, via: "web" });
    // Avant l'accord : Awa n'apparaît pas, et rien ne peut lui être partagé d'office.
    expect(await listReceivedPeople(t.deps, { userId: "u2" })).toEqual([]);
    const { shareId } = await answerShareOffer(t.deps, { userId: "u2", offerId: person.id, accept: true, via: "web" });
    expect(await listReceivedPeople(t.deps, { userId: "u2" })).toEqual([{ shareId, ownerId: "u1", ownerName: "Awa", services: 3, contactId: null }]);
    expect(await shareBackBlock(t.deps, { userId: "u2", shareId })).toBe("no_service");
    expect(await t.view("u1")).toEqual([]);
    expect(await listShareOffers(t.deps, { userId: "u1" })).toEqual([]);
  });

  it("Maman partage en retour un service : Awa accepte, chacune voit l'autre une seule fois", async () => {
    const t = await mutual();
    const person = await shareBack(t.deps, { userId: "u2", shareId: t.awa.shareId, services: [t.ecole], via: "web" });
    // L'adresse d'Awa n'est jamais montrée : seulement son prénom.
    expect(person).toMatchObject({ label: "Awa", email: null, whatsapp: null, account: { masked: "Compte Kpoda", status: "PENDING" }, share: null });
    expect(JSON.stringify(person)).not.toMatch(/awa@|u1/);
    expect(await t.view("u1")).toEqual([]);

    const [offer] = await listShareOffers(t.deps, { userId: "u1" });
    expect(offer).toMatchObject({ ownerName: "Maman", services: 1 });
    expect((await listInbox(t.deps, { userId: "u1", preferences: {} })).items[0]).toMatchObject({ title: "Maman", target: { kind: "offer" } });
    const { shareId } = await answerShareOffer(t.deps, { userId: "u1", offerId: offer!.id, accept: true, via: "web" });
    expect(await t.view("u1")).toEqual(["École"]);
    expect(await t.view("u2")).toEqual(["Loyer", "Maison"]);

    // Une seule fiche par personne, des deux côtés ; plus rien à proposer en retour.
    const [mamanForAwa] = await listContacts(t.deps, { userId: "u1" });
    expect((await listReceivedPeople(t.deps, { userId: "u1" }))[0]).toMatchObject({ ownerName: "Maman", services: 1, contactId: mamanForAwa!.id });
    expect((await listReceivedPeople(t.deps, { userId: "u2" }))[0]).toMatchObject({ ownerName: "Awa", contactId: person.id });
    expect(await shareBackBlock(t.deps, { userId: "u1", shareId })).toBe("already");
    await expect(shareBack(t.deps, { userId: "u1", shareId, services: "all", via: "web" })).rejects.toBeInstanceOf(ConflictError);
  });

  it("rien ne part hors du compte : ni invitation, ni rappel avant l'accord ; ensuite, une seule fois", async () => {
    const t = await mutual();
    await shareBack(t.deps, { userId: "u2", shareId: t.awa.shareId, services: "all", via: "web" });
    expect(await sendContactInvitations(t.notificationDeps)).toMatchObject({ sent: 0 });
    await t.remindersOn7th();
    expect(t.emails.filter((e) => e.to === "awa@exemple.test" && /École|Maman/.test(e.text))).toEqual([]);

    const u = await mutual();
    await shareBack(u.deps, { userId: "u2", shareId: u.awa.shareId, services: [u.ecole], via: "web" });
    const [offer] = await listShareOffers(u.deps, { userId: "u1" });
    await answerShareOffer(u.deps, { userId: "u1", offerId: offer!.id, accept: true, via: "web" });
    await u.remindersOn7th();
    const toAwa = u.emails.filter((e) => e.to === "awa@exemple.test" && /École/.test(e.text));
    expect(toAwa).toHaveLength(1);
    expect(toAwa[0]!.text).not.toMatch(/Tontine de Maman/);
  });

  it("chacune arrête son côté sans couper l'autre", async () => {
    const t = await mutual();
    const person = await shareBack(t.deps, { userId: "u2", shareId: t.awa.shareId, services: [t.ecole], via: "web" });
    const [offer] = await listShareOffers(t.deps, { userId: "u1" });
    await answerShareOffer(t.deps, { userId: "u1", offerId: offer!.id, accept: true, via: "web" });
    // Maman quitte les services d'Awa : Awa voit toujours ceux de Maman.
    await leaveShare(t.deps, { userId: "u2", shareId: t.awa.shareId, via: "web" });
    expect(await t.view("u2")).toEqual([]);
    expect(await t.view("u1")).toEqual(["École"]);
    // Puis Maman retire Awa : Awa ne voit plus rien.
    await removeContact(t.deps, { userId: "u2", personId: person.id, via: "web" });
    expect(await t.view("u1")).toEqual([]);
  });

  it("seulement avec un partage accepté, à soi, et avec ses propres services", async () => {
    const t = await mutual();
    const { shareId } = t.awa;
    const mine = (userId: string, services: "all" | string[] = "all") => shareBack(t.deps, { userId, shareId, services, via: "web" });
    await expect(mine("u3")).rejects.toBeInstanceOf(NotFoundError); // identifiant deviné
    await expect(mine("u1")).rejects.toBeInstanceOf(NotFoundError); // le partage est donné, pas reçu
    await expect(mine("u2", [t.soneb])).rejects.toBeInstanceOf(NotFoundError); // service d'Awa
    const received = (await getSummary(t.deps, { userId: "u2", via: "web" })).shared[0]!;
    await expect(mine("u2", [received.followId])).rejects.toBeInstanceOf(NotFoundError); // reçu, donc pas repartageable
    await leaveShare(t.deps, { userId: "u2", shareId, via: "web" });
    await expect(mine("u2")).rejects.toBeInstanceOf(NotFoundError); // partage terminé
    expect(await listContacts(t.deps, { userId: "u2" })).toEqual([]);
  });

  it("double clic : une seule proposition, et un message clair", async () => {
    const t = await mutual();
    const both = await Promise.allSettled([1, 2].map(() => shareBack(t.deps, { userId: "u2", shareId: t.awa.shareId, services: "all", via: "web" })));
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(both.find((r) => r.status === "rejected")).toMatchObject({ reason: { userMessage: "Cette personne est déjà dans vos proches." } });
    expect(await listContacts(t.deps, { userId: "u2" })).toHaveLength(1);
  });

  it("compte dans la limite de 2 proches ; recevoir ne compte pas", async () => {
    const t = await mutual();
    await inviteContact(t.deps, { userId: "u2", email: "un@exemple.test", via: "web" });
    expect(await shareBackBlock(t.deps, { userId: "u2", shareId: t.awa.shareId })).toBeNull();
    await inviteContact(t.deps, { userId: "u2", email: "deux@exemple.test", via: "web" });
    expect(await shareBackBlock(t.deps, { userId: "u2", shareId: t.awa.shareId })).toBe("full");
    await expect(shareBack(t.deps, { userId: "u2", shareId: t.awa.shareId, services: "all", via: "web" })).rejects.toThrow(/2 proches/);
  });

  it("déjà proche par son email : même fiche ; proche par son compte : pas d'ajout en double", async () => {
    const t = await mutual();
    const byEmail = await inviteContact(t.deps, { userId: "u2", email: "awa@exemple.test", via: "web" });
    expect((await listReceivedPeople(t.deps, { userId: "u2" }))[0]!.contactId).toBe(byEmail.id);
    await removeContact(t.deps, { userId: "u2", personId: byEmail.id, via: "web" });

    const byAccount = await shareBack(t.deps, { userId: "u2", shareId: t.awa.shareId, services: "all", via: "web" });
    await expect(inviteContact(t.deps, { userId: "u2", email: "awa@exemple.test", via: "web" })).rejects.toBeInstanceOf(ConflictError);
    // Il n'y a pas d'accès à fermer : on le retire. Les services, eux, se changent.
    await expect(setContactAccess(t.deps, { userId: "u2", personId: byAccount.id, appAccess: false, via: "web" })).rejects.toBeInstanceOf(ConflictError);
    await expect(setContactServices(t.deps, { userId: "u2", personId: byAccount.id, services: "all", appAccess: false, via: "web" })).rejects.toBeInstanceOf(ConflictError);
    expect((await setContactServices(t.deps, { userId: "u2", personId: byAccount.id, services: [t.ecole], via: "web" })).followIds).toEqual([t.ecole]);
  });
});

describe("même compteur suivi des deux côtés", () => {
  const addSame = (t: Awaited<ReturnType<typeof setup>>) =>
    addService(t.deps, { userId: "u2", providerCode: "SONEB", fields: { reference: REF }, label: "Ma maison", via: "web" });

  it("déjà suivi avant le partage : elle garde son suivi complet, sans doublon", async () => {
    const t = await setup();
    const own = await addSame(t);
    await t.share();
    expect(await t.view()).toEqual(["Loyer"]);
    const summary = await getSummary(t.deps, { userId: "u2", via: "web" });
    expect(summary.services.map((s) => s.name)).toEqual(["Ma maison"]);
    await updateFollow(t.deps, { userId: "u2", followId: own.followId, label: "Chez moi", via: "web" });
  });

  it("ajouté pendant le partage : il devient le sien ; retiré, elle le revoit en partage", async () => {
    const t = await setup();
    await t.share();
    const own = await addSame(t);
    expect(await t.view()).toEqual(["Loyer"]);
    expect(await markDuePaid(t.deps, { userId: "u2", dueId: (await getSummary(t.deps, { userId: "u2", via: "web" })).services[0]!.openDues[0]!.id, via: "web" })).toEqual({ alreadySettled: false });
    await unfollowService(t.deps, { userId: "u2", followId: own.followId, via: "web" });
    expect(await t.view()).toEqual(["Loyer", "Maison"]);
  });

  it("partagé par deux personnes : un seul suivi ; si l'une arrête, l'autre le garde visible", async () => {
    const t = await setup();
    const person = await t.share([t.soneb]);
    const other = await addService(t.deps, { userId: "u3", providerCode: "SONEB", fields: { reference: REF }, label: "Compteur", via: "web" });
    const second = await inviteContact(t.deps, { userId: "u3", email: MAMAN, services: [other.followId], appAccess: true, via: "web" });
    await answerShareOffer(t.deps, { userId: "u2", offerId: second.id, accept: true, via: "web" });
    expect(await t.view()).toEqual(["Maison"]);
    await removeContact(t.deps, { userId: "u1", personId: person.id, via: "web" });
    expect(await t.view()).toEqual(["Compteur"]);
    await unfollowService(t.deps, { userId: "u3", followId: other.followId, via: "web" });
    expect(await t.view()).toEqual([]);
  });

  it("recalculer deux fois ne change rien", async () => {
    const t = await setup();
    await t.share();
    expect(await reconcileViewer(t.deps, "u2")).toEqual({ changed: false });
    expect(await reconcileViewer(t.deps, "u3")).toEqual({ changed: false });
  });
});
