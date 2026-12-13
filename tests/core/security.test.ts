import { describe, expect, it } from "vitest";
import { BlockedError, RateLimitedError, ValidationError } from "@/core/errors";
import {
  assertNotBlocked,
  type AuditEntry,
  type AuditStore,
  type BlocklistStore,
  consume,
  createMemoryRateLimitStore,
  enforce,
  isBlocked,
  recordAudit,
} from "@/core/security";

describe("limites de débit", () => {
  const t0 = new Date("2026-12-03T09:00:00Z");
  const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);

  it("autorise jusqu'à la limite, puis refuse avec un délai", async () => {
    const store = createMemoryRateLimitStore();
    for (let i = 0; i < 3; i++) {
      expect((await consume(store, "codeRequestPerPhoneHour", "hash-a", at(i))).allowed).toBe(true);
    }
    const fourth = await consume(store, "codeRequestPerPhoneHour", "hash-a", at(10));
    expect(fourth.allowed).toBe(false);
    expect(fourth.remaining).toBe(0);
    expect(fourth.retryAfterSeconds).toBe(50 * 60);
  });

  it("rouvre une fenêtre une fois la précédente terminée", async () => {
    const store = createMemoryRateLimitStore();
    for (let i = 0; i < 4; i++) await consume(store, "codeRequestPerPhoneHour", "hash-a", at(i));
    expect((await consume(store, "codeRequestPerPhoneHour", "hash-a", at(61))).allowed).toBe(true);
  });

  it("compte séparément chaque sujet et chaque règle", async () => {
    const store = createMemoryRateLimitStore();
    for (let i = 0; i < 3; i++) await consume(store, "codeRequestPerPhoneHour", "hash-a", t0);
    expect((await consume(store, "codeRequestPerPhoneHour", "hash-b", t0)).allowed).toBe(true);
    expect((await consume(store, "codeRequestPerPhoneDay", "hash-a", t0)).allowed).toBe(true);
  });

  it("enforce lève RateLimitedError avec un message simple", async () => {
    const store = createMemoryRateLimitStore();
    const checks = [
      ["codeRequestPerPhoneHour", "hash-a"],
      ["codeRequestPerIpHour", "ip-1"],
    ] as const;
    for (let i = 0; i < 3; i++) await enforce(store, checks, t0);
    const error = await enforce(store, checks, t0).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RateLimitedError);
    expect((error as RateLimitedError).userMessage).toBe("Trop d'essais. Réessayez dans 1 h.");
    expect(new RateLimitedError("essai", 4.3 * 3600).userMessage).toBe("Trop d'essais. Réessayez dans 5 h.");
  });
});

describe("identités bloquées", () => {
  const now = new Date("2026-12-03T09:00:00Z");
  const store: BlocklistStore = {
    async find(type, valueHash) {
      if (type === "phone" && valueHash === "bloque") return { until: null, reason: "fraude" };
      if (type === "ip" && valueHash === "expire") return { until: new Date("2026-12-01T00:00:00Z"), reason: "x" };
      if (type === "ip" && valueHash === "temporaire") return { until: new Date("2026-12-04T00:00:00Z"), reason: "x" };
      return null;
    },
  };

  it("bloque sans date de fin, ou jusqu'à la date de fin", async () => {
    expect(await isBlocked(store, "phone", "bloque", now)).toBe(true);
    expect(await isBlocked(store, "ip", "temporaire", now)).toBe(true);
    expect(await isBlocked(store, "ip", "expire", now)).toBe(false);
    expect(await isBlocked(store, "phone", "inconnu", now)).toBe(false);
  });

  it("assertNotBlocked lève BlockedError sans dire pourquoi à l'utilisateur", async () => {
    const error = await assertNotBlocked(store, [["ip", "ok"], ["phone", "bloque"]], now).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BlockedError);
    expect((error as BlockedError).userMessage).not.toContain("fraude");
  });
});

describe("journal d'audit", () => {
  const memory = (): AuditStore & { entries: AuditEntry[] } => {
    const entries: AuditEntry[] = [];
    return { entries, append: async (entry) => void entries.push(entry) };
  };

  it("enregistre une action valide", async () => {
    const store = memory();
    await recordAudit(store, { action: "auth.login", actorType: "user", actorId: "u1", ipHash: "h" });
    expect(store.entries).toHaveLength(1);
  });

  it("exige un motif pour les actions sensibles de l'équipe", async () => {
    const store = memory();
    const entry = { action: "user.reveal_phone", actorType: "staff", actorId: "s1", targetType: "User", targetId: "u1" } as const;
    await expect(recordAudit(store, entry)).rejects.toThrow(ValidationError);
    await expect(recordAudit(store, { ...entry, reason: "ok" })).rejects.toThrow(/motif/);
    await recordAudit(store, { ...entry, reason: "Ticket #42 : le client ne reçoit plus les rappels" });
    expect(store.entries).toHaveLength(1);
  });

  it("refuse une action attribuée au mauvais type d'auteur", async () => {
    await expect(
      recordAudit(memory(), { action: "user.impersonate", actorType: "user", actorId: "u1", reason: "un motif" }),
    ).rejects.toThrow(/réservée/);
  });

  it("exige un auteur, sauf pour le système", async () => {
    await expect(recordAudit(memory(), { action: "auth.login", actorType: "user" })).rejects.toThrow(/Auteur/);
    await expect(
      recordAudit(memory(), { action: "security.webhook_signature_invalid", actorType: "system" }),
    ).resolves.toBeUndefined();
  });
});
