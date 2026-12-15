import { describe, expect, it } from "vitest";
import { formatFcfa } from "@/core/format";
import { sharedDigest, sharedDigestText } from "@/core/shared-digest";
import type { DueView, ServiceView } from "@/core/use-cases";

const due = (over: Partial<DueView> = {}): DueView => ({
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

/** Service partagé par `owner` (partage `shareId`), avec ses échéances ouvertes. */
const shared = (shareId: string, owner: string | null, openDues: DueView[]): ServiceView =>
  ({
    followId: `${shareId}-${openDues.length}`,
    shared: { shareId, sourceFollowId: "src", ownerName: owner },
    openDues,
    amountDue: openDues.reduce((n, d) => n + (d.balance ?? 0), 0),
  }) as unknown as ServiceView;

describe("« Chez vos proches » : une ligne par personne, hors du total", () => {
  it("aucun partage : rien", () => {
    expect(sharedDigest([])).toEqual({ lines: [], more: 0 });
    expect(sharedDigestText({ lines: [], more: 0 })).toBeNull();
  });

  it("regroupe par personne : nombre, montant, état le plus urgent", () => {
    const d = sharedDigest([
      shared("s1", "Nadia", [due({ balance: 15_000 })]),
      shared("s1", "Nadia", [due({ balance: 10_000, display: "late" }), due({ balance: 2000, display: "soon" })]),
    ]);
    expect(d.lines).toEqual([{ key: "s1", who: "Nadia", openCount: 3, amount: 27_000, lateCount: 1, status: "late" }]);
    expect(sharedDigestText(d)).toBe(`👥 *Chez vos proches* (hors de votre total)\n🔴 Nadia : 3 factures · ${formatFcfa(27_000)} – En retard`);
  });

  it("retards d'abord, puis le plus gros montant ; à jour en dernier ; trois au plus", () => {
    const d = sharedDigest([
      shared("a", "Awa", []),
      shared("b", "Koffi", [due({ balance: 5000 })]),
      shared("c", "Yao", [due({ balance: 9000 })]),
      shared("d", null, [due({ balance: 100, display: "expired" })]),
    ]);
    expect(d.lines.map((l) => [l.who, l.status])).toEqual([
      ["Un proche", "late"],
      ["Yao", "due"],
      ["Koffi", "due"],
    ]);
    expect(d.more).toBe(1);
    expect(sharedDigestText(d)).toContain("…et 1 autre personne");
  });

  it("tout réglé, ou montant inconnu (échéance manuelle sans montant)", () => {
    const d = sharedDigest([shared("a", "Awa", []), shared("b", "Koffi", [due({ amount: null, balance: null })])]);
    expect(d.lines.map((l) => [l.who, l.amount, l.status])).toEqual([
      ["Koffi", null, "due"],
      ["Awa", null, "settled"],
    ]);
    expect(sharedDigestText(d)).toBe("👥 *Chez vos proches* (hors de votre total)\n🧾 Koffi : 1 facture – À payer\n🟢 Awa : tout est réglé");
  });
});
