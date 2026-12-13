/**
 * Tâches de fond vues par l'équipe (back-office.md, 3.5) : le worker tourne-t-il, dernière et
 * prochaine exécution, échecs à relancer, attente à annuler.
 */
import { ConflictError, ValidationError } from "../errors";
import { recordAudit } from "../security";
import { assertCan, type StaffActor } from "../staff/team";
import type { StaffRequestContext } from "../staff/types";
import { canRunByHand, isJobName, JOB_CATALOG, JOB_NAMES, type JobName, nextRun } from "./job-catalog";
import type { JobQueue, OpsDeps, QueuedJob, QueueRow } from "./types";

const DAY_MS = 86_400_000;
/** Une tâche passe chaque minute : sans activité depuis 5 minutes, le worker est arrêté. */
export const WORKER_SILENCE_MS = 5 * 60_000;
const LIST_LIMIT = 30;

/** never : jamais lancé sur cette base. */
export type WorkerState = {
  readonly status: "running" | "stopped" | "never";
  readonly lastActivityAt: Date | null;
  /** « alarm » : sans worker, la base réveille Kpoda toutes les 15 minutes. */
  readonly by?: "alarm";
};

export const isWorkerActive = (lastActivityAt: Date | null, now: Date) =>
  lastActivityAt !== null && now.getTime() - lastActivityAt.getTime() <= WORKER_SILENCE_MS;

export type QueueSummary = { readonly worker: WorkerState; readonly queues: readonly QueueRow[] };

/** État du worker et des files, sans contrôle de rôle (réservé aux cas d'usage). `failed` : sur 24 h. */
export async function queueSummary(queue: JobQueue, now: Date): Promise<QueueSummary> {
  const overview = await queue.overview(new Date(now.getTime() - DAY_MS));
  if (!overview) return { worker: { status: "never", lastActivityAt: null }, queues: [] };
  const { lastActivityAt, queues, by } = overview;
  if (by === "alarm") return { worker: { status: "running", lastActivityAt, by }, queues };
  const status = !lastActivityAt ? "never" : isWorkerActive(lastActivityAt, now) ? "running" : "stopped";
  return { worker: { status, lastActivityAt }, queues };
}

export type JobBoardItem = {
  readonly name: JobName;
  readonly label: string;
  readonly detail: string;
  readonly nextRunAt: Date | null;
  readonly runnable: boolean;
  readonly queue: QueueRow | null;
};

export type JobBoard = {
  readonly worker: WorkerState;
  readonly jobs: readonly JobBoardItem[];
  readonly failures: readonly QueuedJob[];
  readonly waiting: readonly QueuedJob[];
};

export async function getJobBoard(deps: Pick<OpsDeps, "queue" | "services">, actor: StaffActor): Promise<JobBoard> {
  assertCan(actor, "jobs.manage");
  const now = deps.services.now();
  const { worker, queues } = await queueSummary(deps.queue, now);
  const installed = queues.length > 0;
  const [failures, waiting] = installed
    ? await Promise.all([deps.queue.failures(new Date(now.getTime() - 7 * DAY_MS), LIST_LIMIT), deps.queue.waiting(LIST_LIMIT)])
    : [[], []];
  return {
    worker,
    failures,
    waiting,
    jobs: JOB_NAMES.map((name) => {
      const { cron, label, detail } = JOB_CATALOG[name];
      const queue = queues.find((q) => q.name === name) ?? null;
      return { name, label, detail, queue, nextRunAt: cron ? nextPass(cron, worker, now) : null, runnable: canRunByHand(name) && queue !== null };
    }),
  };
}

/** Sans worker, une tâche attend le passage suivant : quart d'heure à partir de son horaire. */
function nextPass(cron: string, worker: WorkerState, now: Date): Date {
  const at = nextRun(cron, now);
  return worker.by === "alarm" ? nextRun("*/15 * * * *", new Date(at.getTime() - 1)) : at;
}

function requireJob(name: string): JobName {
  if (!isJobName(name)) throw new ValidationError("Tâche inconnue.");
  return name;
}

async function auditJob(
  deps: Pick<OpsDeps, "services">,
  actor: StaffActor,
  action: "job.run" | "job.retry" | "job.cancel",
  name: JobName,
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<void> {
  await recordAudit(deps.services.audit, { action, actorType: "staff", actorId: actor.id, targetType: "job", targetId: name, ipHash: context.ipHash });
}

/** Lance une tâche planifiée sans attendre son heure (elle est faite par le worker, dès qu'il tourne, ou au prochain réveil). */
export async function runJobNow(
  deps: Pick<OpsDeps, "queue" | "services">,
  actor: StaffActor,
  input: { name: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<{ worker: WorkerState["status"]; by?: "alarm" }> {
  assertCan(actor, "jobs.manage");
  const name = requireJob(input.name);
  if (!canRunByHand(name)) throw new ValidationError("Cette tâche ne se lance pas à la main.");
  const { worker, queues } = await queueSummary(deps.queue, deps.services.now());
  if (!queues.some((q) => q.name === name)) {
    throw new ConflictError("Le worker n'a encore jamais tourné : lancez-le d'abord une fois.", "file absente");
  }
  if (!(await deps.queue.send(name))) throw new ConflictError("Cette tâche attend déjà son tour.", `${name} déjà en attente`);
  await auditJob(deps, actor, "job.run", name, context);
  return { worker: worker.status, ...(worker.by ? { by: worker.by } : {}) };
}

const JOB_ID = /^[0-9a-f-]{36}$/;

export async function retryJob(
  deps: Pick<OpsDeps, "queue" | "services">,
  actor: StaffActor,
  input: { name: string; id: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<void> {
  assertCan(actor, "jobs.manage");
  const name = requireJob(input.name);
  if (!JOB_ID.test(input.id)) throw new ValidationError("Tâche inconnue.");
  if (!(await deps.queue.retry(name, input.id))) throw new ConflictError("Cette tâche n'est plus en échec, ou attend déjà son tour.", `${name} non relancée`);
  await auditJob(deps, actor, "job.retry", name, context);
}

export async function cancelJob(
  deps: Pick<OpsDeps, "queue" | "services">,
  actor: StaffActor,
  input: { name: string; id: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<void> {
  assertCan(actor, "jobs.manage");
  const name = requireJob(input.name);
  if (!JOB_ID.test(input.id)) throw new ValidationError("Tâche inconnue.");
  if (!(await deps.queue.cancel(name, input.id))) throw new ConflictError("Cette tâche n'attend plus.", `${name} non annulée`);
  await auditJob(deps, actor, "job.cancel", name, context);
}
