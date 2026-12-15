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
import { diffSubscription, type LocalDue, readSubscriptionState, reminderFor } from "@/core/engines";
import { RateLimitedError } from "@/core/errors";
import { formatFcfa, localParts } from "@/core/format";
import { notificationHtml, notificationPlainText } from "@/channels/email/render";
import { summaryReportHtml } from "@/channels/email/summary";
import {
  applyDeliveryStatuses,
  buildSummaryReport,
  dispatchNotifications,
  summaryReportText,
  type EmailNotificationSender,
  emailSubject,
  eventLine,
  followSwitchFor,
  isSummaryDue,
  type MessageSender,
  notificationDetail,
  preferenceFor,
  reminderTemplate,
  sendContactInvitations,
  sendSummaryEmailNow,
  STALE_AFTER_MS,
  type TemplateMessage,
  templateParam,
  userChannelsFor,
  windowFor,
} from "@/core/notifications";
import { createMemoryNotificationStore } from "@/core/notifications/memory-store";
import type { HttpResult } from "@/core/providers";
import { findProvider } from "@/core/providers/registry";
import { createMemoryRateLimitStore } from "@/core/security";
import {
  addService,
  answerContactInvitation,
  inviteContact,
  markDuePaid,
  type ServiceDeps,
  setContactServices,
  syncAccount,
  unfollowService,
  unsubscribeContact,
  updateFollow,
} from "@/core/use-cases";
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
      return undefined;
    },
    async sendButtons(to, body, buttons) {
      sent.push({ to, body, at: now, buttons });
      return undefined;
    },
  };
  const emails: Array<{ to: string; subject: string; text: string; unsubscribeUrl?: string; at: Date }> = [];
  let failEmails = 0;
  const emailSender: EmailNotificationSender = {
    async sendNotification(to, message) {
      if (failEmails > 0) {
        failEmails -= 1;
        throw new Error("Brevo : envoi refusé (HTTP 500).");
      }
      emails.push({ to, ...message, at: now });
    },
  };
  let whatsappEnabled = true;
  const notifications = createMemoryNotificationStore(services);
  const notificationDeps = {
    store: notifications,
    services: deps,
    sender,
    emailSender,
    get whatsappEnabled() {
      return whatsappEnabled;
    },
    appUrl: "https://kpoda.test",
  };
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
    emails,
    records,
    tick,
    respond: (result: HttpResult) => void (next = result),
    failSends: (n: number) => void (failNext = n),
    failEmails: (n: number) => void (failEmails = n),
    pauseWhatsApp: () => void (whatsappEnabled = false),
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
      if (stamp(t.now()) === "12-07 09:00") await answerContactInvitation(t.deps, { contactId: contact.whatsapp!.id, senderPhone: PROCHE, accept: true });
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
    expect(line).toBe("🧾 *SBEE* : nouvelle facture. Date limite pas encore communiquée : nous la vérifions chaque jour.");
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
    expect(providerAlerts([{ providerCode: "SBEE", total: 4, failed: 4, warned: 0 }])).toEqual([]);
    expect(providerAlerts([{ providerCode: "SBEE", total: 10, failed: 3, warned: 0 }]).map((a) => a.key)).toEqual(["provider:SBEE"]);
    // Dates illisibles en nombre : les clients ne sont pas bloqués, mais l'équipe est prévenue.
    expect(providerAlerts([{ providerCode: "SONEB", total: 10, failed: 0, warned: 3 }]).map((a) => a.key)).toEqual(["format:SONEB"]);
    expect(providerAlerts([{ providerCode: "SONEB", total: 10, failed: 0, warned: 2 }])).toEqual([]);
  });
});

// ───────────────────────────── Étape 7 bis : abonnements (CanalBox) et cases par service ─────────────────────────────

const BOX = "AB12cd34";
/** Page de réabonnement CanalBox (structure réelle, données fictives). */
const canalBoxPage = (endDate: string, status = "Active"): HttpResult => ({
  status: 200,
  contentType: "text/html",
  body: `<!DOCTYPE html><html><head><script>var globalData = ${JSON.stringify({
    user: { status, previousOffer: "Start", name: "Awa Koff****", endDate, currentCurrency: "XOF", boxNumber: "ZTEG:AB12CD34" },
    offers: [{ price: 15000, name: "Start", description: "50Mb/s", currentCurrency: "XOF" }],
    currentAmount: { success: true, amount: "15000", accountName: "Awa KOFFI EXEMPLE" },
    language: "fr",
  })}</script></head><body></body></html>`,
});

describe("abonnement CanalBox : rappels avant la date de fin, coupure, renouvellement", () => {
  async function oneBox() {
    const t = setup("2026-12-20T10:00:00Z");
    // Résumé du mois le 15 : en dehors des jours simulés.
    t.notifications.addUser("u1", { phone: U1_PHONE, displayName: "Awa", reminderHour: 8, reminderDay: 15 });
    t.respond(canalBoxPage("2027-01-01"));
    const added = await addService(t.deps, { userId: "u1", providerCode: "CANALBOX", fields: { reference: BOX }, label: "Internet maison", via: "web" });
    return { t, added };
  }

  /** Une journée : rappels de 7 h 30, puis les tâches à 8 h (heure du Bénin). */
  async function day(t: Awaited<ReturnType<typeof oneBox>>["t"], date: string) {
    t.at(`${date}T06:30:00Z`);
    await produceDailyReminders(t.automation);
    t.at(`${date}T07:00:00Z`);
    await t.tick();
    await t.tick(); // relancée : rien en double
  }

  it("J-7, J-3, J-1, le jour J, puis « coupé » ; jamais « en retard » ni « nouvelle facture »", async () => {
    const { t } = await oneBox();
    const days = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28",
      "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-09"];
    for (const d of days) await day(t, d);

    expect(t.sent.map((m) => stamp(m.at))).toEqual(["12-25 08:00", "12-29 08:00", "12-31 08:00", "01-01 08:00", "01-02 08:00"]);
    const bodies = t.sent.map((m) => plain(m.body));
    expect(bodies[0]).toContain("🔔 *Internet maison* : 15 000 FCFA à renouveler avant le 01/01/2027 (dans 7 jours).");
    expect(bodies[1]).toContain("(dans 3 jours)");
    expect(bodies[2]).toContain("(demain)");
    expect(bodies[3]).toContain("⏰ *Internet maison* : 15 000 FCFA à renouveler aujourd'hui.");
    expect(bodies[4]).toContain("⛔ *Internet maison* : abonnement expiré le 01/01/2027. Renouvelez-le pour retrouver le service.");
    for (const body of bodies) {
      expect(body).not.toContain("en retard");
      expect(body).not.toContain("nouvelle facture");
      // Le code de réabonnement donne accès à la page de paiement : jamais dans un message.
      expect(body.toUpperCase()).not.toContain(BOX.toUpperCase());
    }
  });

  it("renouvellement constaté : « renouvelé jusqu'au … », sans « nouvelle facture »", async () => {
    const { t } = await oneBox();
    await day(t, "2026-12-21");
    t.respond(canalBoxPage("2027-02-01"));
    await day(t, "2026-12-22");
    expect(t.sent).toHaveLength(1);
    expect(plain(t.sent[0]!.body)).toContain("✅ *Internet maison* : abonnement renouvelé jusqu'au 01/02/2027. Merci !");
    expect(plain(t.sent[0]!.body)).not.toContain("🧾");
    const outcomes = [...t.notifications.deliveries.values()].map((d) => d.outcome).sort();
    expect(outcomes).toEqual(["preference", "sent"]); // « appeared » de la nouvelle période : jamais envoyé
  });

  it("case « Rappel avant la fin » décochée : aucun rappel pour ce service", async () => {
    const { t, added } = await oneBox();
    await updateFollow(t.deps, { userId: "u1", followId: added.followId, notifyReminders: false, via: "web" });
    for (const d of ["2026-12-25", "2026-12-29"]) await day(t, d);
    expect(t.sent).toEqual([]);
    expect([...t.notifications.deliveries.values()].map((d) => d.outcome)).toEqual(["preference", "preference"]);
  });
});

describe("cases par service : « Nouvelle facture disponible » et « Rappel avant la date »", () => {
  it("chaque case ne coupe que ses messages", async () => {
    const t = setup("2026-12-06T10:00:00Z");
    t.notifications.addUser("u1", { phone: U1_PHONE, reminderHour: 8 });
    t.respond(ok(bill("FE800000000001", 6354, 20261210)));
    const added = await addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: null, via: "web" });
    await updateFollow(t.deps, { userId: "u1", followId: added.followId, notifyNew: false, via: "web" });

    // Nouvelle facture : case décochée → rien.
    t.at("2026-12-07T09:00:00Z");
    t.respond(ok(bill("FE800000000001", 6354, 20261210), bill("FE800000000002", 4000, 20261220)));
    await syncAccount(t.deps, { accountId: added.accountId, trigger: "user_web" });
    await t.tick();
    expect(t.sent).toEqual([]);

    // Rappel avant la date limite : case cochée → envoyé.
    t.at("2026-12-08T06:30:00Z");
    await produceDailyReminders(t.automation);
    t.at("2026-12-08T07:00:00Z");
    await t.tick();
    expect(t.sent).toHaveLength(1);
    expect(plain(t.sent[0]!.body)).toContain("🔔");
  });

  it("chaque événement dépend d'une case (ou d'aucune)", () => {
    expect(followSwitchFor("appeared")).toBe("notifyNew");
    expect(followSwitchFor("created")).toBe("notifyNew");
    expect(followSwitchFor("due_soon")).toBe("notifyReminders");
    expect(followSwitchFor("overdue")).toBe("notifyReminders");
    expect(followSwitchFor("expired")).toBe("notifyReminders");
    expect(followSwitchFor("settled")).toBeNull();
    expect(followSwitchFor("renewed")).toBeNull();
    expect(preferenceFor("appeared", "RENEWAL")).toBeNull();
  });
});

describe("moteur d'abonnement", () => {
  const due = (over: Partial<LocalDue> = {}): LocalDue => ({
    id: "d1",
    externalId: "renew-2027-01-01",
    type: "RENEWAL",
    source: "api",
    status: "OPEN",
    title: "Réabonnement Start (1 mois)",
    amount: 15000,
    balance: 15000,
    dueDate: new Date("2027-01-01T00:00:00Z"),
    periodStart: null,
    settledAt: null,
    settledBy: null,
    firstSeenAt: new Date("2026-12-01T00:00:00Z"),
    lastSeenAt: new Date("2026-12-01T00:00:00Z"),
    ...over,
  });

  it("pas de « en retard » pour un abonnement", () => {
    expect(reminderFor(due(), new Date("2027-01-03T08:00:00Z"), { daysBefore: [7, 3, 1, 0] })).toBeNull();
    expect(reminderFor(due({ type: "BILL" }), new Date("2027-01-03T08:00:00Z"))?.type).toBe("overdue");
  });

  it("formule changée avant paiement : le montant suit", () => {
    const result = diffSubscription([due()], { expiresAt: new Date("2027-01-01T00:00:00Z"), amount: 30000, title: "Réabonnement Premium (1 mois)" }, new Date("2026-12-20T08:00:00Z"));
    expect(result.updates[0]?.patch).toMatchObject({ amount: 30000, balance: 30000, title: "Réabonnement Premium (1 mois)" });
    expect(result.events).toEqual([]);
  });

  it("lit l'état enregistré (date en texte) comme l'état tout juste lu (Date)", () => {
    const saved = { expiresAt: "2027-01-01T00:00:00.000Z", amount: 15000, formula: "Start", speed: "50Mb/s", active: false };
    expect(readSubscriptionState(saved)).toEqual({
      expiresAt: new Date("2027-01-01T00:00:00Z"),
      active: false,
      formula: "Start",
      speed: "50Mb/s",
      amount: 15000,
      freeDays: null,
    });
    expect(readSubscriptionState({ ...saved, expiresAt: new Date("2027-01-01T00:00:00Z") })?.expiresAt.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(readSubscriptionState({ expiresAt: "pas une date" })).toBeNull();
    expect(readSubscriptionState(null)).toBeNull();
  });
});

describe("rappels par email (WhatsApp en pause, ou personne sans numéro)", () => {
  const U1_EMAIL = "awa@exemple.bj";
  const U2_EMAIL = "koffi@exemple.bj";

  /** u1 suit un compteur SONEB (6 354 FCFA avant le 10/12) ; rappel J-3 produit le 7 à 7 h 30. */
  async function soneb(user: { phone?: string | null; email?: string | null; displayName?: string }, options: { paused?: boolean } = {}) {
    const t = setup("2026-12-06T10:00:00Z");
    if (options.paused) t.pauseWhatsApp();
    t.notifications.addUser("u1", { phone: user.phone ?? null, email: user.email ?? null, displayName: user.displayName ?? null, reminderHour: 8 });
    t.respond(ok(bill("FE800000000001", 6354, 20261210)));
    await addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: null, via: "web" });
    return t;
  }
  /** Le worker passe `runs` fois à 8 h (2 par défaut : une tâche relancée ne doit rien envoyer en double). */
  async function dueSoonAt8(t: Awaited<ReturnType<typeof soneb>>, runs = 2) {
    t.at("2026-12-07T06:30:00Z");
    await produceDailyReminders(t.automation);
    t.at("2026-12-07T07:00:00Z"); // 8 h
    for (let i = 0; i < runs; i += 1) await t.tick();
  }

  it("WhatsApp en pause : le rappel part par email, une seule fois, avec un objet clair", async () => {
    const t = await soneb({ phone: U1_PHONE, email: U1_EMAIL }, { paused: true });
    await dueSoonAt8(t);
    expect(t.sent).toEqual([]);
    expect(t.emails).toHaveLength(1);
    expect(t.emails[0]).toMatchObject({ to: U1_EMAIL, subject: "Rappel : une date limite approche" });
    expect(plain(t.emails[0]!.text)).toMatch(/🔔 \*SONEB\* : 6 354 FCFA à payer avant le 10\/12\/2026 \(dans 3 jours\)\./u);
    expect(t.emails[0]!.text).toMatch(/👉 Payer : https:\/\/kpoda\.test\/p\//u);
    expect(t.notifications.notifications[0]).toMatchObject({ channel: "email", status: "sent" });
    expect(t.records.filter((r) => r.name === "reminder.sent").map((r) => r.properties)).toEqual([{ type: "due_soon", channel: "email" }]);
  });

  it("les deux cases cochées : le même rappel part des deux côtés, une seule fois chacun", async () => {
    const t = await soneb({ phone: U1_PHONE, email: U1_EMAIL });
    t.notifications.addUser("u2", { phone: null, email: U2_EMAIL, reminderHour: 8 });
    await addService(t.deps, { userId: "u2", providerCode: "SONEB", fields: { reference: REF }, label: null, via: "web" });
    await dueSoonAt8(t);
    expect(t.sent.map((m) => m.to)).toEqual([U1_PHONE]);
    expect(t.emails.map((m) => m.to).sort()).toEqual([U1_EMAIL, U2_EMAIL]);
    const sameText = t.emails.find((m) => m.to === U1_EMAIL)!.text;
    expect(t.sent[0]!.body).toBe(sameText);
    // Une seule trace par (événement, personne), même avec deux messages.
    expect([...t.notifications.deliveries.values()].map((d) => d.outcome)).toEqual(["sent", "sent"]);
  });

  it("une case décochée : plus rien de ce côté-là ; les deux décochées : rien du tout", async () => {
    const t = await soneb({ phone: U1_PHONE, email: U1_EMAIL });
    t.notifications.users.get("u1")!.notifyByWhatsapp = false;
    await dueSoonAt8(t);
    expect(t.sent).toEqual([]);
    expect(t.emails.map((m) => m.to)).toEqual([U1_EMAIL]);

    const t2 = await soneb({ phone: U1_PHONE, email: U1_EMAIL });
    Object.assign(t2.notifications.users.get("u1")!, { notifyByWhatsapp: false, notifyByEmail: false });
    await dueSoonAt8(t2);
    expect(t2.sent).toEqual([]);
    expect(t2.emails).toEqual([]);
    expect([...t2.notifications.deliveries.values()].map((d) => d.outcome)).toEqual(["no_channel"]);
  });

  it("résumé du mois sur les deux canaux : un par canal, jamais deux fois", async () => {
    const t = setup("2026-12-20T07:00:00Z"); // 8 h
    t.notifications.addUser("u1", { phone: U1_PHONE, email: U1_EMAIL, reminderHour: 8, reminderDay: 20 });
    t.respond(ok(bill("FE800000000001", 6354, 20261230)));
    await addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: null, via: "web" });
    await t.tick();
    await t.tick();
    t.at("2026-12-21T07:00:00Z");
    await t.tick();
    expect(t.sent).toHaveLength(1);
    expect(t.emails).toHaveLength(1);
    expect(t.notifications.notifications.map((n) => n.dedupeKey).sort()).toEqual([
      "monthly_summary:u1:email:2026-12",
      "monthly_summary:u1:whatsapp:2026-12",
    ]);
  });

  it("WhatsApp en pause et numéro seulement : rien ne part, l'événement est traité", async () => {
    const t = await soneb({ phone: U1_PHONE }, { paused: true });
    await dueSoonAt8(t);
    expect(t.sent).toEqual([]);
    expect(t.emails).toEqual([]);
    expect([...t.notifications.deliveries.values()].map((d) => d.outcome)).toEqual(["no_channel"]);
    expect(await t.notifications.listPendingEvents(10)).toEqual([]);
  });

  it("WhatsApp en pause : ni invitation ni rappel aux proches (WhatsApp seulement), la personne reçoit son email", async () => {
    const t = await soneb({ phone: U1_PHONE, email: U1_EMAIL });
    const contact = await inviteContact(t.deps, { userId: "u1", phone: PROCHE, label: null, via: "web" });
    await answerContactInvitation(t.deps, { contactId: contact.whatsapp!.id, senderPhone: PROCHE, accept: true });
    t.pauseWhatsApp();
    t.at("2026-12-07T07:00:00Z");
    expect(await sendContactInvitations(t.notificationDeps)).toEqual({ sent: 0, failed: 0 });
    await dueSoonAt8(t);
    expect(t.sent).toEqual([]);
    expect(t.emails.map((m) => m.to)).toEqual([U1_EMAIL]);
    expect(t.notifications.notifications.map((n) => n.contactId)).toEqual([null]);
  });

  describe("proches par email", () => {
    const PROCHE_EMAIL = "proche@exemple.bj";

    it("premier email (qui l'a ajouté), puis le résumé, l'invitation à découvrir Kpoda et « Ne plus recevoir » — même WhatsApp en pause", async () => {
      const t = await soneb({ email: U1_EMAIL, displayName: "Awa" }, { paused: true });
      await inviteContact(t.deps, { userId: "u1", email: PROCHE_EMAIL, label: "Maman", via: "web" });
      await dueSoonAt8(t);

      // Dans l'ordre : premier email au proche, rappel à Awa, résumé au proche. Rien en double.
      expect(t.emails.map((m) => [m.to, m.subject])).toEqual([
        [PROCHE_EMAIL, "Awa vous a ajouté sur Kpoda"],
        [U1_EMAIL, "Rappel : une date limite approche"],
        [PROCHE_EMAIL, "Rappel des factures de Awa"],
      ]);
      const [welcome, , summary] = t.emails;
      expect(welcome!.text).toContain("*Awa* vous a ajouté sur Kpoda");
      expect(welcome!.text).toContain("Vous aussi, suivez vos factures");
      expect(welcome!.unsubscribeUrl).toMatch(/^https:\/\/kpoda\.test\/arret\/\S+$/);
      expect(welcome!.text).toContain(`Ne plus recevoir ces emails : ${welcome!.unsubscribeUrl}`);

      expect(summary!.text).toContain("Rappel Kpoda pour *Awa*");
      expect(plain(summary!.text)).toMatch(/🔔 \*SONEB\* : 6 354 FCFA à payer avant le 10\/12\/2026/u);
      expect(summary!.text).toContain("Vous aussi, suivez vos factures (électricité, eau, abonnements…) et recevez vos rappels à temps : https://kpoda.test");
      expect(summary!.text).toContain(`Ne plus recevoir ces emails : ${summary!.unsubscribeUrl}`);
      expect(summary!.text).not.toContain("STOP");
      expect(t.sent).toEqual([]);
      expect(t.notifications.notifications.map((n) => [n.contactId === null ? "personne" : "proche", n.channel])).toEqual([
        ["personne", "email"],
        ["proche", "email"],
      ]);
    });

    it("« Ne plus recevoir » : le proche ne reçoit plus rien, la personne si", async () => {
      const t = await soneb({ email: U1_EMAIL, displayName: "Awa" });
      await inviteContact(t.deps, { userId: "u1", email: PROCHE_EMAIL, label: null, via: "web" });
      t.at("2026-12-07T07:00:00Z");
      await sendContactInvitations(t.notificationDeps);
      const url = t.emails[0]!.unsubscribeUrl!;
      expect(await unsubscribeContact(t.deps, { token: url.split("/arret/")[1]! })).toEqual({ stopped: 1 });

      await dueSoonAt8(t);
      expect(t.emails.map((m) => m.to)).toEqual([PROCHE_EMAIL, U1_EMAIL]);
    });

    it("sans envoi d'emails branché : le premier email attend, le proche n'est pas encore joignable", async () => {
      const t = await soneb({ phone: U1_PHONE });
      await inviteContact(t.deps, { userId: "u1", email: PROCHE_EMAIL, label: null, via: "web" });
      t.at("2026-12-07T07:00:00Z");
      expect(await sendContactInvitations({ ...t.notificationDeps, emailSender: null })).toEqual({ sent: 0, failed: 0 });
      expect(t.emails).toEqual([]);
    });
  });

  describe("services choisis pour chaque proche", () => {
    const MAMAN = "maman@exemple.bj";
    const KOFFI = "koffi@exemple.bj";

    /** u1 suit SONEB et son loyer, tous deux à payer avant le 10/12 (rappel le 7 à 8 h). */
    async function twoServices(user: Parameters<typeof soneb>[0] = { email: U1_EMAIL, displayName: "Awa" }) {
      const t = await soneb(user);
      const soneb1 = (await t.services.listFollows("u1"))[0]!.id;
      const loyer = (
        await addService(t.deps, {
          userId: "u1",
          providerCode: "LOYER",
          fields: { name: "Loyer" },
          via: "web",
          schedule: { amount: 50_000, frequency: "monthly", firstDueDate: "2026-12-10" },
        })
      ).followId;
      return { t, soneb1, loyer };
    }
    const lastTo = (t: Awaited<ReturnType<typeof soneb>>, to: string) => t.emails.filter((m) => m.to === to && m.subject.startsWith("Rappel des factures"));

    it("chacun reçoit un seul message, avec ses services et eux seuls ; la personne reçoit tout", async () => {
      const { t, soneb1 } = await twoServices();
      await inviteContact(t.deps, { userId: "u1", email: MAMAN, label: "Maman", services: [soneb1], via: "web" });
      await inviteContact(t.deps, { userId: "u1", email: KOFFI, label: "Koffi", via: "web" });
      await dueSoonAt8(t);

      const [maman, ...more] = lastTo(t, MAMAN);
      expect(more).toEqual([]);
      expect(maman!.text).toContain("*SONEB*");
      expect(maman!.text).not.toMatch(/Loyer|50.000/u);
      for (const all of [lastTo(t, KOFFI), t.emails.filter((m) => m.to === U1_EMAIL)]) {
        expect(all).toHaveLength(1);
        expect(all[0]!.text).toContain("*SONEB*");
        expect(all[0]!.text).toContain("*Loyer*");
      }
      // Le message du proche n'est relié qu'à ses échéances.
      const toMaman = t.notifications.notifications.find((n) => n.messageText === maman!.text)!;
      expect(toMaman.payload.dueIds).toHaveLength(1);
    });

    it("rien à dire sur ses services : aucun message", async () => {
      const t = await soneb({ email: U1_EMAIL, displayName: "Awa" });
      const { followId } = await addService(t.deps, {
        userId: "u1",
        providerCode: "LOYER",
        fields: { name: "Loyer" },
        via: "web",
        schedule: { amount: 50_000, frequency: "monthly", firstDueDate: "2027-01-28" },
      });
      await inviteContact(t.deps, { userId: "u1", email: MAMAN, services: [followId], via: "web" });
      await dueSoonAt8(t);
      expect(t.emails.filter((m) => m.to === U1_EMAIL)).toHaveLength(1);
      expect(lastTo(t, MAMAN)).toEqual([]);
    });

    it("la personne n'a aucun canal : le proche reçoit ses services ; pour les autres, personne à prévenir", async () => {
      const { t, soneb1 } = await twoServices({});
      await inviteContact(t.deps, { userId: "u1", email: MAMAN, services: [soneb1], via: "web" });
      await dueSoonAt8(t);
      expect(lastTo(t, MAMAN)).toHaveLength(1);
      expect(t.emails.some((m) => m.text.includes("*Loyer*"))).toBe(false);
      const outcomes = new Map(
        t.services.events.map((e) => [t.services.dues.get(e.dueId)!.type, t.notifications.deliveries.get(`${e.id}:u1`)?.outcome] as const).filter(([, o]) => o),
      );
      expect([...outcomes.values()].sort()).toEqual(["no_channel", "sent"]);
    });

    it("« Tous » comprend un service ajouté plus tard ; avec le choix, non", async () => {
      const t = await soneb({ email: U1_EMAIL, displayName: "Awa" });
      const only = (await t.services.listFollows("u1"))[0]!.id;
      await inviteContact(t.deps, { userId: "u1", email: MAMAN, services: [only], via: "web" });
      await inviteContact(t.deps, { userId: "u1", email: KOFFI, services: "all", via: "web" });
      await addService(t.deps, {
        userId: "u1",
        providerCode: "LOYER",
        fields: { name: "Loyer" },
        via: "web",
        schedule: { amount: 50_000, frequency: "monthly", firstDueDate: "2026-12-10" },
      });
      await dueSoonAt8(t);
      expect(lastTo(t, MAMAN)[0]!.text).not.toContain("*Loyer*");
      expect(lastTo(t, KOFFI)[0]!.text).toContain("*Loyer*");
    });

    it("service retiré du choix après un envoi en échec : le message n'est pas renvoyé au proche", async () => {
      for (const withdrawn of [true, false]) {
        const { t, soneb1, loyer } = await twoServices({});
        const person = await inviteContact(t.deps, { userId: "u1", email: MAMAN, services: [loyer, soneb1], via: "web" });
        t.at("2026-12-07T06:30:00Z");
        await produceDailyReminders(t.automation);
        t.at("2026-12-07T07:00:00Z");
        await sendContactInvitations(t.notificationDeps);
        t.failEmails(1);
        await dispatchNotifications(t.notificationDeps);
        expect(lastTo(t, MAMAN)).toEqual([]);
        if (withdrawn) await setContactServices(t.deps, { userId: "u1", personId: person.id, services: [soneb1], via: "web" });
        t.advance(QUARTER);
        await dispatchNotifications(t.notificationDeps);
        expect(lastTo(t, MAMAN)).toHaveLength(withdrawn ? 0 : 1);
      }
    });

    it("service supprimé : il disparaît du choix du proche, qui ne repasse pas à « tous »", async () => {
      const { t, soneb1, loyer } = await twoServices();
      await inviteContact(t.deps, { userId: "u1", email: MAMAN, services: [loyer], via: "web" });
      await unfollowService(t.deps, { userId: "u1", followId: loyer, via: "web" });
      expect(soneb1).toBeTruthy();
      expect((await t.services.listContacts("u1"))[0]).toMatchObject({ allServices: false, followIds: [] });
      await dueSoonAt8(t);
      expect(lastTo(t, MAMAN)).toEqual([]);
    });
  });

  it("un email en échec est réessayé par email au passage suivant", async () => {
    const t = await soneb({ email: U1_EMAIL });
    t.failEmails(1);
    await dueSoonAt8(t, 1);
    expect(t.emails).toEqual([]);
    expect(t.notifications.notifications[0]).toMatchObject({ channel: "email", status: "failed", attempts: 1 });
    t.advance(QUARTER);
    await t.tick();
    expect(t.emails.map((m) => m.to)).toEqual([U1_EMAIL]);
    expect(t.notifications.notifications[0]).toMatchObject({ status: "sent", attempts: 2 });
    expect(t.sent).toEqual([]);
  });

  it("le résumé du mois part aussi par email", async () => {
    const t = setup("2026-12-20T07:00:00Z"); // 8 h
    t.pauseWhatsApp();
    t.notifications.addUser("u1", { phone: U1_PHONE, email: U1_EMAIL, reminderHour: 8, reminderDay: 20 });
    t.respond(ok(bill("FE800000000001", 6354, 20261230)));
    await addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: null, via: "web" });
    await t.tick();
    await t.tick();
    expect(t.emails).toHaveLength(1);
    expect(t.emails[0]!.subject).toBe("Votre point factures du mois");
    expect(plain(t.emails[0]!.text)).toContain("Total à payer : *6 354 FCFA* (1 facture)");
  });

  it("choix des canaux et objets des emails", () => {
    const both = { userId: "u1", phone: U1_PHONE, email: U1_EMAIL, notifyByEmail: true, notifyByWhatsapp: true, pushDevices: 0 };
    const email = { sendNotification: async () => undefined };
    const wa = { channel: "whatsapp", to: U1_PHONE };
    const mail = { channel: "email", to: U1_EMAIL };
    expect(userChannelsFor(both, { emailSender: email })).toEqual([wa, mail]);
    expect(userChannelsFor(both, { emailSender: email, whatsappEnabled: false })).toEqual([mail]);
    expect(userChannelsFor({ ...both, notifyByEmail: false }, { emailSender: email })).toEqual([wa]);
    expect(userChannelsFor({ ...both, notifyByWhatsapp: false }, { emailSender: email })).toEqual([mail]);
    // Une case cochée ne vaut que pour un moyen vérifié et disponible.
    expect(userChannelsFor(both, { whatsappEnabled: false })).toEqual([]);
    expect(userChannelsFor({ ...both, phone: null, email: null }, { emailSender: email })).toEqual([]);
    expect(emailSubject("new_due")).toBe("Nouvelle facture disponible");
    expect(emailSubject("expiring")).toBe("Rappel : fin de votre abonnement");
    expect(emailSubject("settled")).toBe("Paiement confirmé");
  });
});

describe("mise en forme des emails de rappel", () => {
  const text = "Bonjour Awa 👋\n\n🔔 *<b>Maison</b>* : 6 354 FCFA à payer.\n   👉 Payer : https://kpoda.test/p/jeton0000000001\n\nVoir https://pirate.example/x & co";

  it("HTML : saisie échappée, gras, seuls les liens Kpoda cliquables", () => {
    const html = notificationHtml(text, "https://kpoda.test");
    expect(html).toContain("<strong>&lt;b&gt;Maison&lt;/b&gt;</strong>");
    expect(html).not.toContain("<b>Maison</b>");
    expect(html).toContain('<a href="https://kpoda.test/p/jeton0000000001"');
    expect(html).not.toContain('href="https://pirate.example');
    expect(html).toContain("https://pirate.example/x &amp; co");
  });

  it("texte simple : sans les étoiles du gras WhatsApp", () => {
    const plainText = notificationPlainText(text);
    expect(plainText).toContain("🔔 <b>Maison</b> : 6 354 FCFA à payer.");
    expect(plainText).not.toContain("*");
  });
});

describe("WhatsApp hors de la fenêtre de 24 h, accusés de lecture (étape 8, partie 3)", () => {
  /** Expéditeur qui renvoie des identifiants WhatsApp et sait envoyer un modèle ; fenêtre ouverte pour `open` seulement. */
  function withTemplates(t: ReturnType<typeof setup>, open: ReadonlySet<string> = new Set()) {
    const templates: Array<{ to: string; template: TemplateMessage }> = [];
    let seq = 0;
    const base = t.notificationDeps;
    const sender: MessageSender = {
      async sendText(to, body) {
        await base.sender.sendText(to, body);
        return `wamid.${++seq}`;
      },
      async sendButtons(to, body, buttons) {
        await base.sender.sendButtons(to, body, buttons);
        return `wamid.${++seq}`;
      },
      async sendTemplate(to, template) {
        templates.push({ to, template });
        return `wamid.${++seq}`;
      },
    };
    const deps = { ...base, sender, whatsappWindowOpen: async (phone: string) => open.has(phone) };
    return { deps, templates };
  }

  /** u1 suit un compteur SONEB (6 354 F avant le 10/12) ; le rappel « dans 3 jours » part le 7 à 8 h. */
  async function dueSoon(open: ReadonlySet<string> = new Set(), phone = U1_PHONE) {
    const t = setup("2026-12-06T10:00:00Z");
    t.notifications.addUser("u1", { phone, displayName: "Awa", reminderHour: 8 });
    t.respond(ok(bill("FE800000000001", 6354, 20261210)));
    await addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: "Maison", via: "web" });
    const w = withTemplates(t, open);
    t.at("2026-12-07T06:30:00Z"); // 7 h 30
    await produceDailyReminders(t.automation);
    t.at("2026-12-07T07:00:00Z"); // 8 h
    await dispatchNotifications(w.deps);
    return { t, ...w };
  }

  it("fenêtre fermée : le modèle « rappel_kpoda » part, sans montant ni nom ; le texte complet attend [Voir le message]", async () => {
    const { t, templates } = await dueSoon();
    expect(t.sent).toEqual([]);
    expect(templates).toHaveLength(1);
    const [{ to, template }] = templates as [{ to: string; template: TemplateMessage }];
    expect(to).toBe(U1_PHONE);
    expect(template.name).toBe("rappel_kpoda");
    expect(template.params).toEqual(["une facture arrive bientôt à échéance"]);
    expect(template.preview).not.toMatch(/6\s354|Maison|Awa/u);
    const [notification] = t.notifications.notifications;
    expect(template.quickReplies).toEqual([{ payload: `bot:detail:${notification!.id}`, title: "Voir le message" }]);
    expect(notification).toMatchObject({ status: "sent", kind: "template", template: "rappel_kpoda", providerMessageId: "wamid.1" });
    expect(t.records.find((r) => r.name === "reminder.sent")?.properties).toMatchObject({ template: "rappel_kpoda" });

    // [Voir le message] : le texte complet, à son destinataire seulement.
    const detail = await notificationDetail(t.notificationDeps, { notificationId: notification!.id, phone: U1_PHONE });
    expect(plain(detail ?? "")).toMatch(/🔔 \*Maison\* : 6 354 FCFA à payer avant le 10\/12\/2026/u);
    expect(await notificationDetail(t.notificationDeps, { notificationId: notification!.id, phone: U2_PHONE })).toBeNull();
    expect(await notificationDetail(t.notificationDeps, { notificationId: "ntf_inconnue", phone: U1_PHONE })).toBeNull();
  });

  it("fenêtre ouverte (la personne a écrit au bot depuis moins de 24 h) : texte complet tout de suite", async () => {
    const { t, templates } = await dueSoon(new Set([U1_PHONE]));
    expect(templates).toEqual([]);
    expect(t.sent).toHaveLength(1);
    expect(t.notifications.notifications[0]).toMatchObject({ kind: "freeform", template: null, providerMessageId: "wamid.1" });
  });

  it("accusés : reçu puis lu (indicateur « rappel lu ») ; un accusé en retard ne fait pas reculer", async () => {
    const { t } = await dueSoon();
    const at = (minutes: number) => new Date(t.now().getTime() + minutes * 60_000);
    await applyDeliveryStatuses(t.notificationDeps, [
      { providerMessageId: "wamid.1", status: "delivered", at: at(1), error: null },
      { providerMessageId: "wamid.inconnu", status: "read", at: at(2), error: null },
    ]);
    expect(t.notifications.notifications[0]!.status).toBe("delivered");
    await applyDeliveryStatuses(t.notificationDeps, [{ providerMessageId: "wamid.1", status: "read", at: at(30), error: null }]);
    await applyDeliveryStatuses(t.notificationDeps, [
      { providerMessageId: "wamid.1", status: "delivered", at: at(31), error: null },
      { providerMessageId: "wamid.1", status: "failed", at: at(32), error: "WhatsApp 131026" },
      { providerMessageId: "wamid.1", status: "read", at: at(33), error: null },
    ]);
    expect(t.notifications.notifications[0]).toMatchObject({ status: "read", error: null });
    expect(t.records.filter((r) => r.name === "reminder.read").map((r) => r.properties)).toEqual([{ type: "due_soon", minutesToRead: 30 }]);
  });

  it("numéro d'un pays non ouvert : rien ne part (anti-fraude), l'échec est noté", async () => {
    const { t, templates } = await dueSoon(new Set(), "+33612345678");
    expect([t.sent, templates]).toEqual([[], []]);
    expect(t.notifications.notifications[0]).toMatchObject({ status: "failed", error: "pays non ouvert" });
  });

  it("invitation d'un proche qui n'a jamais écrit : modèle « invitation_destinataire », mêmes boutons que le message libre", async () => {
    const t = setup("2026-12-07T07:00:00Z");
    t.notifications.addUser("u1", { phone: U1_PHONE, displayName: "Awa" });
    const contact = await inviteContact(t.deps, { userId: "u1", phone: PROCHE, label: null, via: "web" });
    const { deps, templates } = withTemplates(t);
    await sendContactInvitations(deps);
    expect(t.sent).toEqual([]);
    expect(templates).toHaveLength(1);
    expect(templates[0]!.template).toMatchObject({
      name: "invitation_destinataire",
      params: ["Awa"],
      quickReplies: [
        { payload: `contact_invite:oui:${contact.whatsapp!.id}`, title: "Accepter" },
        { payload: `contact_invite:non:${contact.whatsapp!.id}`, title: "Refuser" },
      ],
    });
  });

  it("variables de modèle : une ligne, sans espaces multiples, 60 caractères au plus", () => {
    expect(templateParam("Awa\n\tKoffi   et  Ama")).toBe("Awa Koffi et Ama");
    expect(templateParam("x".repeat(100))).toHaveLength(60);
    expect(reminderTemplate({ notificationId: "n1", eventType: "settled", ownerName: "Awa", toContact: true }).params).toEqual([
      "une facture est réglée (factures de Awa)",
    ]);
  });
});

describe("« M'envoyer mon résumé » (email, à la demande)", () => {
  it("envoie tout de suite le point des factures à l'adresse vérifiée, même le soir ; 3 fois par jour au plus", async () => {
    const t = setup("2026-12-06T21:30:00Z"); // 22 h 30 au Bénin : hors des heures des rappels, mais c'est demandé
    t.respond(ok(bill("FE800000000001", 6354, 20261210)));
    await addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: "Maison", via: "web" });
    const input = { userId: "u1", email: "awa@exemple.test", displayName: "Awa" };

    const sent = await sendSummaryEmailNow(t.notificationDeps, input);
    expect(sent.openDues).toBe(1);
    expect(sent.sentTo).not.toBe(input.email); // adresse masquée à l'écran
    expect(t.emails).toHaveLength(1);
    expect(t.emails[0]).toMatchObject({ to: "awa@exemple.test", subject: `📊 Votre point factures détaillé · ${formatFcfa(6354)} à payer` });
    expect(plain(t.emails[0]!.text)).toMatch(/Bonjour Awa 👋/u);
    const text = plain(t.emails[0]!.text);
    expect(text).toContain("💰 *Total à payer : 6 354 FCFA*");
    // Chaque service, puis chacune de ses factures : montant, date limite, délai, état.
    expect(text).toMatch(/💧 \*Maison\* \(SONEB – Eau\) – 6 354 FCFA\n {3}🧾 .+ : 6 354 FCFA · avant le 10\/12\/2026 \(dans 4 jours\) – À payer/u);
    expect(text).toContain("👉 Détail : https://");
    expect(t.emails[0]!.text).not.toContain(REF);
    expect(t.records.filter((r) => r.name === "summary.requested").map((r) => r.properties)).toEqual([{ channel: "email", openDues: 1 }]);

    await sendSummaryEmailNow(t.notificationDeps, input);
    await sendSummaryEmailNow(t.notificationDeps, input);
    await expect(sendSummaryEmailNow(t.notificationDeps, input)).rejects.toBeInstanceOf(RateLimitedError);
    expect(t.emails).toHaveLength(3);
  });

  it("sans adresse vérifiée, ou sans service : message clair, rien n'est envoyé", async () => {
    const t = setup("2026-12-06T10:00:00Z");
    await expect(sendSummaryEmailNow(t.notificationDeps, { userId: "u1", email: null, displayName: null })).rejects.toThrow(/adresse email/);
    await expect(sendSummaryEmailNow(t.notificationDeps, { userId: "u1", email: "awa@exemple.test", displayName: null })).rejects.toThrow(
      /Ajoutez d'abord un service/,
    );
    expect(t.emails).toEqual([]);
  });

  it("rien à payer : le résumé le dit", async () => {
    const t = setup("2026-12-06T10:00:00Z");
    t.respond(ok());
    await addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: null, via: "web" });
    await sendSummaryEmailNow(t.notificationDeps, { userId: "u1", email: "awa@exemple.test", displayName: null });
    expect(t.emails[0]!.subject).toContain("tout est à jour");
    expect(t.emails[0]!.text).toContain("🎉 Tout est à jour");
    expect(t.emails[0]!.text).toContain("✅ *À jour, rien à payer*\n   💧 SONEB (SONEB – Eau)");
  });

  it("email soigné : services et factures détaillés, textes échappés, liens seulement vers Kpoda", async () => {
    const t = setup("2026-12-06T10:00:00Z");
    t.respond(ok(bill("FE800000000001", 6354, 20261207), bill("FE800000000002", 4100, 20261230)));
    await addService(t.deps, { userId: "u1", providerCode: "SONEB", fields: { reference: REF }, label: "<b>Maison</b> https://piege.test", via: "web" });
    const report = await buildSummaryReport(t.deps, { userId: "u1", displayName: "Awa", appUrl: "https://kpoda.test" });
    expect(report).toMatchObject({ total: 10_454, billCount: 2, soonCount: 1, lateCount: 0 });
    expect(report!.toPay[0]!.bills.map((b) => [b.toPay, b.status])).toEqual([
      [6354, "soon"],
      [4100, "due"],
    ]);

    const html = summaryReportHtml(report!, "https://kpoda.test");
    expect(html).toContain(formatFcfa(10_454));
    expect(html).toContain("&lt;b&gt;Maison&lt;/b&gt;");
    expect(html).not.toContain("<b>Maison</b>");
    expect(html).not.toContain('href="https://piege.test');
    expect([...html.matchAll(/href="([^"]+)"/g)].every(([, url]) => url!.startsWith("https://kpoda.test/"))).toBe(true);
    expect(html).not.toContain(REF);
    expect(report!.shared).toEqual({ lines: [], more: 0 });
    expect(html).not.toContain("Chez vos proches");

    // « Chez vos proches » : une ligne par personne, sous le détail, hors du total ; le prénom est échappé.
    const withShared = {
      ...report!,
      shared: { lines: [{ key: "s1", who: "<i>Nadia</i>", openCount: 2, amount: 5000, lateCount: 1, status: "late" as const }], more: 2 },
    };
    const sharedHtml = summaryReportHtml(withShared, "https://kpoda.test");
    expect(sharedHtml).toContain("Chez vos proches");
    expect(sharedHtml).toContain("&lt;i&gt;Nadia&lt;/i&gt;");
    expect(sharedHtml).toContain("et 2 autres personnes");
    expect(sharedHtml).toContain(formatFcfa(10_454));
    expect(summaryReportText(withShared)).toContain(`🔴 <i>Nadia</i> : 2 factures · ${formatFcfa(5000)} – En retard`);
  });
});
