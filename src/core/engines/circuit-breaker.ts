/**
 * Disjoncteur par fournisseur (documentation/idéé.md, section 9.5, garde-fou n° 2).
 *
 * Si, sur la période observée, plus de 30 % des comptes d'un fournisseur sont passés
 * d'« au moins une facture » à « zéro facture », c'est plus probablement une panne ou un
 * changement côté fournisseur qu'une vague de paiements : les messages « réglée » de ce
 * fournisseur sont retenus et l'équipe est alertée. Les données restent à jour en base.
 *
 * En dessous de `minAccounts` comptes synchronisés, l'échantillon est trop petit pour conclure.
 */
export type SyncCycleStats = {
  /** Comptes synchronisés avec succès sur la période. */
  readonly accountsSynced: number;
  /** Parmi eux : comptes qui avaient au moins une échéance ouverte et n'en ont plus. */
  readonly accountsCleared: number;
};

export const SETTLED_BREAKER = { threshold: 0.3, minAccounts: 10, windowHours: 24 } as const;

export type BreakerDecision = { readonly hold: boolean; readonly ratio: number };

export function settledBreaker(
  stats: SyncCycleStats,
  rule: { threshold: number; minAccounts: number } = SETTLED_BREAKER,
): BreakerDecision {
  const ratio = stats.accountsSynced > 0 ? stats.accountsCleared / stats.accountsSynced : 0;
  return { hold: stats.accountsSynced >= rule.minAccounts && ratio > rule.threshold, ratio };
}
