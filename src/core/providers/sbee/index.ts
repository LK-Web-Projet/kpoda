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
});
