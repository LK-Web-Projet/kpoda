/**
 * SONEB – Eau. API : documentation/idéé.md, section 3.
 * Réponses enregistrées et anonymisées : ./fixtures (rejouées par tests/providers/contract.test.ts).
 */
import { servicePublicBJ } from "../_service-public-bj";

export const soneb = servicePublicBJ({
  code: "SONEB",
  label: "SONEB – Eau",
  shortLabel: "SONEB",
  icon: "💧",
  category: "water",
  path: "/soneb/subscriber/bill",
  paymentUrl: "https://soneb.service-public.bj/soneb/info",
  defaultSortOrder: 20,
  whereOnBill: "case « Numéro d'abonné » de votre facture",
  help: {
    text: "Sur votre facture SONEB, dans le tableau du haut, à la case « Numéro d'abonné ». Elle est aussi écrite sur le coupon à droite de la facture.",
    caution: "Ne la confondez pas avec le « N° de police » (8 chiffres), juste à côté.",
    image: {
      src: "/aide/soneb-reference.webp",
      width: 1200,
      height: 872,
      alt: "Facture SONEB d'exemple : la case « Numéro d'abonné » est encadrée en rouge, dans le tableau et sur le coupon, puis agrandie en dessous.",
    },
  },
});
