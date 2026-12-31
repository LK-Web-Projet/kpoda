/**
 * SBEE – Électricité (postpayé). API : documentation/idéé.md, section 3.
 * Réponses enregistrées et anonymisées : ./fixtures (rejouées par tests/providers/contract.test.ts).
 */
import { servicePublicBJ } from "../_service-public-bj";

export const sbee = servicePublicBJ({
  code: "SBEE",
  label: "SBEE – Électricité",
  shortLabel: "SBEE",
  icon: "💡",
  category: "electricity",
  path: "/sbee/postpaid/bill",
  paymentUrl: "https://sbee.service-public.bj/sbee/info",
  defaultSortOrder: 10,
  whereOnBill: "ligne « Référence » du cadre « Contrat » de votre facture",
  help: {
    text: "Sur votre facture SBEE, dans la partie « Contrat », à la ligne « Référence ». Elle est écrite avec des points (0000.111.2222.3.X.X) : vous pouvez la recopier avec ou sans les points.",
    caution: "Ne la confondez pas avec le numéro de facture (FE …) ni avec le numéro de compteur.",
    image: {
      src: "/aide/sbee-reference.webp",
      width: 1200,
      height: 1193,
      alt: "Facture SBEE d'exemple : la ligne « Référence » du cadre « Contrat » est encadrée en rouge, puis agrandie en dessous.",
    },
  },
});
