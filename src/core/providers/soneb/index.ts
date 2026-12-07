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
});
