/**
 * Bot WhatsApp (documentation/pipeline.md, étape 8, parties 1 et 2) : conversations complètes, sans
 * WhatsApp ni base, avec les vrais cas d'usage (SONEB, LOYER…), des réponses HTTP simulées et
 * des stockages en mémoire. Données fictives uniquement.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryTracker } from "@/core/analytics";
import { accountForVerifiedPhone, type AuthCrypto, type AuthDeps, consumeSiteLink, createSiteLink } from "@/core/auth";
import { createMemoryAuthStore } from "@/core/auth/memory-store";
import {
  type BotDeps,
  type BotInput,
  type BotReply,
  handleBotMessage,
  mainIntentOf,
  parseDueDate,
} from "@/core/bot";
import { createMemoryBotSessionStore, type MemoryBotSessionStore } from "@/core/bot/memory-store";
import { acceptSignupConsents, hasAcceptedCurrentTerms } from "@/core/consent";
import { AuthError } from "@/core/errors";
import { cleanDisplayName, getConsents, getProfile, type ProfileDeps } from "@/core/profile";
import { createMemoryConsentStore, createMemoryProfileStore, type MemoryProfileStore } from "@/core/profile/memory-store";
import type { HttpResult } from "@/core/providers";
import { findProvider, providers } from "@/core/providers/registry";
import { createMemoryRateLimitStore } from "@/core/security";
import { addService, getSummary, type ServiceDeps } from "@/core/use-cases";
import { createMemoryServiceStore, type MemoryServiceStore } from "@/core/use-cases/memory-store";

// Conversations entières (plusieurs dizaines de messages) : 5 s ne suffisent pas sur une machine chargée.
vi.setConfig({ testTimeout: 30_000 });

const APP_URL = "https://kpoda.test";
const PHONE = "+2290197000081";
const OTHER_PHONE = "+2290196000042";
const REF = "123456789012AB";

const bill = (piece: string, balance: number, limit: number) => ({
  piecab: piece,
  refeab: REF,
  periab: 202611,
  montab: balance,
  soldab: balance,
  dtliab: limit,
  nomaab: "TESTEUR KPODA",
  codrab: "001",
});
const ok = (...bills: object[]): HttpResult => ({ status: 200, contentType: "application/json", body: JSON.stringify({ result: bills }) });
const NOT_EXIST: HttpResult = {
  status: 200,
  contentType: "application/json",
  body: JSON.stringify({ result: [], error: { code: "SUBSCRIBER_NOT_EXIST", message: "…" } }),
};

let now: Date;
let next: HttpResult;
let services: ServiceDeps & { readonly store: MemoryServiceStore };
let auth: AuthDeps;
let consents: ReturnType<typeof createMemoryConsentStore>;
let sessions: MemoryBotSessionStore;
let names: Map<string, string | null>;
let profiles: MemoryProfileStore;
let profile: ProfileDeps;
let tickets: { userId: string; message: string }[];
let deleted: string[];
let deps: BotDeps;
let tokens: number;

const advance = (ms: number) => {
  now = new Date(now.getTime() + ms);
};

beforeEach(() => {
  now = new Date("2026-12-07T09:00:00Z");
  next = ok();
  tokens = 0;
  const { tracker } = createMemoryTracker();
  const rateLimits = createMemoryRateLimitStore();
  const audit = { append: async () => undefined };
  services = {
    store: createMemoryServiceStore(),
    crypto: {
      index: (domain, value) => `${domain}|${value}`,
      randomToken: () => `jeton-de-test-${String(++tokens).padStart(6, "0")}`,
      tokenHash: (token) => `sha256|${token}`,
    },
    rateLimits,
    audit,
    analytics: tracker,
    providerContext: () => ({ http: async () => next, now: () => now }),
    findProvider,
    now: () => now,
    allowedCallingCodes: ["229"],
  };
  const crypto = {
    index: (domain: string, value: string) => `${domain}|${value}`,
    tokenHash: (token: string) => `sha256|${token}`,
    randomToken: () => `secret-de-test-${String(++tokens).padStart(6, "0")}-abcdefghijklmnopqrstuvwxyz`,
  } as unknown as AuthCrypto;
  auth = {
    store: createMemoryAuthStore(),
    crypto,
    rateLimits,
    blocklist: { find: async () => null, block: async () => undefined },
    audit,
    now: () => now,
  };
  consents = createMemoryConsentStore();
  sessions = createMemoryBotSessionStore();
  names = new Map();
  profiles = createMemoryProfileStore();
  profile = { store: profiles, consents, audit, analytics: tracker, now: () => now };
  tickets = [];
  deleted = [];
  deps = {
    services,
    profile,
    account: {
      async openSupportTicket(userId, message) {
        tickets.push({ userId, message });
      },
      async deleteAccount(userId) {
        deleted.push(userId);
        // Comme deleteUserAccount : la conversation du numéro est effacée.
        sessions.sessions.delete(`phone|${PHONE}`);
      },
    },
    whatsappEnabled: true,
    sessions,
    users: {
      async findByPhone(phone) {
        const id = await auth.store.findUserIdByPhoneHash(`phone|${phone}`);
        const user = id ? await auth.store.findUser(id) : null;
        return user ? { id: user.id, displayName: names.get(user.id) ?? null, active: user.status === "active" && !user.deletedAt } : null;
      },
      async createFromWhatsApp(phone) {
        const result = await accountForVerifiedPhone(auth, phone, "whatsapp");
        if (!profiles.profiles.has(result.userId)) profiles.add(result.userId, { phone, phoneVerifiedAt: now });
        return result;
      },
      hasAcceptedTerms: (userId) => hasAcceptedCurrentTerms(consents, userId),
      acceptTerms: (userId) => acceptSignupConsents({ consents, audit }, { userId, modelTraining: false, channel: "whatsapp" }),
      async setDisplayName(userId, name) {
        names.set(userId, cleanDisplayName(name));
      },
    },
    providers: () => [...providers].sort((a, b) => a.defaultSortOrder - b.defaultSortOrder),
    siteLink: async (userId) => `${APP_URL}/connexion/lien/${(await createSiteLink(auth, { userId })).token}`,
    appUrl: APP_URL,
    now: () => now,
  };
});

// ─── Outils de conversation ───

/** Vérifie les limites de WhatsApp sur chaque réponse (3 boutons de 20 caractères, 10 lignes de 24). */
function assertWhatsAppLimits(replies: readonly BotReply[]) {
  for (const r of replies) {
    if (r.kind === "buttons") {
      expect(r.buttons.length).toBeLessThanOrEqual(3);
      for (const b of r.buttons) expect(b.title.length).toBeLessThanOrEqual(20);
      expect(r.body.length).toBeLessThanOrEqual(1024);
    }
    if (r.kind === "list") {
      expect(r.rows.length).toBeLessThanOrEqual(10);
      expect(r.button.length).toBeLessThanOrEqual(20);
      for (const row of r.rows) {
        expect(row.title.length).toBeLessThanOrEqual(24);
        expect((row.description ?? "").length).toBeLessThanOrEqual(72);
      }
    }
  }
}

async function send(message: string | BotInput, phone = PHONE): Promise<BotReply[]> {
  const input: BotInput = typeof message === "string" ? { kind: "text", text: message } : message;
  const replies = await handleBotMessage(deps, { phone, phoneHash: `phone|${phone}`, message: input });
  assertWhatsAppLimits(replies);
  return replies;
}
const tap = (id: string, phone = PHONE) => send({ kind: "choice", id }, phone);

/** Tout le texte des réponses, pour chercher une phrase. */
const textOf = (replies: readonly BotReply[]) =>
  replies
    .map((r) =>
      r.kind === "list" ? [r.body, ...r.rows.map((row) => `${row.title} ${row.description ?? ""}`)].join("\n") : r.kind === "buttons" ? [r.body, ...r.buttons.map((b) => b.title)].join("\n") : r.body,
    )
    .join("\n");
/** Identifiants proposés (boutons et lignes). */
const choicesOf = (replies: readonly BotReply[]) =>
  replies.flatMap((r) => (r.kind === "buttons" ? r.buttons.map((b) => b.id) : r.kind === "list" ? r.rows.map((row) => row.id) : []));
const choiceStarting = (replies: readonly BotReply[], prefix: string) => {
  const id = choicesOf(replies).find((c) => c.startsWith(prefix));
  if (!id) throw new Error(`Aucun choix « ${prefix}… » dans : ${choicesOf(replies).join(", ")}`);
  return id;
};

/** Inscription complète par WhatsApp (conditions acceptées, prénom donné). */
async function signUp(phone = PHONE, name = "Awa"): Promise<string> {
  await send("Bonjour", phone);
  await tap("bot:cgu:oui", phone);
  await send(name, phone);
  const userId = await auth.store.findUserIdByPhoneHash(`phone|${phone}`);
  if (!userId) throw new Error("compte non créé");
  return userId;
}

/** Ajoute le compteur SONEB fictif (une facture de 6 354 F) depuis le menu « Ajouter un service ». */
async function addSonebByBot(label = "Maison") {
  next = ok(bill("FE800000000001", 6354, 20261218));
  await tap("bot:ajouter");
  await tap("bot:add:p:SONEB");
  await send(REF);
  await tap("bot:add:oui");
  return send(label);
}

// ─── Scénarios ───

describe("inscription par WhatsApp", () => {
  it("un numéro inconnu reçoit la présentation ; le compte n'est créé qu'après « J'accepte »", async () => {
    const welcome = await send("Bonjour");
    expect(textOf(welcome)).toMatch(/Bienvenue sur \*Kpoda\*/);
    expect(textOf(welcome)).toContain(`${APP_URL}/conditions`);
    expect(choicesOf(welcome)).toEqual(["bot:cgu:oui", "bot:cgu:non"]);
    expect(await auth.store.findUserIdByPhoneHash(`phone|${PHONE}`)).toBeNull();

    const created = await tap("bot:cgu:oui");
    expect(textOf(created)).toMatch(/Votre compte Kpoda est créé/);
    const userId = await auth.store.findUserIdByPhoneHash(`phone|${PHONE}`);
    expect(userId).not.toBeNull();
    // Conditions et confidentialité acceptées depuis WhatsApp ; l'IA reste refusée par défaut.
    expect(consents.records.filter((r) => r.userId === userId).map((r) => [r.purpose, r.granted, r.channel])).toEqual([
      ["terms", true, "whatsapp"],
      ["privacy", true, "whatsapp"],
      ["model_training", false, "whatsapp"],
    ]);

    const named = await send("  Awa  ");
    expect(names.get(userId!)).toBe("Awa");
    expect(textOf(named)).toMatch(/Enchanté Awa/);
    // On enchaîne sur le premier service : la liste des fournisseurs.
    expect(choicesOf(named)).toContain("bot:add:p:SONEB");
    expect(sessions.sessions.get(`phone|${PHONE}`)?.state).toBe("add:provider");
  });

  it("« Non merci » : rien n'est enregistré", async () => {
    await send("Salut");
    const declined = await tap("bot:cgu:non");
    expect(textOf(declined)).toMatch(/rien n'est enregistré/);
    expect(await auth.store.findUserIdByPhoneHash(`phone|${PHONE}`)).toBeNull();
  });

  it("un numéro d'un pays non ouvert ne crée pas de compte", async () => {
    const foreign = "+33612345678";
    await send("Bonjour", foreign);
    const refused = await tap("bot:cgu:oui", foreign);
    expect(textOf(refused)).toMatch(/pas encore disponible dans votre pays/);
    expect(await auth.store.findUserIdByPhoneHash(`phone|${foreign}`)).toBeNull();
  });

  it("conditions pas encore acceptées (nouvelle version) : redemandées avant tout le reste", async () => {
    await accountForVerifiedPhone(auth, PHONE, "whatsapp");
    const asked = await send("factures");
    expect(textOf(asked)).toMatch(/Nos conditions ont changé/);
    const menu = await tap("bot:cgu:oui");
    expect(choicesOf(menu)).toContain("bot:factures");
  });
});

describe("menu, mes factures, ajout d'un service automatique", () => {
  it("ajoute un compteur SONEB guidé par les questions du fournisseur, puis affiche les factures", async () => {
    await signUp();
    const menu = await send("menu");
    expect(textOf(menu)).toMatch(/Bonjour Awa/);
    expect(choicesOf(menu)).toEqual([
      "bot:factures",
      "bot:calendrier",
      "bot:ajouter",
      "bot:payer",
      "bot:proches",
      "bot:reglages",
      "bot:donnees",
      "bot:site",
      "bot:aide",
      "bot:conseiller",
    ]);

    const empty = await send("mes factures");
    expect(textOf(empty)).toMatch(/aucun service/);

    next = ok(bill("FE800000000001", 6354, 20261218));
    await tap("bot:ajouter");
    const question = await tap("bot:add:p:SONEB");
    expect(textOf(question)).toBe(findProvider("SONEB")!.fields[0]!.botQuestion + `\nExemple : ${findProvider("SONEB")!.fields[0]!.example}`);

    const preview = await send(REF);
    // Nom du titulaire masqué, et ce qui est dû.
    expect(textOf(preview)).toMatch(/au nom de \*T\S* K\S*\*/);
    expect(textOf(preview)).not.toContain("TESTEUR");
    expect(textOf(preview)).toMatch(/1 facture en cours : 6\s354\sFCFA/);

    await tap("bot:add:oui");
    const added = await send("Maison");
    expect(textOf(added)).toMatch(/C'est fait ✅ \*Maison\* est suivi/);
    expect(textOf(added)).toMatch(/1 facture en cours/);
    expect(sessions.sessions.get(`phone|${PHONE}`)).toMatchObject({ state: "idle", draft: {} });

    const bills = await send("Mes factures");
    expect(textOf(bills)).toMatch(/Voici vos échéances, Awa/);
    expect(textOf(bills)).toMatch(/\*Maison\* : 6\s354\sFCFA · /);
    expect(textOf(bills)).toMatch(/Total à payer : 6\s354\sFCFA/);
    expect(choicesOf(bills)).toEqual(["bot:payer", "bot:actualiser", "bot:menu"]);
  });

  it("référence inconnue chez le fournisseur : la question est reposée, rien n'est créé", async () => {
    const userId = await signUp();
    await tap("bot:ajouter");
    await tap("bot:add:p:SONEB");
    next = NOT_EXIST;
    const again = await send(REF);
    expect(textOf(again)).toMatch(/SONEB/);
    expect(sessions.sessions.get(`phone|${PHONE}`)?.state).toBe("add:field");
    expect(await services.store.listFollows(userId)).toHaveLength(0);
  });

  it("référence au mauvais format : message clair et même question", async () => {
    await signUp();
    await tap("bot:ajouter");
    await tap("bot:add:p:SONEB");
    const again = await send("12");
    expect(textOf(again)).toMatch(/format incorrect/);
    expect(sessions.sessions.get(`phone|${PHONE}`)?.state).toBe("add:field");
  });

  it("pendant un parcours, un mot-clé dans une réponse reste une réponse (« site web » est un nom)", async () => {
    const userId = await signUp();
    await addSonebByBot("site web");
    const [follow] = await services.store.listFollows(userId);
    expect(follow?.label).toBe("site web");
  });

  it("« Mes factures » revérifie ce qui date de plus d'une heure : une facture payée entre-temps est réglée", async () => {
    await signUp();
    await addSonebByBot();
    expect(textOf(await send("factures"))).toMatch(/Total à payer/);
    advance(2 * 3600_000);
    next = ok(); // payée sur le site officiel
    const bills = await send("factures");
    expect(textOf(bills)).toMatch(/Tout est réglé ✅/);
  });

  it("l'étape en cours est oubliée après 30 minutes sans message", async () => {
    await signUp();
    await tap("bot:ajouter");
    await tap("bot:add:p:SONEB");
    advance(31 * 60_000);
    const replies = await send(REF);
    expect(textOf(replies)).toMatch(/Je n'ai pas compris/);
  });
});

describe("échéance manuelle (loyer)", () => {
  it("nom, montant, date et fréquence, avec des saisies mal comprises au passage", async () => {
    const userId = await signUp();
    await tap("bot:ajouter");
    const nameQuestion = await tap("bot:add:p:LOYER");
    expect(textOf(nameQuestion)).toMatch(/Comment voulez-vous appeler cette échéance/);
    await send("Loyer Fidjrossè");
    expect(textOf(await send("beaucoup"))).toMatch(/Je n'ai pas compris ce montant/);
    await send("60 000 F");
    expect(textOf(await send("32/13"))).toMatch(/Je n'ai pas compris cette date/);
    const frequencies = await send("05/01");
    expect(choicesOf(frequencies)).toEqual(["bot:add:f:monthly", "bot:add:f:quarterly", "bot:add:f:yearly", "bot:add:f:once"]);
    const added = await tap("bot:add:f:monthly");
    expect(textOf(added)).toMatch(/\*Loyer Fidjrossè\* est suivi/);

    const schedule = await services.store.getSchedule((await services.store.listFollows(userId))[0]!.serviceAccountId);
    // « 05/01 » le 7 décembre : le 5 janvier qui vient.
    expect(schedule).toMatchObject({ amount: 60000, frequency: "monthly", dayOfMonth: 5 });
    expect(schedule?.nextDueDate.toISOString().slice(0, 10)).toBe("2027-01-05");
  });
});

describe("« Autre échéance » : la catégorie, puis le nom", () => {
  const finish = async () => {
    await send("25000");
    await send("05/01");
    return tap("bot:add:f:monthly");
  };
  const added = async (userId: string) => (await getSummary(services, { userId, via: "whatsapp" })).services[0]!;

  it("catégorie choisie dans la liste", async () => {
    const userId = await signUp();
    await tap("bot:ajouter");
    const question = await tap("bot:add:p:AUTRE");
    expect(textOf(question)).toMatch(/Quelle catégorie/);
    const choices = choicesOf(question);
    expect(choices).toContain("bot:add:passer");
    expect(choices.length).toBeLessThanOrEqual(10);
    expect(textOf(await tap("bot:add:s:0"))).toMatch(/Comment voulez-vous appeler/);
    await send("Toyota de Koffi");
    expect(textOf(await finish())).toMatch(/\*Toyota de Koffi\* est suivi/);
    expect(await added(userId)).toMatchObject({ name: "Toyota de Koffi", providerLabel: "Location véhicule" });
  });

  it("catégorie écrite, d'abord trop longue : la question revient aussitôt", async () => {
    const userId = await signUp();
    await tap("bot:ajouter");
    await tap("bot:add:p:AUTRE");
    expect(textOf(await send("une catégorie bien trop longue pour tenir"))).toMatch(/trop long[\s\S]*Quelle catégorie/);
    await send("cotisation église");
    await send("Paroisse");
    await finish();
    expect(await added(userId)).toMatchObject({ name: "Paroisse", providerLabel: "Cotisation église" });
  });

  it("« Passer » : sans catégorie ; le nom, lui, est obligatoire", async () => {
    const userId = await signUp();
    await tap("bot:ajouter");
    await tap("bot:add:p:AUTRE");
    await tap("bot:add:passer");
    expect(textOf(await tap("bot:add:passer"))).toMatch(/Comment voulez-vous appeler/);
    await send("Toyota");
    await finish();
    expect(await added(userId)).toMatchObject({ name: "Toyota", providerLabel: "Autre échéance" });
  });
});

describe("payer, j'ai payé, ouvrir le site", () => {
  it("un seul service à payer : le lien de paiement part tout de suite", async () => {
    await signUp();
    await addSonebByBot();
    const pay = await send("payer");
    expect(textOf(pay)).toMatch(/\*Maison\* : 6\s354\sFCFA/);
    expect(textOf(pay)).toMatch(new RegExp(`${APP_URL}/p/jeton-de-test-\\d{6}`));
  });

  it("« J'ai payé » : confirmation, puis l'échéance est réglée", async () => {
    const userId = await signUp();
    await addSonebByBot();
    const confirm = await send("J'ai payé");
    const ok = choiceStarting(confirm, "bot:paid:ok:");
    expect(textOf(confirm)).toMatch(/Vous avez payé \*Maison\* \(6\s354\sFCFA\)/);
    const done = await tap(ok);
    expect(textOf(done)).toMatch(/Merci, c'est noté ✅/);
    expect((await getSummary(services, { userId, via: "web" })).amountDue).toBe(0);
    // Deuxième clic sur le même bouton : rien ne change.
    expect(textOf(await tap(ok))).toMatch(/déjà réglée/);
  });

  it("un bouton qui vise l'échéance d'un autre compte ne fait rien", async () => {
    const other = await signUp(OTHER_PHONE, "Koffi");
    next = ok(bill("FE800000000001", 6354, 20261218));
    await addService(services, { userId: other, providerCode: "SONEB", fields: { reference: REF }, via: "web" });
    const [otherDue] = (await getSummary(services, { userId: other, via: "web" })).services[0]!.openDues;

    await signUp();
    const replies = await tap(`bot:paid:ok:${otherDue!.id}`);
    expect(textOf(replies)).toMatch(/Élément introuvable/);
    expect((await getSummary(services, { userId: other, via: "web" })).amountDue).toBe(6354);
  });

  it("« site » : lien de connexion à usage unique, valable 15 minutes", async () => {
    const userId = await signUp();
    const replies = await send("site");
    const url = /https:\/\/kpoda\.test\/connexion\/lien\/(\S+)/.exec(textOf(replies));
    expect(url).not.toBeNull();
    const token = url![1]!;

    await expect(consumeSiteLink(auth, { token, ipHash: null })).resolves.toEqual({ userId });
    await expect(consumeSiteLink(auth, { token, ipHash: null })).rejects.toBeInstanceOf(AuthError);

    const late = await createSiteLink(auth, { userId });
    advance(16 * 60_000);
    await expect(consumeSiteLink(auth, { token: late.token, ipHash: null })).rejects.toBeInstanceOf(AuthError);
    // Secret modifié : refusé.
    const forged = (await createSiteLink(auth, { userId })).token.replace(/.$/, (c) => (c === "a" ? "b" : "a"));
    await expect(consumeSiteLink(auth, { token: forged, ipHash: null })).rejects.toBeInstanceOf(AuthError);
  });

  it("conversation reprise par un conseiller : le bot se tait", async () => {
    await signUp();
    sessions.setMode(`phone|${PHONE}`, "human");
    expect(await send("factures")).toEqual([]);
  });

  it("« menu » rappelle le bot pendant l'attente d'un conseiller", async () => {
    await signUp();
    sessions.setMode(`phone|${PHONE}`, "human");
    expect(await send("le menu ne marche pas")).toEqual([]);
    expect((await send("Menu")).length).toBeGreaterThan(0);
    expect(sessions.sessions.get(`phone|${PHONE}`)?.mode).toBe("bot");
  });
});

// ─── Partie 2 : proches, réglages, mes données, conseiller ───

describe("mes proches", () => {
  it("ajoute un proche par email, puis le retire", async () => {
    const userId = await signUp();
    await send("menu");
    const list = await tap("bot:proches");
    expect(textOf(list)).toMatch(/Vous n'avez encore ajouté personne/);
    await tap("bot:proche:ajouter");
    // « Maman » est une réponse, pas un mot-clé.
    const way = await send("Maman");
    expect(choicesOf(way)).toEqual(["bot:proche:email", "bot:proche:whatsapp"]);
    await tap("bot:proche:email");
    const bad = await send("pas-une-adresse");
    expect(sessions.sessions.get(`phone|${PHONE}`)?.state).toBe("contact:address");
    expect(textOf(bad)).toMatch(/email/i);
    const added = await send("maman@exemple.test");
    expect(textOf(added)).toMatch(/C'est fait ✅/);
    const [person] = await services.store.listContacts(userId);
    expect(person?.label).toBe("Maman");
    expect(person?.status).toBe("PENDING");

    const choose = await tap("bot:proche:retirer");
    const pick = choiceStarting(choose, "bot:proche:x:");
    const confirm = await tap(pick);
    expect(textOf(confirm)).toMatch(/Retirer \*Maman\*/);
    const removed = await tap(choiceStarting(confirm, "bot:proche:x:ok:"));
    expect(textOf(removed)).toMatch(/ne recevra plus vos rappels/);
    expect((await services.store.listContacts(userId)).every((c) => c.status !== "PENDING" && c.status !== "ACTIVE")).toBe(true);
  });

  it("choisit les services d'un proche : décocher, garder au moins un service, tout remettre", async () => {
    const userId = await signUp();
    await addSonebByBot("Maison");
    const { addService, inviteContact } = await import("@/core/use-cases");
    for (let i = 1; i <= 8; i += 1) {
      await addService(services, { userId, providerCode: "LOYER", fields: { name: `Loyer ${i}` }, via: "web", schedule: { amount: 1000, frequency: "monthly", firstDueDate: "2026-12-20" } });
    }
    const person = await inviteContact(services, { userId, email: "maman@exemple.test", label: "Maman", via: "web" });
    const contacts = await tap("bot:proches");
    expect(textOf(contacts)).toMatch(/Reçoit : tous vos services/);

    // 9 services : 6 par page, et jamais plus de 10 lignes (limite de WhatsApp).
    const page1 = await tap(choiceStarting(contacts, "bot:proche:s:"));
    expect(choicesOf(page1)).toHaveLength(10);
    const page2 = await tap(`bot:proche:s:${person.id}:1`);
    expect(choicesOf(page2).filter((c) => c.startsWith("bot:proche:t:"))).toHaveLength(3);

    // Depuis « Tous », décocher un service garde les autres.
    const toggles = choicesOf(page1).filter((c) => c.startsWith("bot:proche:t:"));
    await tap(toggles[0]!);
    const follows = await services.store.listFollows(userId);
    const choice = async () => (await services.store.listContacts(userId))[0]!;
    expect((await choice()).allServices).toBe(false);
    expect((await choice()).followIds).toHaveLength(follows.length - 1);

    // Le dernier ne se décoche pas.
    await services.store.setContactServices([person.id], { allServices: false, followIds: [follows[0]!.id] });
    expect(textOf(await tap(`bot:proche:t:${person.id}:${follows[0]!.id}:0`))).toMatch(/garder au moins un service/);
    expect((await choice()).followIds).toEqual([follows[0]!.id]);

    await tap(`bot:proche:tous:${person.id}`);
    expect(await choice()).toMatchObject({ allServices: true, followIds: [] });
  });

  it("partage : accepter, voir en lecture seule, payer sans « J'ai payé », fermer l'accès, quitter", async () => {
    const { inviteContact } = await import("@/core/use-cases");
    // Koffi suit un compteur et un loyer, et les partage avec la personne qui écrit (PHONE).
    const koffi = await signUp(OTHER_PHONE, "Koffi");
    const { addService } = await import("@/core/use-cases");
    next = ok(bill("FE800000000001", 12_500, 20261215));
    await addService(services, { userId: koffi, providerCode: "SONEB", fields: { reference: REF }, label: "Maison", via: "web" });
    await addService(services, { userId: koffi, providerCode: "LOYER", fields: { name: "Loyer" }, via: "web", schedule: { amount: 1000, frequency: "monthly", firstDueDate: "2026-12-10" } });
    services.store.people.set(koffi, { displayName: "Koffi", email: null, phone: OTHER_PHONE });
    const userId = await signUp();
    services.store.people.set(userId, { displayName: "Awa", email: null, phone: PHONE });
    const person = await inviteContact(services, { userId: koffi, phone: PHONE, label: "Awa", appAccess: true, via: "web" });

    // Avant l'accord : un prénom et un nombre, aucun nom de service.
    const bills = await tap("bot:factures");
    expect(textOf(bills)).toMatch(/\*Koffi\* partage 2 services avec vous/);
    expect(textOf(bills)).not.toMatch(/Maison|Loyer/);
    expect(textOf(await tap(`bot:partage:oui:${person.id}`))).toMatch(/C'est fait ✅/);

    const after = textOf(await tap("bot:factures"));
    expect(after).toMatch(/Partagé par Koffi\* \(lecture seule\)/);
    expect(after).toMatch(/Maison/);
    expect(after).not.toMatch(/Total à payer|partage 2 services/);

    // Payer : le lien, sans « J'ai payé » ; et rien à déclarer payé.
    const pay = await tap("bot:payer");
    expect(textOf(pay)).toMatch(/\/p\//);
    expect(choicesOf(pay)).not.toContain("bot:paye");
    expect(textOf(pay)).not.toMatch(/J'ai payé/);
    const dueId = (await services.store.listDues((await services.store.listSharedFollows(userId))[0]!.serviceAccountId))[0]!.id;
    expect(textOf(await tap(`bot:paid:ok:${dueId}`))).toMatch(/Ce service est à Koffi/);

    // Koffi ferme l'accès depuis la liste de services d'Awa, puis le rouvre.
    const list = await tap(`bot:proche:s:${person.id}:0`, OTHER_PHONE);
    const access = choiceStarting(list, "bot:proche:acces:");
    expect(textOf(await tap(access, OTHER_PHONE))).toMatch(/ne voit plus vos services/);
    expect(await services.store.listSharedFollows(userId)).toEqual([]);
    expect(textOf(await tap(access, OTHER_PHONE))).toMatch(/après son accord/);
    await tap(`bot:partage:oui:${person.id}`);

    // Awa quitte, après confirmation.
    const contacts = await tap("bot:proches");
    expect(textOf(contacts)).toMatch(/Partagent leurs services avec vous\* : Koffi/);
    const koffiCard = await tap(choiceStarting(contacts, "bot:partage:voir:"));
    const confirm = await tap(choiceStarting(koffiCard, "bot:partage:quitter:"));
    expect(textOf(await tap(choiceStarting(confirm, "bot:partage:quitter:ok:")))).toMatch(/ne voyez plus/);
    expect(await services.store.listSharedFollows(userId)).toEqual([]);
    const card = textOf(await tap("bot:proches", OTHER_PHONE));
    expect(card).toMatch(/A quitté le partage/);
    expect(card).not.toMatch(/reçoit vos rappels|Reçoit :/);
  });

  it("partage en retour : proposé après « Accepter », un service choisi, l'autre accepte", async () => {
    const { addService, inviteContact } = await import("@/core/use-cases");
    const koffi = await signUp(OTHER_PHONE, "Koffi");
    const userId = await signUp();
    const manual = (id: string, name: string) =>
      addService(services, { userId: id, providerCode: "LOYER", fields: { name }, via: "web", schedule: { amount: 1000, frequency: "monthly", firstDueDate: "2026-12-10" } });
    await manual(koffi, "Loyer Koffi");
    services.store.people.set(koffi, { displayName: "Koffi", email: null, phone: OTHER_PHONE });
    services.store.people.set(userId, { displayName: "Awa", email: null, phone: PHONE });
    const first = await inviteContact(services, { userId: koffi, phone: PHONE, appAccess: true, via: "web" });

    // Sans service à partager : rien n'est proposé.
    const accepted = await tap(`bot:partage:oui:${first.id}`);
    expect(choicesOf(accepted).some((c) => c.startsWith("bot:retour:"))).toBe(false);
    await manual(userId, "Loyer Awa");
    await manual(userId, "Garage");

    const contacts = await tap("bot:proches");
    const card = await tap(choiceStarting(contacts, "bot:partage:voir:"));
    expect(textOf(card)).toMatch(/Vos services ne lui sont pas montrés/);
    const choose = await tap(choiceStarting(card, "bot:retour:"));
    expect(textOf(choose)).toMatch(/Partager aussi mes services avec Koffi/);
    const one = choiceStarting(choose, "bot:retour:un:");
    expect(textOf(await tap(one))).toMatch(/C'est proposé ✅ \*Koffi\*/);
    expect(await services.store.listSharedFollows(koffi)).toEqual([]);
    expect(textOf(await tap("bot:proches"))).toMatch(/par son compte Kpoda[\s\S]*Partage aussi 1 service avec vous/);
    // Toucher deux fois : pas de deuxième proposition.
    await tap(one);
    expect((await services.store.listContacts(userId)).length).toBe(1);

    const offer = await tap("bot:proches", OTHER_PHONE);
    expect(textOf(offer)).toMatch(/\*Awa\* partage 1 service avec vous/);
    const done = await tap(choiceStarting(offer, "bot:partage:oui:"), OTHER_PHONE);
    expect(choicesOf(done).some((c) => c.startsWith("bot:retour:"))).toBe(false); // déjà dans les deux sens
    expect((await services.store.listSharedFollows(koffi)).length).toBe(1);

    // La liste à cocher n'a pas d'accès à fermer pour quelqu'un connu par son compte.
    const list = await tap(choiceStarting(await tap("bot:proches"), "bot:proche:s:"));
    expect(choicesOf(list).some((c) => c.startsWith("bot:proche:acces:"))).toBe(false);
  });

  it("WhatsApp en pause : le proche est ajouté par email, sans question", async () => {
    await signUp();
    deps = { ...deps, whatsappEnabled: false };
    await tap("bot:proche:ajouter");
    const asked = await send("Papa");
    expect(textOf(asked)).toMatch(/adresse email/);
  });

  it("un bouton qui vise le proche d'un autre compte ne fait rien", async () => {
    const other = await signUp(OTHER_PHONE, "Koffi");
    const { inviteContact } = await import("@/core/use-cases");
    const person = await inviteContact(services, { userId: other, email: "proche@exemple.test", via: "web" });
    await signUp();
    const replies = await tap(`bot:proche:x:ok:${person.id}`);
    expect(textOf(replies)).toMatch(/introuvable/i);
    expect((await services.store.listContacts(other))[0]?.status).toBe("PENDING");
  });
});

describe("réglages", () => {
  it("change le jour et l'heure du résumé, avec une saisie mal comprise au passage", async () => {
    const userId = await signUp();
    const settings = await tap("bot:reglages");
    expect(textOf(settings)).toMatch(/Vos réglages/);
    await tap("bot:reglages:jour");
    expect(textOf(await send("35"))).toMatch(/entre 1 et 28/);
    expect(textOf(await send("12"))).toMatch(/C'est enregistré ✅/);
    await tap("bot:reglages:heure");
    await send("19 h");
    const saved = await getProfile(profile, userId);
    expect([saved.reminderDay, saved.reminderHour]).toEqual([12, 19]);
  });

  it("coupe puis rallume un type de message", async () => {
    const userId = await signUp();
    const types = await tap("bot:reglages:types");
    const first = choiceStarting(types, "bot:type:");
    const key = first.slice("bot:type:".length) as keyof Awaited<ReturnType<typeof getProfile>>["notifications"];
    const before = (await getProfile(profile, userId)).notifications[key];
    await tap(first);
    expect((await getProfile(profile, userId)).notifications[key]).toBe(!before);
  });
});

describe("mes données", () => {
  it("un consentement se change d'un toucher ; le téléchargement passe par un lien vers le site", async () => {
    const userId = await signUp();
    const data = await send("mes données");
    expect(choicesOf(data)).toContain("bot:consent:analytics");
    const before = (await getConsents(profile, userId)).analytics;
    await tap("bot:consent:analytics");
    expect((await getConsents(profile, userId)).analytics).toBe(!before);
    const exported = await tap("bot:donnees:export");
    expect(textOf(exported)).toMatch(/https:\/\/kpoda\.test\/connexion\/lien\//);
  });

  it("suppression du compte : il faut écrire SUPPRIMER ; sinon rien n'est effacé", async () => {
    const userId = await signUp();
    await tap("bot:donnees:supprimer");
    expect(textOf(await send("oui"))).toMatch(/Suppression annulée/);
    expect(deleted).toEqual([]);

    await tap("bot:donnees:supprimer");
    const gone = await send("supprimer");
    expect(textOf(gone)).toMatch(/Votre compte Kpoda est supprimé/);
    expect(deleted).toEqual([userId]);
    // Rien n'est gardé de la conversation.
    expect(sessions.sessions.has(`phone|${PHONE}`)).toBe(false);
  });
});

describe("parler à un conseiller", () => {
  it("la demande est enregistrée, puis le bot se tait 48 h au plus", async () => {
    const userId = await signUp();
    await tap("bot:conseiller");
    expect(textOf(await send("aide"))).toMatch(/10 caractères au moins/);
    const sent = await send("Ma facture SBEE n'apparaît pas depuis lundi");
    expect(textOf(sent)).toMatch(/Votre demande est transmise/);
    expect(tickets).toEqual([{ userId, message: "Ma facture SBEE n'apparaît pas depuis lundi" }]);

    advance(3600_000);
    expect(await send("factures")).toEqual([]);
    // La fenêtre de 24 h reste ouverte pour que le conseiller puisse répondre.
    expect(sessions.sessions.get(`phone|${PHONE}`)?.windowEndsAt.getTime()).toBe(now.getTime() + 24 * 3600_000);

    advance(48 * 3600_000);
    expect(textOf(await send("factures"))).toMatch(/Vous ne suivez encore aucun service/);
    expect(sessions.sessions.get(`phone|${PHONE}`)?.mode).toBe("bot");
  });

  it("« conseiller » écrit en toutes lettres ouvre aussi la demande", async () => {
    await signUp();
    expect(textOf(await send("Je veux parler à un conseiller"))).toMatch(/Écrivez votre question/);
  });
});

describe("aiguillage et dates", () => {
  it("reconnaît les mots-clés courants, accents et majuscules compris", () => {
    const intent = (text: string) => mainIntentOf({ kind: "text", text })?.intent ?? null;
    expect(intent("Bonjour")).toBe("menu");
    expect(intent("J'ai payé")).toBe("paid");
    expect(intent("Je veux PAYER")).toBe("pay");
    expect(intent("mes factures svp")).toBe("bills");
    expect(intent("Actualiser")).toBe("refresh");
    expect(intent("calendrier")).toBe("calendar");
    expect(intent("mon agenda du mois prochain")).toBe("calendar");
    expect(intent("ouvrir le site")).toBe("site");
    expect(intent("aide")).toBe("help");
    expect(intent("Mes proches")).toBe("contacts");
    expect(intent("réglages")).toBe("settings");
    expect(intent("supprimer mon compte")).toBe("data");
    expect(intent("service client")).toBe("support");
    expect(intent("Maison Calavi")).toBeNull();
  });

  it("lit les dates saisies à la main", () => {
    const today = new Date("2026-12-07T09:00:00Z");
    expect(parseDueDate("05/01", today)).toBe("2027-01-05");
    expect(parseDueDate("20/12", today)).toBe("2026-12-20");
    expect(parseDueDate("01/12", today)).toBe("2026-12-01");
    expect(parseDueDate("5-1-27", today)).toBe("2027-01-05");
    expect(parseDueDate("29/02/2027", today)).toBeNull();
    expect(parseDueDate("demain", today)).toBeNull();
  });
});

describe("calendrier", () => {
  it("le mois en cours, jour par jour, puis le mois suivant ; vide sans service", async () => {
    const userId = await signUp();
    const empty = await tap("bot:calendrier");
    expect(textOf(empty)).toMatch(/calendrier est vide/);

    const { addService } = await import("@/core/use-cases");
    await addService(services, { userId, providerCode: "LOYER", fields: { name: "Boutique" }, via: "web", schedule: { amount: 25_000, frequency: "monthly", firstDueDate: "2026-12-20" } });
    const dec = await send("calendrier");
    expect(textOf(dec)).toMatch(/Calendrier – décembre 2026/);
    expect(textOf(dec)).toMatch(/\*Dim\. 20\*\n🧾 Boutique · 25\s000\sFCFA – À payer/u);
    expect(choicesOf(dec)).toEqual(["bot:cal:2026-11", "bot:cal:2027-01", "bot:menu"]);

    const jan = await tap("bot:cal:2027-01");
    expect(textOf(jan)).toMatch(/Calendrier – janvier 2027/);
    expect(textOf(jan)).toMatch(/\*Mer\. 20\*/);
    expect(choicesOf(jan)).toEqual(["bot:cal:2026-12", "bot:cal:2027-02", "bot:menu"]);
  });
});
