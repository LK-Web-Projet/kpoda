/**
 * État des fournisseurs pour la page Aide : part des vérifications réussies sur 24 h.
 * (Le détail est dans l'administration : src/core/ops/providers.ts.)
 */
import "server-only";
import { healthVerdict, type ProviderHealth } from "@/core/ops/providers";
import { isAutomatic, type ProviderDefinition } from "@/core/providers/contract";
import { db } from "@/lib/db";

export async function providerHealth(providers: readonly ProviderDefinition[], now: Date): Promise<Map<string, ProviderHealth>> {
  const automatic = providers.filter(isAutomatic).map((p) => p.code);
  const rows = await db.syncRun.groupBy({
    by: ["providerCode", "status"],
    where: { providerCode: { in: automatic }, startedAt: { gte: new Date(now.getTime() - 24 * 3600_000) } },
    _count: { _all: true },
  });
  const health = new Map<string, ProviderHealth>();
  for (const code of automatic) {
    health.set(code, healthVerdict(Object.fromEntries(rows.filter((r) => r.providerCode === code).map((r) => [r.status, r._count._all]))));
  }
  return health;
}
