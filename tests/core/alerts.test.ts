/** Notifications immédiates entre personnes : qui est prévenu, quand, et avec quels mots. */
import { describe, expect, it } from "vitest";
import { createMemoryTracker } from "@/core/analytics";
import { alertPeople } from "@/core/notifications";
import { createMemoryNotificationStore } from "@/core/notifications/memory-store";
import type { PushMessage } from "@/core/push";
import { findProvider } from "@/core/providers/registry";
import { createMemoryRateLimitStore } from "@/core/security";
import {
  addService,
  answerContactInvitation,
  answerShareOffer,
  contactUnsubscribeToken,
  countNews,
  inviteContact,
  leaveShare,
  listInbox,
  listReceivedShares,
  listShareOffers,
  markInboxSeen,
  removeContact,
  setContactAccess,
  shareBack,
  stopContact,
  unsubscribeContact,
} from "@/core/use-cases";
import { createMemoryServiceStore } from "@/core/use-cases/memory-store";
import type { PersonNews, ServiceDeps } from "@/core/use-cases/types";

const MAMAN = "maman@exemple.test";
const MAMAN_PHONE = "+2290197000082";

/** Awa (u1) suit un loyer. Maman (u2) a un compte, avec son email et son numéro vérifiés. */
async function setup() {
  let now = new Date("2026-12-14T09:00:00Z");
  let tokens = 0;
  const store = createMemoryServiceStore();
  const pending: PersonNews[] = [];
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
    providerContext: () => ({ http: async () => ({ status: 200, contentType: "application/json", body: "{}" }), now: () => now }),
    findProvider,
    now: () => now,
    announce: (news) => void pending.push(news),
    allowedCallingCodes: ["229"],
  };
  const people = createMemoryNotificationStore(store);
  people.addUser("u1", { displayName: "Awa", email: "awa@exemple.test", pushDevices: 1 });
  people.addUser("u2", { displayName: "Maman", email: MAMAN, phone: MAMAN_PHONE, pushDevices: 1 });
  const pushed: Array<{ to: string } & PushMessage> = [];
  let error: string | null = null;
  const manual = async (userId: string, name: string) =>
    (await addService(deps, { userId, providerCode: "LOYER", fields: { name }, via: "web", schedule: { amount: 50_000, frequency: "monthly", firstDueDate: "2027-01-20" } })).followId;
  await manual("u1", "Maison");
  return {
    deps,
    store,
    people,
    pushed,
    pending,
    manual,
    at: (iso: string) => (now = new Date(iso)),
    breakPush: () => (error = "service de notification injoignable"),
    /** Ce que fait le serveur juste après avoir répondu. Rend les textes envoyés depuis le dernier appel. */
    async deliver() {
      const from = pushed.length;
      const results = [];
      for (const news of pending.splice(0)) {
        results.push(
          await alertPeople(
            {
              services: deps,
              store: people,
              push: async (to, message) => {
                if (error) return { devices: 1, delivered: 0, error };
                pushed.push({ to, ...message });
                return { devices: 1, delivered: 1, error: null };
              },
            },
            news,
          ),
        );
      }
      return { results, lines: pushed.slice(from).map((p) => `${p.to} : ${p.body}`) };
    },
    invite: (extra: Partial<Parameters<typeof inviteContact>[1]> = {}) =>
      inviteContact(deps, { userId: "u1", email: MAMAN, label: "Maman", appAccess: true, via: "web", ...extra }),
    bell: async (userId: string) => (await listInbox(deps, { userId, preferences: {} })).items.map((i) => `${i.title} : ${i.text}`),
    unread: async (userId: string) => (await countNews(deps, { userId, preferences: {} })).unread,
  };
}

describe("partage", () => {
  it("proposé : prévenu tout de suite, sans prénom sur l'écran verrouillé ; puis l'accord revient", async () => {
    const t = await setup();
    await t.invite();
    expect((await t.deliver()).lines).toEqual(["u2 : Un proche veut partager ses factures avec vous."]);
    expect(t.pushed[0]).toMatchObject({ title: "Kpoda", path: "/accueil" });

    const [offer] = await listShareOffers(t.deps, { userId: "u2" });
    const { shareId } = await answerShareOffer(t.deps, { userId: "u2", offerId: offer!.id, accept: true, via: "web" });
    expect((await t.deliver()).lines).toEqual(["u1 : Un proche a accepté votre partage."]);

    // Partage en retour : Awa est prévenue à son tour.
    await t.manual("u2", "Chez maman");
    await shareBack(t.deps, { userId: "u2", shareId, services: "all", via: "web" });
    expect((await t.deliver()).lines).toEqual(["u1 : Un proche veut partager ses factures avec vous."]);
  });

  it("avec les détails (choix dans Réglages) : le prénom et le nombre de services", async () => {
    const t = await setup();
    t.people.users.get("u1")!.pushDetails = true;
    t.people.users.get("u2")!.pushDetails = true;
    await t.invite();
    const [offer] = await listShareOffers(t.deps, { userId: "u2" });
    await answerShareOffer(t.deps, { userId: "u2", offerId: offer!.id, accept: true, via: "web" });
    t.pending.reverse();
    const { lines } = await t.deliver();
    expect(lines).toContain("u1 : Maman a accepté votre partage.");
    const u = await setup();
    u.people.users.get("u2")!.pushDetails = true;
    await u.invite();
    expect((await u.deliver()).lines).toEqual(["u2 : Awa veut partager 1 service avec vous. À vous d'accepter."]);
  });

  it("refusé, puis quitté : dans la cloche seulement", async () => {
    const t = await setup();
    await t.invite();
    await t.deliver();
    const [offer] = await listShareOffers(t.deps, { userId: "u2" });
    await answerShareOffer(t.deps, { userId: "u2", offerId: offer!.id, accept: false, via: "web" });
    expect((await t.deliver()).lines).toEqual([]);
    expect(await t.bell("u1")).toEqual(["Maman : N'a pas voulu voir vos services dans son compte"]);

    const u = await setup();
    await u.invite();
    const [again] = await listShareOffers(u.deps, { userId: "u2" });
    await answerShareOffer(u.deps, { userId: "u2", offerId: again!.id, accept: true, via: "web" });
    await u.deliver();
    const [share] = await listReceivedShares(u.deps, { userId: "u2" });
    await leaveShare(u.deps, { userId: "u2", shareId: share!.id, via: "web" });
    expect((await u.deliver()).lines).toEqual([]);
    expect(await u.bell("u1")).toEqual(["Maman : A quitté le partage : ne voit plus vos services"]);
  });

  it("accès ouvert plus tard : prévenu à ce moment-là ; en boucle, deux fois par jour au plus", async () => {
    const t = await setup();
    const { id } = await t.invite({ appAccess: false });
    expect((await t.deliver()).lines).toEqual(["u2 : Quelqu'un vous a ajouté à ses proches."]);
    let count = 0;
    for (let i = 0; i < 4; i += 1) {
      await setContactAccess(t.deps, { userId: "u1", personId: id, appAccess: true, via: "web" });
      count += (await t.deliver()).lines.length;
      await setContactAccess(t.deps, { userId: "u1", personId: id, appAccess: false, via: "web" });
    }
    expect(count).toBe(1);
  });
});

describe("proches", () => {
  it("ajouté sans partage : prévenu, et dans sa cloche ; une seule fois même avec email et numéro", async () => {
    const t = await setup();
    const { id } = await t.invite({ phone: MAMAN_PHONE, appAccess: false });
    expect((await t.deliver()).lines).toEqual(["u2 : Quelqu'un vous a ajouté à ses proches."]);
    expect(await t.bell("u2")).toEqual(["Awa : Vous a ajouté à ses proches, pour vous envoyer ses rappels de factures"]);
    expect(await t.unread("u2")).toBe(1);
    await markInboxSeen(t.deps, { userId: "u2", upTo: t.deps.now() });
    expect(await t.unread("u2")).toBe(0);
    await removeContact(t.deps, { userId: "u1", personId: id, via: "web" });
    expect(await t.bell("u2")).toEqual([]);
  });

  it("partage proposé : une seule ligne dans la cloche, pas deux", async () => {
    const t = await setup();
    await t.invite();
    expect(await t.bell("u2")).toEqual(["Awa : Partage 1 service avec vous : à vous d'accepter ou de refuser"]);
    const [offer] = await listShareOffers(t.deps, { userId: "u2" });
    await answerShareOffer(t.deps, { userId: "u2", offerId: offer!.id, accept: true, via: "web" });
    expect(await t.bell("u2")).toEqual([]);
    expect(await t.bell("u1")).toEqual(["Maman : A accepté : voit les services que vous partagez"]);
  });

  it("rappels acceptés sur WhatsApp : notification ; STOP ou « Ne plus recevoir » : cloche seulement", async () => {
    const t = await setup();
    const contact = await t.invite({ email: null, phone: MAMAN_PHONE, appAccess: false });
    await t.deliver();
    await answerContactInvitation(t.deps, { contactId: contact.whatsapp!.id, senderPhone: MAMAN_PHONE, accept: true });
    expect((await t.deliver()).lines).toEqual(["u1 : Un proche a accepté de recevoir vos rappels."]);
    expect(await t.bell("u1")).toEqual(["Maman : A accepté de recevoir vos rappels"]);
    t.at("2026-12-15T10:00:00Z");
    await stopContact(t.deps, { senderPhone: MAMAN_PHONE });
    expect((await t.deliver()).lines).toEqual([]);
    expect(await t.bell("u1")).toEqual(["Maman : Ne souhaite plus recevoir vos rappels"]);

    const u = await setup();
    const byEmail = await u.invite({ appAccess: false });
    await unsubscribeContact(u.deps, { token: contactUnsubscribeToken(u.deps.crypto, byEmail.email!.id) });
    expect(await u.bell("u1")).toEqual(["Maman : Ne souhaite plus recevoir vos rappels"]);
    // La personne qui a dit stop n'est plus sollicitée, ni dans sa cloche.
    expect(await u.bell("u2")).toEqual([]);
    expect((await u.deliver()).lines).toEqual([]);
  });

  it("sans compte, sans appareil, compte suspendu ou sa propre adresse : personne à prévenir", async () => {
    const t = await setup();
    await t.invite({ email: "inconnu@exemple.test" });
    await t.invite({ email: "awa@exemple.test" });
    expect((await t.deliver()).results).toEqual([{ sent: 0, failed: 0 }, { sent: 0, failed: 0 }]);
    for (const change of [{ pushDevices: 0 }, { active: false }]) {
      const u = await setup();
      Object.assign(u.people.users.get("u2")!, change);
      await u.invite();
      expect((await u.deliver()).lines).toEqual([]);
    }
  });
});

describe("service client", () => {
  it("réponse : notification même la nuit, vers la page Aide ; et dans la cloche", async () => {
    const t = await setup();
    t.at("2026-12-14T22:00:00Z");
    t.store.supportReplies.set("u2", [{ ticketId: "tic_1", subject: "Ma facture n'est pas à jour", at: t.deps.now() }]);
    t.pending.push({ kind: "support_reply", userId: "u2", ticketId: "tic_1" });
    expect((await t.deliver()).lines).toEqual(["u2 : Le service client vous a répondu."]);
    expect(t.pushed[0]).toMatchObject({ path: "/aide#demandes", tag: "aide-tic_1" });
    const { items } = await listInbox(t.deps, { userId: "u2", preferences: {} });
    expect(items[0]).toMatchObject({ title: "Service client", text: "A répondu à votre demande : Ma facture n'est pas à jour", target: { kind: "support" }, unread: true });
  });
});

describe("quand", () => {
  it("de 20 h à 8 h : rien sur le téléphone, la cloche garde la nouvelle", async () => {
    const t = await setup();
    t.at("2026-12-14T19:30:00Z"); // 20 h 30 au Bénin
    await t.invite();
    expect((await t.deliver()).lines).toEqual([]);
    expect(await t.bell("u2")).toHaveLength(1);
  });

  it("panne d'envoi : signalée, sans rien casser", async () => {
    const t = await setup();
    t.breakPush();
    await t.invite();
    expect((await t.deliver()).results).toEqual([{ sent: 0, failed: 1 }]);
  });
});
