import { describe, expect, it } from "vitest";
import { helpAnchor, whereToFindHelp } from "@/components/kpoda/where-to-find-help";
import { canalBox } from "@/core/providers/canalbox";
import { parseIdentifiers } from "@/core/providers/contract";
import { sbee } from "@/core/providers/sbee";
import { soneb } from "@/core/providers/soneb";

describe("« Où trouver ma référence ? »", () => {
  it("SBEE et SONEB : facture d'exemple, et la même aide dans la page Aide", () => {
    const help = whereToFindHelp(sbee, sbee.fields[0]);
    expect(help).toMatchObject({
      trigger: "Vous ne savez pas où trouver votre référence abonné ? Voir sur une facture",
      title: "Où trouver votre référence abonné SBEE ?",
      fallbackHref: "/aide#reference-sbee",
    });
    expect(help?.image?.src).toBe("/aide/sbee-reference.webp");
    expect(whereToFindHelp(soneb, soneb.fields[0])?.caution).toContain("N° de police");
    expect(helpAnchor("SONEB")).toBe("reference-soneb");
  });

  it("CanalBox : le numéro au dos de la box (après « ZTEG ») ou à la fin du lien, avec l'image de la box", () => {
    const help = whereToFindHelp(canalBox, canalBox.fields[0]);
    expect(help?.text).toContain("ZTEG");
    expect(help?.text).toContain("canalbox.ppay.link");
    expect(help?.text).not.toContain("12 chiffres");
    expect(help?.image?.src).toBe("/aide/canalbox-reference.webp");
    expect(help).toMatchObject({
      trigger: "Vous ne savez pas où trouver votre numéro de box ? Voir sur la box",
      title: "Où trouver votre numéro de box CanalBox ?",
      fallbackHref: "/aide#reference-canalbox",
    });
  });

  it("CanalBox : le numéro recopié depuis l'étiquette est accepté tel quel", () => {
    expect(parseIdentifiers(canalBox, { reference: " AB12CD34 " })).toEqual({ reference: "AB12CD34" });
  });

  it("une référence SBEE recopiée avec ses points tient dans le champ et est acceptée", () => {
    const printed = "1234.567.8901.2.a.b"; // comme sur la facture (fictif)
    expect(printed.length).toBeLessThanOrEqual(sbee.fields[0].inputMaxLength ?? 0);
    expect(parseIdentifiers(sbee, { reference: printed })).toEqual({ reference: "123456789012AB" });
  });

  it("un lien CanalBox collé en entier tient dans le champ et donne le code", () => {
    const link = "https://canalbox.ppay.link/AB12cd34";
    expect(link.length).toBeLessThanOrEqual(canalBox.fields[0].inputMaxLength ?? 0);
    expect(parseIdentifiers(canalBox, { reference: link })).toEqual({ reference: "AB12cd34" });
  });
});
