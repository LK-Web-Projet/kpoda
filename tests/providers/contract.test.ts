/**
 * Test de contrat commun à TOUS les fournisseurs du registre (documentation/idéé.md, section 19).
 * Un nouveau fournisseur y est soumis automatiquement, sans rien écrire ici.
 *
 * Pour chaque fournisseur automatique, les réponses enregistrées de
 * src/core/providers/<code>/fixtures/*.json sont rejouées avec un faux `http` :
 * - "expect.error" : le code d'erreur attendu (INVALID_REFERENCE, PROVIDER_FORMAT…) ;
 * - "expect.dues" : les échéances normalisées attendues (dates au format AAAA-MM-JJ) ;
 * - "expect.state" (famille SUBSCRIPTION) : l'état du compte attendu (dates au format AAAA-MM-JJ).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isDomainError, ValidationError } from "@/core/errors";
import {
  type HttpResult,
  isAutomatic,
  type NormalizedDue,
  parseIdentifiers,
  type ProviderContext,
  type ProviderDefinition,
} from "@/core/providers/contract";
import { billTitle, cleanHolderName } from "@/core/providers";
import { interpretResponse } from "@/core/providers/_service-public-bj";
import { interpretCanalBoxPage } from "@/core/providers/canalbox";
import { findProvider, getProvider, providers } from "@/core/providers/registry";

const PROVIDERS_DIR = join(process.cwd(), "src", "core", "providers");

type Fixture = {
  file: string;
  description: string;
  source: string;
  reference: string;
  response: { status: number; contentType?: string; body: unknown };
  expect:
    | { error: string }
    | { holderName?: string; state: Record<string, unknown> }
    | {
        holderName?: string;
        dues: { externalId: string; title?: string; periodStart?: string; amount?: number; balance?: number; dueDate?: string }[];
      };
};

/** Fixtures d'un fournisseur (dossier en minuscules, ex. sbee/fixtures). */
function loadFixtures(code: string): Fixture[] {
  // Chemin construit à partir des codes du registre, pas d'une saisie extérieure.
  const dir = join(PROVIDERS_DIR, code.toLowerCase(), "fixtures");
  let files: string[];
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- dossier de fixtures du dépôt
    files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
  return files.sort().map((file) => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- fichier de fixtures du dépôt
    const parsed = JSON.parse(readFileSync(join(dir, file), "utf8")) as Omit<Fixture, "file">;
    return { file, ...parsed };
  });
}

function fakeContext(response: Fixture["response"], calls: string[] = []): ProviderContext {
  const body = typeof response.body === "string" ? response.body : JSON.stringify(response.body);
  const result: HttpResult = {
    status: response.status,
    contentType: response.contentType ?? "application/json; charset=utf-8",
    body,
  };
  return {
    http: async (url) => {
      calls.push(url);
      return result;
    },
    now: () => new Date("2026-12-04T09:00:00Z"),
  };
}

const day = (date: Date | undefined) => date?.toISOString().slice(0, 10);

function summarize(due: NormalizedDue) {
  return {
    externalId: due.externalId,
    title: due.title,
    periodStart: day(due.periodStart),
    amount: due.amount,
    balance: due.balance,
    dueDate: day(due.dueDate),
  };
}

/** État d'un abonnement, dates ramenées à AAAA-MM-JJ. */
function summarizeState(state: Readonly<Record<string, unknown>> | undefined) {
  return Object.fromEntries(Object.entries(state ?? {}).map(([k, v]) => [k, v instanceof Date ? day(v) : v]));
}

/** Règles communes à toute échéance renvoyée par un fournisseur. */
function assertDueInvariants(provider: ProviderDefinition, dues: readonly NormalizedDue[]) {
  const ids = dues.map((d) => d.externalId);
  expect(new Set(ids).size, "externalId unique").toBe(ids.length);
  for (const due of dues) {
    expect(due.externalId.length).toBeGreaterThan(0);
    for (const value of [due.amount, due.balance]) {
      if (value !== undefined) {
        expect(Number.isSafeInteger(value), "montant entier").toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
      }
    }
    if (provider.kind === "BILLS") expect(due.balance ?? 0, "BILLS : uniquement les non soldées").toBeGreaterThan(0);
    for (const date of [due.periodStart, due.periodEnd, due.dueDate]) {
      if (date !== undefined) expect(Number.isNaN(date.getTime())).toBe(false);
    }
    // Due.raw n'est pas chiffré : aucun nom ni aucune référence d'abonné ne doit s'y trouver.
    const rawKeys = Object.keys((due.raw ?? {}) as object).map((k) => k.toLowerCase());
    expect(rawKeys).not.toContain("nomaab");
    expect(rawKeys).not.toContain("refeab");
  }
}

describe("registre des fournisseurs", () => {
  it("codes uniques, au bon format", () => {
    const codes = providers.map((p) => p.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^[A-Z][A-Z0-9_]{1,19}$/);
  });

  it("contient SBEE, SONEB et les échéances manuelles", () => {
    expect(providers.map((p) => p.code)).toEqual(
      expect.arrayContaining(["SBEE", "SONEB", "LOYER", "SCOLARITE", "TONTINE", "ABONNEMENT", "AUTRE"]),
    );
  });

  it("recherche par code, insensible à la casse ; code inconnu refusé", () => {
    expect(findProvider(" soneb ")?.code).toBe("SONEB");
    expect(findProvider("INCONNU")).toBeUndefined();
    expect(() => getProvider("INCONNU")).toThrow(/Introuvable/);
  });
});

/** Dimensions d'une image WebP (en-tête VP8, VP8L ou VP8X), pour vérifier celles déclarées dans le contrat. */
function webpSize(file: Buffer): { width: number; height: number } {
  expect(file.toString("ascii", 0, 4)).toBe("RIFF");
  expect(file.toString("ascii", 8, 12)).toBe("WEBP");
  const chunk = file.toString("ascii", 12, 16);
  if (chunk === "VP8 ") return { width: file.readUInt16LE(26) & 0x3fff, height: file.readUInt16LE(28) & 0x3fff };
  if (chunk === "VP8X") return { width: 1 + file.readUIntLE(24, 3), height: 1 + file.readUIntLE(27, 3) };
  if (chunk === "VP8L") {
    const bits = file.readUInt32LE(21);
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
  }
  throw new Error(`WebP inattendu : ${chunk}`);
}

describe.each(providers.map((p) => [p.code, p] as const))("contrat : %s", (code, provider) => {
  it("définition complète", () => {
    expect(provider.label.trim()).not.toBe("");
    expect(provider.shortLabel.trim()).not.toBe("");
    expect(provider.icon.trim()).not.toBe("");
    expect(provider.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(provider.fields.length).toBeGreaterThan(0);
    const keys = provider.fields.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const field of provider.fields) {
      // Liste WhatsApp : 10 lignes (une pour « Passer »), 24 caractères par ligne.
      expect(field.suggestions?.length ?? 0).toBeLessThanOrEqual(9);
      for (const s of field.suggestions ?? []) {
        expect(s.length).toBeLessThanOrEqual(24);
        expect(field.normalize?.(s) ?? s).toBe(s);
      }
      expect(field.label.trim()).not.toBe("");
      expect(field.hint.trim()).not.toBe("");
      expect(field.botQuestion.trim()).not.toBe("");
    }
    if (provider.kind === "MANUAL") expect(provider.fetch).toBeUndefined();
    else expect(isAutomatic(provider), "famille automatique : fetch obligatoire").toBe(true);
  });

  it("aide « Où trouver » : texte pour un fournisseur automatique, image présente aux dimensions déclarées", () => {
    for (const field of provider.fields) {
      expect(field.inputMaxLength ?? field.maxLength ?? 120).toBeGreaterThanOrEqual(field.maxLength ?? 0);
      if (isAutomatic(provider)) expect(field.help?.text.trim(), `${field.key} : aide manquante`).toBeTruthy();
      const image = field.help?.image;
      if (!image) continue;
      expect(image.src).toMatch(/^\/aide\/[a-z0-9-]+\.webp$/);
      expect(image.alt.trim()).not.toBe("");
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- chemin vérifié ci-dessus, dans public/aide
      expect(webpSize(readFileSync(join(process.cwd(), "public", image.src)))).toEqual({ width: image.width, height: image.height });
    }
  });

  it("l'exemple de chaque champ est accepté ; un champ vide est refusé", () => {
    const input = Object.fromEntries(provider.fields.map((f) => [f.key, f.example ?? "Exemple"]));
    const ids = parseIdentifiers(provider, input);
    expect(typeof provider.referenceKey(ids)).toBe("string");
    expect(provider.referenceKey(ids).length).toBeGreaterThan(0);
    for (const field of provider.fields) {
      const parse = (value: unknown) => parseIdentifiers(provider, { ...input, [field.key]: value });
      // Facultatif : absent des identifiants, sans erreur.
      if (field.optional) expect(parse("  ")).not.toHaveProperty(field.key);
      else {
        expect(() => parse("  ")).toThrow(ValidationError);
        expect(() => parse(42)).toThrow(ValidationError);
      }
    }
  });

  if (!isAutomatic(provider)) {
    it("compte manuel : jamais partagé automatiquement (clé différente à chaque création)", () => {
      const ids = parseIdentifiers(provider, { name: "Loyer maison" });
      expect(provider.referenceKey(ids)).not.toBe(provider.referenceKey(ids));
    });
    return;
  }

  const fixtures = loadFixtures(code);

  it("a des réponses enregistrées : nominale, vide, référence inconnue, format inattendu", () => {
    const outcomes = fixtures.map((f) =>
      "error" in f.expect ? f.expect.error : "state" in f.expect ? "state" : f.expect.dues.length > 0 ? "dues" : "empty",
    );
    // Un abonnement n'a pas de factures : une date de fin (état du compte).
    const required = provider.kind === "SUBSCRIPTION" ? ["state"] : ["dues", "empty"];
    expect(outcomes).toEqual(expect.arrayContaining([...required, "INVALID_REFERENCE", "PROVIDER_FORMAT"]));
  });

  it("la clé de compte est stable pour une même référence", () => {
    const input = Object.fromEntries(provider.fields.map((f) => [f.key, f.example ?? ""]));
    expect(provider.referenceKey(parseIdentifiers(provider, input))).toBe(
      provider.referenceKey(parseIdentifiers(provider, input)),
    );
  });

  it.each(fixtures.map((f) => [f.file, f] as const))("rejoue %s", async (_file, fixture) => {
    const field = provider.fields[0]!;
    const ids = parseIdentifiers(provider, { [field.key]: fixture.reference });
    const calls: string[] = [];
    const run = provider.fetch(ids, fakeContext(fixture.response, calls));

    if ("error" in fixture.expect) {
      const error = await run.then(
        () => null,
        (e: unknown) => e,
      );
      expect(isDomainError(error), `erreur métier attendue, reçu : ${String(error)}`).toBe(true);
      expect((error as { code: string }).code).toBe(fixture.expect.error);
      expect((error as { userMessage: string }).userMessage.length).toBeGreaterThan(0);
    } else {
      const result = await run;
      assertDueInvariants(provider, result.dues);
      if ("state" in fixture.expect) {
        expect(result.dues).toEqual([]);
        expect(summarizeState(result.state)).toEqual(fixture.expect.state);
      } else {
        expect(result.dues.map(summarize)).toEqual(fixture.expect.dues);
      }
      if (fixture.expect.holderName !== undefined) expect(result.holderName).toBe(fixture.expect.holderName);
    }
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/^https:\/\//);
    expect(calls[0]).toContain(encodeURIComponent(ids[field.key]!));
  });
});

describe("service-public.bj : détails de normalisation", () => {
  const sbee = getProvider("SBEE");
  const labels = { code: "SBEE", shortLabel: "SBEE" };
  const ok = (body: unknown): HttpResult => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

  it("normalise la référence saisie (espaces, minuscules)", () => {
    expect(parseIdentifiers(sbee, { reference: " 1234 5678 9012 ab " })).toEqual({ reference: "123456789012AB" });
    expect(() => parseIdentifiers(sbee, { reference: "12345678901AB" })).toThrow(/format incorrect/);
  });

  it("titre de facture avec élision", () => {
    expect(billTitle(2026, 10)).toBe("Facture d'octobre 2026");
    expect(billTitle(2026, 4)).toBe("Facture d'avril 2026");
    expect(billTitle(2026, 8)).toBe("Facture d'août 2026");
    expect(billTitle(2026, 3)).toBe("Facture de mars 2026");
  });

  it("nettoie le nom du titulaire", () => {
    expect(cleanHolderName("  NOM   PRENOM\u0000 ")).toBe("NOM PRENOM");
    expect(cleanHolderName("   ")).toBeUndefined();
    expect(cleanHolderName(42)).toBeUndefined();
  });

  it("retire le nom et la référence de raw, garde le reste", () => {
    const result = interpretResponse(labels, "123456789012AB", ok({
      result: [{ PIECAB: "FE0001", REFEAB: "123456789012AB", PERIAB: "202610", MONTAB: "10", SOLDAB: "10", NOMAAB: "X", CODRAB: "001" }],
    }));
    expect(result.dues[0]?.raw).toEqual({ PIECAB: "FE0001", PERIAB: "202610", MONTAB: "10", SOLDAB: "10", CODRAB: "001" });
  });

  it("SONEB et SBEE : facture publiée avant sa date limite, gardée sans date ni avertissement", () => {
    // Cas constaté sur SONEB : la facture du mois n'a pas encore de date, la précédente en a une.
    for (const empty of [undefined, null, "", "  ", 0, "0", "00000000", 99999999]) {
      const soneb = { piecab: "FE12", periab: 202611, montab: 1000, soldab: 1000, dtliab: empty };
      const sbee = { PIECAB: "FE11", PERIAB: "202610", MONTAB: "1500", SOLDAB: "1500", DTLIAB: "20261202" };
      const result = interpretResponse(labels, "123456789012AB", ok({ result: [soneb, sbee] }));
      expect(result.dues.map((d) => [d.title, d.balance, d.dueDate?.toISOString().slice(0, 10)])).toEqual([
        ["Facture de novembre 2026", 1000, undefined],
        ["Facture d'octobre 2026", 1500, "2026-12-02"],
      ]);
      expect(result.warnings).toBeUndefined();
    }
  });

  it("date ou période illisible : facture gardée, équipe avertie", () => {
    const item = { piecab: "FE12", periab: 202610, montab: 10, soldab: 10, dtliab: 20261218 };
    for (const dtliab of ["18/12/2026", 18122026, 20260231, {}]) {
      const { dues, warnings } = interpretResponse(labels, "123456789012AB", ok({ result: [{ ...item, dtliab }, { ...item, piecab: "FE13", dtliab }] }));
      expect(dues).toHaveLength(2);
      expect(dues[0]).toMatchObject({ balance: 10, dueDate: undefined });
      expect(warnings).toEqual([expect.stringContaining("date limite (dtliab) illisible")]);
    }
    const noPeriod = interpretResponse(labels, "123456789012AB", ok({ result: [{ ...item, periab: 202613 }] }));
    expect(noPeriod.dues[0]).toMatchObject({ title: "Facture n° FE12", periodStart: undefined, balance: 10 });
    expect(noPeriod.warnings).toEqual([expect.stringContaining("période (periab) illisible")]);
  });

  it("montants négatifs ou décimaux refusés", () => {
    const item = { piecab: "FE12", periab: 202610, montab: 10, soldab: 10 };
    for (const soldab of [-5, 10.5, "1e3", ""]) {
      expect(() => interpretResponse(labels, "123456789012AB", ok({ result: [{ ...item, soldab }] }))).toThrow(
        /montant/,
      );
    }
  });

  it("erreur inconnue de l'API ou 404 : format inattendu ; 429 : indisponible", () => {
    const err = (status: number, body: unknown) => {
      try {
        interpretResponse(labels, "123456789012AB", { status, contentType: "application/json", body: JSON.stringify(body) });
      } catch (e) {
        return (e as { code: string }).code;
      }
      return "aucune erreur";
    };
    expect(err(200, { result: [], error: { code: "SOMETHING_ELSE" } })).toBe("PROVIDER_FORMAT");
    expect(err(404, { message: "Not Found" })).toBe("PROVIDER_FORMAT");
    expect(err(400, { message: "Bad Request" })).toBe("PROVIDER_FORMAT");
    expect(err(429, {})).toBe("PROVIDER_UNAVAILABLE");
    expect(err(200, { result: [], error: null })).toBe("aucune erreur");
  });
});

describe("CanalBox : détails", () => {
  const box = getProvider("CANALBOX");
  const page = (data: unknown): HttpResult => ({
    status: 200,
    contentType: "text/html",
    body: `<html><head><script>var globalData = ${JSON.stringify(data)}</script></head></html>`,
  });

  it("accepte le code seul ou le lien collé ; garde la casse, clé de compte sans casse", () => {
    expect(parseIdentifiers(box, { reference: " AB12cd34 " })).toEqual({ reference: "AB12cd34" });
    expect(parseIdentifiers(box, { reference: "https://canalbox.ppay.link/AB12cd34" })).toEqual({ reference: "AB12cd34" });
    expect(parseIdentifiers(box, { reference: "canalbox.ppay.link/AB12cd34/?lang=fr" })).toEqual({ reference: "AB12cd34" });
    expect(() => parseIdentifiers(box, { reference: "AB12" })).toThrow(/format incorrect/);
    expect(() => parseIdentifiers(box, { reference: "AB12<cd>34" })).toThrow(/format incorrect/);
    const key = (reference: string) => box.referenceKey(parseIdentifiers(box, { reference }));
    expect(key("ab12cd34")).toBe(key("AB12cd34"));
    expect(box.paymentLink?.({ reference: "AB12cd34" })).toBe("https://canalbox.ppay.link/AB12cd34");
  });

  it("ne garde jamais le nom complet du titulaire (seulement le nom masqué)", () => {
    const result = interpretCanalBoxPage("AB12cd34", page({
      user: { status: "Active", previousOffer: "Start", name: "Awa Koff****", endDate: "2027-01-01", boxNumber: "ZTEG:AB12CD34" },
      currentAmount: { amount: "15000", accountName: "Awa KOFFI EXEMPLE" },
    }));
    expect(result.holderName).toBe("Awa Koff****");
    expect(JSON.stringify(result)).not.toContain("EXEMPLE");
  });

  it("statut inconnu : connexion « inconnue » ; montant absent : pas de montant", () => {
    const result = interpretCanalBoxPage("AB12cd34", page({ user: { endDate: "2027-01-01" } }));
    expect(result.state).toMatchObject({ active: null, title: "Réabonnement (1 mois)" });
    expect(result.state).not.toHaveProperty("amount");
  });

  it("date impossible ou devise inattendue : format inattendu", () => {
    expect(() => interpretCanalBoxPage("AB12cd34", page({ user: { endDate: "2027-02-30" } }))).toThrow(/endDate/);
    expect(() => interpretCanalBoxPage("AB12cd34", page({ user: { endDate: "2027-01-01", currentCurrency: "EUR" } }))).toThrow(/devise/);
  });
});
