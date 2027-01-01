import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { type AuthCrypto, type AuthDeps, createSiteLink, DATA_EXPORT_TTL_MS, isSiteLinkValid, readDataExportLink } from "@/core/auth";
import { createMemoryAuthStore } from "@/core/auth/memory-store";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/core/errors";
import { attentionItems, DEFAULT_SETTINGS } from "@/core/ops";
import { type AuditEntry, createMemoryRateLimitStore } from "@/core/security";
import {
  closeDataRequest,
  type DataRequestDeps,
  type DataRequestRow,
  deleteRequestedAccount,
  customerDataRequests,
  listDataRequests,
  recordDataRequest,
  sendRequestedExport,
  type StaffActor,
} from "@/core/staff";
import { blindIndex, generateOtp, generateReadableCode, hashOtp, hashToken, randomToken, verifyOtp } from "@/lib/crypto/hash";

const ADMIN: StaffActor = { id: "staff_admin", role: "ADMIN" };
const SUPPORT: StaffActor = { id: "staff_support", role: "SUPPORT" };
const CTX = { ipHash: "ip-test" };
const REASON = "Identité vérifiée par téléphone";
const KEY = randomBytes(32);
const crypto: AuthCrypto = {
  index: (domain, value) => blindIndex(value, KEY, domain),
  codeHash: (code, context) => hashOtp(code, KEY, context),
  codeMatches: (code, hash, context) => verifyOtp(code, hash, KEY, context),
  tokenHash: hashToken,
  randomToken: () => randomToken(32),
  numericCode: () => generateOtp(6),
  readableCode: () => generateReadableCode("ABCDEF", 8),
};

let now: Date;
let rows: DataRequestRow[];
let audit: AuditEntry[];
let mails: Array<{ kind: "export" | "deletion"; to: string; token?: string }>;
let deleted: string[];
let email: string | null;
let mailDown: boolean;
let auth: AuthDeps;
let deps: DataRequestDeps;

beforeEach(() => {
  now = new Date("2026-12-14T09:00:00Z");
  rows = [];
  audit = [];
  mails = [];
  deleted = [];
  email = "awa.test@exemple.bj";
  mailDown = false;
  auth = {
    store: createMemoryAuthStore(),
    crypto,
    rateLimits: createMemoryRateLimitStore(),
    blocklist: { find: async () => null, block: async () => undefined },
    audit: { append: async (entry) => void audit.push(entry) },
    now: () => now,
  };
  const set = (id: string, patch: Partial<DataRequestRow>) => {
    rows = rows.map((r) => (r.id === id ? { ...r, ...patch } : r));
  };
  deps = {
    requests: {
      async create(r) {
        const id = `req${rows.length + 1}`;
        rows.push({ id, userId: r.userId, type: r.type, origin: "staff", status: "pending", createdAt: r.now, completedAt: null, handledBy: r.staffId });
        return id;
      },
      get: async (id) => rows.find((r) => r.id === id) ?? null,
      pending: async () => rows.filter((r) => r.status === "pending"),
      recent: async () => rows.filter((r) => r.status !== "pending"),
      pendingOf: async (userId) => rows.filter((r) => r.userId === userId && r.status === "pending"),
      recentOf: async (userId, limit) => rows.filter((r) => r.userId === userId && r.status !== "pending").slice(0, limit),
      async close(id, { status, staffId, now: at }) {
        if (rows.find((r) => r.id === id)?.status !== "pending") return false;
        set(id, { status, handledBy: staffId, completedAt: at });
        return true;
      },
    },
    customers: {
      hits: async (ids) =>
        ids.filter((id) => id !== "inconnu").map((id) => ({ id, displayName: "Awa", phone: null, email, status: "active", createdAt: now, deletedAt: deleted.includes(id) ? now : null, servicesCount: 1, role: "user", testerSince: null, appInstalledAt: null, appPlatform: null })),
      contactValues: async () => ({ phone: null, email }),
    },
    auth,
    async deleteAccount(userId, at, by) {
      deleted.push(userId);
      email = null;
      set(by.requestId, { status: "done", handledBy: by.staffId, completedAt: at });
    },
    async sendExportLink(to, token) {
      if (mailDown) throw new Error("Brevo indisponible");
      mails.push({ kind: "export", to, token });
    },
    sendDeletionNotice: async (to) => void mails.push({ kind: "deletion", to }),
    now: () => now,
  };
});

const record = (type: string, userId = "u1") => recordDataRequest(deps, ADMIN, { userId, type, reason: REASON }, CTX);

describe("enregistrer une demande", () => {
  it("motif obligatoire, type connu, client existant, pas deux fois la même ; tracée", async () => {
    await expect(recordDataRequest(deps, ADMIN, { userId: "u1", type: "export", reason: "ok" }, CTX)).rejects.toBeInstanceOf(ValidationError);
    await expect(record("tout")).rejects.toBeInstanceOf(ValidationError);
    await expect(record("export", "inconnu")).rejects.toBeInstanceOf(NotFoundError);
    await record("export");
    await expect(record("export")).rejects.toBeInstanceOf(ConflictError);
    await record("deletion");
    expect((await listDataRequests(deps, ADMIN)).pending.map((r) => r.type)).toEqual(["export", "deletion"]);
    expect(audit.map((a) => [a.action, a.targetId, a.reason])).toEqual([
      ["data.request_open", "u1", REASON],
      ["data.request_open", "u1", REASON],
    ]);
  });

  it("réservé à l'administration : le service client et l'analyste sont refusés partout", async () => {
    const id = await record("deletion");
    for (const actor of [SUPPORT, { id: "a", role: "ANALYST" } as const]) {
      await expect(recordDataRequest(deps, actor, { userId: "u1", type: "export", reason: REASON }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(listDataRequests(deps, actor)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(customerDataRequests(deps, actor, "u1")).rejects.toBeInstanceOf(ForbiddenError);
      await expect(sendRequestedExport(deps, actor, { requestId: id, reason: REASON }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(deleteRequestedAccount(deps, actor, { requestId: id, confirmation: "SUPPRIMER", reason: REASON }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(closeDataRequest(deps, actor, { requestId: id, done: false, reason: REASON }, CTX)).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect(deleted).toEqual([]);
  });
});

describe("envoyer ses données à la personne", () => {
  it("lien valable 3 jours, réutilisable, qui ne connecte pas ; la demande est terminée", async () => {
    const id = await record("export");
    await sendRequestedExport(deps, ADMIN, { requestId: id, reason: REASON }, CTX);
    expect(mails).toHaveLength(1);
    const token = mails[0]!.token!;
    expect(await readDataExportLink(auth, token)).toBe("u1");
    expect(await readDataExportLink(auth, token)).toBe("u1");
    expect(await isSiteLinkValid(auth, token)).toBe(false);
    expect(await readDataExportLink(auth, `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`)).toBeNull();
    expect(rows[0]).toMatchObject({ status: "done", handledBy: "staff_admin" });
    expect(audit.at(-1)).toMatchObject({ action: "data.export", targetId: "u1", reason: REASON });
    expect(JSON.stringify(audit)).not.toContain("exemple.bj");

    now = new Date(now.getTime() + DATA_EXPORT_TTL_MS);
    expect(await readDataExportLink(auth, token)).toBeNull();
  });

  it("un lien de connexion du bot ne donne pas le fichier", async () => {
    const { token } = await createSiteLink(auth, { userId: "u1" });
    expect(await readDataExportLink(auth, token)).toBeNull();
  });

  it("sans adresse vérifiée, ou si l'envoi échoue : la demande reste à traiter", async () => {
    const id = await record("export");
    mailDown = true;
    await expect(sendRequestedExport(deps, ADMIN, { requestId: id, reason: REASON }, CTX)).rejects.toThrow();
    email = null;
    await expect(sendRequestedExport(deps, ADMIN, { requestId: id, reason: REASON }, CTX)).rejects.toBeInstanceOf(ConflictError);
    expect(rows[0]!.status).toBe("pending");
    expect(audit.some((a) => a.action === "data.export")).toBe(false);
  });
});

describe("supprimer un compte à la demande de la personne", () => {
  it("demande enregistrée et mot recopié obligatoires ; prévenue par email, tracée avec le motif", async () => {
    const other = await record("export");
    await expect(deleteRequestedAccount(deps, ADMIN, { requestId: other, confirmation: "SUPPRIMER", reason: REASON }, CTX)).rejects.toBeInstanceOf(NotFoundError);
    const id = await record("deletion");
    await expect(deleteRequestedAccount(deps, ADMIN, { requestId: id, confirmation: "oui", reason: REASON }, CTX)).rejects.toBeInstanceOf(ValidationError);
    expect(deleted).toEqual([]);

    await deleteRequestedAccount(deps, ADMIN, { requestId: id, confirmation: " supprimer ", reason: REASON }, CTX);
    expect(deleted).toEqual(["u1"]);
    expect(mails).toEqual([{ kind: "deletion", to: "awa.test@exemple.bj" }]);
    expect(audit.at(-1)).toMatchObject({ action: "data.delete", actorId: "staff_admin", targetId: "u1", reason: REASON });
    await expect(deleteRequestedAccount(deps, ADMIN, { requestId: id, confirmation: "SUPPRIMER", reason: REASON }, CTX)).rejects.toBeInstanceOf(ConflictError);
    await expect(record("export")).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("terminer une demande", () => {
  it("« corrigé » vaut pour une correction seulement ; tout peut être refusé, avec un motif", async () => {
    const deletion = await record("deletion");
    await expect(closeDataRequest(deps, ADMIN, { requestId: deletion, done: true, reason: REASON }, CTX)).rejects.toBeInstanceOf(NotFoundError);
    await closeDataRequest(deps, ADMIN, { requestId: deletion, done: false, reason: "Identité non prouvée" }, CTX);
    const fix = await record("rectification");
    await closeDataRequest(deps, ADMIN, { requestId: fix, done: true, reason: REASON }, CTX);
    expect(rows.map((r) => r.status)).toEqual(["rejected", "done"]);
    await expect(closeDataRequest(deps, ADMIN, { requestId: fix, done: false, reason: REASON }, CTX)).rejects.toBeInstanceOf(ConflictError);
  });

  it("vue d'ensemble : signalée, puis urgente à une semaine de la fin du délai", () => {
    const at = (days: number) =>
      attentionItems({
        now,
        settings: DEFAULT_SETTINGS,
        whatsappEnabled: true,
        jobs: { worker: { status: "running", lastActivityAt: now }, queues: [] },
        providers: [],
        sends: [],
        tickets: { open: 0, oldestWaitingSince: null },
        dataRequests: { pending: 2, oldestAt: new Date(now.getTime() - days * 86_400_000) },
      }).map((i) => [i.level, i.text]);
    expect(at(0)).toEqual([["watch", "2 demandes sur des données personnelles à traiter, sous 30 jours."]]);
    expect(at(25)).toEqual([["urgent", "2 demandes sur des données personnelles à traiter, sous 5 jours."]]);
    expect(at(40)).toEqual([["urgent", "2 demandes sur des données personnelles à traiter : délai dépassé."]]);
  });
});
