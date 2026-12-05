/**
 * Sélections du worker en mémoire : tests, et comportement de référence du stockage
 * PostgreSQL (src/lib/stores/automation.ts).
 */
import { isOpen } from "../engines/types";
import type { MemoryServiceStore } from "../use-cases/memory-store";
import type { AutomationStore } from "./index";

export function createMemoryAutomationStore(services: MemoryServiceStore): AutomationStore {
  const followed = (accountId: string) => [...services.follows.values()].some((f) => f.serviceAccountId === accountId);
  return {
    async listAccountsToSync(now, limit) {
      return [...services.accounts.values()]
        .filter((a) => a.status !== "PAUSED" && !services.closedProviders.has(a.providerCode) && followed(a.id))
        // Les échéances manuelles ne se synchronisent pas (en base : Provider.kind = MANUAL).
        .filter((a) => !services.schedules.has(a.id))
        .filter((a) => a.nextSyncAt === null || a.nextSyncAt.getTime() <= now.getTime())
        .sort((a, b) => (a.nextSyncAt?.getTime() ?? 0) - (b.nextSyncAt?.getTime() ?? 0))
        .slice(0, limit)
        .map((a) => ({ id: a.id, providerCode: a.providerCode }));
    },
    async listManualAccounts() {
      return [...services.schedules.keys()].filter(followed);
    },
    async listAccountsWithOpenDues() {
      const ids = new Set([...services.dues.values()].filter((d) => isOpen(d.status) && d.dueDate !== null).map((d) => d.serviceAccountId));
      return [...ids].filter(followed);
    },
  };
}
