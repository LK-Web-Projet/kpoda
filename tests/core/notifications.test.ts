/**
 * Étape 7 – Automatisation (documentation/pipeline.md) : « sur 7 jours simulés, chaque échéance
 * déclenche le bon rappel, une seule fois ».
 *
 * Tout tourne en mémoire, au quart d'heure près, avec les vrais moteurs et les vrais fournisseurs
 * du registre (SONEB et LOYER), réponses HTTP simulées. Chaque quart d'heure, les tâches du
 * worker passent DEUX fois (comme si une tâche était relancée) : rien ne doit partir en double.
 */
import { describe, expect, it } from "vitest";
import { createMemoryTracker } from "@/core/analytics";
import {
  accountsDueForSync,
  generateManualDues,
  produceDailyReminders,
  providerAlerts,
  RETENTION,
  retentionCutoffs,
  securityAlerts,
} from "@/core/automation";
import { createMemoryAutomationStore } from "@/core/automation/memory-store";
import { localParts } from "@/core/format";
import {
  dispatchNotifications,
  eventLine,
  isSummaryDue,
  type MessageSender,
  preferenceFor,
  sendContactInvitations,
  STALE_AFTER_MS,
  windowFor,
} from "@/core/notifications";
import { createMemoryNotificationStore } from "@/core/notifications/memory-store";
import type { HttpResult } from "@/core/providers";
import { findProvider } from "@/core/providers/registry";
import { createMemoryRateLimitStore } from "@/core/security";
import { addService, answerContactInvitation, inviteContact, markDuePaid, type ServiceDeps, syncAccount, updateFollow } from "@/core/use-cases";
import { createMemoryServiceStore } from "@/core/use-cases/memory-store";

const REF = "123456789012AB";
const U1_PHONE = "+2290197000001";
const U2_PHONE = "+2290197000002";
const PROCHE = "+2290197000099";

/** Facture au format SONEB. */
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

type Sent = { to: string; body: string; at: Date; buttons: readonly { id: string; title: string }[] };

function setup(start: string) {
  let now = new Date(start);
  let next: HttpResult = ok();
  let failNext = 0;
  const services = createMemoryServiceStore();
  const { tracker, records } = createMemoryTracker();
  let tokens = 0;
  const deps: ServiceDeps = {
    store: services,
    crypto: {
      index: (domain, value) => `${domain}|${value}`,
      randomToken: () => `jeton${String(++tokens).padStart(10, "0")}`,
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
  const sent: Sent[] = [];
  const sender: MessageSender = {
    async sendText(to, body) {
      if (failNext > 0) {
        failNext -= 1;
        throw new Error("WhatsApp : envoi refusé (HTTP 500).");
      }
      sent.push({ to, body, at: now, buttons: [] });
    },
    async sendButtons(to, body, buttons) {
      sent.push({ to, body, at: now, buttons });
    },
  };
  const notifications = createMemoryNotificationStore(services);
  const notificationDeps = { store: notifications, services: deps, sender, appUrl: "https://kpoda.test" };
  const automation = { store: createMemoryAutomationStore(services), services: deps };

  /** Un passage de toutes les tâches du worker à l'heure courante (heure locale du Bénin). */
  async function tick() {
    const { hour, minute } = localParts(now);
    if (hour === 4 && minute === 0) await generateManualDues(automation);
    for (const account of await accountsDueForSync(automation)) await syncAccount(deps, { accountId: account.id, trigger: "schedule" });
    if (hour === 7 && minute === 30) await produceDailyReminders(automation);
    await sendContactInvitations(notificationDeps);
    await dispatchNotifications(notificationDeps);
  }

  return {
    deps,
    services,
    notifications,
    notificationDeps,
    automation,
    sent,
    records,
    tick,
    respond: (result: HttpResult) => void (next = result),
    failSends: (n: number) => void (failNext = n),
    at: (iso: string) => void (now = new Date(iso)),
    now: () => now,
    advance: (ms: number) => void (now = new Date(now.getTime() + ms)),
  };
}

const QUARTER = 15 * 60_000;
/** Les montants ont des espaces insécables (charte) : remplacées par des espaces simples pour comparer. */
const plain = (text: string) => text.replace(/[  ]/gu, " ");
/** « 12-07 08:00 » en heure du Bénin. */
const stamp = (d: Date) => {
  const p = localParts(d);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`;
};

describe("7 jours simulés : chaque échéance déclenche le bon rappel, une seule fois", () => {
  it("envoie chaque rappel à la bonne personne, à son heure, sans doublon", async () => {
    // Samedi 6 décembre 2026, 11 h au Bénin : u1 et u2 ajoutent le même compteur SONEB
    // (facture de 6 354 FCFA à payer avant le 10/12) ; u1 ajoute aussi son loyer (12/12, mensuel).
    const t = setup("2026-12-06T10:00:00Z");
    t.notifications.addUser("u1", { phone: U1_PHONE, displayName: "Awa", reminderHour: 8, reminderDay: 9 });
    t.notifications.addUser("u2", { phone: U2_PHONE, displayName: null, reminderHour: 18, reminderDay: 25 });
    t.respond(ok(bill("FE800000000001", 6354, 20261210)));
    await addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: "Maison", via: "web" });
    await addService(t.deps, {
      userId: "u1",
      providerCode: "LOYER",
      fields: { name: "Loyer Cotonou" },
      label: null,
      via: "web",
      schedule: { amount: 50000, frequency: "monthly", firstDueDate: "2026-12-12" },
    });
    t.advance(5 * 60_000);
    await addService(t.deps, { userId: "u2", providerCode: "SONEB", fields: { reference: REF }, label: "Chez mon frère", via: "web" });
    // u1 ajoute un proche, qui acceptera le lendemain à 9 h.
    const contact = await inviteContact(t.deps, { userId: "u1", phone: PROCHE, label: "Mon épouse", via: "web" });

    // Dimanche 7 décembre, minuit (heure du Bénin) → samedi 13 décembre, 23 h 45 : 672 quarts d'heure.
    t.at("2026-12-06T23:00:00Z");
    const end = new Date("2026-12-13T23:00:00Z").getTime();
    while (t.now().getTime() < end) {
      if (stamp(t.now()) === "12-07 09:00") await answerContactInvitation(t.deps, { contactId: contact.id, senderPhone: PROCHE, accept: true });
      // La facture SONEB est payée en agence le 12 : elle disparaît chez le fournisseur.
      if (stamp(t.now()) === "12-12 00:00") t.respond(ok());
      await t.tick();
      await t.tick(); // tâche relancée : aucun effet de plus
      t.advance(QUARTER);
    }

    const log = (to: string) => t.sent.filter((m) => m.to === to).map((m) => `${stamp(m.at)} ${plain(m.body).split("\n").find((l) => /^(📊|🧾|📅|🔔|⏰|⚠️|↩️|💵|✅|⛔|Bonjour 👋 \*)/u.test(l)) ?? ""}`);

    // u1 : son heure est 8 h, son résumé le 9.
    const u1 = t.sent.filter((m) => m.to === U1_PHONE).map((m) => ({ ...m, body: plain(m.body) }));
    expect(u1.map((m) => stamp(m.at))).toEqual(["12-07 08:00", "12-09 08:00", "12-11 08:00", "12-12 08:00", "12-12 11:00", "12-13 08:00"]);
    expect(u1[0]!.body).toMatch(/🔔 \*Maison\* : 6 354 FCFA à payer avant le 10\/12\/2026 \(dans 3 jours\)\.\n {3}👉 Payer : https:\/\/kpoda\.test\/p\/jeton/u);
    // Le 9 : résumé du mois ET rappel du loyer, dans UN seul message.
    expect(u1[1]!.body).toContain("📊 *Votre point factures – décembre 2026*");
    expect(u1[1]!.body).toMatch(/Total à payer : \*56 354 FCFA\* \(2 factures\)/u);
    expect(u1[1]!.body).toMatch(/🔔 \*Loyer Cotonou\* : 50 000 FCFA à payer avant le 12\/12\/2026 \(dans 3 jours\)\./u);
    expect(u1[2]!.body).toMatch(/⚠️ \*Maison\* : 6 354 FCFA en retard \(date limite : 10\/12\/2026\)\./u);
    expect(u1[3]!.body).toMatch(/⏰ \*Loyer Cotonou\* : 50 000 FCFA à payer aujourd'hui\./u);
    expect(u1[4]!.body).toMatch(/✅ \*Maison\* : facture de 6 354 FCFA réglée\. Merci !/u);
    expect(u1[5]!.body).toMatch(/⚠️ \*Loyer Cotonou\* : 50 000 FCFA en retard/u);
    expect(u1[4]!.body).not.toContain("Payer :"); // rien à payer : pas de lien

    // u2 : même compteur, son heure est 18 h ; il ne suit pas le loyer.
    expect(log(U2_PHONE)).toEqual([
      "12-07 18:00 🔔 *Chez mon frère* : 6 354 FCFA à payer avant le 10/12/2026 (dans 3 jours).",
      "12-11 18:00 ⚠️ *Chez mon frère* : 6 354 FCFA en retard (date limite : 10/12/2026).",
      "12-12 18:00 ✅ *Chez mon frère* : facture de 6 354 FCFA réglée. Merci !",
    ]);

    // Le proche : l'invitation à 8 h le 7 (heures permises), puis les rappels d'u1, sans le résumé.
    const proche = t.sent.filter((m) => m.to === PROCHE);
    expect(proche[0]).toMatchObject({ buttons: [{ id: `contact_invite:oui:${contact.id}` }, { id: `contact_invite:non:${contact.id}` }] });
    expect(stamp(proche[0]!.at)).toBe("12-07 08:00");
    expect(proche[0]!.body).toContain("*Awa* vous a ajouté");
    expect(proche.slice(1).map((m) => stamp(m.at))).toEqual(["12-09 08:00", "12-11 08:00", "12-12 08:00", "12-12 11:00", "12-13 08:00"]);
    expect(proche.slice(1).every((m) => m.body.startsWith("Bonjour 👋 Rappel Kpoda pour *Awa* :") && m.body.includes("Répondez STOP"))).toBe(true);
    expect(proche.some((m) => m.body.includes("point factures"))).toBe(false);

    // Une seule fois : aucune personne n'a reçu deux fois le même événement.
    const perUserEvent = new Map<string, number>();
    for (const n of t.notifications.notifications.filter((x) => x.contactId === null)) {
      for (const id of n.payload.eventIds) perUserEvent.set(`${n.userId}:${id}`, (perUserEvent.get(`${n.userId}:${id}`) ?? 0) + 1);
    }
    expect([...perUserEvent.values()].every((count) => count === 1)).toBe(true);

    // Jamais de message hors du créneau de la personne.
    for (const m of t.sent) {
      const { hour } = localParts(m.at);
      expect(hour).toBeGreaterThanOrEqual(m.to === U2_PHONE ? 18 : 8);
      expect(hour).toBeLessThan(20);
    }
    // Jamais de référence abonné ni de nom de titulaire dans un message.
    expect(t.sent.some((m) => m.body.includes(REF) || m.body.includes("TESTEUR"))).toBe(false);
    // Tous les événements sont traités : plus rien en attente.
    expect(await t.notifications.listPendingEvents(100)).toEqual([]);
    expect(t.records.filter((r) => r.name === "reminder.sent")).toHaveLength(u1.length + 3 + 5);
  }, 60_000); // 672 quarts d'heure : plus long que le délai par défaut quand tous les tests tournent ensemble
});

describe("décisions d'envoi", () => {
  async function oneService(options: { hour?: number; start?: string } = {}) {
    const t = setup(options.start ?? "2026-12-06T10:00:00Z");
    t.notifications.addUser("u1", { phone: U1_PHONE, reminderHour: options.hour ?? 8 });
    t.respond(ok(bill("FE800000000001", 6354, 20261210)));
    const added = await addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: null, via: "web" });
    return { t, added };
  }

  it("ne prévient pas de ce que la personne vient de voir en ajoutant le service", async () => {
    const { t } = await oneService();
    await t.tick();
    expect(t.sent).toEqual([]);
    expect(await t.notifications.listPendingEvents(10)).toEqual([]);
  });

  it("une nouvelle facture arrivée à 6 h part à l'heure choisie ; après 20 h, elle attend le lendemain", async () => {
    const { t } = await oneService({ hour: 9 });
    t.at("2026-12-07T05:00:00Z"); // 6 h
    t.respond(ok(bill("FE800000000001", 6354, 20261210), bill("FE800000000002", 1200, 20261230)));
    await syncAccount(t.deps, { accountId: [...t.services.accounts.keys()][0]!, trigger: "schedule" });
    await t.tick();
    expect(t.sent).toEqual([]);
    t.at("2026-12-07T08:00:00Z"); // 9 h
    await t.tick();
    expect(t.sent).toHaveLength(1);
    expect(plain(t.sent[0]!.body)).toMatch(/🧾 \*SONEB\* : nouvelle facture de 1 200 FCFA, à payer avant le 30\/12\/2026\./u);

    t.at("2026-12-07T19:30:00Z"); // 20 h 30
    t.respond(ok(bill("FE800000000001", 6354, 20261210), bill("FE800000000002", 1200, 20261230), bill("FE800000000003", 900, 20270105)));
    await syncAccount(t.deps, { accountId: [...t.services.accounts.keys()][0]!, trigger: "schedule" });
    await t.tick();
    expect(t.sent).toHaveLength(1);
    t.at("2026-12-08T07:45:00Z"); // 8 h 45 : pas encore 9 h
    await t.tick();
    expect(t.sent).toHaveLength(1);
    t.at("2026-12-08T08:00:00Z");
    await t.tick();
    expect(t.sent).toHaveLength(2);
  });

  it("respecte les réglages : type de message désactivé, service coupé, « J'ai payé » de la personne", async () => {
    const { t, added } = await oneService();
    t.notifications.users.get("u1")!.notifications = { due_soon: false };
    t.at("2026-12-07T06:30:00Z");
    await produceDailyReminders(t.automation);
    t.at("2026-12-07T07:00:00Z");
    await t.tick();
    expect(t.sent).toEqual([]);
    expect([...t.notifications.deliveries.values()].map((d) => d.outcome)).toEqual(["preference"]);

    t.notifications.users.get("u1")!.notifications = {};
    await updateFollow(t.deps, { userId: "u1", followId: added.followId, muted: true, via: "web" });
    t.at("2026-12-11T06:30:00Z");
    await produceDailyReminders(t.automation);
    t.at("2026-12-11T07:00:00Z");
    await t.tick();
    expect(t.sent).toEqual([]);
    expect([...t.notifications.deliveries.values()].map((d) => d.outcome)).toEqual(["preference", "muted"]);

    await updateFollow(t.deps, { userId: "u1", followId: added.followId, muted: false, via: "web" });
    const due = [...t.services.dues.values()][0]!;
    await markDuePaid(t.deps, { userId: "u1", dueId: due.id, via: "web" });
    await t.tick();
    expect(t.sent).toEqual([]);
    expect([...t.notifications.deliveries.values()].map((d) => d.outcome)).toEqual(["preference", "muted", "self"]);
  });

  it("n'envoie pas un rappel périmé après une longue panne, ni un rappel d'une facture déjà réglée", async () => {
    const { t } = await oneService();
    t.at("2026-12-07T06:30:00Z");
    await produceDailyReminders(t.automation);
    t.at(new Date(new Date("2026-12-07T06:30:00Z").getTime() + STALE_AFTER_MS + QUARTER).toISOString());
    await t.tick();
    expect(t.sent.filter((m) => m.body.includes("🔔"))).toEqual([]);
    expect([...t.notifications.deliveries.values()][0]?.outcome).toBe("stale");
  });

  it("réessaie un envoi en échec au passage suivant, 3 fois au plus", async () => {
    const { t } = await oneService();
    t.at("2026-12-07T06:30:00Z");
    await produceDailyReminders(t.automation);
    t.at("2026-12-07T07:00:00Z");
    t.failSends(1);
    await t.tick();
    expect(t.sent).toEqual([]);
    expect(t.notifications.notifications[0]).toMatchObject({ status: "failed", attempts: 1 });
    t.advance(QUARTER);
    await t.tick();
    expect(t.sent).toHaveLength(1);
    expect(t.notifications.notifications[0]).toMatchObject({ status: "sent", attempts: 2 });

    t.notifications.notifications[0]!.status = "failed";
    t.notifications.notifications[0]!.attempts = 3;
    t.advance(QUARTER);
    await t.tick();
    expect(t.sent).toHaveLength(1);
  });

  it("une personne sans numéro vérifié ni destinataire : l'événement est traité, rien n'est envoyé", async () => {
    const { t } = await oneService();
    t.notifications.users.get("u1")!.phone = null;
    t.at("2026-12-07T06:30:00Z");
    await produceDailyReminders(t.automation);
    t.at("2026-12-07T07:00:00Z");
    await t.tick();
    expect(t.sent).toEqual([]);
    expect([...t.notifications.deliveries.values()][0]?.outcome).toBe("no_channel");
    expect(await t.notifications.listPendingEvents(10)).toEqual([]);
  });

  it("le résumé du mois : une fois, le jour choisi à l'heure choisie, rattrapé 2 jours au plus", async () => {
    const t = setup("2026-12-20T06:45:00Z"); // 7 h 45
    t.notifications.addUser("u1", { phone: U1_PHONE, reminderHour: 8, reminderDay: 20 });
    t.respond(ok(bill("FE800000000001", 6354, 20261230)));
    await addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: null, via: "web" });
    await t.tick();
    expect(t.sent).toEqual([]);
    t.at("2026-12-20T07:00:00Z");
    await t.tick();
    await t.tick();
    t.at("2026-12-21T07:00:00Z");
    await t.tick();
    expect(t.sent).toHaveLength(1);
    expect(plain(t.sent[0]!.body)).toContain("Total à payer : *6 354 FCFA* (1 facture)");

    expect(isSummaryDue(new Date("2026-12-22T07:00:00Z"), 20, 8)).toBe(true);
    expect(isSummaryDue(new Date("2026-12-23T07:00:00Z"), 20, 8)).toBe(false);
    expect(isSummaryDue(new Date("2026-12-20T06:59:00Z"), 20, 8)).toBe(false);
  });
});

describe("invitations des destinataires", () => {
  it("part une seule fois, entre 8 h et 20 h", async () => {
    const t = setup("2026-12-06T21:00:00Z"); // 22 h
    t.notifications.addUser("u1", { phone: U1_PHONE, displayName: null });
    await inviteContact(t.deps, { userId: "u1", phone: PROCHE, label: null, via: "web" });
    await sendContactInvitations(t.notificationDeps);
    expect(t.sent).toEqual([]);
    t.at("2026-12-07T07:00:00Z");
    await sendContactInvitations(t.notificationDeps);
    await sendContactInvitations(t.notificationDeps);
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]!.body).toContain("Un de vos proches vous a ajouté");
  });
});

describe("créneaux et types de messages", () => {
  it("heure choisie jusqu'à 20 h ; au moins une heure", () => {
    expect(windowFor(8)).toEqual({ start: 8, end: 20 });
    expect(windowFor(6)).toEqual({ start: 6, end: 20 });
    expect(windowFor(21)).toEqual({ start: 21, end: 22 });
  });

  it("chaque événement dépend d'un réglage", () => {
    expect(preferenceFor("appeared", "BILL")).toBe("new_due");
    expect(preferenceFor("due_soon", "BILL")).toBe("due_soon");
    expect(preferenceFor("due_soon", "RENEWAL")).toBe("expiring");
    expect(preferenceFor("settled", "BILL")).toBe("settled");
    expect(preferenceFor("expired", "RENEWAL")).toBe("expiring");
  });

  it("texte d'une ligne sans montant ni date", () => {
    const line = eventLine(
      { type: "appeared", dueType: "BILL", serviceName: "SBEE", amount: null, balance: null, dueDate: null, payUrl: null },
      new Date("2026-12-07T08:00:00Z"),
    );
    expect(line).toBe("🧾 *SBEE* : nouvelle facture.");
  });
});

describe("tâches quotidiennes et surveillance", () => {
  it("ne synchronise que les comptes automatiques suivis et dus", async () => {
    const t = setup("2026-12-06T10:00:00Z");
    t.respond(ok(bill("FE800000000001", 6354, 20261210)));
    await addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: null, via: "web" });
    await addService(t.deps, {
      userId: "u1",
      providerCode: "LOYER",
      fields: { name: "Loyer" },
      label: null,
      via: "web",
      schedule: { amount: 1000, frequency: "monthly", firstDueDate: "2026-12-20" },
    });
    expect(await accountsDueForSync(t.automation)).toEqual([]);
    t.at("2026-12-07T10:00:00Z");
    expect((await accountsDueForSync(t.automation)).map((a) => a.providerCode)).toEqual(["SONEB"]);
    expect((await generateManualDues(t.automation)).processed).toBe(1);
  });

  it("durées de conservation", () => {
    const now = new Date("2026-12-07T00:00:00Z");
    const cutoffs = retentionCutoffs(now);
    expect(cutoffs.authTokensMs.toISOString()).toBe("2026-12-06T00:00:00.000Z");
    expect(now.getTime() - cutoffs.messageContentMs.getTime()).toBe(RETENTION.messageContentMs);
  });

  it("alerte au-delà des seuils seulement", () => {
    expect(securityAlerts({ "security.otp_failed": 29 })).toEqual([]);
    expect(securityAlerts({ "security.otp_failed": 30, "security.webhook_signature_invalid": 12 }).map((a) => a.key)).toEqual([
      "security.webhook_signature_invalid",
      "security.otp_failed",
    ]);
    expect(providerAlerts([{ providerCode: "SBEE", total: 4, failed: 4 }])).toEqual([]);
    expect(providerAlerts([{ providerCode: "SBEE", total: 10, failed: 3 }]).map((a) => a.key)).toEqual(["provider:SBEE"]);
  });
});
