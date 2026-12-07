import { describe, expect, it } from "vitest";
import { isNavActive } from "@/components/kpoda/app-nav";

describe("onglet actif de la navigation", () => {
  it("Accueil, Proches, Réglages : la page et ses sous-pages", () => {
    expect(isNavActive("/accueil", "/accueil")).toBe(true);
    expect(isNavActive("/parametres/appareils", "/parametres")).toBe(true);
    expect(isNavActive("/parametresX", "/parametres")).toBe(false);
  });

  it("Services couvre le détail d'un service, mais pas « Ajouter »", () => {
    expect(isNavActive("/services", "/services")).toBe(true);
    expect(isNavActive("/services/abc123", "/services")).toBe(true);
    expect(isNavActive("/services/ajouter", "/services")).toBe(false);
    expect(isNavActive("/services/ajouter", "/services/ajouter")).toBe(true);
    expect(isNavActive("/services/ajouterie", "/services")).toBe(true);
  });

  it("adresse inconnue (pré-rendu) : aucun onglet actif", () => {
    expect(isNavActive(null, "/accueil")).toBe(false);
  });
});
