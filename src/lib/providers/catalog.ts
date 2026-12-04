/**
 * Synchronise la table Provider avec le registre du code (src/core/providers/registry.ts).
 *
 * - Un nouveau code est créé en BETA (visible de l'équipe et des testeurs seulement),
 *   à l'ordre proposé par le fournisseur (defaultSortOrder).
 * - Un code existant : seuls le nom, la famille et la catégorie suivent le code ;
 *   le statut et l'ordre, réglés depuis l'administration, ne sont jamais écrasés.
 * - Un code retiré du registre reste en base (des comptes peuvent y être liés) :
 *   il est signalé, à désactiver depuis l'administration.
 *
 * Sans "server-only" : lancé par `pnpm db:seed`, et plus tard au démarrage du worker.
 */
import type { ProviderDefinition } from "@/core/providers/contract";
import type { Db } from "@/lib/db";

export type CatalogSyncReport = {
  readonly created: readonly string[];
  readonly updated: readonly string[];
  /** En base mais absents du registre. */
  readonly orphans: readonly string[];
};

export async function syncProviderCatalog(
  db: Pick<Db, "provider">,
  registry: readonly ProviderDefinition[],
): Promise<CatalogSyncReport> {
  const existing = new Set((await db.provider.findMany({ select: { code: true } })).map((p) => p.code));
  const created: string[] = [];
  const updated: string[] = [];

  for (const p of registry) {
    await db.provider.upsert({
      where: { code: p.code },
      create: {
        code: p.code,
        kind: p.kind,
        category: p.category,
        label: p.label,
        sortOrder: p.defaultSortOrder,
        status: "BETA",
      },
      update: { kind: p.kind, category: p.category, label: p.label },
    });
    (existing.has(p.code) ? updated : created).push(p.code);
  }

  const known = new Set(registry.map((p) => p.code));
  const orphans = [...existing].filter((code) => !known.has(code)).sort();
  return { created, updated, orphans };
}
