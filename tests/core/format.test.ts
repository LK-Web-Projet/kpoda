import { describe, expect, it } from "vitest";
import {
  calendarDaysFrom,
  type E164,
  formatAmount,
  formatBefore,
  formatDayMonth,
  formatDueHint,
  formatFcfa,
  formatMonthYear,
  formatPhoneInternational,
  formatPhoneNational,
  formatRelativeDays,
  formatSyncStamp,
  isAllowedPhoneCountry,
  maskPhone,
  normalizePhone,
  parseAmount,
} from "@/core/format";

const THIN = " ";
const NBSP = " ";

describe("montants", () => {
  it("groupe les milliers avec une espace fine et colle FCFA", () => {
    expect(formatAmount(94826)).toBe(`94${THIN}826`);
    expect(formatAmount(1250000)).toBe(`1${THIN}250${THIN}000`);
    expect(formatAmount(0)).toBe("0");
    expect(formatAmount(999)).toBe("999");
    expect(formatFcfa(94826)).toBe(`94${THIN}826${NBSP}FCFA`);
  });

  it("arrondit (pas de centimes) et gère le négatif", () => {
    expect(formatAmount(1500.6)).toBe(`1${THIN}501`);
    expect(formatAmount(-2000)).toBe(`-2${THIN}000`);
    expect(() => formatAmount(Number.NaN)).toThrow(RangeError);
  });

  it("lit les saisies courantes", () => {
    expect(parseAmount("94 826")).toBe(94826);
    expect(parseAmount("94.826")).toBe(94826);
    expect(parseAmount("94826 FCFA")).toBe(94826);
    expect(parseAmount("15 000 F")).toBe(15000);
    expect(parseAmount("15 000 F CFA")).toBe(15000);
    expect(parseAmount(`94${THIN}826${NBSP}FCFA`)).toBe(94826);
  });

  it("refuse ce qui n'est pas un montant", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("-500")).toBeNull();
    expect(parseAmount("12a3")).toBeNull();
  });
});

describe("dates (heure du Bénin, UTC+1)", () => {
  // 3 décembre 2026, 10:00 au Bénin
  const now = new Date("2026-12-03T09:00:00Z");

  it("compte les jours calendaires dans le fuseau du Bénin", () => {
    // 23:30 UTC le 3 = 00:30 le 4 au Bénin → demain
    expect(calendarDaysFrom(now, new Date("2026-12-03T23:30:00Z"))).toBe(1);
    expect(calendarDaysFrom(now, new Date("2026-12-03T22:59:00Z"))).toBe(0);
  });

  it("formats courts", () => {
    expect(formatDayMonth(new Date("2026-12-07T08:00:00Z"))).toBe("07/12");
    expect(formatBefore(new Date("2026-12-07T08:00:00Z"))).toBe("avant le 07/12");
    expect(formatMonthYear(now)).toBe("décembre 2026");
  });

  it("jours relatifs", () => {
    expect(formatRelativeDays(now, now)).toBe("aujourd'hui");
    expect(formatRelativeDays(new Date("2026-12-04T09:00:00Z"), now)).toBe("demain");
    expect(formatRelativeDays(new Date("2026-12-06T09:00:00Z"), now)).toBe("dans 3 jours");
    expect(formatRelativeDays(new Date("2026-12-02T09:00:00Z"), now)).toBe("hier");
    expect(formatRelativeDays(new Date("2026-11-30T09:00:00Z"), now)).toBe("il y a 3 jours");
  });

  it("libellé d'échéance", () => {
    expect(formatDueHint(new Date("2026-12-02T09:00:00Z"), now)).toBe("en retard d'un jour");
    expect(formatDueHint(new Date("2026-12-01T09:00:00Z"), now)).toBe("en retard de 2 jours");
    expect(formatDueHint(new Date("2026-12-06T09:00:00Z"), now)).toBe("dans 3 jours");
    expect(formatDueHint(new Date("2026-12-20T09:00:00Z"), now)).toBe("avant le 20/12");
  });

  it("horodatage de vérification", () => {
    expect(formatSyncStamp(new Date("2026-12-03T05:12:00Z"), now)).toBe("aujourd'hui à 06:12");
    expect(formatSyncStamp(new Date("2026-12-02T05:12:00Z"), now)).toBe("hier à 06:12");
    expect(formatSyncStamp(new Date("2026-11-30T05:12:00Z"), now)).toBe("le 30/11 à 06:12");
  });
});

describe("téléphones", () => {
  it("normalise les saisies au format actuel (10 chiffres)", () => {
    expect(normalizePhone("0197000081")).toBe("+2290197000081");
    expect(normalizePhone("01 97 00 00 81")).toBe("+2290197000081");
    expect(normalizePhone("+229 01 97 00 00 81")).toBe("+2290197000081");
    expect(normalizePhone("00229 0197000081")).toBe("+2290197000081");
  });

  it("complète les anciens numéros à 8 chiffres par 01", () => {
    expect(normalizePhone("97000081")).toBe("+2290197000081");
    expect(normalizePhone("97 00 00 81")).toBe("+2290197000081");
    expect(normalizePhone("+229 97 00 00 81")).toBe("+2290197000081");
    expect(normalizePhone("22997000081")).toBe("+2290197000081");
  });

  it("accepte un numéro étranger valide, refuse le reste", () => {
    expect(normalizePhone("+33612345678")).toBe("+33612345678");
    expect(normalizePhone("12")).toBeNull();
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone("bonjour")).toBeNull();
  });

  it("affiche et masque", () => {
    const n = "+2290197000081" as E164;
    expect(formatPhoneInternational(n)).toBe("+229 01 97 00 00 81");
    expect(formatPhoneNational(n)).toBe("01 97 00 00 81");
    expect(maskPhone(n)).toBe("+229 01 ** ** ** 81");
    expect(maskPhone("n'importe quoi")).toBe("***");
  });

  it("pays autorisés (anti-fraude aux envois)", () => {
    expect(isAllowedPhoneCountry("+2290197000081" as E164, ["229"])).toBe(true);
    expect(isAllowedPhoneCountry("+33612345678" as E164, ["229"])).toBe(false);
  });
});
