/**
 * Résumé d'un service pour sa carte (accueil, liste) : une règle unique, partagée par le web
 * et le bot (documentation/charte-graphique.md, section 4).
 *
 *   rien à payer                → « À jour » (vert)
 *   au moins une en retard      → « En retard » / « 2 en retard » (rouge), indication sur la plus ancienne
 *   sinon                       → état de la prochaine échéance (« Bientôt », « À payer », « Indisponible »)
 */
import type { DueDisplayStatus } from "./due-display";
import { formatDueHint } from "./format/date";
import type { ServiceView } from "./use-cases/services";

export type ServiceStatus = {
  readonly status: DueDisplayStatus;
  /** Mot du badge (jamais vide). */
  readonly label: string;
  /** « dans 3 jours », « en retard de 2 jours », « avant le 07/12 » */
  readonly hint: string | null;
  /** Montant à payer, ou null si rien à payer ou montant inconnu (échéance manuelle sans montant). */
  readonly amount: number | null;
  readonly lateCount: number;
};

export function serviceStatus(service: Pick<ServiceView, "openDues" | "amountDue">, now: Date, timeZone?: string): ServiceStatus {
  const open = service.openDues;
  if (open.length === 0) return { status: "settled", label: "À jour", hint: null, amount: null, lateCount: 0 };

  const late = open.filter((d) => d.display === "late");
  const knownAmount = open.some((d) => d.balance !== null);
  const amount = knownAmount ? service.amountDue : null;
  if (late.length > 0) {
    const oldest = late[0];
    return {
      status: "late",
      label: late.length === 1 ? "En retard" : `${late.length} en retard`,
      hint: oldest?.dueDate ? formatDueHint(oldest.dueDate, now, timeZone) : null,
      amount,
      lateCount: late.length,
    };
  }
  const next = open[0]!;
  return {
    status: next.display,
    label: next.displayLabel,
    hint: next.display === "unavailable" ? "Site du fournisseur injoignable" : next.dueDate ? formatDueHint(next.dueDate, now, timeZone) : null,
    amount,
    lateCount: 0,
  };
}
