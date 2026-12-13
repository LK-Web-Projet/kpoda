/**
 * Tâches planifiées du worker (documentation/idéé.md, section 10), sans pg-boss :
 * le noyau dit QUOI faire, src/jobs dit QUAND (files et horaires pg-boss).
 *
 * - synchronisation quotidienne des comptes automatiques (SBEE, SONEB…) ;
 * - échéances manuelles à venir (loyer, scolarité…) ;
 * - rappels du jour (J-3, jour J, retards), dédupliqués en base ;
 * - purge selon les durées de conservation (donnees-et-ia.md, section 6) ;
 * - surveillance : pics d'échecs de connexion, signatures invalides, fournisseurs en panne.
 */
import { isAutomatic } from "../providers/contract";
import { runManualSchedule, scanReminders } from "../use-cases/sync";
import type { ServiceDeps } from "../use-cases/types";

// ───────────────────────────── Stockage ─────────────────────────────

export interface AutomationStore {
  /**
   * Comptes à synchroniser : suivis par au moins une personne, ni en pause ni d'un fournisseur
   * désactivé, dont la prochaine synchronisation est due (nextSyncAt vide ou passé).
   */
  listAccountsToSync(now: Date, limit: number): Promise<Array<{ readonly id: string; readonly providerCode: string }>>;
  /** Comptes suivis qui ont un échéancier manuel. */
  listManualAccounts(): Promise<string[]>;
  /** Comptes suivis qui ont au moins une échéance ouverte avec une date limite. */
  listAccountsWithOpenDues(): Promise<string[]>;
}

export type AutomationDeps = {
  readonly store: AutomationStore;
  readonly services: ServiceDeps;
};

export type BatchReport = { readonly processed: number; readonly failed: number; readonly created: number };

/** Exécute une tâche par compte ; une erreur sur l'un n'empêche pas les suivants. */
async function eachAccount(
  ids: readonly string[],
  run: (id: string) => Promise<number>,
  onError?: (id: string, error: unknown) => void,
): Promise<BatchReport> {
  let failed = 0;
  let created = 0;
  for (const id of ids) {
    try {
      created += await run(id);
    } catch (error) {
      failed += 1;
      onError?.(id, error);
    }
  }
  return { processed: ids.length, failed, created };
}

// ───────────────────────────── Synchronisation ─────────────────────────────

/** Nombre de comptes mis en file par passage du planificateur (toutes les 15 min). */
export const SYNC_PLAN_BATCH = 500;

/** Comptes automatiques dont la synchronisation est due (la tâche sync-account les traite un par un). */
export async function accountsDueForSync(deps: AutomationDeps, limit = SYNC_PLAN_BATCH) {
  const now = deps.services.now();
  const candidates = await deps.store.listAccountsToSync(now, limit);
  return candidates.filter((a) => {
    const provider = deps.services.findProvider(a.providerCode);
    return provider !== undefined && isAutomatic(provider);
  });
}

// ───────────────────────────── Échéances manuelles et rappels ─────────────────────────────

/** generate-manual-dues : crée les échéances manuelles des 7 prochains jours. */
export async function generateManualDues(deps: AutomationDeps, onError?: (id: string, error: unknown) => void): Promise<BatchReport> {
  return eachAccount(await deps.store.listManualAccounts(), async (id) => (await runManualSchedule(deps.services, id)).created, onError);
}

/** daily-reminders : rappels « bientôt », « aujourd'hui » et « en retard » du jour. */
export async function produceDailyReminders(deps: AutomationDeps, onError?: (id: string, error: unknown) => void): Promise<BatchReport> {
  return eachAccount(await deps.store.listAccountsWithOpenDues(), async (id) => (await scanReminders(deps.services, id)).eventsCreated, onError);
}

export * from "./alarm";
export * from "./retention";
export * from "./watch";
