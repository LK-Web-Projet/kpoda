import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  accountForVerifiedEmail,
  accountForVerifiedPhone,
  answerPhoneVerification,
  answerWhatsAppLogin,
  type AuthCrypto,
  type AuthDeps,
  checkWhatsAppLogin,
  confirmEmailVerification,
  describeDevice,
  extractWaLoginCode,
  LOGIN_CODE_MAX_ATTEMPTS,
  loginWithGoogle,
  maskEmail,
  normalizeEmail,
  phoneVerificationStatus,
  receivePhoneVerificationMessage,
  READABLE_CODE_ALPHABET,
  receiveWhatsAppLoginMessage,
  requestLoginCode,
  revokeSession,
  SESSION_TTL_MS,
  startEmailVerification,
  startPhoneVerification,
  startSession,
  startWhatsAppLogin,
  validateSession,
  verifyLoginCode,
} from "@/core/auth";
import { createMemoryAuthStore, type MemoryAuthStore } from "@/core/auth/memory-store";
import { acceptSignupConsents, CONSENT_VERSIONS, type ConsentChoice, type ConsentStore, hasAcceptedCurrentTerms } from "@/core/consent";
import { AuthError, BlockedError, RateLimitedError, ValidationError } from "@/core/errors";
import {
  type AuditEntry,
  type BlockEntry,
  type BlockedIdentityType,
  createMemoryRateLimitStore,
} from "@/core/security";
import {
  blindIndex,
  generateOtp,
  generateReadableCode,
  hashOtp,
  hashToken,
  randomToken,
  verifyOtp,
} from "@/lib/crypto/hash";

// ─── Banc d'essai : stockages en mémoire, clés de test, horloge maîtrisée ───

const INDEX_KEY = randomBytes(32);
const PEPPER = randomBytes(32);

const crypto: AuthCrypto = {
  index: (domain, value) => blindIndex(value, INDEX_KEY, domain),
  codeHash: (code, context) => hashOtp(code, PEPPER, context),
  codeMatches: (code, hash, context) => verifyOtp(code, hash, PEPPER, context),
  tokenHash: hashToken,
  randomToken: () => randomToken(32),
  numericCode: () => generateOtp(6),
  readableCode: () => generateReadableCode(READABLE_CODE_ALPHABET, 8),
};

const GOOGLE_CLIENT_ID = "client-test.apps.googleusercontent.com";
const IP = "ip-hash-test";
const PHONE = "+2290197000081";
const OTHER_PHONE = "+2290196000042";

let now: Date;
let store: MemoryAuthStore;
let audit: AuditEntry[];
let blocks: Map<string, BlockEntry>;
let deps: AuthDeps;
/** Derniers codes « envoyés », par destinataire. */
let outbox: Map<string, string>;

const send = async (target: string, code: string) => {
  outbox.set(target, code);
};
const advance = (ms: number) => {
  now = new Date(now.getTime() + ms);
};

beforeEach(() => {
  now = new Date("2026-12-03T09:00:00Z");
  store = createMemoryAuthStore();
  audit = [];
  blocks = new Map();
  outbox = new Map();
  deps = {
    store,
    crypto,
    rateLimits: createMemoryRateLimitStore(),
    blocklist: {
      async find(type: BlockedIdentityType, valueHash: string) {
        return blocks.get(`${type}:${valueHash}`) ?? null;
      },
      async block(type, valueHash, until, reason) {
        blocks.set(`${type}:${valueHash}`, { until, reason });
      },
    },
    audit: {
      async append(entry) {
        audit.push(entry);
      },
    },
    now: () => now,
  };
});

async function requestEmail(email = "Awa.Kouassi@Gmail.com") {
  const requested = await requestLoginCode(deps, { channel: "email", input: email }, { ipHash: IP, device: null }, send);
  const code = outbox.get(email.trim().toLowerCase());
  if (!code) throw new Error("aucun code envoyé");
  return { ...requested, code };
}

const verify = (tokenId: string, code: string) => verifyLoginCode(deps, { tokenId, code }, { ipHash: IP });
const wrongCode = (code: string) => (code === "000000" ? "111111" : "000000");

function googleClaims(overrides: Record<string, unknown> = {}) {
  return {
    iss: "https://accounts.google.com",
    aud: GOOGLE_CLIENT_ID,
    sub: "google-sub-123",
    email: "awa.kouassi@gmail.com",
    email_verified: true,
    given_name: "Awa",
    exp: Math.floor(now.getTime() / 1000) + 3600,
    ...overrides,
  };
}

// ─── Code par email ───

describe("connexion par code email", () => {
  it("crée le compte au premier code, puis retrouve le même compte", async () => {
    const first = await requestEmail();
    expect(first.maskedTarget).toBe("aw••••••@gmail.com");
    expect(first.code).toMatch(/^\d{6}$/);
    const login1 = await verify(first.tokenId, first.code);
    expect(login1).toMatchObject({ created: true, method: "email" });

    const second = await requestEmail("awa.kouassi@gmail.com");
    const login2 = await verify(second.tokenId, ` ${second.code.slice(0, 3)} ${second.code.slice(3)} `);
    expect(login2).toMatchObject({ userId: login1.userId, created: false });

    const user = store.users.get(login1.userId);
    expect(user?.email).toBe("awa.kouassi@gmail.com");
    expect(user?.emailVerifiedAt).toEqual(now);
  });

  it("refuse une adresse invalide sans rien envoyer ni compter", async () => {
    await expect(
      requestLoginCode(deps, { channel: "email", input: "pas-une-adresse" }, { ipHash: IP, device: null }, send),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(outbox.size).toBe(0);
  });

  it("attaque : un code déjà utilisé ne sert pas deux fois", async () => {
    const { tokenId, code } = await requestEmail();
    await verify(tokenId, code);
    await expect(verify(tokenId, code)).rejects.toMatchObject({ reason: "expired" });
  });

  it("attaque : un code expiré (10 min) est refusé", async () => {
    const { tokenId, code } = await requestEmail();
    advance(10 * 60 * 1000);
    await expect(verify(tokenId, code)).rejects.toMatchObject({ reason: "expired" });
  });

  it("attaque : 5 essais au plus, puis le bon code lui-même est refusé", async () => {
    const { tokenId, code } = await requestEmail();
    for (let i = 1; i <= LOGIN_CODE_MAX_ATTEMPTS; i += 1) {
      const error = await verify(tokenId, wrongCode(code)).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AuthError);
      expect((error as AuthError).reason).toBe("invalid_code");
    }
    await expect(verify(tokenId, code)).rejects.toMatchObject({ reason: "expired" });
    expect(audit.filter((e) => e.action === "security.otp_failed")).toHaveLength(LOGIN_CODE_MAX_ATTEMPTS);
  });

  it("un nouveau code remplace le précédent", async () => {
    const first = await requestEmail();
    await requestEmail();
    await expect(verify(first.tokenId, first.code)).rejects.toMatchObject({ reason: "expired" });
  });

  it("attaque : trop de demandes de code pour une adresse (3 par heure)", async () => {
    await requestEmail();
    await requestEmail();
    await requestEmail();
    await expect(requestEmail()).rejects.toBeInstanceOf(RateLimitedError);
    expect(audit.some((e) => e.action === "security.rate_limited")).toBe(true);
  });

  it("attaque : force brute répartie sur plusieurs codes → adresse bloquée 1 heure", async () => {
    const email = "cible@example.com";
    // 10 échecs autorisés par heure et par adresse ; le 11e déclenche le blocage.
    let failures = 0;
    for (let round = 0; round < 3 && failures <= 10; round += 1) {
      const { tokenId, code } = await requestEmail(email);
      for (let i = 0; i < LOGIN_CODE_MAX_ATTEMPTS && failures <= 10; i += 1) {
        await verify(tokenId, wrongCode(code)).catch(() => undefined);
        failures += 1;
      }
    }
    expect(audit.some((e) => e.action === "security.blocked")).toBe(true);
    advance(60 * 60 * 1000 - 1000);
    await expect(requestEmail(email)).rejects.toBeInstanceOf(BlockedError);
    advance(2000);
    await expect(requestEmail(email)).resolves.toMatchObject({ maskedTarget: "ci•••@example.com" });
  });
});

// ─── Code par WhatsApp (repli) ───

describe("inscriptions fermées (réglage du back-office)", () => {
  it("un compte existant se connecte, aucun nouveau compte n'est créé", async () => {
    const { userId } = await accountForVerifiedEmail(deps, "awa.test@exemple.bj");
    const closed: AuthDeps = { ...deps, signupsOpen: async () => false };
    expect(await accountForVerifiedEmail(closed, "awa.test@exemple.bj")).toEqual({ userId, created: false });
    await expect(accountForVerifiedEmail(closed, "nouveau@exemple.bj")).rejects.toMatchObject({ name: "AuthError", reason: "signups_closed" });
    expect((await accountForVerifiedEmail({ ...deps, signupsOpen: async () => true }, "nouveau@exemple.bj")).created).toBe(true);
  });
});

describe("inscriptions du site comptées une fois", () => {
  it("à la création du compte seulement, avec la bonne méthode", async () => {
    const seen: string[] = [];
    deps = { ...deps, onWebSignUp: async ({ method }) => void seen.push(method) };
    for (let i = 0; i < 2; i += 1) {
      const { tokenId, code } = await requestEmail("awa@exemple.bj");
      await verify(tokenId, code);
    }
    await loginWithGoogle(deps, googleClaims({ email: "awa@exemple.bj" }), { clientId: GOOGLE_CLIENT_ID, now, ipHash: IP });
    await loginWithGoogle(deps, googleClaims({ sub: "autre", email: "koffi@exemple.bj" }), { clientId: GOOGLE_CLIENT_ID, now, ipHash: IP });
    await accountForVerifiedPhone(deps, PHONE);
    await accountForVerifiedPhone(deps, OTHER_PHONE, "whatsapp"); // le bot compte les siens
    expect(seen).toEqual(["email", "google", "whatsapp"]);
  });
});

describe("code par WhatsApp (repli)", () => {
  it("accepte un numéro béninois, même à l'ancien format, et crée un compte par numéro", async () => {
    const requested = await requestLoginCode(
      deps,
      { channel: "whatsapp", input: "97 00 00 81", allowedCallingCodes: ["229"] },
      { ipHash: IP, device: null },
      send,
    );
    expect(requested.maskedTarget).toBe("+229 01 ** ** ** 81");
    const login = await verify(requested.tokenId, outbox.get(PHONE) ?? "");
    expect(login).toMatchObject({ created: true, method: "whatsapp" });
    expect(store.users.get(login.userId)?.phone).toBe(PHONE);
  });

  it("refuse un pays non autorisé (fraude aux envois)", async () => {
    await expect(
      requestLoginCode(
        deps,
        { channel: "whatsapp", input: "+33612345678", allowedCallingCodes: ["229"] },
        { ipHash: IP, device: null },
        send,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(outbox.size).toBe(0);
  });
});

// ─── Google ───

describe("connexion Google", () => {
  const google = (claims: unknown) => loginWithGoogle(deps, claims, { clientId: GOOGLE_CLIENT_ID, now, ipHash: IP });

  it("Google et le code email ouvrent le MÊME compte pour la même adresse", async () => {
    const { tokenId, code } = await requestEmail();
    const byEmail = await verify(tokenId, code);
    const byGoogle = await google(googleClaims({ email: "AWA.kouassi@gmail.com" }));
    expect(byGoogle).toEqual({ userId: byEmail.userId, created: false });
  });

  it("dans l'autre sens aussi, et retrouve le compte par l'identifiant Google si l'adresse change", async () => {
    const first = await google(googleClaims());
    expect(first.created).toBe(true);
    expect(store.users.get(first.userId)?.displayName).toBe("Awa");
    const { tokenId, code } = await requestEmail("awa.kouassi@gmail.com");
    expect((await verify(tokenId, code)).userId).toBe(first.userId);
    expect((await google(googleClaims({ email: "nouvelle@gmail.com" }))).userId).toBe(first.userId);
  });

  it("attaque : adresse non vérifiée par Google → refus (pas de prise de compte)", async () => {
    const { tokenId, code } = await requestEmail();
    await verify(tokenId, code);
    await expect(google(googleClaims({ sub: "autre", email_verified: false }))).rejects.toMatchObject({
      reason: "unverified_email",
    });
    expect(store.identities.filter((i) => i.method === "google")).toHaveLength(0);
  });

  it("attaque : jeton destiné à une autre application, ou expiré → refus", async () => {
    await expect(google(googleClaims({ aud: "autre-appli" }))).rejects.toMatchObject({ reason: "oauth_failed" });
    await expect(google(googleClaims({ exp: Math.floor(now.getTime() / 1000) - 1 }))).rejects.toMatchObject({
      reason: "oauth_failed",
    });
    await expect(google(googleClaims({ iss: "https://evil.example" }))).rejects.toMatchObject({ reason: "oauth_failed" });
  });
});

// ─── WhatsApp (message prérempli) ───

describe("connexion par WhatsApp", () => {
  async function start() {
    return startWhatsAppLogin(deps, { ipHash: IP, device: "Chrome · Android" });
  }

  it("parcours complet : message → confirmation → session, une seule fois", async () => {
    const started = await start();
    expect(started.message).toContain(`${started.code.slice(0, 4)}-${started.code.slice(4)}`);
    expect(await checkWhatsAppLogin(deps, started.browserSecret)).toMatchObject({ status: "waiting", messageReceived: false });

    const inbound = await receiveWhatsAppLoginMessage(deps, { phone: PHONE, text: started.message });
    expect(inbound).toEqual({ kind: "confirm", tokenId: started.tokenId, device: "Chrome · Android" });
    expect(await checkWhatsAppLogin(deps, started.browserSecret)).toMatchObject({ status: "waiting", messageReceived: true });

    expect(await answerWhatsAppLogin(deps, { phone: PHONE, tokenId: started.tokenId, accept: true })).toEqual({
      kind: "confirmed",
    });
    const done = await checkWhatsAppLogin(deps, started.browserSecret);
    expect(done.status).toBe("confirmed");
    expect(await checkWhatsAppLogin(deps, started.browserSecret)).toEqual({ status: "expired" });
    if (done.status === "confirmed") expect(store.users.get(done.userId)?.phone).toBe(PHONE);
  });

  it("attaque : seul le numéro qui a envoyé le code peut confirmer", async () => {
    const started = await start();
    await receiveWhatsAppLoginMessage(deps, { phone: PHONE, text: started.message });
    expect(await answerWhatsAppLogin(deps, { phone: OTHER_PHONE, tokenId: started.tokenId, accept: true })).toEqual({
      kind: "expired",
    });
  });

  it("attaque : un code déjà envoyé par un numéro ne peut pas être repris par un autre", async () => {
    const started = await start();
    await receiveWhatsAppLoginMessage(deps, { phone: PHONE, text: started.message });
    expect(await receiveWhatsAppLoginMessage(deps, { phone: OTHER_PHONE, text: started.message })).toEqual({
      kind: "expired",
    });
  });

  it("hameçonnage : le titulaire refuse → aucune session possible", async () => {
    const started = await start();
    await receiveWhatsAppLoginMessage(deps, { phone: PHONE, text: started.message });
    expect(await answerWhatsAppLogin(deps, { phone: PHONE, tokenId: started.tokenId, accept: false })).toEqual({
      kind: "refused",
    });
    expect(await checkWhatsAppLogin(deps, started.browserSecret)).toEqual({ status: "expired" });
    expect(store.users.size).toBe(0);
  });

  it("attaque : un autre navigateur (sans le secret) n'obtient rien", async () => {
    const started = await start();
    await receiveWhatsAppLoginMessage(deps, { phone: PHONE, text: started.message });
    await answerWhatsAppLogin(deps, { phone: PHONE, tokenId: started.tokenId, accept: true });
    expect(await checkWhatsAppLogin(deps, randomToken(32))).toEqual({ status: "expired" });
    expect(await checkWhatsAppLogin(deps, null)).toEqual({ status: "expired" });
  });

  it("la demande expire après 10 minutes", async () => {
    const started = await start();
    advance(10 * 60 * 1000);
    expect(await receiveWhatsAppLoginMessage(deps, { phone: PHONE, text: started.message })).toEqual({ kind: "expired" });
    expect(await checkWhatsAppLogin(deps, started.browserSecret)).toEqual({ status: "expired" });
  });

  it("ignore les messages sans code, et reconnaît le code quelle que soit la saisie", async () => {
    expect(await receiveWhatsAppLoginMessage(deps, { phone: PHONE, text: "Bonjour, ma facture SBEE ?" })).toEqual({
      kind: "not_login",
    });
    expect(extractWaLoginCode("code : 7h3k-9qxa")).toBe("7H3K9QXA");
    expect(extractWaLoginCode("7H3K9QXA")).toBe("7H3K9QXA");
    expect(extractWaLoginCode("XABCDEFGHY")).toBeNull(); // collé à un mot : pas un code
    expect(extractWaLoginCode("0000-1111")).toBeNull(); // caractères exclus
  });

  it("limite les démarrages par IP (10 par heure)", async () => {
    for (let i = 0; i < 10; i += 1) await start();
    await expect(start()).rejects.toBeInstanceOf(RateLimitedError);
  });
});

// ─── Sessions ───

describe("sessions", () => {
  async function loggedIn() {
    const { tokenId, code } = await requestEmail();
    const { userId } = await verify(tokenId, code);
    const session = await startSession(deps, { userId, method: "email", device: "Chrome · Android", ipHash: IP });
    return { userId, ...session };
  }

  it("le jeton est aléatoire, seule son empreinte est stockée", async () => {
    const { token } = await loggedIn();
    expect(token.length).toBeGreaterThanOrEqual(43);
    const stored = [...store.sessions.values()][0];
    expect(stored?.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify([...store.sessions.values()])).not.toContain(token);
  });

  it("valide un jeton correct, refuse un jeton modifié ou trop long", async () => {
    const { token, userId } = await loggedIn();
    expect(await validateSession(deps, token)).toMatchObject({ userId });
    expect(await validateSession(deps, `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`)).toBeNull();
    expect(await validateSession(deps, "x".repeat(500))).toBeNull();
    expect(await validateSession(deps, undefined)).toBeNull();
  });

  it("30 jours glissants : l'activité repousse l'échéance, l'inactivité l'atteint", async () => {
    const { token } = await loggedIn();
    advance(20 * 24 * 60 * 60 * 1000);
    const active = await validateSession(deps, token);
    expect(active?.expiresAt.getTime()).toBe(now.getTime() + SESSION_TTL_MS);
    advance(SESSION_TTL_MS);
    expect(await validateSession(deps, token)).toBeNull();
    expect(store.sessions.size).toBe(0);
  });

  it("attaque : session volée puis révoquée depuis « Mes appareils »", async () => {
    const victim = await loggedIn();
    const stolenToken = victim.token; // copié par un tiers
    expect(await validateSession(deps, stolenToken)).not.toBeNull();
    expect(await revokeSession(deps, { userId: victim.userId, sessionId: victim.sessionId })).toBe(true);
    expect(await validateSession(deps, stolenToken)).toBeNull();
    expect(audit.some((e) => e.action === "auth.session_revoked")).toBe(true);
  });

  it("attaque : impossible de révoquer la session d'un autre compte", async () => {
    const a = await loggedIn();
    const other = await requestEmail("autre@example.com");
    const { userId: otherUserId } = await verify(other.tokenId, other.code);
    expect(await revokeSession(deps, { userId: otherUserId, sessionId: a.sessionId })).toBe(false);
    expect(await validateSession(deps, a.token)).not.toBeNull();
  });

  it("compte suspendu : plus de connexion, et les sessions existantes cessent de valoir", async () => {
    const { token, userId } = await loggedIn();
    const user = store.users.get(userId);
    if (user) store.users.set(userId, { ...user, status: "suspended" });
    expect(await validateSession(deps, token)).toBeNull();
    await expect(startSession(deps, { userId, method: "email", device: null, ipHash: IP })).rejects.toMatchObject({
      reason: "inactive_account",
    });
  });
});

// ─── Consentements ───

describe("consentements à l'inscription", () => {
  function memoryConsents(): ConsentStore & { rows: Array<ConsentChoice & { userId: string }> } {
    const rows: Array<ConsentChoice & { userId: string }> = [];
    return {
      rows,
      async latest(userId, purposes) {
        return purposes.flatMap((purpose) => {
          const last = rows.filter((r) => r.userId === userId && r.purpose === purpose).at(-1);
          return last ? [last] : [];
        });
      },
      async append(userId, choices) {
        rows.push(...choices.map((c) => ({ ...c, userId })));
      },
    };
  }

  it("conditions et confidentialité requises ; IA facultative et enregistrée telle quelle", async () => {
    const consents = memoryConsents();
    expect(await hasAcceptedCurrentTerms(consents, "u1")).toBe(false);
    await acceptSignupConsents({ consents, audit: deps.audit }, { userId: "u1", modelTraining: false, channel: "web" });
    expect(await hasAcceptedCurrentTerms(consents, "u1")).toBe(true);
    expect(consents.rows.find((r) => r.purpose === "model_training")?.granted).toBe(false);
  });

  it("une nouvelle version des conditions redemande l'acceptation", async () => {
    const consents = memoryConsents();
    await consents.append("u1", [
      { purpose: "terms", version: "2025-01", granted: true },
      { purpose: "privacy", version: CONSENT_VERSIONS.privacy, granted: true },
    ], "web");
    expect(await hasAcceptedCurrentTerms(consents, "u1")).toBe(false);
  });
});

// ─── Utilitaires ───

describe("utilitaires", () => {
  it("normalise et masque les adresses", () => {
    expect(normalizeEmail("  Awa@Example.COM ")).toBe("awa@example.com");
    expect(normalizeEmail("awa@")).toBeNull();
    expect(maskEmail("ab@x.bj")).toBe("a••@x.bj");
  });

  it("décrit l'appareil sans rien en déduire de plus", () => {
    expect(
      describeDevice(
        "Mozilla/5.0 (Linux; Android 14; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
      ),
    ).toBe("Chrome · Android");
    expect(
      describeDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1"),
    ).toBe("Safari · iPhone");
    expect(describeDevice(null)).toBe("Appareil inconnu");
  });

  it("codes lisibles : 8 caractères de l'alphabet sans ambiguïté", () => {
    for (let i = 0; i < 50; i += 1) {
      const code = crypto.readableCode();
      expect(code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
      expect(extractWaLoginCode(code)).toBe(code);
    }
  });
});

// ─── Relier son numéro WhatsApp (inscription, étape 1) ───

describe("relier son numéro WhatsApp à un compte connecté", () => {
  async function member(email = "awa@example.com") {
    return (await accountForVerifiedEmail(deps, email)).userId;
  }

  it("message prérempli → confirmation → numéro vérifié, et connexion WhatsApp possible ensuite", async () => {
    const userId = await member();
    const started = await startPhoneVerification(deps, { userId, device: "Chrome · Android" });
    expect(started.message).toContain(`${started.code.slice(0, 4)}-${started.code.slice(4)}`);
    expect(await phoneVerificationStatus(deps, userId)).toEqual({ messageReceived: false, expired: false });

    const inbound = await receivePhoneVerificationMessage(deps, { phone: PHONE, text: started.message });
    expect(inbound).toMatchObject({ kind: "confirm", device: "Chrome · Android" });
    expect(await phoneVerificationStatus(deps, userId)).toEqual({ messageReceived: true, expired: false });
    if (inbound.kind !== "confirm") throw new Error("confirmation attendue");

    expect(await answerPhoneVerification(deps, { phone: PHONE, tokenId: inbound.tokenId, accept: true })).toEqual({ kind: "confirmed" });
    expect(store.users.get(userId)).toMatchObject({ phone: PHONE, phoneVerifiedAt: now });
    expect(audit.map((a) => a.action)).toContain("phone.change");
    // Une seule fois.
    expect(await answerPhoneVerification(deps, { phone: PHONE, tokenId: inbound.tokenId, accept: true })).toEqual({ kind: "expired" });

    // « Continuer avec WhatsApp » ouvre désormais ce même compte.
    const login = await startWhatsAppLogin(deps, { ipHash: IP, device: null });
    const confirm = await receiveWhatsAppLoginMessage(deps, { phone: PHONE, text: login.message });
    if (confirm.kind !== "confirm") throw new Error("confirmation attendue");
    await answerWhatsAppLogin(deps, { phone: PHONE, tokenId: confirm.tokenId, accept: true });
    expect(await checkWhatsAppLogin(deps, login.browserSecret)).toEqual({ status: "confirmed", userId });
  });

  it("un code de connexion n'est pas un code de vérification (et inversement)", async () => {
    const userId = await member();
    const login = await startWhatsAppLogin(deps, { ipHash: IP, device: null });
    expect(await receivePhoneVerificationMessage(deps, { phone: PHONE, text: login.message })).toEqual({ kind: "not_found" });

    const started = await startPhoneVerification(deps, { userId, device: null });
    expect(await receiveWhatsAppLoginMessage(deps, { phone: PHONE, text: started.message })).toEqual({ kind: "expired" });
  });

  it("seul le numéro qui a envoyé le code répond ; « Non » annule", async () => {
    const userId = await member();
    const started = await startPhoneVerification(deps, { userId, device: null });
    const inbound = await receivePhoneVerificationMessage(deps, { phone: PHONE, text: started.message });
    if (inbound.kind !== "confirm") throw new Error("confirmation attendue");

    expect(await answerPhoneVerification(deps, { phone: OTHER_PHONE, tokenId: inbound.tokenId, accept: true })).toEqual({ kind: "expired" });
    expect(await answerPhoneVerification(deps, { phone: PHONE, tokenId: inbound.tokenId, accept: false })).toEqual({ kind: "refused" });
    expect(store.users.get(userId)?.phone).toBeNull();
    expect(await phoneVerificationStatus(deps, userId)).toMatchObject({ expired: true });
  });

  it("numéro déjà rattaché à un autre compte : refusé ; déjà le sien : rien à faire", async () => {
    const first = await member("premier@example.com");
    const a = await startPhoneVerification(deps, { userId: first, device: null });
    const inA = await receivePhoneVerificationMessage(deps, { phone: PHONE, text: a.message });
    if (inA.kind !== "confirm") throw new Error("confirmation attendue");
    await answerPhoneVerification(deps, { phone: PHONE, tokenId: inA.tokenId, accept: true });

    const second = await member("second@example.com");
    const b = await startPhoneVerification(deps, { userId: second, device: null });
    expect(await receivePhoneVerificationMessage(deps, { phone: PHONE, text: b.message })).toEqual({ kind: "taken" });

    const again = await startPhoneVerification(deps, { userId: first, device: null });
    expect(await receivePhoneVerificationMessage(deps, { phone: PHONE, text: again.message })).toEqual({ kind: "already" });
  });

  it("changer de numéro : l'ancien ne permet plus de se connecter", async () => {
    const userId = await member();
    for (const phone of [PHONE, OTHER_PHONE]) {
      const started = await startPhoneVerification(deps, { userId, device: null });
      const inbound = await receivePhoneVerificationMessage(deps, { phone, text: started.message });
      if (inbound.kind !== "confirm") throw new Error("confirmation attendue");
      await answerPhoneVerification(deps, { phone, tokenId: inbound.tokenId, accept: true });
    }
    expect(store.users.get(userId)?.phone).toBe(OTHER_PHONE);
    expect(store.identities.filter((i) => i.method === "whatsapp").map((i) => i.subjectHash)).toEqual([crypto.index("phone", OTHER_PHONE)]);
  });

  it("expire après 10 minutes ; 5 demandes par heure au plus", async () => {
    const userId = await member();
    const started = await startPhoneVerification(deps, { userId, device: null });
    advance(10 * 60 * 1000 + 1);
    expect(await receivePhoneVerificationMessage(deps, { phone: PHONE, text: started.message })).toEqual({ kind: "not_found" });
    for (let i = 0; i < 4; i++) await startPhoneVerification(deps, { userId, device: null });
    await expect(startPhoneVerification(deps, { userId, device: null })).rejects.toBeInstanceOf(RateLimitedError);
  });
});

describe("ajouter ou changer son email (compte connecté)", () => {
  /** Compte créé par WhatsApp : aucun email. */
  async function whatsappAccount() {
    return store.createUser({ signupChannel: "whatsapp", phone: { value: PHONE, hash: crypto.index("phone", PHONE), verifiedAt: now } });
  }
  const start = (userId: string, email: string) => startEmailVerification(deps, { userId, email }, { ipHash: IP, device: null }, send);
  const confirm = (userId: string, tokenId: string, code: string) => confirmEmailVerification(deps, { userId, tokenId, code }, { ipHash: IP });

  it("ajoute une adresse : enregistrée seulement après le code, elle sert ensuite à se connecter", async () => {
    const userId = await whatsappAccount();
    const started = await start(userId, " Awa.Kouassi@Gmail.com ");
    expect(started.maskedTarget).toBe("aw••••••@gmail.com");
    expect(store.users.get(userId)?.email).toBeNull();
    const code = outbox.get("awa.kouassi@gmail.com")!;
    await expect(confirm(userId, started.tokenId, code)).resolves.toEqual({ email: "awa.kouassi@gmail.com" });
    expect(store.users.get(userId)).toMatchObject({ email: "awa.kouassi@gmail.com", emailVerifiedAt: now });
    expect(audit.map((a) => a.action)).toContain("email.change");

    const login = await requestEmail();
    await expect(verify(login.tokenId, login.code)).resolves.toMatchObject({ userId, created: false });
  });

  it("refuse l'adresse d'un autre compte, ou la sienne, sans rien envoyer", async () => {
    const other = await requestEmail();
    const { userId: otherId } = await verify(other.tokenId, other.code);
    outbox.clear();
    const userId = await whatsappAccount();
    await expect(start(userId, "awa.kouassi@gmail.com")).rejects.toThrow(/déjà utilisée par un autre compte/);
    await expect(start(otherId, "awa.kouassi@gmail.com")).rejects.toThrow(/déjà votre adresse/);
    await expect(start(userId, "pas-une-adresse")).rejects.toBeInstanceOf(ValidationError);
    expect(outbox.size).toBe(0);
  });

  it("attaque : le code ne sert que pour le compte qui l'a demandé, une seule fois", async () => {
    const userId = await whatsappAccount();
    const intruder = await store.createUser({ signupChannel: "whatsapp", phone: { value: OTHER_PHONE, hash: crypto.index("phone", OTHER_PHONE), verifiedAt: now } });
    const started = await start(userId, "awa@exemple.bj");
    const code = outbox.get("awa@exemple.bj")!;
    await expect(confirm(intruder, started.tokenId, code)).rejects.toBeInstanceOf(AuthError);
    expect(store.users.get(intruder)?.email).toBeNull();
    await confirm(userId, started.tokenId, code);
    await expect(confirm(userId, started.tokenId, code)).rejects.toBeInstanceOf(AuthError);
  });

  it("faux codes : essais comptés, puis le code ne vaut plus rien", async () => {
    const userId = await whatsappAccount();
    const started = await start(userId, "awa@exemple.bj");
    const code = outbox.get("awa@exemple.bj")!;
    for (let i = 1; i < LOGIN_CODE_MAX_ATTEMPTS; i += 1) {
      await expect(confirm(userId, started.tokenId, wrongCode(code))).rejects.toMatchObject({ userMessage: expect.stringMatching(/Code incorrect/) });
    }
    await expect(confirm(userId, started.tokenId, wrongCode(code))).rejects.toMatchObject({ userMessage: expect.stringMatching(/Demandez un nouveau code/) });
    await expect(confirm(userId, started.tokenId, code)).rejects.toMatchObject({ userMessage: expect.stringMatching(/plus valable/) });
    expect(store.users.get(userId)?.email).toBeNull();
  });

  it("changer d'adresse : l'ancienne ne permet plus d'ouvrir ce compte", async () => {
    const first = await requestEmail();
    const { userId } = await verify(first.tokenId, first.code);
    const started = await start(userId, "awa.nouvelle@exemple.bj");
    await confirm(userId, started.tokenId, outbox.get("awa.nouvelle@exemple.bj")!);
    expect(store.identities.filter((i) => i.userId === userId && i.method === "email")).toHaveLength(1);
    const again = await requestEmail();
    await expect(verify(again.tokenId, again.code)).resolves.toMatchObject({ created: true });
  });
});
