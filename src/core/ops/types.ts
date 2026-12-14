/**
 * Exploitation (back-office.md, 3.1, 3.3, 3.4, 3.5) : ce que les écrans lisent en base et la file
 * des tâches. Aucune donnée personnelle, sauf le prénom du client dans l'historique des envois.
 */
import type { ServiceDeps } from "../use-cases/types";
import type { SettingsStore } from "./settings";

export type ProviderStatusValue = "ACTIVE" | "BETA" | "DISABLED";

export type ProviderRow = {
  readonly code: string;
  readonly label: string;
  readonly status: ProviderStatusValue;
  readonly sortOrder: number;
  /** Comptes suivis par au moins une personne. */
  readonly accounts: number;
};

export type RunStat = {
  readonly providerCode: string;
  readonly status: string;
  readonly count: number;
  readonly averageMs: number | null;
  /** Vérifications de ce groupe qui portent un texte : pour « ok », des avertissements. */
  readonly withNote: number;
};

export type SyncRunRow = {
  readonly id: string;
  readonly trigger: string;
  readonly status: string;
  readonly startedAt: Date;
  readonly durationMs: number | null;
  readonly duesCount: number | null;
  readonly openBefore: number | null;
  readonly providerVersion: string;
  readonly error: string | null;
};

export type NotificationStat = { readonly channel: string; readonly status: string; readonly template: boolean; readonly count: number };

export type NotificationRow = {
  readonly id: string;
  readonly userId: string;
  readonly customerName: string | null;
  /** Envoyé à un proche du client. */
  readonly toContact: boolean;
  readonly eventType: string;
  readonly channel: string;
  readonly template: string | null;
  readonly status: string;
  readonly attempts: number;
  readonly error: string | null;
  readonly createdAt: Date;
  readonly sentAt: Date | null;
};

export type NotificationFilter = {
  readonly status: string | null;
  readonly channel: string | null;
  readonly eventType: string | null;
  readonly before: Date | null;
};

/** Chiffres bruts du tableau de bord. */
export type DashboardCounts = {
  readonly users: {
    readonly total: number;
    readonly new7: number;
    readonly new30: number;
    readonly new30Whatsapp: number;
    readonly active1: number;
    readonly active7: number;
    readonly active30: number;
    readonly suspended: number;
  };
  readonly openDues: { readonly count: number; readonly amount: number };
  readonly settled30: { readonly count: number; readonly amount: number };
  readonly payClicks30: number;
  readonly tickets: { readonly open: number; readonly oldestWaitingSince: Date | null };
  /** Demandes de droits enregistrées par l'équipe et pas encore traitées. */
  readonly dataRequests: { readonly pending: number; readonly oldestAt: Date | null };
  /** Alertes levées par la surveillance sur 24 h. */
  readonly alerts24: ReadonlyArray<{ readonly key: string; readonly at: Date }>;
};

export interface OpsStore {
  providers(): Promise<ProviderRow[]>;
  updateProvider(code: string, patch: { status: ProviderStatusValue; sortOrder: number }): Promise<void>;
  setBreakerReset(code: string, at: Date): Promise<void>;
  runStats(since: Date): Promise<RunStat[]>;
  /** Dernière vérification réussie de chaque fournisseur. */
  lastSuccess(): Promise<Readonly<Record<string, Date>>>;
  runs(filter: { providerCode: string; status: string | null; before: Date | null }, limit: number): Promise<SyncRunRow[]>;
  notificationStats(since: Date): Promise<NotificationStat[]>;
  notifications(filter: NotificationFilter, limit: number): Promise<NotificationRow[]>;
  notification(id: string): Promise<Pick<NotificationRow, "id" | "status" | "createdAt" | "userId"> | null>;
  /** Remet le compteur d'essais à zéro : le prochain passage renvoie le message. */
  resetNotificationAttempts(id: string): Promise<void>;
  dashboard(now: Date): Promise<DashboardCounts>;
}

// ─── File des tâches (pg-boss) ───

export type QueueRow = {
  readonly name: string;
  readonly waiting: number;
  readonly active: number;
  /** Échecs depuis la date demandée. */
  readonly failed: number;
  readonly last: {
    readonly state: string;
    readonly startedAt: Date | null;
    readonly completedAt: Date | null;
    readonly result: Readonly<Record<string, unknown>> | null;
    readonly error?: string | null;
  } | null;
};

export type QueuedJob = {
  readonly id: string;
  readonly name: string;
  readonly state: string;
  readonly createdAt: Date;
  readonly startAfter: Date | null;
  readonly completedAt: Date | null;
  readonly retryCount: number;
  readonly providerCode: string | null;
  readonly error: string | null;
};

export interface JobQueue {
  /**
   * Null : le worker n'a encore jamais tourné sur cette base (ses tables n'existent pas).
   * `by: "alarm"` : c'est le réveil automatique qui travaille (src/core/ops/alarm-queue.ts).
   */
  overview(failedSince: Date): Promise<{ queues: QueueRow[]; lastActivityAt: Date | null; by?: "alarm" } | null>;
  failures(since: Date, limit: number): Promise<QueuedJob[]>;
  waiting(limit: number): Promise<QueuedJob[]>;
  /** false : la même tâche attend déjà. */
  send(name: string): Promise<boolean>;
  /** false : tâche introuvable ou plus en échec. */
  retry(name: string, id: string): Promise<boolean>;
  cancel(name: string, id: string): Promise<boolean>;
}

export type OpsDeps = {
  readonly store: OpsStore;
  readonly queue: JobQueue;
  readonly settings: SettingsStore;
  readonly services: ServiceDeps;
  readonly whatsappEnabled: boolean;
};
