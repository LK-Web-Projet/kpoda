/**
 * Bot WhatsApp (documentation/pipeline.md, étape 8, partie 1) : conversations complètes, sans
 * WhatsApp ni base, avec les vrais cas d'usage (SONEB, LOYER…), des réponses HTTP simulées et
 * des stockages en mémoire. Données fictives uniquement.
 */
import { beforeEach, describe, expect, it } from "vitest";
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
import { cleanDisplayName } from "@/core/profile";
import { createMemoryConsentStore } from "@/core/profile/memory-store";
import type { HttpResult } from "@/core/providers";
import { findProvider, providers } from "@/core/providers/registry";
import { createMemoryRateLimitStore } from "@/core/security";
import { addService, getSummary, type ServiceDeps } from "@/core/use-cases";
import { createMemoryServiceStore } from "@/core/use-cases/memory-store";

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
let services: ServiceDeps;
let auth: AuthDeps;
let consents: ReturnType<typeof createMemoryConsentStore>;
let sessions: MemoryBotSessionStore;
let names: Map<string, string | null>;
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
  deps = {
    services,
    sessions,
    users: {
      async findByPhone(phone) {
        const id = await auth.store.findUserIdByPhoneHash(`phone|${phone}`);
        const user = id ? await auth.store.findUser(id) : null;
        return user ? { id: user.id, displayName: names.get(user.id) ?? null, active: user.status === "active" && !user.deletedAt } : null;
      },
      createFromWhatsApp: (phone) => accountForVerifiedPhone(auth, phone, "whatsapp"),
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
    expect(choicesOf(menu)).toEqual(["bot:factures", "bot:actualiser", "bot:ajouter", "bot:payer", "bot:paye", "bot:site", "bot:aide"]);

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
});

describe("aiguillage et dates", () => {
  it("reconnaît les mots-clés courants, accents et majuscules compris", () => {
    const intent = (text: string) => mainIntentOf({ kind: "text", text })?.intent ?? null;
    expect(intent("Bonjour")).toBe("menu");
    expect(intent("J'ai payé")).toBe("paid");
    expect(intent("Je veux PAYER")).toBe("pay");
    expect(intent("mes factures svp")).toBe("bills");
    expect(intent("Actualiser")).toBe("refresh");
    expect(intent("ouvrir le site")).toBe("site");
    expect(intent("aide")).toBe("help");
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
