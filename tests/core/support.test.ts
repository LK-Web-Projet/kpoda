import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryTracker } from "@/core/analytics";
import { createMemoryBotSessionStore } from "@/core/bot/memory-store";
import { ConflictError, ForbiddenError, NotFoundError, RateLimitedError, ValidationError } from "@/core/errors";
import { SUPPORT_REPLY_PAYLOAD_PATTERN, type TemplateMessage } from "@/core/notifications";
import { type AuditEntry, createMemoryRateLimitStore } from "@/core/security";
import type { StaffActor } from "@/core/staff";
import {
  addStarterResponses,
  addTicketNote,
  alertOverdueTickets,
  CSAT_PATTERN,
  deleteCanned,
  getInbox,
  getTicket,
  inboxMetrics,
  listCanned,
  myTickets,
  openTicketFromSite,
  rateTicket,
  readableMessage,
  reopenTicket,
  replyFromSite,
  replyToTicket,
  resolveTicket,
  saveCanned,
  STARTER_RESPONSES,
  type SupportDeps,
  supportReplyText,
  updateTicket,
  whatsAppMessageReceived,
} from "@/core/support";
import { createMemorySupportStore, type MemorySupportStore } from "@/core/support/memory-store";

// ─── Banc d'essai (données fictives) ───

const HOUR = 3600_000;
const PHONE = "+2290197000081";
const PHONE_HASH = `phone|${PHONE}`;
const EMAIL = "awa.test@exemple.bj";
const CTX = { ipHash: "ip-test" };
const AGENT: StaffActor = { id: "staff_agent", role: "SUPPORT" };
const ADMIN: StaffActor = { id: "staff_admin", role: "ADMIN" };
const ANALYST: StaffActor = { id: "staff_analyst", role: "ANALYST" };

type Sent = { via: "text" | "buttons" | "template" | "email"; to: string; text: string; template?: TemplateMessage; buttons?: readonly { id: string }[] };

let now: Date;
let store: MemorySupportStore;
let sessions: ReturnType<typeof createMemoryBotSessionStore>;
let audit: AuditEntry[];
let analytics: ReturnType<typeof createMemoryTracker>;
let sent: Sent[];
let broken: Set<Sent["via"]>;
let deps: SupportDeps;

const advance = (ms: number) => (now = new Date(now.getTime() + ms));

beforeEach(() => {
  now = new Date("2026-12-14T09:00:00Z");
  store = createMemorySupportStore();
  sessions = createMemoryBotSessionStore();
  audit = [];
  analytics = createMemoryTracker();
  sent = [];
  broken = new Set();
  const push = (message: Sent) => {
    if (broken.has(message.via)) throw new Error("envoi refusé (HTTP 400)");
    sent.push(message);
    return message.via === "email" ? undefined : `wamid.${sent.length}`;
  };
  store.customers.set("user_awa", { id: "user_awa", displayName: "Awa", phone: PHONE, phoneHash: PHONE_HASH, email: EMAIL });
  store.customers.set("user_koffi", { id: "user_koffi", displayName: "Koffi", phone: null, phoneHash: null, email: null });
  store.team.push({ id: AGENT.id, name: "Rita", role: "SUPPORT" }, { id: ADMIN.id, name: "Paul", role: "ADMIN" }, { id: ANALYST.id, name: "Ida", role: "ANALYST" });
  deps = {
    store,
    senders: {
      whatsapp: {
        sendText: async (to, text) => push({ via: "text", to, text }),
        sendButtons: async (to, text, buttons) => push({ via: "buttons", to, text, buttons }),
        sendTemplate: async (to, template) => push({ via: "template", to, text: template.preview, template }),
      },
      emailReply: async (to, { text }) => void push({ via: "email", to, text }),
    },
    sessions,
    rateLimits: createMemoryRateLimitStore(),
    audit: { append: async (entry) => void audit.push(entry) },
    analytics: analytics.tracker,
    now: () => now,
  };
});

const fromSite = (userId = "user_awa", message = "Ma facture SONEB n'est pas à jour") =>
  openTicketFromSite(deps, { userId, category: "bill_not_updated", message });

/** Demande faite dans le bot : la fenêtre de 24 h est ouverte et le bot se tait. */
async function fromWhatsApp(): Promise<string> {
  const id = await store.create({ userId: "user_awa", channel: "whatsapp", category: "other", subject: "Autre question", firstMessage: "Je ne vois plus mes factures", now });
  await sessions.save(PHONE_HASH, { state: "idle", draft: {}, expiresAt: new Date(now.getTime() + HOUR) }, new Date(now.getTime() + 24 * HOUR));
  await sessions.handOver(PHONE_HASH, new Date(now.getTime() + 48 * HOUR));
  return id;
}

const ticket = (id: string) => store.tickets.get(id)!;

// ─── Répondre ───

describe("répondre à une demande", () => {
  it("demande WhatsApp, fenêtre ouverte : texte libre, bot en pause, demande en attente du client", async () => {
    const id = await fromWhatsApp();
    advance(30 * 60_000);
    expect(await replyToTicket(deps, AGENT, { ticketId: id, text: "Bonjour Awa, c'est réparé." }, CTX)).toEqual({ via: "whatsapp" });
    expect(sent).toEqual([{ via: "text", to: PHONE, text: "Bonjour Awa, c'est réparé." }]);
    expect(ticket(id)).toMatchObject({ status: "pending_user", waitingSince: null, assigneeId: AGENT.id, firstResponseAt: now });
    const session = sessions.sessions.get(PHONE_HASH)!;
    expect(session.mode).toBe("human");
    expect(session.expiresAt.getTime()).toBe(now.getTime() + 48 * HOUR);
    expect(store.messageRows[0]).toMatchObject({ author: "staff", staffId: AGENT.id, status: "sent", waMessageId: "wamid.1", phoneHash: PHONE_HASH, userId: "user_awa" });
  });

  it("fenêtre fermée : modèle avec [Voir la réponse], lisible par son seul destinataire", async () => {
    const id = await fromWhatsApp();
    advance(25 * HOUR);
    expect((await getTicket(deps, AGENT, { ticketId: id }, CTX)).route).toBe("whatsapp_template");
    expect(await replyToTicket(deps, AGENT, { ticketId: id, text: "Votre référence est corrigée." }, CTX)).toEqual({ via: "whatsapp_template" });
    const [message] = sent;
    // Le modèle ne contient pas la réponse elle-même.
    expect(message!.text).not.toContain("référence");
    const messageId = SUPPORT_REPLY_PAYLOAD_PATTERN.exec(message!.template!.quickReplies[0]!.payload)![1]!;
    expect(await supportReplyText(deps, { messageId, phoneHash: PHONE_HASH })).toBe("Votre référence est corrigée.");
    expect(await supportReplyText(deps, { messageId, phoneHash: "phone|+2290196000042" })).toBeNull();
  });

  it("demande du site : email, sans mettre le bot en pause", async () => {
    const id = await fromSite();
    const announced: unknown[] = [];
    expect(await replyToTicket({ ...deps, announce: (news) => void announced.push(news) }, AGENT, { ticketId: id, text: "C'est à jour." }, CTX)).toEqual({ via: "email" });
    expect(announced).toEqual([{ kind: "support_reply", userId: "user_awa", ticketId: id }]);
    expect(sent).toEqual([{ via: "email", to: EMAIL, text: "C'est à jour." }]);
    expect(sessions.sessions.has(PHONE_HASH)).toBe(false);
  });

  it("canal en panne : le suivant est essayé ; aucun ne marche : échec visible, la demande reste à traiter", async () => {
    const id = await fromWhatsApp();
    broken.add("text");
    expect(await replyToTicket(deps, AGENT, { ticketId: id, text: "Par email alors." }, CTX)).toEqual({ via: "email" });

    const second = await fromWhatsApp();
    broken.add("email");
    await expect(replyToTicket(deps, AGENT, { ticketId: second, text: "Rien ne part." }, CTX)).rejects.toBeInstanceOf(ConflictError);
    expect(ticket(second)).toMatchObject({ status: "open", firstResponseAt: null });
    expect(store.messageRows.at(-1)).toMatchObject({ status: "failed" });
    // Le client ne voit jamais une réponse qui n'est pas partie.
    expect((await myTickets(deps, "user_awa")).find((t) => t.id === second)!.messages).toHaveLength(1);
  });

  it("WhatsApp en pause : l'email prend le relais ; sans aucun contact vérifié, la réponse attend sur la page Aide", async () => {
    deps = { ...deps, senders: { ...deps.senders, whatsapp: null } };
    expect(await replyToTicket(deps, AGENT, { ticketId: await fromWhatsApp(), text: "Bonjour" }, CTX)).toEqual({ via: "email" });

    const id = await fromSite("user_koffi");
    expect(await replyToTicket(deps, AGENT, { ticketId: id, text: "Bonjour Koffi" }, CTX)).toEqual({ via: "site" });
    const [mine] = await myTickets(deps, "user_koffi");
    expect(mine!.messages.map((m) => [m.from, m.text])).toEqual([
      ["me", "Ma facture SONEB n'est pas à jour"],
      ["team", "Bonjour Koffi"],
    ]);
  });

  it("compte supprimé : plus personne à qui répondre", async () => {
    const id = await fromSite();
    store.customers.delete("user_awa");
    expect((await getTicket(deps, AGENT, { ticketId: id }, CTX)).route).toBeNull();
    await expect(replyToTicket(deps, AGENT, { ticketId: id, text: "Bonjour" }, CTX)).rejects.toBeInstanceOf(ConflictError);
    expect(sent).toEqual([]);
  });

  it("texte vide ou trop long refusé ; les caractères de contrôle sont retirés", async () => {
    const id = await fromSite();
    await expect(replyToTicket(deps, AGENT, { ticketId: id, text: " \n " }, CTX)).rejects.toBeInstanceOf(ValidationError);
    await expect(replyToTicket(deps, AGENT, { ticketId: id, text: "a".repeat(2001) }, CTX)).rejects.toBeInstanceOf(ValidationError);
    await replyToTicket(deps, AGENT, { ticketId: id, text: "Ligne 1\r\nLigne\u00002" }, CTX);
    expect(sent[0]!.text).toBe("Ligne 1\nLigne 2");
  });
});

// ─── Critère de l'étape : reprendre la conversation, puis la rendre au bot ───

describe("passage bot ↔ conseiller", () => {
  it("réponse du client rattachée à la demande, résolution, main rendue au bot, satisfaction, tout est journalisé", async () => {
    const id = await fromWhatsApp();
    await getTicket(deps, AGENT, { ticketId: id }, CTX);
    await replyToTicket(deps, AGENT, { ticketId: id, text: "Quel service ?" }, CTX);

    advance(10 * 60_000);
    expect(await whatsAppMessageReceived(deps, "user_awa")).toBe(id);
    expect(ticket(id)).toMatchObject({ status: "open", waitingSince: now });

    advance(10 * 60_000);
    expect(await resolveTicket(deps, AGENT, { ticketId: id }, CTX)).toEqual({ asked: true });
    expect(sessions.sessions.get(PHONE_HASH)!.mode).toBe("bot");
    const buttons = sent.at(-1)!.buttons!;
    const [, answer, rated] = CSAT_PATTERN.exec(buttons[0]!.id)!;
    expect([answer, rated]).toEqual(["oui", id]);
    await rateTicket(deps, { userId: "user_awa", ticketId: rated!, satisfied: true });
    expect(ticket(id)).toMatchObject({ status: "resolved", csat: 5 });

    // Une fois terminée, un nouveau message WhatsApp va au bot, pas à cette demande.
    expect(await whatsAppMessageReceived(deps, "user_awa")).toBeNull();

    expect(audit.map((e) => e.action)).toEqual(["ticket.view", "ticket.reply", "ticket.update"]);
    expect(audit.every((e) => e.targetId === id && e.actorId === AGENT.id)).toBe(true);
    expect(JSON.stringify(audit)).not.toContain("Quel service");
    expect(analytics.records.map((r) => r.name)).toEqual(["support.ticket_closed"]);
  });

  it("fenêtre fermée à la résolution : aucun message envoyé, la demande est quand même terminée", async () => {
    const id = await fromWhatsApp();
    advance(25 * HOUR);
    expect(await resolveTicket(deps, AGENT, { ticketId: id }, CTX)).toEqual({ asked: false });
    expect(sent).toEqual([]);
    expect(ticket(id).status).toBe("resolved");
  });

  it("rouvrir remet la demande à traiter", async () => {
    const id = await fromSite();
    await resolveTicket(deps, AGENT, { ticketId: id }, CTX);
    advance(HOUR);
    await reopenTicket(deps, AGENT, { ticketId: id }, CTX);
    expect(ticket(id)).toMatchObject({ status: "open", resolvedAt: null, waitingSince: now });
  });
});

// ─── Côté client ───

describe("page Aide", () => {
  it("ouvre une demande (sujet et longueur vérifiés, 5 par jour)", async () => {
    await expect(openTicketFromSite(deps, { userId: "user_awa", category: "toString", message: "Un message valable" })).rejects.toBeInstanceOf(ValidationError);
    await expect(openTicketFromSite(deps, { userId: "user_awa", category: "other", message: "court" })).rejects.toBeInstanceOf(ValidationError);
    for (let i = 0; i < 5; i += 1) await fromSite();
    await expect(fromSite()).rejects.toBeInstanceOf(RateLimitedError);
  });

  it("répondre à une demande terminée la rouvre", async () => {
    const id = await fromSite();
    await replyToTicket(deps, AGENT, { ticketId: id, text: "C'est fait." }, CTX);
    await resolveTicket(deps, AGENT, { ticketId: id }, CTX);
    await replyFromSite(deps, { userId: "user_awa", ticketId: id, message: "Toujours pas !" });
    expect(ticket(id)).toMatchObject({ status: "open", resolvedAt: null, waitingSince: now });
  });

  it("personne n'atteint la demande d'un autre, et les notes internes restent internes", async () => {
    const id = await fromSite();
    await addTicketNote(deps, AGENT, { ticketId: id, text: "Cliente pressée" }, CTX);
    await expect(replyFromSite(deps, { userId: "user_koffi", ticketId: id, message: "Coucou" })).rejects.toBeInstanceOf(NotFoundError);
    await resolveTicket(deps, AGENT, { ticketId: id }, CTX);
    await expect(rateTicket(deps, { userId: "user_koffi", ticketId: id, satisfied: false })).rejects.toBeInstanceOf(NotFoundError);
    expect(await myTickets(deps, "user_koffi")).toEqual([]);
    expect(JSON.stringify(await myTickets(deps, "user_awa"))).not.toContain("pressée");
  });

  it("on ne note pas une demande en cours", async () => {
    await expect(rateTicket(deps, { userId: "user_awa", ticketId: await fromSite(), satisfied: true })).rejects.toBeInstanceOf(ConflictError);
  });
});

// ─── Boîte de réception ───

describe("boîte de réception", () => {
  it("urgentes d'abord, puis la plus longue attente ; « les miennes » suit l'attribution", async () => {
    const first = await fromSite();
    advance(HOUR);
    const second = await fromSite("user_koffi");
    advance(HOUR);
    const third = await fromWhatsApp();
    await updateTicket(deps, AGENT, { ticketId: third, priority: "high", assigneeId: AGENT.id }, CTX);

    const inbox = await getInbox(deps, AGENT, { view: "open" });
    expect(inbox.items.map((i) => i.id)).toEqual([third, first, second]);
    expect(inbox.counts).toEqual({ open: 3, mine: 1, pending: 0 });
    expect((await getInbox(deps, AGENT, { view: "mine" })).items.map((i) => i.id)).toEqual([third]);
  });

  it("classement : valeurs inconnues refusées, attribution réservée à ceux qui traitent les demandes", async () => {
    const id = await fromSite();
    await expect(updateTicket(deps, AGENT, { ticketId: id, category: "inconnu" }, CTX)).rejects.toBeInstanceOf(ValidationError);
    await expect(updateTicket(deps, AGENT, { ticketId: id, priority: "max" }, CTX)).rejects.toBeInstanceOf(ValidationError);
    await expect(updateTicket(deps, AGENT, { ticketId: id, assigneeId: ANALYST.id }, CTX)).rejects.toBeInstanceOf(ValidationError);
    audit.length = 0;
    await updateTicket(deps, AGENT, { ticketId: id, category: "bill_not_updated", priority: "normal", assigneeId: null }, CTX);
    expect(audit).toEqual([]); // rien n'a changé
  });

  it("chiffres : médianes et satisfaction", () => {
    const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
    const row = (first: number | null, done: number | null, csat: number | null, category = "payment") => ({
      createdAt: now,
      firstResponseAt: first === null ? null : at(first),
      resolvedAt: done === null ? null : at(done),
      csat,
      category,
    });
    expect(inboxMetrics([row(10, 60, 5), row(30, 120, 1), row(500, null, null, "bug"), row(null, null, null)])).toEqual({
      received: 4,
      firstResponseMinutes: 30,
      resolutionMinutes: 90,
      satisfaction: 50,
      ratings: 2,
      categories: [
        { category: "payment", count: 3 },
        { category: "bug", count: 1 },
      ],
    });
    expect(inboxMetrics([])).toMatchObject({ received: 0, firstResponseMinutes: null, satisfaction: null });
  });

  it("un analyste n'accède à rien ; seul un administrateur modifie les réponses types", async () => {
    const id = await fromSite();
    await expect(getInbox(deps, ANALYST, { view: "open" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getTicket(deps, ANALYST, { ticketId: id }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(replyToTicket(deps, ANALYST, { ticketId: id, text: "Bonjour" }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addTicketNote(deps, ANALYST, { ticketId: id, text: "Note" }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveCanned(deps, AGENT, { id: null, title: "Titre", text: "Texte" }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteCanned(deps, AGENT, { id: "x" }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("réponses types : départ ajouté une seule fois, modification, suppression", async () => {
    expect(await addStarterResponses(deps, ADMIN, CTX)).toEqual({ added: STARTER_RESPONSES.length });
    expect(await addStarterResponses(deps, ADMIN, CTX)).toEqual({ added: 0 });
    const [first] = await listCanned(deps, AGENT);
    await saveCanned(deps, ADMIN, { id: first!.id, title: "  Nouveau   titre ", text: "Nouveau texte" }, CTX);
    expect((await listCanned(deps, AGENT)).find((c) => c.id === first!.id)).toMatchObject({ title: "Nouveau titre", text: "Nouveau texte" });
    await deleteCanned(deps, ADMIN, { id: first!.id }, CTX);
    expect(await listCanned(deps, AGENT)).toHaveLength(STARTER_RESPONSES.length - 1);
    await expect(saveCanned(deps, ADMIN, { id: first!.id, title: "Titre", text: "Texte" }, CTX)).rejects.toBeInstanceOf(NotFoundError);
  });
});

// ─── Attente trop longue ───

describe("alerte à l'équipe", () => {
  it("une seule alerte par attente, et seulement en journée", async () => {
    const alerts: Array<{ count: number; oldestHours: number }> = [];
    const run = () => alertOverdueTickets(deps, async (a) => void alerts.push(a));
    const id = await fromSite(); // 10 h au Bénin
    advance(3 * HOUR);
    await run();
    expect(alerts).toEqual([]);
    advance(2 * HOUR);
    await run();
    await run();
    expect(alerts).toEqual([{ count: 1, oldestHours: 5 }]);

    // Répondu, puis le client relance le soir : l'alerte attend le lendemain matin.
    await replyToTicket(deps, AGENT, { ticketId: id, text: "Voilà." }, CTX);
    advance(3 * HOUR);
    await replyFromSite(deps, { userId: "user_awa", ticketId: id, message: "Et maintenant ?" });
    advance(6 * HOUR);
    await run();
    expect(alerts).toHaveLength(1);
    advance(8 * HOUR);
    await run();
    expect(alerts).toHaveLength(2);
  });

  it("si l'alerte échoue, elle est réessayée", async () => {
    await fromSite();
    advance(5 * HOUR);
    await expect(alertOverdueTickets(deps, async () => Promise.reject(new Error("panne")))).rejects.toThrow("panne");
    expect(await alertOverdueTickets(deps, async () => undefined)).toEqual({ overdue: 1 });
  });
});

describe("messages lisibles", () => {
  it("traduit ce que le bot enregistre", () => {
    expect(readableMessage("text", '{"text":"Bonjour"}')).toEqual({ text: "Bonjour", note: false });
    expect(readableMessage("interactive", '{"kind":"buttons","body":"Et maintenant ?","buttons":[]}')).toEqual({ text: "Et maintenant ?", note: false });
    expect(readableMessage("button_reply", '{"buttonId":"bot:factures"}').text).toBe("A touché « 📋 Mes factures »");
    expect(readableMessage("button_reply", '{"buttonId":"bot:paid:abc"}')).toEqual({ text: "A touché un bouton", note: true });
    expect(readableMessage("audio", '{"type":"audio"}').text).toBe("A envoyé : message vocal");
    expect(readableMessage("text", "pas du JSON")).toEqual({ text: "pas du JSON", note: false });
    expect(readableMessage("text", null).note).toBe(true);
  });
});
