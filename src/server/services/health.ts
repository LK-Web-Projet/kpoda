/**
 * État des fournisseurs pour les clients : page Aide et fiche d'un service.
 * Santé = part des vérifications réussies sur 24 h ; l'arrêt d'un fournisseur et la pause générale passent avant.
 * (Le détail est dans l'administration : src/core/ops/providers.ts.)
 */
import "server-only";
import { customerProviderState, healthVerdict, type CustomerProviderState } from "@/core/ops/providers";
import type { ProviderStatusValue } from "@/core/ops/types";
import { isAutomatic, type ProviderDefinition } from "@/core/providers/contract";
import { findProvider } from "@/core/providers/registry";
import { db } from "@/lib/db";
import { currentSettings } from "@/server/ops/settings";
import { providersOpenTo } from "./catalog";

const DAY_MS = 24 * 3600_000;

export type ProviderStatusLine = {
  readonly provider: ProviderDefinition;
  readonly state: CustomerProviderState;
  /** La personne suit au moins un service de ce fournisseur. */
  readonly followed: boolean;
  /** Dernière vérification réussie, toutes personnes confondues (aucune donnée personnelle). */
  readonly lastOkAt: Date | null;
};

async function statesOf(providers: readonly ProviderDefinition[], now: Date): Promise<Map<string, Omit<ProviderStatusLine, "provider" | "followed">>> {
  const codes = providers.map((p) => p.code);
  const [counts, lastOk, rows, settings] = await Promise.all([
    db.syncRun.groupBy({
      by: ["providerCode", "status"],
      where: { providerCode: { in: codes }, startedAt: { gte: new Date(now.getTime() - DAY_MS) } },
      _count: { _all: true },
    }),
    db.syncRun.groupBy({ by: ["providerCode"], where: { providerCode: { in: codes }, status: "ok" }, _max: { startedAt: true } }),
    db.provider.findMany({ where: { code: { in: codes } }, select: { code: true, status: true } }),
    currentSettings(),
  ]);
  const states = new Map<string, Omit<ProviderStatusLine, "provider" | "followed">>();
  for (const code of codes) {
    const health = healthVerdict(Object.fromEntries(counts.filter((r) => r.providerCode === code).map((r) => [r.status, r._count._all])));
    const status = (rows.find((r) => r.code === code)?.status ?? "ACTIVE") as ProviderStatusValue;
    states.set(code, {
      state: customerProviderState({ status, syncPaused: settings["sync.paused"], health }),
      lastOkAt: lastOk.find((r) => r.providerCode === code)?._max.startedAt ?? null,
    });
  }
  return states;
}

/** Page Aide : les fournisseurs proposés, plus ceux qu'on suit encore même s'ils ont été arrêtés. Ceux qu'on suit d'abord. */
export async function providerStatusLines(userId: string, now: Date): Promise<ProviderStatusLine[]> {
  const [open, follows] = await Promise.all([
    providersOpenTo(userId),
    db.follow.findMany({ where: { userId }, select: { serviceAccount: { select: { providerCode: true } } } }),
  ]);
  const followed = new Set(follows.map((f) => f.serviceAccount.providerCode));
  const providers = [...new Set([...open.map((p) => p.code), ...followed])].flatMap((code) => {
    const provider = findProvider(code);
    return provider && isAutomatic(provider) ? [provider] : [];
  });
  if (providers.length === 0) return [];
  const states = await statesOf(providers, now);
  return providers
    .map((provider) => ({ provider, followed: followed.has(provider.code), ...states.get(provider.code)! }))
    .sort((a, b) => Number(b.followed) - Number(a.followed));
}

/** Fiche d'un service : l'état de son fournisseur (null pour un service suivi à la main). */
export async function providerStateOf(providerCode: string, now: Date): Promise<CustomerProviderState | null> {
  const provider = findProvider(providerCode);
  if (!provider || !isAutomatic(provider)) return null;
  return (await statesOf([provider], now)).get(provider.code)?.state ?? null;
}
