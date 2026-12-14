/** Filtres et recherche de « Mes services » (src/core/service-filter.ts). Données fictives. */
import { describe, expect, it } from "vitest";
import { filterItem, matchesSearch, serviceTypes } from "@/core/service-filter";

const item = (name: string, typeLabel: string, rest: Partial<Parameters<typeof filterItem>[0]> = {}) =>
  filterItem({ name, typeLabel, providerLabel: typeLabel, categoryLabel: "", reference: null, sharedBy: null, ...rest });

const sbee = item("Maison Calavi", "SBEE", { providerLabel: "SBEE – Électricité", categoryLabel: "Électricité", reference: "123456789012AB" });
const rent = item("Loyer Fidjrossè", "Loyer", { sharedBy: "Afi" });

describe("types présents", () => {
  it("dans l'ordre des services, avec leur nombre ; la même catégorie écrite autrement compte ensemble", () => {
    const items = [sbee, rent, item("Moto", "Assurance"), item("Voiture", "assurance"), item("Chez maman", "SBEE")];
    expect(serviceTypes(items)).toEqual([
      { key: "sbee", label: "SBEE", count: 2 },
      { key: "loyer", label: "Loyer", count: 1 },
      { key: "assurance", label: "Assurance", count: 2 },
    ]);
  });

  it("une catégorie sans aucune lettre reste un type à part", () => {
    expect(serviceTypes([item("A", "🚗"), item("B", "🏍️")])).toHaveLength(2);
  });
});

describe("recherche", () => {
  it("nom, type, catégorie, prénom du proche, sans tenir compte des accents ni des majuscules", () => {
    expect(matchesSearch(sbee, "CALAVI")).toBe(true);
    expect(matchesSearch(sbee, "electricite")).toBe(true);
    expect(matchesSearch(rent, "fidjrosse")).toBe(true);
    expect(matchesSearch(rent, "afi")).toBe(true);
    expect(matchesSearch(rent, "loyer afi")).toBe(true);
    expect(matchesSearch(rent, "calavi")).toBe(false);
  });

  it("référence : entière ou en partie, avec ou sans espaces, dès 3 caractères", () => {
    expect(matchesSearch(sbee, "123456789012AB")).toBe(true);
    expect(matchesSearch(sbee, "1234 5678")).toBe(true);
    expect(matchesSearch(sbee, "012ab")).toBe(true);
    expect(matchesSearch(sbee, "12")).toBe(false);
    expect(matchesSearch(rent, "1234")).toBe(false);
  });

  it("rien de tapé : tout est gardé ; un bout du milieu d'un mot ne suffit pas", () => {
    expect(matchesSearch(sbee, "  ")).toBe(true);
    expect(matchesSearch(sbee, "lavi")).toBe(false);
  });
});
