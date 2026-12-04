/**
 * État des fournisseurs pour la page Aide : part des vérifications réussies sur 24 h.
 * (Le tableau de bord détaillé est dans l'administration, étape 9.)
 */
import "server-only";
import { isAutomatic, type ProviderDefinition } from "@/core/providers/contract";
import { db } from "@/lib/db";

export type ProviderHealth = "ok" | "degraded" | "unknown";

/** Au moins 80 % de vérifications réussies (ou référence refusée, qui n'est pas une panne). */
export const HEALTHY_RATIO = 0.8;

export async function providerHealth(providers: readonly ProviderDefinition[], now: Date): Promise<Map<string, ProviderHealth>> {
  const automatic = providers.filter(isAutomatic).map((p) => p.code);
  const rows = await db.syncRun.groupBy({
    by: ["providerCode", "status"],
    where: { providerCode: { in: automatic }, startedAt: { gte: new Date(now.getTime() - 24 * 3600_000) } },
    _count: { _all: true },
  });
  const health = new Map<string, ProviderHealth>();
  for (const code of automatic) {
    const runs = rows.filter((r) => r.providerCode === code);
    const total = runs.reduce((n, r) => n + r._count._all, 0);
    const good = runs.filter((r) => r.status === "ok" || r.status === "invalid").reduce((n, r) => n + r._count._all, 0);
    health.set(code, total === 0 ? "unknown" : good / total >= HEALTHY_RATIO ? "ok" : "degraded");
  }
  return health;
}
