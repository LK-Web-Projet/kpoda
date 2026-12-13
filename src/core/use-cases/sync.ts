/**
 * Synchronisation d'un compte et tâches quotidiennes du noyau (documentation/idéé.md, sections 9 et 10).
 * Appelées par le worker (étape 7) et, à la demande, par les cas d'usage « ajouter » et « actualiser ».
 *
 * Garde-fou n° 1 : un échec d'appel (panne, délai, réponse inattendue, référence refusée)
 * n'est JAMAIS un paiement. Le moteur n'est pas appelé : aucune échéance ne change, seul le
 * journal de synchronisation et l'état du compte sont mis à jour.
 */
import { track } from "../analytics";
import { diffBills } from "../engines/bills";
import { type BreakerDecision, SETTLED_BREAKER, settledBreaker } from "../engines/circuit-breaker";
import { planManualDues } from "../engines/manual";
import { reminderEvents } from "../engines/reminders";
import { diffSubscription } from "../engines/subscription";
import { EMPTY_RESULT, type EngineResult, isOpen, type LocalDue } from "../engines/types";
import { InvalidReferenceError, NotFoundError, ProviderFormatError, ProviderUnavailableError } from "../errors";
import { calendarDaysFrom } from "../format/date";
import { type FetchResult, isAutomatic, type ProviderDefinition } from "../providers/contract";
import type { AccountRecord, ServiceDeps, SyncStatus, SyncTrigger } from "./types";

const HOUR_MS = 3_600_000;
/** Résultat considéré comme frais : pas de nouvel appel au fournisseur (cache). */
export const FRESH_SYNC_MS = 30 * 60_000;
/** Prochaine synchronisation planifiée selon le résultat. */
export const NEXT_SYNC_DELAY_MS: Record<SyncStatus, number> = {
  ok: 24 * HOUR_MS,
  unavailable: 6 * HOUR_MS,
  format_error: 6 * HOUR_MS,
  invalid: 24 * HOUR_MS,
};

export type SyncOutcome = {
  readonly status: SyncStatus;
  /** Échéances ouvertes après la synchronisation. */
  readonly openDues: number;
  readonly eventsCreated: number;
  /** Erreur métier, pour un message à la personne (actualisation à la demande). */
  readonly error?: InvalidReferenceError | ProviderUnavailableError | ProviderFormatError;
};

function statusOf(error: unknown): SyncStatus | null {
  if (error instanceof InvalidReferenceError) return "invalid";
  if (error instanceof ProviderUnavailableError) return "unavailable";
  if (error instanceof ProviderFormatError) return "format_error";
  return null;
}

/** Nombre d'échéances ouvertes une fois le résultat appliqué. */
export function openCountAfter(local: readonly LocalDue[], result: EngineResult): number {
  const status = new Map(local.map((d) => [d.externalId, d.status]));
  for (const due of result.creates) status.set(due.externalId, due.status);
  for (const { externalId, patch } of result.updates) if (patch.status) status.set(externalId, patch.status);
  return [...status.values()].filter(isOpen).length;
}

export async function loadAccount(deps: ServiceDeps, accountId: string): Promise<{ account: AccountRecord; provider: ProviderDefinition }> {
  const account = await deps.store.getAccount(accountId);
  if (!account) throw new NotFoundError(`compte ${accountId}`);
  const provider = deps.findProvider(account.providerCode);
  if (!provider) throw new Error(`Fournisseur absent du registre : ${account.providerCode}`);
  return { account, provider };
}

function engineFor(provider: ProviderDefinition, local: readonly LocalDue[], fetched: FetchResult, now: Date): EngineResult {
  switch (provider.kind) {
    case "BILLS":
      return diffBills(local, fetched.dues, now);
    case "SUBSCRIPTION": {
      const expiresAt = fetched.state?.expiresAt;
      if (!(expiresAt instanceof Date)) throw new ProviderFormatError(provider.code, "expiresAt manquant");
      const amount = typeof fetched.state?.amount === "number" ? fetched.state.amount : undefined;
      const title = typeof fetched.state?.title === "string" ? fetched.state.title : undefined;
      return diffSubscription(local, { expiresAt, amount, title }, now);
    }
    default:
      return EMPTY_RESULT;
  }
}

/** Interroge le fournisseur et met le compte à jour. Ne lève que pour une erreur de programmation. */
export async function syncAccount(
  deps: ServiceDeps,
  input: {
    accountId: string;
    trigger: SyncTrigger;
    /** Résultat (ou erreur) d'un appel déjà fait juste avant : évite d'appeler deux fois le fournisseur. */
    prefetched?: FetchResult | Error;
  },
): Promise<SyncOutcome> {
  const { account, provider } = await loadAccount(deps, input.accountId);
  if (!isAutomatic(provider)) throw new Error(`${provider.code} : pas de synchronisation (saisie manuelle).`);

  const local = await deps.store.listDues(account.id);
  const openBefore = local.filter((d) => isOpen(d.status)).length;
  const startedAt = deps.now();
  const runBase = { providerCode: provider.code, providerVersion: provider.version, trigger: input.trigger, startedAt };

  let fetched: FetchResult;
  let result: EngineResult;
  try {
    if (input.prefetched instanceof Error) throw input.prefetched;
    fetched = input.prefetched ?? (await provider.fetch(account.identifiers, deps.providerContext(provider.code)));
    result = engineFor(provider, local, fetched, deps.now());
  } catch (error) {
    const status = statusOf(error);
    if (!status) throw error;
    const now = deps.now();
    const durationMs = now.getTime() - startedAt.getTime();
    await deps.store.applyChanges(
      account.id,
      EMPTY_RESULT,
      {
        account: { lastSyncStatus: status, nextSyncAt: new Date(now.getTime() + NEXT_SYNC_DELAY_MS[status]) },
        syncRun: { ...runBase, durationMs, status, duesCount: null, openBefore, error: (error as Error).message.slice(0, 300) },
      },
      now,
    );
    await track(deps.analytics, "sync.completed", { provider: provider.code, trigger: input.trigger, outcome: status, durationMs, dues: null }, { source: "worker", now });
    return { status, openDues: openBefore, eventsCreated: 0, error: error as SyncOutcome["error"] };
  }

  const now = deps.now();
  const durationMs = now.getTime() - startedAt.getTime();
  const openDues = openCountAfter(local, result);
  const { eventsCreated } = await deps.store.applyChanges(
    account.id,
    result,
    {
      account: {
        ...(fetched.holderName ? { holderName: fetched.holderName } : {}),
        ...(fetched.state ? { state: fetched.state } : {}),
        status: account.status === "INVALID" ? "ACTIVE" : account.status,
        lastSyncedAt: now,
        lastSyncStatus: "ok",
        nextSyncAt: new Date(now.getTime() + NEXT_SYNC_DELAY_MS.ok),
      },
      // « ok » avec un texte = avertissement : compté par provider-health et affiché dans le back-office.
      syncRun: {
        ...runBase,
        durationMs,
        status: "ok",
        duesCount: openDues,
        openBefore,
        error: fetched.warnings?.length ? `Avertissement : ${fetched.warnings.join(" ; ")}`.slice(0, 300) : null,
      },
    },
    now,
  );

  await track(deps.analytics, "sync.completed", { provider: provider.code, trigger: input.trigger, outcome: "ok", durationMs, dues: openDues }, { source: "worker", now });
  await trackDueEvents(deps, provider, local, result, now);
  return { status: "ok", openDues, eventsCreated };
}

async function trackDueEvents(
  deps: ServiceDeps,
  provider: ProviderDefinition,
  local: readonly LocalDue[],
  result: EngineResult,
  now: Date,
): Promise<void> {
  const localById = new Map(local.map((d) => [d.externalId, d]));
  const createdById = new Map(result.creates.map((d) => [d.externalId, d]));
  const ctx = { source: "worker" as const, now };
  for (const event of result.events) {
    const due = localById.get(event.externalId) ?? createdById.get(event.externalId);
    const dueDate = due?.dueDate ?? null;
    switch (event.type) {
      case "appeared":
        await track(deps.analytics, "due.appeared", {
          provider: provider.code,
          amount: due?.amount ?? null,
          daysToDue: dueDate ? calendarDaysFrom(now, dueDate) : null,
        }, ctx);
        break;
      case "partially_paid": {
        const before = Number(event.before?.balance ?? 0);
        const after = Number(event.after?.balance ?? 0);
        await track(deps.analytics, "due.partially_paid", { provider: provider.code, paid: Math.max(0, before - after) }, ctx);
        break;
      }
      case "settled":
        await track(deps.analytics, "due.settled", {
          provider: provider.code,
          amount: due?.amount ?? null,
          daysLate: dueDate ? calendarDaysFrom(dueDate, now) : null,
          by: "api",
        }, ctx);
        break;
      case "reopened":
        await track(deps.analytics, "due.reopened", { provider: provider.code }, ctx);
        break;
      default:
        break;
    }
  }
}

/** Échéances manuelles à venir : créées une fois, puis la prochaine date avance. */
export async function runManualSchedule(deps: ServiceDeps, accountId: string): Promise<{ created: number }> {
  const { account, provider } = await loadAccount(deps, accountId);
  const schedule = await deps.store.getSchedule(account.id);
  if (!schedule || provider.kind !== "MANUAL") return { created: 0 };
  if (schedule.endsAt && schedule.nextDueDate.getTime() > schedule.endsAt.getTime()) return { created: 0 };

  const now = deps.now();
  const existing = new Set((await deps.store.listDues(account.id)).map((d) => d.externalId));
  const plan = planManualDues({
    schedule,
    name: account.identifiers.name ?? provider.label,
    existingExternalIds: existing,
    now,
  });
  if (plan.result.creates.length === 0 && plan.nextDueDate.getTime() === schedule.nextDueDate.getTime()) {
    return { created: 0 };
  }
  await deps.store.applyChanges(
    account.id,
    plan.result,
    { schedule: { nextDueDate: plan.nextDueDate, ...(plan.finished ? { endsAt: schedule.endsAt ?? plan.nextDueDate } : {}) } },
    now,
  );
  for (const due of plan.result.creates) {
    await track(deps.analytics, "due.created", { provider: provider.code, amount: due.amount, frequency: schedule.frequency }, { source: "worker", now });
  }
  return { created: plan.result.creates.length };
}

/** Rappels du jour pour un compte (dédupliqués en base). */
export async function scanReminders(deps: ServiceDeps, accountId: string): Promise<{ eventsCreated: number }> {
  const { account, provider } = await loadAccount(deps, accountId);
  const now = deps.now();
  const events = reminderEvents(await deps.store.listDues(account.id), now, { daysBefore: provider.reminders?.daysBefore });
  if (events.length === 0) return { eventsCreated: 0 };
  return deps.store.applyChanges(account.id, { creates: [], updates: [], events }, {}, now);
}

/** Disjoncteur : faut-il retenir les messages « réglée » de ce fournisseur ? */
export async function settledNotificationsHeld(deps: ServiceDeps, providerCode: string): Promise<BreakerDecision> {
  const rule = await deps.breakerRule?.(providerCode);
  const windowStart = new Date(deps.now().getTime() - SETTLED_BREAKER.windowHours * HOUR_MS);
  const since = rule?.resetAt && rule.resetAt > windowStart ? rule.resetAt : windowStart;
  return settledBreaker(await deps.store.syncStats(providerCode, since), rule ?? SETTLED_BREAKER);
}

