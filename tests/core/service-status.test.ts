import { describe, expect, it } from "vitest";
import { serviceStatus } from "@/core/service-status";
import type { DueView } from "@/core/use-cases";

const now = new Date("2026-12-10T09:00:00Z");
const due = (over: Partial<DueView>): DueView => ({
  id: "d",
  title: null,
  amount: 1000,
  balance: 1000,
  dueDate: new Date("2026-12-20T00:00:00Z"),
  status: "OPEN",
  display: "due",
  displayLabel: "À payer",
  settledAt: null,
  settledBy: null,
  ...over,
});

describe("résumé d'un service pour sa carte", () => {
  it("rien à payer : « À jour », sans montant", () => {
    expect(serviceStatus({ openDues: [], amountDue: 0 }, now)).toEqual({ status: "settled", label: "À jour", hint: null, amount: null, lateCount: 0 });
  });

  it("des retards : rouge, compte, indication sur la plus ancienne", () => {
    const s = serviceStatus(
      {
        openDues: [
          due({ display: "late", dueDate: new Date("2026-12-05T00:00:00Z") }),
          due({ display: "late", dueDate: new Date("2026-12-08T00:00:00Z") }),
          due({}),
        ],
        amountDue: 3000,
      },
      now,
    );
    expect(s).toEqual({ status: "late", label: "2 en retard", hint: "en retard de 5 jours", amount: 3000, lateCount: 2 });
  });

  it("prochaine échéance : son état et sa date", () => {
    const s = serviceStatus({ openDues: [due({ display: "soon", displayLabel: "Bientôt", dueDate: new Date("2026-12-12T00:00:00Z") })], amountDue: 1000 }, now);
    expect(s).toMatchObject({ status: "soon", label: "Bientôt", hint: "dans 2 jours", amount: 1000 });
  });

  it("échéance manuelle sans montant : montant inconnu (null), pas « 0 FCFA »", () => {
    expect(serviceStatus({ openDues: [due({ amount: null, balance: null })], amountDue: 0 }, now).amount).toBeNull();
  });
});
