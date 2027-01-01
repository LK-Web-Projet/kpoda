/**
 * Durées de conservation (documentation/donnees-et-ia.md, section 6), appliquées chaque nuit
 * par la tâche retention-purge. Le journal d'audit (5 ans) n'est jamais purgé ici.
 */
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export const RETENTION = {
  /** Codes de vérification et jetons, une fois expirés. */
  authTokensMs: 24 * HOUR_MS,
  /** Sessions expirées ou révoquées. */
  sessionsMs: 90 * DAY_MS,
  /** Contenu des conversations et des messages envoyés (les métadonnées restent). */
  messageContentMs: 365 * DAY_MS,
  /** Journal des synchronisations (section 10). */
  syncRunsMs: 183 * DAY_MS,
  /** Tickets de support : anonymisés. */
  supportTicketsMs: 730 * DAY_MS,
  /** Événements analytics bruts : ensuite, seul leur nombre par jour est gardé (analytics.event_archive). */
  analyticsEventsMs: 730 * DAY_MS,
  /** Visites de la vitrine (rubrique « Visites ») : supprimées, rien n'est gardé après. */
  siteVisitsMs: 730 * DAY_MS,
  /** Service que plus personne ne suit : référence, titulaire et détail des factures. Le retrouver avant rend son historique. */
  unfollowedAccountsMs: 30 * DAY_MS,
  /** Liens de paiement, après leur expiration. */
  paymentLinksMs: 30 * DAY_MS,
  /** Compteurs de limites et blocages, après leur fin. */
  rateLimitsMs: DAY_MS,
} as const;

export type RetentionCutoffs = { readonly [K in keyof typeof RETENTION]: Date };

/** Dates limites : tout ce qui est plus ancien est supprimé (ou anonymisé). */
export function retentionCutoffs(now: Date): RetentionCutoffs {
  return Object.fromEntries(Object.entries(RETENTION).map(([k, ms]) => [k, new Date(now.getTime() - ms)])) as RetentionCutoffs;
}

export type PurgeReport = Readonly<Record<string, number>>;
