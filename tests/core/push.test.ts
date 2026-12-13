/** Notifications sur le téléphone (documentation/pipeline.md, étape 9 quater, partie 3). */
import { describe, expect, it } from "vitest";
import { createMemoryTracker } from "@/core/analytics";
import { produceDailyReminders } from "@/core/automation";
import { createMemoryAutomationStore } from "@/core/automation/memory-store";
import { RateLimitedError, ValidationError } from "@/core/errors";
import { dispatchNotifications, type MessageLine, type MessageSender, PUSH_DISCREET, pushText } from "@/core/notifications";
import { createMemoryNotificationStore } from "@/core/notifications/memory-store";
import type { HttpResult } from "@/core/providers";
import { findProvider } from "@/core/providers/registry";
import {
  disablePush,
  enablePush,
  MAX_PUSH_DEVICES,
  parsePushSubscription,
  type PushDevice,
  type PushMessage,
  pushToUser,
  sendTestPush,
  setPushDetails,
} from "@/core/push";
import { createMemoryPushStore } from "@/core/push/memory-store";
import { createMemoryRateLimitStore } from "@/core/security";
import { addService, type ServiceDeps, unfollowService } from "@/core/use-cases";
import { createMemoryServiceStore } from "@/core/use-cases/memory-store";

const PUBLIC = `BA${"x".repeat(85)}`;
const AUTH = "y".repeat(22);
const subscription = (name: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, publicKey: PUBLIC, auth: AUTH });
const plain = (text: string) => text.replace(/[  ]/gu, " ");

type Outcome = "sent" | "gone" | Error;

function setup(start = "2026-12-07T07:00:00Z") {
  let now = new Date(start);
  const store = createMemoryPushStore();
  const sent: Array<{ device: string; message: PushMessage }> = [];
  const outcomes = new Map<string, Outcome>();
  const transport = {
    async send(device: PushDevice, message: PushMessage) {
      const name = device.endpoint.split("/").at(-1)!;
      const outcome = outcomes.get(name) ?? "sent";
      if (outcome instanceof Error) throw outcome;
      if (outcome === "sent") sent.push({ device: name, message });
      return outcome;
    },
  };
  const { tracker, records } = createMemoryTracker();
  const services = { rateLimits: createMemoryRateLimitStore(), analytics: tracker, now: () => now };
  return {
    deps: { store, transport, services },
    store,
    sent,
    outcomes,
    records,
    at: (iso: string) => void (now = new Date(iso)),
    now: () => now,
    advance: (ms: number) => void (now = new Date(now.getTime() + ms)),
  };
}

describe("abonner un appareil", () => {
  it("n'accepte que les services des navigateurs, en https, sans port ni identifiant", () => {
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) {
      expect(parsePushSubscription({ endpoint, publicKey: PUBLIC, auth: AUTH }).endpoint).toBe(endpoint);
    }
    for (const endpoint of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com:8443/abc",
      "https://moi:secret@fcm.googleapis.com/abc",
      "https://fcm.googleapis.com.pirate.example/abc",
      "https://pirate.example/fcm.googleapis.com",
      "https://pushapple.com/abc",
      "https://xpush.apple.com/abc",
      "https://localhost/abc",
      "https://169.254.169.254/latest/meta-data",
      "pas une adresse",
      `https://fcm.googleapis.com/${"a".repeat(1100)}`,
    ]) {
      expect(() => parsePushSubscription({ endpoint, publicKey: PUBLIC, auth: AUTH }), endpoint).toThrow(ValidationError);
    }
  });

  it("refuse des clés mal formées, ou autre chose qu'un abonnement", () => {
    const ok = subscription("a");
    for (const input of [null, "x", 3, {}, { ...ok, publicKey: "" }, { ...ok, publicKey: `A${PUBLIC.slice(1)}` }, { ...ok, auth: "court" }, { ...ok, auth: `${AUTH}=` }, { ...ok, endpoint: 1 }]) {
      expect(() => parsePushSubscription(input)).toThrow(ValidationError);
    }
  });

  it("une connexion = un appareil ; une autre personne sur le même appareil prend sa place", async () => {
    const t = setup();
    await enablePush(t.deps, { userId: "awa", sessionId: "s1", subscription: subscription("tel") });
    await enablePush(t.deps, { userId: "awa", sessionId: "s1", subscription: subscription("tel-nouveau") });
    expect((await t.store.listForUser("awa")).map((d) => d.endpoint)).toEqual([subscription("tel-nouveau").endpoint]);

    await enablePush(t.deps, { userId: "koffi", sessionId: "s2", subscription: subscription("tel-nouveau") });
    expect(await t.store.listForUser("awa")).toEqual([]);
    expect(await t.store.listForUser("koffi")).toHaveLength(1);
    expect(t.records.every((r) => r.name === "settings.updated" && !JSON.stringify(r).includes("fcm"))).toBe(true);
  });

  it(`au plus ${MAX_PUSH_DEVICES} appareils : le plus ancien laisse sa place`, async () => {
    const t = setup();
    for (let i = 0; i <= MAX_PUSH_DEVICES; i += 1) {
      await enablePush(t.deps, { userId: "awa", sessionId: `s${i}`, subscription: subscription(`tel${i}`) });
      t.advance(1000);
    }
    const left = (await t.store.listForUser("awa")).map((d) => d.endpoint);
    expect(left).toHaveLength(MAX_PUSH_DEVICES);
    expect(left).not.toContain(subscription("tel0").endpoint);
  });

  it("couper n'agit que sur l'appareil de cette connexion", async () => {
    const t = setup();
    await enablePush(t.deps, { userId: "awa", sessionId: "s1", subscription: subscription("tel") });
    await enablePush(t.deps, { userId: "awa", sessionId: "s2", subscription: subscription("ordi") });
    await disablePush(t.deps, { userId: "awa", sessionId: "s1" });
    expect((await t.store.listForUser("awa")).map((d) => d.endpoint)).toEqual([subscription("ordi").endpoint]);
  });

  it("détails : un choix de la personne", async () => {
    const t = setup();
    await setPushDetails(t.deps, { userId: "awa", details: true });
    expect(t.store.details.get("awa")).toBe(true);
  });
});

describe("« M'envoyer un essai »", () => {
  it("sur cet appareil seulement, 5 fois par heure au plus", async () => {
    const t = setup();
    await enablePush(t.deps, { userId: "awa", sessionId: "s1", subscription: subscription("tel") });
    await enablePush(t.deps, { userId: "awa", sessionId: "s2", subscription: subscription("ordi") });
    for (let i = 0; i < 5; i += 1) await sendTestPush(t.deps, { userId: "awa", sessionId: "s1" });
    expect(t.sent.map((s) => s.device)).toEqual(["tel", "tel", "tel", "tel", "tel"]);
    await expect(sendTestPush(t.deps, { userId: "awa", sessionId: "s1" })).rejects.toThrow(RateLimitedError);
  });

  it("dit ce qui ne va pas : pas activé, plus valable, ou service injoignable", async () => {
    const t = setup();
    await expect(sendTestPush(t.deps, { userId: "awa", sessionId: "s1" })).rejects.toThrow(/Activez d'abord/);
    await enablePush(t.deps, { userId: "awa", sessionId: "s1", subscription: subscription("tel") });
    t.outcomes.set("tel", new Error("service de notification injoignable"));
    await expect(sendTestPush(t.deps, { userId: "awa", sessionId: "s1" })).rejects.toThrow(/n'est pas parti/);
    expect(t.store.devices.size).toBe(1);
    t.outcomes.set("tel", "gone");
    await expect(sendTestPush(t.deps, { userId: "awa", sessionId: "s1" })).rejects.toThrow(/Activez-les à nouveau/);
    expect(t.store.devices.size).toBe(0);
  });
});

describe("texte de la notification", () => {
  const now = new Date("2026-12-07T07:00:00Z");
  const line = (over: Partial<MessageLine> = {}): MessageLine => ({
    type: "due_soon",
    dueType: "BILL",
    serviceName: "Maison",
    amount: 6354,
    balance: 6354,
    dueDate: new Date("2026-12-10T00:00:00Z"),
    payUrl: "https://kpoda.test/p/jeton",
    ...over,
  });

  it("discret par défaut : ni service, ni montant, ni date, ni nom", () => {
    const text = (lines: MessageLine[], summary: Parameters<typeof pushText>[0]["summary"] = null) => pushText({ details: false, summary, lines, now });
    expect(text([line()])).toBe("1 facture à regarder.");
    expect(text([line(), line({ type: "overdue", sharedBy: "Awa" }), line({ type: "settled" })])).toBe("2 factures à regarder.");
    expect(text([line({ type: "expired", dueType: "RENEWAL" })])).toBe("1 facture à regarder.");
    expect(text([line({ type: "settled" })])).toBe("Bonne nouvelle pour vos factures.");
    expect(text([line()], { total: 6354, items: [{ serviceName: "Maison", amount: 6354, dueDate: null }] })).toBe("Votre point du mois est prêt.");
  });

  it("avec les détails : 3 lignes au plus, le plus urgent d'abord, sans lien ni étoiles", () => {
    const text = plain(
      pushText({ details: true, summary: null, now, lines: [line(), line({ type: "settled", serviceName: "Eau" }), line({ type: "overdue", serviceName: "Loyer" }), line({ serviceName: "Bureau" })] }),
    );
    expect(text.split("\n")).toEqual([
      "⚠️ Loyer : 6 354 FCFA en retard (date limite : 10/12/2026).",
      "🔔 Maison : 6 354 FCFA à payer avant le 10/12/2026 (dans 3 jours).",
      "🔔 Bureau : 6 354 FCFA à payer avant le 10/12/2026 (dans 3 jours).",
      "… et 1 autre(s)",
    ]);
    const summary = { total: 12000, items: [{ serviceName: "Maison", amount: 12000, dueDate: null }] };
    expect(plain(pushText({ details: true, summary, now, lines: [] }))).toBe("📊 Votre point du mois : 12 000 FCFA à payer (1 facture).");
    expect(pushText({ details: true, summary: { total: 0, items: [] }, now, lines: [] })).toBe("📊 Votre point du mois : rien à payer.");
  });
});

describe("envoi avec les rappels", () => {
  const REF = "123456789012AB";
  const EMAIL = "awa@exemple.bj";

  /** Une facture SONEB (6 354 FCFA avant le 10/12) ; son rappel est prêt le 7 à 7 h 30, pour 8 h. */
  async function ready(options: { email?: string | null; devices?: string[]; details?: boolean } = {}) {
    const t = setup("2026-12-06T10:00:00Z");
    const body = { result: [{ piecab: "FE800000000001", refeab: REF, periab: 202611, montab: 6354, soldab: 6354, dtliab: 20261210, nomaab: "TESTEUR", codrab: "001" }] };
    const result: HttpResult = { status: 200, contentType: "application/json", body: JSON.stringify(body) };
    const memory = createMemoryServiceStore();
    let tokens = 0;
    const services: ServiceDeps = {
      ...t.deps.services,
      store: memory,
      crypto: { index: (d, v) => `${d}|${v}`, randomToken: () => `jeton${++tokens}`, tokenHash: (v) => `sha|${v}` },
      audit: { append: async () => undefined },
      providerContext: () => ({ http: async () => result, now: t.now }),
      findProvider,
      allowedCallingCodes: ["229"],
    };
    const notifications = createMemoryNotificationStore(memory);
    const user = notifications.addUser("u1", { email: options.email === undefined ? EMAIL : options.email, displayName: "Awa", reminderHour: 8, pushDetails: options.details ?? false });
    const emails: string[] = [];
    const sender: MessageSender = { sendText: async () => undefined, sendButtons: async () => undefined };
    const deps = {
      store: notifications,
      services,
      sender,
      whatsappEnabled: false,
      emailSender: { sendNotification: async (to: string) => void emails.push(to) },
      appUrl: "https://kpoda.test",
      push: async (userId: string, message: PushMessage, at: Date) => {
        const delivery = await pushToUser(t.deps, userId, message, at);
        user.pushDevices = (await t.store.listForUser(userId)).length;
        return delivery;
      },
    };
    const added = await addService(services, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: "Maison", via: "web" });
    for (const name of options.devices ?? ["tel"]) await enablePush(t.deps, { userId: "u1", sessionId: `s-${name}`, subscription: subscription(name) });
    user.pushDevices = t.store.devices.size;
    t.at("2026-12-07T06:30:00Z");
    await produceDailyReminders({ store: createMemoryAutomationStore(memory), services });
    t.at("2026-12-07T07:00:00Z");
    return { ...t, deps, services, notifications, user, emails, added };
  }

  it("en plus de l'email, sur chaque appareil, une seule fois, sans rien de personnel", async () => {
    const t = await ready({ devices: ["tel", "ordi"] });
    await dispatchNotifications(t.deps);
    await dispatchNotifications(t.deps);
    expect(t.emails).toEqual([EMAIL]);
    expect(t.sent.map((s) => s.device).sort()).toEqual(["ordi", "tel"]);
    const { message } = t.sent[0]!;
    expect(message).toMatchObject({ title: "Kpoda", body: "1 facture à regarder.", path: "/notifications" });
    expect(JSON.stringify(message)).not.toMatch(/Maison|6.354|Awa|http|TESTEUR/u);
    expect(t.notifications.notifications.map((n) => [n.channel, n.status])).toEqual([["email", "sent"], ["push", "sent"]]);
    expect([...t.notifications.deliveries.values()].map((d) => d.outcome)).toEqual(["sent"]);
    expect([...t.store.devices.values()].every((d) => d.lastSentAt !== null)).toBe(true);
  });

  it("seul moyen choisi : la personne est prévenue ; jamais avant son heure", async () => {
    const t = await ready({ email: null });
    t.at("2026-12-07T05:00:00Z"); // 6 h
    await dispatchNotifications(t.deps);
    expect(t.sent).toEqual([]);
    t.at("2026-12-07T07:00:00Z");
    await dispatchNotifications(t.deps);
    expect(t.sent).toHaveLength(1);
  });

  it("respecte les mêmes choix que les autres messages", async () => {
    const t = await ready();
    t.user.notifications = { due_soon: false };
    await dispatchNotifications(t.deps);
    expect(t.sent).toEqual([]);
  });

  it("détails affichés seulement pour qui les a choisis", async () => {
    const t = await ready({ details: true });
    await dispatchNotifications(t.deps);
    expect(plain(t.sent[0]!.message.body)).toBe("🔔 Maison : 6 354 FCFA à payer avant le 10/12/2026 (dans 3 jours).");
  });

  it("un appareil disparu n'empêche pas l'autre, et n'est plus essayé", async () => {
    const t = await ready({ devices: ["vieux", "tel"] });
    t.outcomes.set("vieux", "gone");
    await dispatchNotifications(t.deps);
    expect(t.sent.map((s) => s.device)).toEqual(["tel"]);
    expect([...t.store.devices.values()].map((d) => d.sessionId)).toEqual(["s-tel"]);
  });

  it("échec passager : réessayé, en texte discret si les détails ont été refusés entre-temps", async () => {
    const t = await ready({ details: true });
    t.outcomes.set("tel", new Error("service de notification injoignable"));
    await dispatchNotifications(t.deps);
    expect(t.notifications.notifications.at(-1)).toMatchObject({ channel: "push", status: "failed", error: "service de notification injoignable" });
    t.outcomes.clear();
    t.user.pushDetails = false;
    t.advance(15 * 60_000);
    await dispatchNotifications(t.deps);
    expect(t.sent.map((s) => s.message.body)).toEqual([PUSH_DISCREET]);
    expect(t.emails).toHaveLength(1);
  });

  it("déconnecté, ou service supprimé, avant le réessai : plus rien ne part", async () => {
    for (const change of ["device", "service"] as const) {
      const t = await ready();
      t.outcomes.set("tel", new Error("service de notification injoignable"));
      await dispatchNotifications(t.deps);
      t.outcomes.clear();
      if (change === "device") t.user.pushDevices = 0;
      else await unfollowService(t.services, { userId: "u1", followId: t.added.followId, via: "web" });
      t.advance(15 * 60_000);
      await dispatchNotifications(t.deps);
      expect(t.sent, change).toEqual([]);
    }
  });
});
