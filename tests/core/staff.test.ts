import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { type AuthCrypto, READABLE_CODE_ALPHABET } from "@/core/auth";
import { createMemoryAuthStore, type MemoryAuthStore } from "@/core/auth/memory-store";
import { AuthError, BlockedError, ConflictError, ForbiddenError, ValidationError } from "@/core/errors";
import {
  type BlockEntry,
  type BlockedIdentityType,
  can,
  createMemoryRateLimitStore,
  PERMISSIONS,
  type Permission,
  STAFF_ROLES,
  type StaffRole,
} from "@/core/security";
import {
  AUDIT_PAGE_SIZE,
  createStaff,
  createStaffFromConsole,
  getStaffMfaChallenge,
  listAudit,
  listStaff,
  logoutStaff,
  requestStaffCode,
  resetStaffMfa,
  resetStaffMfaFromConsole,
  setStaffActive,
  STAFF_MAX_ATTEMPTS,
  STAFF_SESSION_TTL_MS,
  type StaffDeps,
  type StaffRecord,
  updateStaff,
  validateStaffSession,
  verifyStaffCode,
  verifyStaffMfa,
} from "@/core/staff";
import { createMemoryStaffStore, type MemoryStaffStore } from "@/core/staff/memory-store";
import { blindIndex, generateOtp, generateReadableCode, hashOtp, hashToken, randomToken, verifyOtp } from "@/lib/crypto/hash";
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  totpCode,
  totpStep,
  totpUri,
  verifyTotp,
} from "@/lib/crypto/totp";

// ─── TOTP (RFC 6238, annexe B : secret ASCII « 12345678901234567890 », SHA-1) ───

const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890", "ascii"));

describe("TOTP", () => {
  it("Base32 : encodage de référence et aller-retour", () => {
    expect(RFC_SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(RFC_SECRET).toString("ascii")).toBe("12345678901234567890");
    expect(base32Decode("gezd gnbv-gy3t qojq gezd gnbv gy3t qojq").toString("ascii")).toBe("12345678901234567890");
    const bytes = randomBytes(20);
    expect(Buffer.compare(base32Decode(base32Encode(bytes)), bytes)).toBe(0);
  });

  it("vecteurs de la RFC 6238 (6 derniers chiffres)", () => {
    expect(totpCode(RFC_SECRET, totpStep(new Date(59_000)))).toBe("287082");
    expect(totpCode(RFC_SECRET, totpStep(new Date(1_111_111_109_000)))).toBe("081804");
    expect(totpCode(RFC_SECRET, totpStep(new Date(1_234_567_890_000)))).toBe("005924");
    expect(totpCode(RFC_SECRET, totpStep(new Date(2_000_000_000_000)))).toBe("279037");
  });

  it("accepte un pas d'écart de chaque côté, pas davantage, et renvoie le pas accepté", () => {
    const at = new Date("2026-12-09T10:00:15Z");
    const step = totpStep(at);
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step), at)).toBe(step);
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), at)).toBe(step - 1);
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 1), at)).toBe(step + 1);
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 2), at)).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 2), at)).toBeNull();
    expect(verifyTotp(RFC_SECRET, "12345", at)).toBeNull();
    expect(verifyTotp(RFC_SECRET, "abcdef", at)).toBeNull();
  });

  it("secret de 160 bits et adresse otpauth:// lisible par les applications", () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(20);
    const uri = new URL(totpUri(secret, "awa@kpoda.test"));
    expect(uri.protocol).toBe("otpauth:");
    expect(uri.href).toContain("issuer=Kpoda%20Admin");
    expect(uri.host).toBe("totp");
    expect(decodeURIComponent(uri.pathname)).toBe("/Kpoda Admin:awa@kpoda.test");
    expect(uri.searchParams.get("secret")).toBe(secret);
    expect(uri.searchParams.get("issuer")).toBe("Kpoda Admin");
    expect(uri.searchParams.get("period")).toBe("30");
  });
});

// ─── Rôles et permissions ───

describe("permissions de l'équipe (moindre privilège)", () => {
  const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];
  const allowed = (role: StaffRole) => ALL_PERMISSIONS.filter((p) => can(role, p));

  it("le super-administrateur peut tout", () => {
    expect(allowed("SUPER_ADMIN")).toEqual(ALL_PERMISSIONS);
  });

  it("seul le super-administrateur gère l'équipe, envoie des annonces, exporte en masse et parcourt tous les clients", () => {
    for (const perm of ["team.manage", "announcements.send", "data.bulk_export", "users.list"] as Permission[]) {
      expect(STAFF_ROLES.filter((role) => can(role, perm))).toEqual(["SUPER_ADMIN"]);
    }
  });

  it("le service client : boîte de réception et fiche client, rien d'autre de sensible", () => {
    expect(can("SUPPORT", "support.inbox")).toBe(true);
    expect(can("SUPPORT", "users.read")).toBe(true);
    expect(can("SUPPORT", "users.reveal")).toBe(true);
    expect(can("SUPPORT", "users.suspend")).toBe(false);
    expect(can("SUPPORT", "users.tester")).toBe(false);
    expect(can("SUPPORT", "users.list")).toBe(false);
    expect(can("SUPPORT", "audit.read")).toBe(false);
    expect(can("SUPPORT", "settings.manage")).toBe(false);
    expect(can("SUPPORT", "analytics.read")).toBe(false);
  });

  it("l'analyste ne voit jamais de donnée nominative ; la finance n'a encore que l'accueil", () => {
    expect(allowed("ANALYST")).toEqual(["dashboard.view", "analytics.read"]);
    expect(allowed("FINANCE")).toEqual(["dashboard.view"]);
  });
});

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
const CTX = { ipHash: "ip-hash-test", device: "Chrome · Windows" };
const EMAIL = "awa@kpoda.test";

let now: Date;
let tokens: MemoryAuthStore;
let staff: MemoryStaffStore;
let blocks: Map<string, BlockEntry>;
let outbox: Map<string, string>;
let deps: StaffDeps;

const advance = (ms: number) => {
  now = new Date(now.getTime() + ms);
};
const send = async (to: string, code: string) => {
  outbox.set(to, code);
};
const actions = () => staff.auditRows.map((row) => row.action);

beforeEach(() => {
  now = new Date("2026-12-09T09:00:10Z");
  tokens = createMemoryAuthStore();
  staff = createMemoryStaffStore();
  blocks = new Map();
  outbox = new Map();
  deps = {
    staff,
    tokens,
    crypto,
    totp: { newSecret: generateTotpSecret, verify: verifyTotp, uri: totpUri },
    rateLimits: createMemoryRateLimitStore(),
    blocklist: {
      async find(type: BlockedIdentityType, valueHash: string) {
        return blocks.get(`${type}:${valueHash}`) ?? null;
      },
      async block(type, valueHash, until, reason) {
        blocks.set(`${type}:${valueHash}`, { until, reason });
      },
    },
    audit: staff.auditSink(() => now),
    now: () => now,
  };
});

async function member(email = EMAIL, role: StaffRole = "SUPER_ADMIN", name = "Awa"): Promise<StaffRecord> {
  const view = await createStaffFromConsole(deps, { workEmail: email, name, role });
  return (await staff.find(view.id))!;
}

/** Étapes 1 et 2 : code par email → jeton « en attente » de double authentification. */
async function toMfa(email = EMAIL) {
  outbox.delete(email);
  const requested = await requestStaffCode(deps, { email }, CTX, send);
  const code = outbox.get(email);
  if (!code) throw new Error("aucun code envoyé");
  return verifyStaffCode(deps, { tokenId: requested.tokenId, code }, CTX);
}

/** Code TOTP actuel du secret (celui de l'inscription en cours, ou celui enregistré). */
async function currentTotp(pending: string, email = EMAIL): Promise<string> {
  const challenge = await getStaffMfaChallenge(deps, pending);
  const secret = challenge?.enrollment?.secret ?? (await staff.findByEmail(email))?.mfaSecret;
  if (!secret) throw new Error("aucun secret");
  return totpCode(secret, totpStep(now));
}

/** Connexion complète ; renvoie le jeton de session. */
async function login(email = EMAIL): Promise<string> {
  const { pending } = await toMfa(email);
  const session = await verifyStaffMfa(deps, { pending, code: await currentTotp(pending, email) }, CTX);
  advance(30_000); // le prochain code TOTP sera neuf
  return session.token;
}

// ─── Connexion ───

describe("connexion de l'équipe : code par email", () => {
  it("adresse inconnue : même réponse, aucun email, et aucun code ne peut ouvrir le leurre", async () => {
    const requested = await requestStaffCode(deps, { email: "Inconnu@Kpoda.test" }, CTX, send);
    expect(outbox.size).toBe(0);
    expect(requested.maskedTarget).toContain("@kpoda.test");
    const token = tokens.tokens.get(requested.tokenId)!;
    expect(token.kind).toBe("staff_code");
    expect(token.userId).toBeNull();
    await expect(verifyStaffCode(deps, { tokenId: requested.tokenId, code: "123456" }, CTX)).rejects.toBeInstanceOf(AuthError);
  });

  it("membre désactivé : aucun email", async () => {
    const awa = await member();
    await staff.update(awa.id, { active: false });
    await requestStaffCode(deps, { email: EMAIL }, CTX, send);
    expect(outbox.size).toBe(0);
  });

  it("membre actif : le code part, une seule fois, et un nouveau code remplace l'ancien", async () => {
    await member();
    const first = await requestStaffCode(deps, { email: " AWA@kpoda.test " }, CTX, send);
    const firstCode = outbox.get(EMAIL)!;
    await requestStaffCode(deps, { email: EMAIL }, CTX, send);
    await expect(verifyStaffCode(deps, { tokenId: first.tokenId, code: firstCode }, CTX)).rejects.toMatchObject({ reason: "expired" });
  });

  it("5 demandes de code par heure et par adresse au plus", async () => {
    await member();
    for (let i = 0; i < 5; i += 1) await requestStaffCode(deps, { email: EMAIL }, { ...CTX, ipHash: `ip-${i}` }, send);
    await expect(requestStaffCode(deps, { email: EMAIL }, { ...CTX, ipHash: "ip-x" }, send)).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
  });

  it("code faux : essais décomptés, puis demande épuisée", async () => {
    await member();
    const requested = await requestStaffCode(deps, { email: EMAIL }, CTX, send);
    const wrong = outbox.get(EMAIL) === "000000" ? "111111" : "000000";
    for (let i = 1; i <= STAFF_MAX_ATTEMPTS; i += 1) {
      await expect(verifyStaffCode(deps, { tokenId: requested.tokenId, code: wrong }, CTX)).rejects.toMatchObject({
        reason: "invalid_code",
      });
    }
    await expect(verifyStaffCode(deps, { tokenId: requested.tokenId, code: outbox.get(EMAIL)! }, CTX)).rejects.toMatchObject({
      reason: "expired",
    });
    expect(actions().filter((a) => a === "security.otp_failed")).toHaveLength(STAFF_MAX_ATTEMPTS);
  });

  it("le code est à usage unique et vaut 10 minutes", async () => {
    await member();
    const requested = await requestStaffCode(deps, { email: EMAIL }, CTX, send);
    advance(10 * 60_000 + 1);
    await expect(verifyStaffCode(deps, { tokenId: requested.tokenId, code: outbox.get(EMAIL)! }, CTX)).rejects.toMatchObject({
      reason: "expired",
    });
  });
});

describe("connexion de l'équipe : double authentification", () => {
  it("première connexion : la clé est proposée, enregistrée après un code juste, et la session dure 8 h", async () => {
    const awa = await member();
    const mfa = await toMfa();
    expect(mfa.enrolling).toBe(true);
    const challenge = await getStaffMfaChallenge(deps, mfa.pending);
    expect(challenge?.enrollment?.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(challenge?.enrollment?.uri).toContain("otpauth://totp/");
    expect((await staff.find(awa.id))?.mfaSecret).toBeNull();

    const session = await verifyStaffMfa(deps, { pending: mfa.pending, code: await currentTotp(mfa.pending) }, CTX);
    expect(session.expiresAt.getTime() - now.getTime()).toBe(STAFF_SESSION_TTL_MS);
    expect((await staff.find(awa.id))?.mfaSecret).toBe(challenge?.enrollment?.secret);
    expect((await staff.find(awa.id))?.lastLoginAt).toEqual(now);
    expect(actions()).toEqual(expect.arrayContaining(["staff.mfa_enrolled", "staff.login"]));

    const valid = await validateStaffSession(deps, session.token);
    expect(valid?.staff.id).toBe(awa.id);
  });

  it("connexions suivantes : plus de clé affichée, le code de l'application suffit", async () => {
    await member();
    await login();
    const mfa = await toMfa();
    expect(mfa.enrolling).toBe(false);
    expect((await getStaffMfaChallenge(deps, mfa.pending))?.enrollment).toBeNull();
    await expect(verifyStaffMfa(deps, { pending: mfa.pending, code: await currentTotp(mfa.pending) }, CTX)).resolves.toBeDefined();
  });

  it("un code TOTP déjà accepté ne sert pas deux fois (rejeu)", async () => {
    await member();
    await login();
    advance(-30_000); // même fenêtre de 30 s que la connexion précédente
    const mfa = await toMfa();
    await expect(verifyStaffMfa(deps, { pending: mfa.pending, code: await currentTotp(mfa.pending) }, CTX)).rejects.toMatchObject({
      reason: "invalid_code",
    });
    advance(30_000);
    await expect(verifyStaffMfa(deps, { pending: mfa.pending, code: await currentTotp(mfa.pending) }, CTX)).resolves.toBeDefined();
  });

  it("jeton « en attente » falsifié ou incomplet : refusé", async () => {
    await member();
    const mfa = await toMfa();
    const [id] = mfa.pending.split(".");
    expect(await getStaffMfaChallenge(deps, `${id}.${"x".repeat(43)}`)).toBeNull();
    expect(await getStaffMfaChallenge(deps, id)).toBeNull();
    expect(await getStaffMfaChallenge(deps, null)).toBeNull();
    await expect(verifyStaffMfa(deps, { pending: `${id}.faux`, code: "123456" }, CTX)).rejects.toMatchObject({ reason: "expired" });
  });

  it("codes faux répétés : demande épuisée, puis blocage temporaire de l'adresse", async () => {
    await member();
    await login();
    const mfa = await toMfa();
    const good = await currentTotp(mfa.pending);
    const wrong = good === "000000" ? "111111" : "000000";
    for (let i = 0; i < STAFF_MAX_ATTEMPTS; i += 1) {
      await expect(verifyStaffMfa(deps, { pending: mfa.pending, code: wrong }, CTX)).rejects.toMatchObject({ reason: "invalid_code" });
    }
    await expect(verifyStaffMfa(deps, { pending: mfa.pending, code: good }, CTX)).rejects.toMatchObject({ reason: "expired" });

    // Nouvelle demande : un échec de plus dépasse 5 par heure pour ce membre → adresse bloquée.
    const again = await toMfa();
    await expect(verifyStaffMfa(deps, { pending: again.pending, code: wrong }, CTX)).rejects.toBeInstanceOf(AuthError);
    expect(actions()).toContain("security.blocked");
    await expect(requestStaffCode(deps, { email: EMAIL }, CTX, send)).rejects.toBeInstanceOf(BlockedError);
  });

  it("membre désactivé entre les deux étapes : la double authentification n'aboutit pas", async () => {
    const awa = await member();
    const mfa = await toMfa();
    await staff.update(awa.id, { active: false });
    await expect(verifyStaffMfa(deps, { pending: mfa.pending, code: "123456" }, CTX)).rejects.toMatchObject({ reason: "expired" });
  });
});

describe("sessions de l'équipe", () => {
  it("expirent au bout de 8 h, sans prolongation", async () => {
    await member();
    const token = await login();
    advance(STAFF_SESSION_TTL_MS - 60_000);
    expect(await validateStaffSession(deps, token)).not.toBeNull();
    advance(60_000);
    expect(await validateStaffSession(deps, token)).toBeNull();
  });

  it("déconnexion : session supprimée et journalisée", async () => {
    await member();
    const token = await login();
    await logoutStaff(deps, token, CTX);
    expect(await validateStaffSession(deps, token)).toBeNull();
    expect(actions()).toContain("staff.logout");
  });

  it("jeton inconnu ou trop long : null, sans erreur", async () => {
    expect(await validateStaffSession(deps, "inconnu")).toBeNull();
    expect(await validateStaffSession(deps, "x".repeat(500))).toBeNull();
    expect(await validateStaffSession(deps, undefined)).toBeNull();
  });
});

// ─── Gestion de l'équipe ───

describe("gestion de l'équipe", () => {
  it("seul le super-administrateur gère l'équipe", async () => {
    const boss = await member();
    const admin = await member("ali@kpoda.test", "ADMIN", "Ali");
    await expect(listStaff(deps, admin)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createStaff(deps, admin, { workEmail: "x@kpoda.test", name: "Xavier", role: "SUPPORT" }, CTX)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    const list = await listStaff(deps, boss);
    expect(list.map((m) => m.name)).toEqual(["Ali", "Awa"]);
    expect(list[0]).not.toHaveProperty("mfaSecret");
  });

  it("ajout : adresse normalisée, rôle contrôlé, doublon refusé, journalisé", async () => {
    const boss = await member();
    const created = await createStaff(deps, boss, { workEmail: " Kofi@Kpoda.test ", name: " Kofi ", role: "SUPPORT" }, CTX);
    expect(created).toMatchObject({ workEmail: "kofi@kpoda.test", name: "Kofi", role: "SUPPORT", active: true, mfaEnabled: false });
    await expect(createStaff(deps, boss, { workEmail: "kofi@kpoda.test", name: "Kofi", role: "SUPPORT" }, CTX)).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(createStaff(deps, boss, { workEmail: "z@kpoda.test", name: "Zoé", role: "ROOT" }, CTX)).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(createStaff(deps, boss, { workEmail: "pas-une-adresse", name: "Zoé", role: "ADMIN" }, CTX)).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(staff.auditRows.find((r) => r.action === "staff.create")).toMatchObject({ actorId: boss.id, targetId: created.id });
  });

  it("on ne change pas son propre rôle, et il reste toujours un super-administrateur actif", async () => {
    const boss = await member();
    const other = await member("ali@kpoda.test", "SUPER_ADMIN", "Ali");
    await expect(updateStaff(deps, boss, { staffId: boss.id, role: "ADMIN" }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
    await updateStaff(deps, boss, { staffId: other.id, role: "ADMIN" }, CTX);
    expect((await staff.find(other.id))?.role).toBe("ADMIN");
    expect(staff.auditRows.find((r) => r.action === "staff.update")?.metadata).toEqual({ from: "SUPER_ADMIN", to: "ADMIN" });

    // Cas limite : le dernier super-administrateur actif ne peut pas être rétrogradé.
    await staff.update(boss.id, { active: false });
    await staff.update(other.id, { role: "SUPER_ADMIN" });
    await expect(updateStaff(deps, { id: "console", role: "SUPER_ADMIN" }, { staffId: other.id, role: "ADMIN" }, CTX)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("retirer l'accès : motif obligatoire, sessions fermées, journalisé ; jamais sur soi-même", async () => {
    const boss = await member();
    await member("ali@kpoda.test", "SUPPORT", "Ali");
    const token = await login("ali@kpoda.test");
    const ali = (await staff.findByEmail("ali@kpoda.test"))!;

    await expect(setStaffActive(deps, boss, { staffId: ali.id, active: false, reason: "" }, CTX)).rejects.toBeInstanceOf(ValidationError);
    await expect(setStaffActive(deps, boss, { staffId: boss.id, active: false, reason: "Départ de l'équipe" }, CTX)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    const result = await setStaffActive(deps, boss, { staffId: ali.id, active: false, reason: "Départ de l'équipe" }, CTX);
    expect(result.closedSessions).toBe(1);
    expect(await validateStaffSession(deps, token)).toBeNull();
    expect(staff.auditRows.find((r) => r.action === "staff.deactivate")).toMatchObject({ reason: "Départ de l'équipe", targetId: ali.id });

    await setStaffActive(deps, boss, { staffId: ali.id, active: true, reason: "Retour de congé" }, CTX);
    expect((await staff.find(ali.id))?.active).toBe(true);
  });

  it("réinitialiser la double authentification : clé oubliée, sessions fermées, nouvelle inscription", async () => {
    const boss = await member();
    await member("ali@kpoda.test", "ADMIN", "Ali");
    const token = await login("ali@kpoda.test");
    const ali = (await staff.findByEmail("ali@kpoda.test"))!;
    expect(ali.mfaSecret).not.toBeNull();

    await resetStaffMfa(deps, boss, { staffId: ali.id, reason: "Téléphone perdu" }, CTX);
    expect((await staff.find(ali.id))?.mfaSecret).toBeNull();
    expect(await validateStaffSession(deps, token)).toBeNull();
    expect((await toMfa("ali@kpoda.test")).enrolling).toBe(true);
    await expect(resetStaffMfa(deps, boss, { staffId: boss.id, reason: "Téléphone perdu" }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("console : secours du seul super-administrateur, journalisé comme action système", async () => {
    await member();
    await login();
    await resetStaffMfaFromConsole(deps, "AWA@kpoda.test");
    expect((await staff.findByEmail(EMAIL))?.mfaSecret).toBeNull();
    expect(staff.auditRows.filter((r) => r.action === "staff.console").map((r) => r.actorType)).toEqual(["system", "system"]);
  });
});

// ─── Journal d'audit ───

describe("journal d'audit (lecture)", () => {
  it("réservé aux rôles autorisés, du plus récent au plus ancien, page par page, avec les prénoms", async () => {
    const boss = await member();
    const support = await member("ali@kpoda.test", "SUPPORT", "Ali");
    await expect(listAudit(deps, support, {})).rejects.toBeInstanceOf(ForbiddenError);

    for (let i = 0; i < AUDIT_PAGE_SIZE + 5; i += 1) {
      advance(1_000);
      await createStaff(deps, boss, { workEmail: `m${i}@kpoda.test`, name: `Membre ${i}`, role: "SUPPORT" }, CTX);
    }
    const first = await listAudit(deps, boss, { action: "staff.create" });
    expect(first.rows).toHaveLength(AUDIT_PAGE_SIZE);
    expect(first.rows[0]!.createdAt.getTime()).toBeGreaterThan(first.rows[1]!.createdAt.getTime());
    expect(first.staffNames[boss.id]).toBe("Awa");
    expect(first.nextBefore).not.toBeNull();

    const second = await listAudit(deps, boss, { action: "staff.create", before: first.nextBefore });
    expect(second.rows).toHaveLength(5);
    expect(second.nextBefore).toBeNull();
  });

  it("filtres invalides ignorés (jamais injectés tels quels)", async () => {
    const boss = await member();
    const page = await listAudit(deps, boss, { action: "inconnue", actorType: "pirate", targetId: "'; DROP TABLE" });
    expect(page.rows.length).toBeGreaterThan(0);
  });
});
