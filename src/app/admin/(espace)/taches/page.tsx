import { RefreshCw } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Chip } from "@/components/kpoda/admin/customer-bits";
import { formatAdminDateTime } from "@/components/kpoda/admin/format";
import { lastSeen, WorkerChip } from "@/components/kpoda/admin/ops-bits";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { buttonVariants } from "@/components/ui/button";
import { getJobBoard, isJobName, JOB_CATALOG, type JobBoardItem, type QueuedJob } from "@/core/ops";
import { cancelJobAction, retryJobAction, runJobAction } from "@/server/actions/admin-ops";
import { opsDeps } from "@/server/ops/deps";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Tâches" };

/** Résultat d'une tâche (src/jobs/handlers) en français ; une clé inconnue s'affiche telle quelle. */
const RESULT_LABELS: Record<string, string> = {
  due: "à vérifier",
  queued: "mis en file",
  processed: "traités",
  abandoned: "abandonnés",
  failed: "en échec",
  created: "créés",
  sent: "envoyés",
  events: "événements",
  messagesSent: "envoyés",
  messagesFailed: "non envoyés",
  eventsCompleted: "événements terminés",
  alerts: "alertes",
  providers: "fournisseurs",
  overdue: "en retard",
  postponed: "remis au prochain passage",
  openDues: "factures à payer",
};
const SKIPPED: Record<string, string> = {
  whatsapp_en_pause: "Rien à faire : WhatsApp est désactivé.",
  rappels_en_pause: "Rien envoyé : rappels en pause (Réglages).",
  verifications_en_pause: "Rien vérifié : vérifications en pause (Réglages).",
};

function resultText(result: Readonly<Record<string, unknown>> | null): string | null {
  if (!result) return null;
  if (typeof result.skipped === "string") return SKIPPED[result.skipped] ?? result.skipped;
  const parts = Object.entries(result).flatMap(([key, value]) => (typeof value === "number" ? [`${RESULT_LABELS[key] ?? key} : ${value}`] : []));
  return parts.length > 0 ? parts.slice(0, 5).join(" · ") : null;
}

const jobLabel = (name: string) => (isJobName(name) ? JOB_CATALOG[name].label : name);

/** Tâches de fond : le worker tourne-t-il, que fait-il, qu'est-ce qui a échoué ? */
export default async function Page() {
  const { staff } = await requireStaff("jobs.manage");
  const board = await getJobBoard(opsDeps(), { id: staff.id, role: staff.role });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-3xl font-extrabold">Tâches</h1>
          <p className="text-base text-muted-foreground">Ce que Kpoda fait tout seul : vérifier les factures, envoyer les rappels.</p>
        </div>
        <Link href="/admin/taches" prefetch={false} className={buttonVariants({ variant: "secondary", size: "sm" })}>
          <RefreshCw aria-hidden />
          Actualiser
        </Link>
      </header>

      <section className="flex flex-col gap-2 rounded-card border border-border bg-card p-4">
        <p className="flex flex-wrap items-center gap-2 font-heading text-lg font-bold">
          Worker <WorkerChip worker={board.worker} />
        </p>
        <p className="text-[0.9375rem] text-muted-foreground">
          {lastSeen(board.worker)}
          {board.worker.by === "alarm" ? " Le worker ne tourne pas : la base réveille Kpoda toutes les 15 minutes pour faire son travail." : ""}
          {board.worker.status === "running" ? "" : " Tant qu'il est arrêté, rien n'est vérifié automatiquement et aucun rappel ne part."}
        </p>
      </section>

      {board.failures.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="font-heading text-lg font-bold">En échec (7 jours)</h2>
          <JobList jobs={board.failures} kind="failure" />
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-lg font-bold">Toutes les tâches</h2>
        <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
          {board.jobs.map((job) => (
            <li key={job.name}>
              <JobLine job={job} />
            </li>
          ))}
        </ul>
      </section>

      {board.waiting.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="font-heading text-lg font-bold">En attente</h2>
          <JobList jobs={board.waiting} kind="waiting" />
        </section>
      ) : null}
    </div>
  );
}

function JobLine({ job }: { job: JobBoardItem }) {
  const last = job.queue?.last ?? null;
  const seconds = last?.startedAt && last.completedAt ? ((last.completedAt.getTime() - last.startedAt.getTime()) / 1000).toFixed(1).replace(".", ",") : null;
  const result = last?.state === "failed" ? null : resultText(last?.result ?? null);
  return (
    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {job.label}
          {job.queue && job.queue.failed > 0 ? <Chip tone="late">{job.queue.failed} en échec</Chip> : null}
          {job.queue && job.queue.active > 0 ? <Chip tone="soon">En cours</Chip> : null}
          {job.queue && job.queue.waiting > 0 ? <Chip>{job.queue.waiting} en attente</Chip> : null}
        </p>
        <p className="text-sm text-muted-foreground">{job.detail}</p>
        <p className="text-sm text-muted-foreground">
          {last?.completedAt ? `Dernière : ${formatAdminDateTime(last.completedAt)}${seconds ? ` (${seconds} s)` : ""}` : "Jamais exécutée"}
          {job.nextRunAt ? ` · horaire suivant : ${formatAdminDateTime(job.nextRunAt)}` : ""}
        </p>
        {result ? <p className="text-sm">{result}</p> : null}
        {last?.error ? <p className="text-sm break-words text-late">{last.error}</p> : null}
      </div>
      {job.runnable ? (
        <ActionForm action={runJobAction} hidden={{ name: job.name }} className="sm:max-w-64">
          <SubmitButton size="sm" variant="secondary" className="self-start" pendingLabel="Lancement…">
            Lancer
          </SubmitButton>
        </ActionForm>
      ) : null}
    </div>
  );
}

function JobList({ jobs, kind }: { jobs: readonly QueuedJob[]; kind: "failure" | "waiting" }) {
  return (
    <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
      {jobs.map((job) => (
        <li key={job.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="font-semibold">
              {jobLabel(job.name)}
              {job.providerCode ? <span className="font-normal text-muted-foreground"> · {job.providerCode}</span> : null}
            </p>
            <p className="text-sm text-muted-foreground">
              {kind === "failure" && job.completedAt ? `Échec le ${formatAdminDateTime(job.completedAt)}` : `Depuis le ${formatAdminDateTime(job.createdAt)}`}
              {job.retryCount > 0 ? ` · ${job.retryCount + 1} essais` : ""}
            </p>
            {job.error ? <p className="text-sm break-words text-late">{job.error}</p> : null}
          </div>
          <ActionForm action={kind === "failure" ? retryJobAction : cancelJobAction} hidden={{ name: job.name, id: job.id }} className="sm:max-w-64">
            <SubmitButton size="sm" variant={kind === "failure" ? "secondary" : "ghost"} className="self-start" pendingLabel="…">
              {kind === "failure" ? "Relancer" : "Annuler"}
            </SubmitButton>
          </ActionForm>
        </li>
      ))}
    </ul>
  );
}
