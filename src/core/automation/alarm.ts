/**
 * Réveil automatique (étape 9 quater, partie 2) : les tâches du worker, sans worker.
 *
 * Toutes les 15 minutes, la base hébergée appelle Kpoda (src/app/api/reveil) ; ce module dit quelles
 * tâches sont dues et les lance l'une après l'autre. Ce sont exactement celles du worker (src/jobs/handlers).
 *
 * - Un seul passage à la fois (verrou en base) ; jamais deux envois : la base refuse les doublons.
 * - Une tâche est due si son horaire est passé depuis son dernier SUCCÈS : un passage manqué ou un échec
 *   est rattrapé au passage suivant.
 * - Temps compté : un passage dure moins d'une minute. Ce qui n'a pas pu être fait reste dû.
 * - Le worker tourne : le réveil ne fait rien. Il s'arrête : le réveil reprend.
 */
import { type JobName, nextRun } from "../ops/job-catalog";

/** Un passage tué en route (déploiement, panne) libère la place après ce délai. */
export const ALARM_LOCK_MS = 3 * 60_000;
/** Plus aucune tâche n'est lancée après 45 s, plus aucune vérification après 35 s (un fournisseur peut mettre 15 s). */
export const ALARM_TASK_BUDGET_MS = 45_000;
export const ALARM_SYNC_BUDGET_MS = 35_000;

/** Ordre d'un passage : d'abord ce qui prévient les clients ; les vérifications prennent le temps qui reste. */
export const ALARM_ORDER = [
  "handle-inbound",
  "generate-manual-dues",
  "daily-reminders",
  "dispatch-notifications",
  "send-invitations",
  "security-watch",
  "support-sla",
  "provider-health",
  "retention-purge",
  "plan-sync",
] as const satisfies readonly JobName[];

export type TaskResult = Readonly<Record<string, unknown>>;

export type TaskRecord = {
  readonly name: string;
  readonly startedAt: Date | null;
  readonly finishedAt: Date | null;
  readonly succeededAt: Date | null;
  readonly result: TaskResult | null;
  /** Null : le dernier essai a réussi. */
  readonly error: string | null;
};

export interface AlarmStore {
  /** Empreinte du secret attendu ; null : réveil jamais activé, ou coupé. */
  tokenHash(): Promise<string | null>;
  /** Prend le verrou du passage ; false : un autre passage est en cours. */
  acquire(now: Date, until: Date): Promise<boolean>;
  release(startedAt: Date, finishedAt: Date, result: TaskResult): Promise<void>;
  tasks(): Promise<TaskRecord[]>;
  record(task: { name: string; startedAt: Date; finishedAt: Date } & ({ result: TaskResult } | { error: string })): Promise<void>;
  /** Passage en cours ou dernier passage ; null si jamais. */
  lastPassAt(): Promise<Date | null>;
  /** À refaire au prochain passage, sans attendre l'horaire. */
  request(name: string): Promise<void>;
}

type SyncRequest = { readonly accountId: string; readonly providerCode: string };

export type AlarmDeps = {
  readonly store: AlarmStore;
  readonly now: () => Date;
  readonly workerRunning: () => Promise<boolean>;
  /** Horaire de la tâche (heure du Bénin). */
  readonly cronOf: (name: JobName) => string | null;
  readonly run: (name: JobName, data: unknown, ctx: { enqueueSync(data: SyncRequest): Promise<boolean> }) => Promise<TaskResult>;
  readonly onError?: (name: JobName, error: unknown) => void;
};

export type AlarmReport =
  | { readonly status: "busy" | "worker" }
  | { readonly status: "done"; readonly ran: readonly JobName[]; readonly failed: readonly JobName[]; readonly postponed: readonly JobName[] };

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);

/** L'horaire est-il passé depuis le dernier succès ? Jamais faite : due tout de suite. */
export function isTaskDue(cron: string, succeededAt: Date | null, now: Date): boolean {
  return succeededAt === null || nextRun(cron, succeededAt).getTime() <= now.getTime();
}

export async function runAlarm(deps: AlarmDeps): Promise<AlarmReport> {
  const { store } = deps;
  const start = deps.now();
  if (!(await store.acquire(start, new Date(start.getTime() + ALARM_LOCK_MS)))) return { status: "busy" };
  const elapsed = () => deps.now().getTime() - start.getTime();

  const ran: JobName[] = [];
  const failed: JobName[] = [];
  const postponed: JobName[] = [];
  let summary: TaskResult = {};
  try {
    if (await deps.workerRunning()) {
      summary = { skipped: "worker_en_marche" };
      return { status: "worker" };
    }

    const last = new Map((await store.tasks()).map((t) => [t.name, t.succeededAt]));
    const toSync: SyncRequest[] = [];
    const ctx = {
      async enqueueSync(data: SyncRequest) {
        toSync.push(data);
        return true;
      },
    };
    const attempt = async (name: JobName, run: () => Promise<TaskResult>) => {
      const startedAt = deps.now();
      ran.push(name);
      try {
        const result = await run();
        await store.record({ name, startedAt, finishedAt: deps.now(), result });
      } catch (error) {
        failed.push(name);
        deps.onError?.(name, error);
        await store.record({ name, startedAt, finishedAt: deps.now(), error: messageOf(error) });
      }
    };

    for (const name of ALARM_ORDER) {
      const cron = deps.cronOf(name);
      if (!cron || !isTaskDue(cron, last.get(name) ?? null, start)) continue;
      if (elapsed() >= ALARM_TASK_BUDGET_MS) postponed.push(name);
      else await attempt(name, () => deps.run(name, null, ctx));
    }
    if (toSync.length > 0) {
      await attempt("sync-account", () => syncAll(deps, toSync, ctx, () => elapsed() < ALARM_SYNC_BUDGET_MS));
    }
    summary = { processed: ran.length, failed: failed.length, postponed: postponed.length };
    return { status: "done", ran, failed, postponed };
  } finally {
    await store.release(start, deps.now(), summary);
  }
}

/** Les comptes d'un même fournisseur l'un après l'autre, les fournisseurs côte à côte. Le reste attend le prochain passage. */
async function syncAll(
  deps: AlarmDeps,
  requests: readonly SyncRequest[],
  ctx: Parameters<AlarmDeps["run"]>[2],
  hasTime: () => boolean,
): Promise<TaskResult> {
  let processed = 0;
  let failed = 0;
  await Promise.all(
    [...Map.groupBy(requests, (r) => r.providerCode).values()].map(async (group) => {
      for (const request of group) {
        if (!hasTime()) return;
        processed += 1;
        try {
          await deps.run("sync-account", request, ctx);
        } catch (error) {
          // Sa prochaine vérification reste due : réessayé au passage suivant.
          failed += 1;
          deps.onError?.("sync-account", error);
        }
      }
    }),
  );
  return { processed, failed, postponed: requests.length - processed };
}
