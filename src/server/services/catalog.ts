/**
 * Fournisseurs proposés à une personne (tuiles « Ajouter un service ») : ceux du registre,
 * dans l'ordre réglé en base, ACTIVE pour tous, BETA pour les testeurs seulement.
 */
import "server-only";
import type { ProviderDefinition } from "@/core/providers/contract";
import { findProvider } from "@/core/providers/registry";
import { db } from "@/lib/db";

export async function providersOpenTo(userId: string): Promise<ProviderDefinition[]> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  const statuses = user?.role === "tester" ? (["ACTIVE", "BETA"] as const) : (["ACTIVE"] as const);
  const rows = await db.provider.findMany({
    where: { status: { in: [...statuses] } },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    select: { code: true },
  });
  return rows.flatMap((row) => {
    const provider = findProvider(row.code);
    return provider ? [provider] : [];
  });
}
