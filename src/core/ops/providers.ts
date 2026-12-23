/**
 * Fournisseurs vus par l'équipe (back-office.md, 3.3) : catalogue, santé, disjoncteur,
 * journal des vérifications, essai d'une référence.
 */
import { InvalidReferenceError, NotFoundError, ProviderFormatError, ProviderUnavailableError, ValidationError } from "../errors";
import { isAutomatic, parseIdentifiers, type ProviderDefinition } from "../providers/contract";
import { enforce, recordAudit } from "../security";
import { assertCan, type StaffActor } from "../staff/team";
import type { StaffRequestContext } from "../staff/types";
import { settledNotificationsHeld } from "../use-cases/sync";
import { parseReason } from "./reason";
import type { OpsDeps, ProviderStatusValue, SyncRunRow } from "./types";

const DAY_MS = 86_400_000;
const nowOf = (deps: Pick<OpsDeps, "services">) => deps.services.now();

export const PROVIDER_STATUSES = ["ACTIVE", "BETA", "DISABLED"] as const satisfies readonly ProviderStatusValue[];

/** Au moins 80 % de réponses exploitables. Une référence refusée n'est pas une panne. */
export const HEALTHY_RATIO = 0.8;
export type ProviderHealth = "ok" | "degraded" | "unknown";

/**
 * État d'un fournisseur montré aux clients (page Aide, fiche d'un service). L'arrêt décidé par l'équipe
 * passe avant la pause générale des vérifications, qui passe avant la santé mesurée sur 24 h : une santé
 * « normale » ne veut rien dire si plus rien n'est vérifié.
 */
export type CustomerProviderState = ProviderHealth | "paused" | "stopped";

export function customerProviderState(input: { status: ProviderStatusValue; syncPaused: boolean; health: ProviderHealth }): CustomerProviderState {
  if (input.status === "DISABLED") return "stopped";
  if (input.syncPaused) return "paused";
  return input.health;
}

/** Faut-il le dire en haut de la page Aide et sur la fiche du service ? */
export const isProviderTrouble = (state: CustomerProviderState): boolean => state === "degraded" || state === "paused" || state === "stopped";

export function healthVerdict(counts: Readonly<Partial<Record<string, number>>>): ProviderHealth {
  const total = Object.values(counts).reduce<number>((n, c) => n + (c ?? 0), 0);
  if (total === 0) return "unknown";
  return ((counts.ok ?? 0) + (counts.invalid ?? 0)) / total >= HEALTHY_RATIO ? "ok" : "degraded";
}

export type ProviderBoardItem = {
  readonly code: string;
  readonly label: string;
  readonly icon: string | null;
  readonly automatic: boolean;
  /** false : encore en base, mais retiré du code. */
  readonly known: boolean;
  readonly status: ProviderStatusValue;
  readonly sortOrder: number;
  readonly accounts: number;
  /** Sur 24 h ; null pour un service suivi à la main. */
  readonly checks: {
    readonly health: ProviderHealth;
    readonly total: number;
    readonly succeeded: number;
    readonly unavailable: number;
    readonly formatErrors: number;
    /** Réussies, avec une information secondaire illisible. */
    readonly warnings: number;
    readonly rejected: number;
    readonly averageMs: number | null;
    readonly lastSuccessAt: Date | null;
  } | null;
  /** Messages « réglée » retenus par le disjoncteur. */
  readonly breaker: { readonly hold: boolean; readonly percent: number } | null;
};

/** Tableau des fournisseurs, sans contrôle de rôle : réservé aux cas d'usage qui l'ont déjà fait. */
export async function providerBoard(deps: OpsDeps): Promise<ProviderBoardItem[]> {
  const [rows, stats, lastSuccess] = await Promise.all([
    deps.store.providers(),
    deps.store.runStats(new Date(nowOf(deps).getTime() - DAY_MS)),
    deps.store.lastSuccess(),
  ]);
  const items = await Promise.all(
    rows.map(async (row): Promise<ProviderBoardItem> => {
      const definition = deps.services.findProvider(row.code);
      const automatic = definition ? isAutomatic(definition) : false;
      const base = {
        code: row.code,
        label: definition?.label ?? row.label,
        icon: definition?.icon ?? null,
        automatic,
        known: definition !== undefined,
        status: row.status,
        sortOrder: row.sortOrder,
        accounts: row.accounts,
      };
      if (!automatic) return { ...base, checks: null, breaker: null };
      const own = stats.filter((s) => s.providerCode === row.code);
      const counts = Object.fromEntries(own.map((s) => [s.status, s.count]));
      const total = own.reduce((n, s) => n + s.count, 0);
      const timed = own.filter((s) => s.averageMs !== null);
      const timedCount = timed.reduce((n, s) => n + s.count, 0);
      const decision = await settledNotificationsHeld(deps.services, row.code);
      return {
        ...base,
        checks: {
          health: healthVerdict(counts),
          total,
          succeeded: counts.ok ?? 0,
          unavailable: counts.unavailable ?? 0,
          formatErrors: counts.format_error ?? 0,
          warnings: own.find((s) => s.status === "ok")?.withNote ?? 0,
          rejected: counts.invalid ?? 0,
          averageMs: timedCount > 0 ? Math.round(timed.reduce((n, s) => n + (s.averageMs ?? 0) * s.count, 0) / timedCount) : null,
          lastSuccessAt: lastSuccess[row.code] ?? null,
        },
        breaker: { hold: decision.hold, percent: Math.round(decision.ratio * 100) },
      };
    }),
  );
  return items.sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
}

export async function listProviders(deps: OpsDeps, actor: StaffActor): Promise<ProviderBoardItem[]> {
  assertCan(actor, "providers.read");
  return providerBoard(deps);
}

export const RUNS_PAGE = 50;

export async function getProviderPage(
  deps: OpsDeps,
  actor: StaffActor,
  input: { code: string; status?: string | null; before?: Date | null },
): Promise<{ provider: ProviderBoardItem; definition: ProviderDefinition | null; runs: readonly SyncRunRow[]; nextBefore: Date | null }> {
  assertCan(actor, "providers.read");
  const provider = (await providerBoard(deps)).find((p) => p.code === input.code);
  if (!provider) throw new NotFoundError(`fournisseur ${input.code}`);
  const before = input.before && !Number.isNaN(input.before.getTime()) ? input.before : null;
  const rows = provider.automatic
    ? await deps.store.runs({ providerCode: provider.code, status: input.status || null, before }, RUNS_PAGE + 1)
    : [];
  const runs = rows.slice(0, RUNS_PAGE);
  return {
    provider,
    definition: deps.services.findProvider(provider.code) ?? null,
    runs,
    nextBefore: rows.length > RUNS_PAGE ? (runs.at(-1)?.startedAt ?? null) : null,
  };
}

/** Proposé à tous, aux testeurs seulement, ou arrêté ; et sa place dans la liste. */
export async function updateProvider(
  deps: OpsDeps,
  actor: StaffActor,
  input: { code: string; status: string; sortOrder: number; reason?: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<{ changed: boolean }> {
  assertCan(actor, "providers.manage");
  const row = (await deps.store.providers()).find((p) => p.code === input.code);
  if (!row) throw new NotFoundError(`fournisseur ${input.code}`);
  const status = PROVIDER_STATUSES.find((s) => s === input.status);
  if (!status) throw new ValidationError("Statut inconnu.", "status");
  if (!Number.isInteger(input.sortOrder) || input.sortOrder < 0 || input.sortOrder > 999) {
    throw new ValidationError("L'ordre est un nombre entre 0 et 999.", "sortOrder");
  }
  if (status !== "DISABLED" && !deps.services.findProvider(row.code)) {
    throw new ValidationError("Ce fournisseur n'existe plus dans l'application : il ne peut qu'être arrêté.", "status");
  }
  if (status === row.status && input.sortOrder === row.sortOrder) return { changed: false };
  const reason = status === "DISABLED" && row.status !== "DISABLED" ? parseReason(input.reason) : (input.reason?.trim() || null);

  await deps.store.updateProvider(row.code, { status, sortOrder: input.sortOrder });
  await recordAudit(deps.services.audit, {
    action: "provider.update",
    actorType: "staff",
    actorId: actor.id,
    targetType: "provider",
    targetId: row.code,
    reason,
    ipHash: context.ipHash,
    metadata: { from: row.status, to: status, sortOrder: input.sortOrder },
  });
  return { changed: true };
}

/**
 * Réarmer le disjoncteur : l'équipe a vérifié que les factures sont bien réglées. Les messages
 * « réglée » retenus partent au prochain envoi ; le calcul repart de maintenant.
 */
export async function rearmBreaker(
  deps: OpsDeps,
  actor: StaffActor,
  input: { code: string; reason: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<void> {
  assertCan(actor, "providers.manage");
  const reason = parseReason(input.reason);
  const definition = deps.services.findProvider(input.code);
  if (!definition || !isAutomatic(definition)) throw new NotFoundError(`fournisseur ${input.code}`);
  const { ratio } = await settledNotificationsHeld(deps.services, definition.code);
  await deps.store.setBreakerReset(definition.code, nowOf(deps));
  await recordAudit(deps.services.audit, {
    action: "provider.breaker_reset",
    actorType: "staff",
    actorId: actor.id,
    targetType: "provider",
    targetId: definition.code,
    reason,
    ipHash: context.ipHash,
    metadata: { percent: Math.round(ratio * 100) },
  });
}

export type ReferenceTest = {
  readonly status: "ok" | "invalid" | "unavailable" | "format_error";
  readonly durationMs: number;
  /** Explication technique d'un échec, pour l'équipe. */
  readonly detail: string | null;
  readonly dues: ReadonlyArray<{ readonly amount: number | null; readonly dueDate: Date | null }>;
  readonly expiresAt: Date | null;
};

/**
 * Essai d'une référence chez le fournisseur, pour comprendre une plainte. Rien n'est enregistré,
 * le nom du titulaire n'est pas renvoyé et la référence n'est jamais écrite dans le journal.
 */
export async function testReference(
  deps: OpsDeps,
  actor: StaffActor,
  input: { code: string; values: Readonly<Record<string, unknown>>; reason: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<ReferenceTest> {
  assertCan(actor, "providers.manage");
  const reason = parseReason(input.reason);
  const provider = deps.services.findProvider(input.code);
  if (!provider || !isAutomatic(provider)) throw new NotFoundError(`fournisseur ${input.code}`);
  const ids = parseIdentifiers(provider, input.values);
  const startedAt = nowOf(deps);
  await enforce(deps.services.rateLimits, [["providerTestPerStaffHour", actor.id]], startedAt);

  let result: Omit<ReferenceTest, "durationMs">;
  try {
    const fetched = await provider.fetch(ids, deps.services.providerContext(provider.code));
    const expiresAt = fetched.state?.expiresAt;
    result = {
      status: "ok",
      detail: null,
      dues: fetched.dues.map((d) => ({ amount: d.balance ?? d.amount ?? null, dueDate: d.dueDate ?? null })),
      expiresAt: expiresAt instanceof Date ? expiresAt : null,
    };
  } catch (error) {
    const status =
      error instanceof InvalidReferenceError ? "invalid" : error instanceof ProviderUnavailableError ? "unavailable" : error instanceof ProviderFormatError ? "format_error" : null;
    if (!status) throw error;
    result = { status, detail: (error as Error).message.slice(0, 300), dues: [], expiresAt: null };
  }
  await recordAudit(deps.services.audit, {
    action: "provider.test",
    actorType: "staff",
    actorId: actor.id,
    targetType: "provider",
    targetId: provider.code,
    reason,
    ipHash: context.ipHash,
    metadata: { status: result.status, dues: result.dues.length },
  });
  return { ...result, durationMs: nowOf(deps).getTime() - startedAt.getTime() };
}
