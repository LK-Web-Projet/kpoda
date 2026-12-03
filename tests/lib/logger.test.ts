import { describe, expect, it } from "vitest";
import { createLogger, redact, scrubText } from "@/lib/logger";

describe("masquage des journaux", () => {
  it("masque les numéros et les emails dans un texte libre", () => {
    expect(scrubText("Appel du +229 01 97 00 00 81 ce matin")).toBe("Appel du +229 01 ** ** ** 81 ce matin");
    expect(scrubText("numéro 0197000081")).toBe("numéro +229 01 ** ** ** 81");
    expect(scrubText("écrire à jean.kouassi@gmail.com")).toBe("écrire à j***@gmail.com");
  });

  it("ne prend pas une date ou un montant pour un numéro", () => {
    expect(scrubText("échéance 2026-12-03T10:00:00.000Z")).toBe("échéance 2026-12-03T10:00:00.000Z");
    expect(scrubText("montant 94826 FCFA")).toBe("montant 94826 FCFA");
  });

  it("masque selon le nom du champ, à toute profondeur", () => {
    const out = redact({
      accountId: "ck123",
      token: "abc",
      sessionToken: "def",
      code: "123456",
      user: { phone: "+2290197000081", displayName: "Jean", address: "Fidjrossè" },
      payload: [{ body: "Mon compteur 1404…", reference: "140400904881AA" }],
    }) as Record<string, unknown>;
    expect(out).toEqual({
      accountId: "ck123",
      token: "[secret]",
      sessionToken: "[secret]",
      code: "[secret]",
      user: { phone: "+229 01 ** ** ** 81", displayName: "[masqué]", address: "[masqué]" },
      payload: [{ body: "[masqué]", reference: "[masqué]" }],
    });
  });

  it("sérialise les erreurs et les dates, coupe les références circulaires", () => {
    const circular: Record<string, unknown> = { name: "x" };
    circular.self = circular;
    const out = redact({ error: new Error("échec pour 0197000081"), at: new Date("2026-12-03T09:00:00Z"), circular }) as {
      error: { message: string };
      at: string;
      circular: { self: unknown };
    };
    expect(out.error.message).toBe("échec pour +229 01 ** ** ** 81");
    expect(out.at).toBe("2026-12-03T09:00:00.000Z");
    expect(out.circular.self).toBe("[circulaire]");
  });

  it("écrit une ligne JSON, respecte le niveau et les contextes enfants", () => {
    const lines: string[] = [];
    const log = createLogger({ level: "info", sink: (_level, line) => lines.push(line) }).child({ job: "daily-sync" });
    log.debug("ignoré");
    log.info("Facture détectée pour 0197000081", { provider: "SBEE" });
    expect(lines).toHaveLength(1);
    const record = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(record).toMatchObject({ level: "info", job: "daily-sync", provider: "SBEE" });
    expect(record.msg).toBe("Facture détectée pour +229 01 ** ** ** 81");
  });
});
