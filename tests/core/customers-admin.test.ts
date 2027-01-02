import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryTracker } from "@/core/analytics";
import { ConflictError, ForbiddenError, NotFoundError, RateLimitedError, ValidationError } from "@/core/errors";
import type { HttpResult } from "@/core/providers";
import { findProvider, providers } from "@/core/providers/registry";
import { type AuditEntry, createMemoryRateLimitStore } from "@/core/security";
import {
  CUSTOMER_PAGE_SIZE,
  type CustomerAdminDeps,
  type CustomerAdminStore,
  type CustomerRow,
  forceCustomerSync,
  getCustomerRecord,
  maskReference,
  revealCustomerContact,
  revealServiceReference,
  revokeCustomerSessions,
  searchCustomers,
  listAllCustomers,
  listAppUsers,
  listTesterMembers,
  setCustomerSuspended,
  setCustomerTester,
  type StaffActor,
  unblockCustomer,
} from "@/core/staff";
import { addService, type ServiceDeps } from "@/core/use-cases";
import { createMemoryServiceStore } from "@/core/use-cases/memory-store";

// ─── Banc d'essai (données fictives) ───

const REF = "123456789012AB";
const PHONE = "+2290197000081";
const EMAIL = "awa.test@exemple.bj";
const CTX = { ipHash: "ip-test" };
const SUPPORT: StaffActor = { id: "staff_support", role: "SUPPORT" };
const ADMIN: StaffActor = { id: "staff_admin", role: "ADMIN" };
const ANALYST: StaffActor = { id: "staff_analyst", role: "ANALYST" };

const sonebOk = (): HttpResult => ({
  status: 200,
  contentType: "application/json",
  body: JSON.stringify({
    result: [{ piecab: "FE800000000001", refeab: REF, periab: 202610, montab: 6354, soldab: 6354, dtliab: 20261218, nomaab: "TESTEUR KPODA", codrab: "001" }],
  }),
});

type FakeUser = Omit<CustomerRow, "services" | "sharesReceived" | "messages" | "notifications" | "tickets" | "consents" | "authMethods" | "blocks" | "sessions" | "contacts"> & {
  sessions: CustomerRow["sessions"][number][];
  contacts: CustomerRow["contacts"][number][];
};

function fakeUser(id: string, patch: Partial<FakeUser> = {}): FakeUser {
  return {
    id,
    displayName: "Awa",
    phone: PHONE,
    phoneHash: `phone|${PHONE}`,
    phoneVerifiedAt: new Date("2026-12-01T09:00:00Z"),
    email: EMAIL,
    emailHash: `email|${EMAIL}`,
    emailVerifiedAt: null,
    status: "active",
    role: "user",
    testerSince: null,
    signupChannel: "whatsapp",
    notifyByEmail: true,
    notifyByWhatsapp: true,
    pushDevices: 0,
    appInstalledAt: null,
    appOpenedAt: null,
    appPlatform: null,
    reminderDay: 25,
    reminderHour: 8,
    commune: null,
    createdAt: new Date("2026-12-01T09:00:00Z"),
    onboardedAt: new Date("2026-12-01T09:05:00Z"),
    deletedAt: null,
    sessions: [{ id: "s1", method: "whatsapp", device: "Chrome · Android", lastSeenAt: new Date(), createdAt: new Date(), expiresAt: new Date("2027-01-01") }],
    contacts: [{ id: "c1", channel: "whatsapp", address: "+2290196000042", label: "Maman", status: "ACTIVE", createdAt: new Date(), allServices: true, serviceCount: 0, appAccess: false, share: null }],
    ...patch,
  };
}

let now: Date;
let users: Map<string, FakeUser>;
let follows: Map<string, string[]>;
let blocks: Set<string>;
let audit: AuditEntry[];
let services: ServiceDeps;
let deps: CustomerAdminDeps;
let next: HttpResult;
/** Services renvoyés par la fiche (faux stockage). */
let recordServices: CustomerRow["services"][number][];

function fakeStore(): CustomerAdminStore {
  return {
    async findIdByPhoneHash(hash) {
      return [...users.values()].find((u) => u.phoneHash === hash)?.id ?? null;
    },
    async findIdByEmailHash(hash) {
      return [...users.values()].find((u) => u.emailHash === hash)?.id ?? null;
    },
    async findIdsByAccountKey(providerCode, referenceKey) {
      return follows.get(`${providerCode}|${referenceKey}`) ?? [];
    },
    async findIdsByName(text) {
      return [...users.values()].filter((u) => u.displayName?.toLowerCase().includes(text.toLowerCase())).map((u) => u.id);
    },
    async hits(ids) {
      return ids.flatMap((id) => {
        const u = users.get(id);
        return u
          ? [{ id: u.id, displayName: u.displayName, phone: u.phone, email: u.email, status: u.status, createdAt: u.createdAt, deletedAt: u.deletedAt, servicesCount: 1, role: u.role, testerSince: u.testerSince, appInstalledAt: u.appInstalledAt, appPlatform: u.appPlatform }]
          : [];
      });
    },
    async findIdsByTester(kind) {
      return [...users.values()].filter((u) => (kind === "current" ? u.role === "tester" : u.role !== "tester" && u.testerSince)).map((u) => u.id);
    },
    async findIdsWithApp() {
      return [...users.values()].filter((u) => u.appInstalledAt).map((u) => u.id);
    },
    async pageOfIds(offset, limit) {
      return [...users.values()]
        .filter((u) => !u.deletedAt)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(offset, offset + limit)
        .map((u) => u.id);
    },
    async countCustomers() {
      return [...users.values()].filter((u) => !u.deletedAt).length;
    },
    async setTester(userId, tester, at) {
      const u = users.get(userId);
      if (u) users.set(userId, { ...u, role: tester ? "tester" : "user", testerSince: tester ? (u.testerSince ?? at) : u.testerSince });
    },
    async record(userId) {
      const u = users.get(userId);
      if (!u) return null;
      return {
        ...u,
        authMethods: ["whatsapp"],
        consents: [],
        services: recordServices,
        sharesReceived: [],
        notifications: [],
        messages: [],
        tickets: [],
        blocks: [...blocks].filter((b) => b.endsWith(u.phoneHash ?? "-") || b.endsWith(u.emailHash ?? "-")).map((b) => ({ type: b.split(":")[0]!, reason: "Trop de codes faux", until: null })),
      };
    },
    async contactValues(userId) {
      const u = users.get(userId);
      return u ? { phone: u.phone, email: u.email } : null;
    },
    async setStatus(userId, status) {
      const u = users.get(userId);
      if (u) users.set(userId, { ...u, status });
    },
    async deleteSessions(userId) {
      const u = users.get(userId);
      if (!u) return 0;
      const count = u.sessions.length;
      users.set(userId, { ...u, sessions: [] });
      return count;
    },
    async unblock(identities) {
      let lifted = 0;
      for (const [type, hash] of identities) if (blocks.delete(`${type}:${hash}`)) lifted += 1;
      return lifted;
    },
  };
}

beforeEach(() => {
  now = new Date("2026-12-11T09:00:00Z");
  users = new Map([["user_awa", fakeUser("user_awa")]]);
  follows = new Map();
  recordServices = [];
  blocks = new Set();
  audit = [];
  next = sonebOk();
  const auditStore = { append: async (entry: AuditEntry) => void audit.push(entry) };
  services = {
    store: createMemoryServiceStore(),
    crypto: { index: (domain, value) => `${domain}|${value}`, randomToken: () => "jeton-de-test-000001", tokenHash: (t) => `sha256|${t}` },
    rateLimits: createMemoryRateLimitStore(),
    audit: auditStore,
    analytics: createMemoryTracker().tracker,
    providerContext: () => ({ http: async () => next, now: () => now }),
    findProvider,
    now: () => now,
    allowedCallingCodes: ["229"],
  };
  deps = {
    customers: fakeStore(),
    services,
    crypto: { index: (domain, value) => `${domain}|${value}` },
    providers,
    rateLimits: createMemoryRateLimitStore(),
    audit: auditStore,
    now: () => now,
  };
});

// ─── Recherche ───

describe("recherche d'un client", () => {
  it("par numéro (tapé comme on le dit), par adresse, par prénom : résultats masqués", async () => {
    const byPhone = await searchCustomers(deps, SUPPORT, { query: "01 97 00 00 81" }, CTX);
    expect(byPhone.kinds).toContain("phone");
    expect(byPhone.hits[0]).toMatchObject({ id: "user_awa", status: "active" });
    expect(byPhone.hits[0]!.maskedPhone).not.toContain("0197000081");
    expect(byPhone.hits[0]!.maskedEmail).not.toBe(EMAIL);

    expect((await searchCustomers(deps, SUPPORT, { query: " Awa.Test@Exemple.bj " }, CTX)).hits).toHaveLength(1);
    expect((await searchCustomers(deps, SUPPORT, { query: "aw" }, CTX)).kinds).toEqual(["name"]);
  });

  it("par référence de compteur : l'empreinte est calculée pour chaque fournisseur", async () => {
    follows.set(`SONEB|reference:SONEB|${REF}`, ["user_awa"]);
    const result = await searchCustomers(deps, SUPPORT, { query: REF.toLowerCase() }, CTX);
    expect(result.kinds).toEqual(["reference"]);
    expect(result.hits[0]?.matchedProviders).toEqual([findProvider("SONEB")!.label]);
  });

  it("la recherche est journalisée sans son contenu ; l'analyste n'y a pas accès", async () => {
    await searchCustomers(deps, SUPPORT, { query: "01 97 00 00 81" }, CTX);
    const entry = audit.find((e) => e.action === "user.search");
    expect(entry).toMatchObject({ actorId: SUPPORT.id, metadata: { kinds: ["phone"], results: 1 } });
    expect(JSON.stringify(entry)).not.toContain("97");
    await expect(searchCustomers(deps, ANALYST, { query: "Awa" }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(searchCustomers(deps, SUPPORT, { query: "a" }, CTX)).rejects.toBeInstanceOf(ValidationError);
  });
});

// ─── Fiche ───

describe("fiche client", () => {
  it("numéro, adresse et destinataires masqués ; chaque ouverture journalisée", async () => {
    const record = await getCustomerRecord(deps, SUPPORT, { userId: "user_awa" }, CTX);
    expect(record).not.toHaveProperty("phone");
    expect(record).not.toHaveProperty("email");
    expect(record).not.toHaveProperty("phoneHash");
    expect(record.maskedPhone).toMatch(/\*/);
    expect(record.contacts[0]).not.toHaveProperty("address");
    expect(record.contacts[0]!.maskedAddress).toMatch(/\*/);
    expect(audit.at(-1)).toMatchObject({ action: "user.view", targetId: "user_awa" });
  });

  it("client inconnu : introuvable ; analyste : refusé", async () => {
    await expect(getCustomerRecord(deps, SUPPORT, { userId: "inconnu" }, CTX)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getCustomerRecord(deps, ANALYST, { userId: "user_awa" }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("afficher le numéro en entier : motif obligatoire, journalisé, plafonné", async () => {
    await expect(revealCustomerContact(deps, SUPPORT, { userId: "user_awa", field: "phone", reason: "" }, CTX)).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(await revealCustomerContact(deps, SUPPORT, { userId: "user_awa", field: "phone", reason: "Rappel demandé par le client" }, CTX)).toBe(PHONE);
    expect(audit.at(-1)).toMatchObject({ action: "user.reveal_phone", reason: "Rappel demandé par le client", actorId: SUPPORT.id });
    expect(await revealCustomerContact(deps, SUPPORT, { userId: "user_awa", field: "email", reason: "Vérifier l'adresse" }, CTX)).toBe(EMAIL);
    expect(audit.at(-1)?.action).toBe("user.reveal_email");
    await expect(revealCustomerContact(deps, ANALYST, { userId: "user_awa", field: "phone", reason: "Curiosité" }, CTX)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    for (let i = 2; i < 30; i += 1) await revealCustomerContact(deps, SUPPORT, { userId: "user_awa", field: "phone", reason: "Test de plafond" }, CTX);
    await expect(revealCustomerContact(deps, SUPPORT, { userId: "user_awa", field: "phone", reason: "Test de plafond" }, CTX)).rejects.toBeInstanceOf(
      RateLimitedError,
    );
  });
});

// ─── Dépannage ───

describe("dépannage", () => {
  it("vérification forcée : par les cas d'usage, déclencheur « équipe », journalisée, plafonnée", async () => {
    const added = await addService(services, { userId: "user_awa", providerCode: "SONEB", fields: { reference: REF }, label: null, via: "web" });
    const result = await forceCustomerSync(deps, SUPPORT, { userId: "user_awa", followId: added.followId }, CTX);
    expect(result).toMatchObject({ status: "ok", openDues: 1 });
    expect(audit.at(-1)).toMatchObject({ action: "user.sync_forced", metadata: { provider: "SONEB", status: "ok", openDues: 1 } });

    await forceCustomerSync(deps, SUPPORT, { userId: "user_awa", followId: added.followId }, CTX);
    await forceCustomerSync(deps, SUPPORT, { userId: "user_awa", followId: added.followId }, CTX);
    await expect(forceCustomerSync(deps, SUPPORT, { userId: "user_awa", followId: added.followId }, CTX)).rejects.toBeInstanceOf(RateLimitedError);
  });

  it("référence d'un service : masquée sur la fiche, en entier avec un motif, journalisée ; jamais celle d'un autre client", async () => {
    expect(maskReference(REF)).toBe("••••••••••12AB");
    expect(maskReference("ABC")).toBe("••••");
    expect(maskReference("1234567890123456789012")).toBe("••••••••••9012");

    const added = await addService(services, { userId: "user_awa", providerCode: "SONEB", fields: { reference: REF }, label: null, via: "web" });
    recordServices = [
      { followId: added.followId, label: null, role: "owner", sharedBy: null, muted: false, createdAt: now, accountId: "a1", providerCode: "SONEB", accountStatus: "ACTIVE", lastSyncedAt: null, lastSyncStatus: "invalid", nextSyncAt: null, openDues: 0, openAmount: 0, identifiers: { reference: REF }, runs: [] },
      { followId: "f-loyer", label: "Loyer", role: "owner", sharedBy: null, muted: false, createdAt: now, accountId: "a2", providerCode: "MANUAL", accountStatus: "ACTIVE", lastSyncedAt: null, lastSyncStatus: null, nextSyncAt: null, openDues: 0, openAmount: 0, identifiers: { name: "Loyer" }, runs: [] },
    ];
    const record = await getCustomerRecord(deps, SUPPORT, { userId: "user_awa" }, CTX);
    expect(record.services.map((s) => s.references)).toEqual([[{ label: expect.any(String), masked: "••••••••••12AB" }], []]);
    expect(JSON.stringify(record)).not.toContain(REF);

    await expect(revealServiceReference(deps, SUPPORT, { userId: "user_awa", followId: added.followId, reason: "" }, CTX)).rejects.toBeInstanceOf(ValidationError);
    const shown = await revealServiceReference(deps, SUPPORT, { userId: "user_awa", followId: added.followId, reason: "Vérification refusée, client au téléphone" }, CTX);
    expect(shown.map((r) => r.value)).toEqual([REF]);
    expect(audit.at(-1)).toMatchObject({ action: "user.reveal_reference", targetId: "user_awa", reason: "Vérification refusée, client au téléphone", metadata: { provider: "SONEB" } });
    expect(JSON.stringify(audit.at(-1))).not.toContain(REF);

    await expect(revealServiceReference(deps, ANALYST, { userId: "user_awa", followId: added.followId, reason: "Curiosité" }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
    const other = await addService(services, { userId: "autre", providerCode: "SONEB", fields: { reference: "987654321098CD" }, label: null, via: "web" });
    await expect(revealServiceReference(deps, SUPPORT, { userId: "user_awa", followId: other.followId, reason: "Mauvais client" }, CTX)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("vérification forcée : le service d'un autre client est introuvable", async () => {
    const added = await addService(services, { userId: "autre", providerCode: "SONEB", fields: { reference: REF }, label: null, via: "web" });
    await expect(forceCustomerSync(deps, SUPPORT, { userId: "user_awa", followId: added.followId }, CTX)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("déconnecter partout : motif obligatoire, sessions fermées", async () => {
    await expect(revokeCustomerSessions(deps, SUPPORT, { userId: "user_awa", reason: "" }, CTX)).rejects.toBeInstanceOf(ValidationError);
    expect(await revokeCustomerSessions(deps, SUPPORT, { userId: "user_awa", reason: "Téléphone volé" }, CTX)).toEqual({ closed: 1 });
    expect(users.get("user_awa")!.sessions).toHaveLength(0);
    expect(audit.at(-1)).toMatchObject({ action: "user.sessions_revoked", reason: "Téléphone volé", metadata: { closed: 1 } });
  });

  it("suspendre : réservé à l'exploitation, ferme les sessions ; réactiver ; jamais un compte supprimé", async () => {
    await expect(setCustomerSuspended(deps, SUPPORT, { userId: "user_awa", suspended: true, reason: "Fraude suspectée" }, CTX)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(await setCustomerSuspended(deps, ADMIN, { userId: "user_awa", suspended: true, reason: "Fraude suspectée" }, CTX)).toEqual({ closed: 1 });
    expect(users.get("user_awa")!.status).toBe("suspended");
    expect(audit.at(-1)?.action).toBe("user.suspend");

    await setCustomerSuspended(deps, ADMIN, { userId: "user_awa", suspended: false, reason: "Vérification faite" }, CTX);
    expect(users.get("user_awa")!.status).toBe("active");
    expect(audit.at(-1)?.action).toBe("user.reactivate");

    users.set("user_supprime", fakeUser("user_supprime", { deletedAt: new Date() }));
    await expect(setCustomerSuspended(deps, ADMIN, { userId: "user_supprime", suspended: true, reason: "Fraude suspectée" }, CTX)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("membre testeur : réservé à l'exploitation, date du premier passage gardée, journalisé, note facultative", async () => {
    await expect(setCustomerTester(deps, SUPPORT, { userId: "user_awa", tester: true }, CTX)).rejects.toBeInstanceOf(ForbiddenError);

    expect(await setCustomerTester(deps, ADMIN, { userId: "user_awa", tester: true, reason: "A écrit « Je veux tester »" }, CTX)).toEqual({ changed: true });
    expect(users.get("user_awa")).toMatchObject({ role: "tester", testerSince: now });
    expect(audit.at(-1)).toMatchObject({ action: "user.tester_add", targetId: "user_awa", reason: "A écrit « Je veux tester »" });
    expect(await setCustomerTester(deps, ADMIN, { userId: "user_awa", tester: true }, CTX)).toEqual({ changed: false });

    const since = now;
    now = new Date("2027-02-01T09:00:00Z");
    expect(await setCustomerTester(deps, ADMIN, { userId: "user_awa", tester: false, reason: "  " }, CTX)).toEqual({ changed: true });
    expect(users.get("user_awa")).toMatchObject({ role: "user", testerSince: since });
    expect(audit.at(-1)).toMatchObject({ action: "user.tester_remove" });
    expect(audit.at(-1)?.reason).toBeUndefined();

    // Il revient : il garde son ancienneté.
    await setCustomerTester(deps, ADMIN, { userId: "user_awa", tester: true }, CTX);
    expect(users.get("user_awa")!.testerSince).toEqual(since);

    users.set("user_supprime", fakeUser("user_supprime", { deletedAt: new Date() }));
    await expect(setCustomerTester(deps, ADMIN, { userId: "user_supprime", tester: true }, CTX)).rejects.toBeInstanceOf(ConflictError);
    await expect(setCustomerTester(deps, ADMIN, { userId: "user_inconnu", tester: true }, CTX)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("listes des membres testeurs et des anciens : masquées, triées par ancienneté, journalisées ; l'analyste n'y a pas accès", async () => {
    users.set("user_bio", fakeUser("user_bio", { displayName: "Bio", role: "tester", testerSince: new Date("2026-12-05T09:00:00Z") }));
    users.set("user_cyr", fakeUser("user_cyr", { displayName: "Cyr", role: "tester", testerSince: new Date("2026-12-10T09:00:00Z") }));
    users.set("user_dan", fakeUser("user_dan", { displayName: "Dan", testerSince: new Date("2026-12-01T09:00:00Z") }));
    users.set("user_eve", fakeUser("user_eve", { displayName: "Eve", role: "tester", testerSince: new Date(), deletedAt: new Date() }));

    const current = await listTesterMembers(deps, SUPPORT, { kind: "current" }, CTX);
    expect(current.map((h) => h.id)).toEqual(["user_cyr", "user_bio"]);
    expect(current[0]).toMatchObject({ tester: "current", maskedPhone: expect.not.stringContaining("0197000081") });
    expect(audit.at(-1)).toMatchObject({ action: "user.search", metadata: { list: "testers", results: 3 } });

    const former = await listTesterMembers(deps, SUPPORT, { kind: "former" }, CTX);
    expect(former.map((h) => [h.id, h.tester])).toEqual([["user_dan", "former"]]);

    await expect(listTesterMembers(deps, ANALYST, { kind: "current" }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
    // La recherche dit aussi qui est membre testeur.
    expect((await searchCustomers(deps, SUPPORT, { query: "Bio" }, CTX)).hits[0]).toMatchObject({ tester: "current" });
  });

  it("liste des comptes qui ont installé l'application : masquée, plus récentes d'abord, journalisée ; l'analyste n'y a pas accès", async () => {
    users.set("user_bio", fakeUser("user_bio", { displayName: "Bio", appInstalledAt: new Date("2026-12-05T09:00:00Z"), appPlatform: "android" }));
    users.set("user_cyr", fakeUser("user_cyr", { displayName: "Cyr", appInstalledAt: new Date("2026-12-10T09:00:00Z"), appPlatform: "ios" }));
    users.set("user_eve", fakeUser("user_eve", { displayName: "Eve", appInstalledAt: new Date(), deletedAt: new Date() }));

    const list = await listAppUsers(deps, SUPPORT, CTX);
    expect(list.map((h) => [h.id, h.appPlatform])).toEqual([["user_cyr", "ios"], ["user_bio", "android"]]);
    expect(list[0]!.maskedPhone).not.toContain("0197000081");
    expect(audit.at(-1)).toMatchObject({ action: "user.search", metadata: { list: "app_installed", results: 3 } });
    await expect(listAppUsers(deps, ANALYST, CTX)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("tous les clients : super-administrateur seulement, page par page, masqués, journalisés", async () => {
    users.clear();
    for (let i = 0; i < CUSTOMER_PAGE_SIZE + 3; i++) {
      const id = `user_${String(i).padStart(3, "0")}`;
      users.set(id, fakeUser(id, { createdAt: new Date(Date.UTC(2026, 11, 1, 0, i)) }));
    }
    users.set("user_sup", fakeUser("user_sup", { createdAt: new Date("2026-12-31T09:00:00Z"), deletedAt: new Date() }));
    const SUPER: StaffActor = { id: "staff_super", role: "SUPER_ADMIN" };

    const first = await listAllCustomers(deps, SUPER, { page: 1 }, CTX);
    expect(first).toMatchObject({ total: CUSTOMER_PAGE_SIZE + 3, page: 1, pages: 2 });
    expect(first.hits).toHaveLength(CUSTOMER_PAGE_SIZE);
    expect(first.hits[0]!.id).toBe(`user_${String(CUSTOMER_PAGE_SIZE + 2).padStart(3, "0")}`); // le plus récent d'abord, le compte supprimé absent
    expect(first.hits[0]!.maskedEmail).not.toContain("awa.test");
    expect(first.hits[0]!.maskedPhone).not.toContain("0197000081");
    expect(audit.at(-1)).toMatchObject({ action: "user.search", actorId: "staff_super", metadata: { list: "all", page: 1, results: CUSTOMER_PAGE_SIZE } });

    // Une page hors limites ramène à la dernière, ou à la première.
    expect((await listAllCustomers(deps, SUPER, { page: 9 }, CTX)).hits.map((h) => h.id)).toEqual(["user_002", "user_001", "user_000"]);
    expect((await listAllCustomers(deps, SUPER, { page: Number.NaN }, CTX)).page).toBe(1);

    for (const actor of [ADMIN, SUPPORT, ANALYST]) {
      await expect(listAllCustomers(deps, actor, { page: 1 }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it("débloquer : lève les blocages du numéro et de l'adresse du client seulement", async () => {
    blocks.add(`phone:phone|${PHONE}`);
    blocks.add("phone:phone|+2290100000000");
    expect((await getCustomerRecord(deps, SUPPORT, { userId: "user_awa" }, CTX)).blocks).toHaveLength(1);
    expect(await unblockCustomer(deps, SUPPORT, { userId: "user_awa", reason: "Codes faux, client vérifié" }, CTX)).toEqual({ lifted: 1 });
    expect([...blocks]).toEqual(["phone:phone|+2290100000000"]);
    expect(audit.at(-1)).toMatchObject({ action: "user.unblock", metadata: { lifted: 1 } });
  });
});
