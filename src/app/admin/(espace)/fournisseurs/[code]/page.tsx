import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Chip, labelOf, SYNC_STATUS, SYNC_TRIGGERS, statusLabel } from "@/components/kpoda/admin/customer-bits";
import { adminSelect, formatAdminDateTime } from "@/components/kpoda/admin/format";
import { Metric, metricGrid } from "@/components/kpoda/admin/metric";
import { FilterLink, HealthChip, PROVIDER_STATUS, ReasonField } from "@/components/kpoda/admin/ops-bits";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NotFoundError } from "@/core/errors";
import { getProviderPage, PROVIDER_STATUSES, type SyncRunRow } from "@/core/ops";
import { can } from "@/core/security";
import { rearmBreakerAction, testReferenceAction, updateProviderAction } from "@/server/actions/admin-ops";
import { opsDeps } from "@/server/ops/deps";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Fournisseur" };

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

/** Un fournisseur : santé, disjoncteur, statut, essai d'une référence, journal des vérifications. */
export default async function Page({ params, searchParams }: PageProps<"/admin/fournisseurs/[code]">) {
  const { staff } = await requireStaff("providers.read");
  const { code } = await params;
  const query = await searchParams;
  const status = one(query.statut) ?? "";
  const before = one(query.avant);
  const page = await getProviderPage(
    opsDeps(),
    { id: staff.id, role: staff.role },
    { code, status: status in SYNC_STATUS ? status : null, before: before ? new Date(before) : null },
  ).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const { provider, definition, runs, nextBefore } = page;
  const { checks, breaker } = provider;
  const editable = can(staff.role, "providers.manage");
  const path = `/admin/fournisseurs/${provider.code}`;

  return (
    <div className="flex flex-col gap-6">
      <Link href="/admin/fournisseurs" className="inline-flex items-center gap-1.5 self-start text-[0.9375rem] font-semibold text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden className="size-4" />
        Fournisseurs
      </Link>
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-extrabold">{provider.label}</h1>
        <p className="flex flex-wrap items-center gap-2">
          <Chip tone={PROVIDER_STATUS[provider.status].tone}>{PROVIDER_STATUS[provider.status].label}</Chip>
          {checks ? <HealthChip health={checks.health} /> : <span className="text-muted-foreground">Suivi à la main : aucune vérification.</span>}
        </p>
      </header>

      {checks ? (
        <>
          <dl className={metricGrid}>
            <Metric label="Vérifications" value={checks.total} detail={`${checks.succeeded} réussies`} />
            <Metric label="Indisponible" value={checks.unavailable} />
            <Metric label="Réponse inattendue" value={checks.formatErrors} detail={checks.formatErrors > 0 ? "Le site a peut-être changé" : undefined} />
            <Metric label="Temps de réponse" value={checks.averageMs === null ? "—" : `${(checks.averageMs / 1000).toFixed(1).replace(".", ",")} s`} />
          </dl>
          <p className="-mt-3 text-sm text-muted-foreground">
            Sur 24 heures · {provider.accounts} service{provider.accounts > 1 ? "s" : ""} suivi{provider.accounts > 1 ? "s" : ""} · {checks.rejected} référence
            {checks.rejected > 1 ? "s" : ""} refusée{checks.rejected > 1 ? "s" : ""}
            {checks.lastSuccessAt ? ` · dernière réussie : ${formatAdminDateTime(checks.lastSuccessAt)}` : ""}
          </p>
        </>
      ) : null}

      {breaker?.hold ? (
        <section className="flex flex-col gap-3 rounded-card border border-late/40 bg-late-bg p-4">
          <h2 className="font-heading text-lg font-bold text-late">Messages « réglée » retenus</h2>
          <p className="text-[0.9375rem]">
            {breaker.percent} % des comptes sont passés d&apos;un coup de « à payer » à « rien à payer ». C&apos;est plus souvent une panne du fournisseur qu&apos;une vague
            de paiements. Vérifiez une facture sur son site avant de laisser partir les messages.
          </p>
          {editable ? (
            <ActionForm action={rearmBreakerAction} hidden={{ code: provider.code }}>
              <ReasonField id="motif-disjoncteur" label="Ce que vous avez vérifié" />
              <SubmitButton size="sm" className="self-start" pendingLabel="Réarmement…">
                Les factures sont bien réglées, envoyer
              </SubmitButton>
            </ActionForm>
          ) : null}
        </section>
      ) : null}

      {editable ? (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <section className="flex flex-col gap-3 rounded-card border border-border bg-card p-4">
            <h2 className="font-heading text-lg font-bold">Qui peut l&apos;ajouter ?</h2>
            <ActionForm action={updateProviderAction} hidden={{ code: provider.code }}>
              <div className="flex flex-col gap-1">
                <label htmlFor="statut" className="text-sm font-semibold">
                  Statut
                </label>
                <select id="statut" name="status" key={provider.status} defaultValue={provider.status} className={adminSelect}>
                  {PROVIDER_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {PROVIDER_STATUS[value].label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="ordre" className="text-sm font-semibold">
                  Place dans la liste
                </label>
                <Input id="ordre" name="sortOrder" type="number" min={0} max={999} required defaultValue={provider.sortOrder} className="h-10" />
              </div>
              <ReasonField id="motif-statut" required={false} label="Motif (obligatoire pour arrêter)" />
              <p className="text-sm text-muted-foreground">
                « Arrêté » : plus aucun ajout ni vérification automatique. Les clients qui le suivent gardent leurs factures connues.
              </p>
              <SubmitButton size="sm" className="self-start" pendingLabel="Enregistrement…">
                Enregistrer
              </SubmitButton>
            </ActionForm>
          </section>

          {provider.automatic && definition ? (
            <section className="flex flex-col gap-3 rounded-card border border-border bg-card p-4">
              <h2 className="font-heading text-lg font-bold">Essayer une référence</h2>
              <ActionForm action={testReferenceAction} hidden={{ code: provider.code }}>
                {definition.fields.map((field) => (
                  <div key={field.key} className="flex flex-col gap-1">
                    <label htmlFor={`essai-${field.key}`} className="text-sm font-semibold">
                      {field.label}
                    </label>
                    <Input id={`essai-${field.key}`} name={`id.${field.key}`} required maxLength={200} autoComplete="off" className="h-10" />
                    <p className="text-sm text-muted-foreground">{field.hint}</p>
                  </div>
                ))}
                <ReasonField id="motif-essai" />
                <p className="text-sm text-muted-foreground">Rien n&apos;est enregistré chez le client. 10 essais par heure ; la référence n&apos;est pas écrite dans le journal.</p>
                <SubmitButton size="sm" variant="secondary" className="self-start" pendingLabel="Vérification…">
                  Essayer
                </SubmitButton>
              </ActionForm>
            </section>
          ) : null}
        </div>
      ) : null}

      {checks ? (
        <section className="flex flex-col gap-3">
          <h2 className="font-heading text-lg font-bold">Journal des vérifications</h2>
          <nav aria-label="Filtrer les vérifications" className="flex flex-wrap gap-2">
            <FilterLink href={path} active={!status}>
              Toutes
            </FilterLink>
            {Object.entries(SYNC_STATUS).map(([value, { label }]) => (
              <FilterLink key={value} href={`${path}?statut=${value}`} active={status === value}>
                {label}
              </FilterLink>
            ))}
          </nav>
          {runs.length === 0 ? (
            <p className="rounded-card border border-dashed border-border p-6 text-center text-muted-foreground">Aucune vérification.</p>
          ) : (
            <ol className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
              {runs.map((run) => (
                <RunLine key={run.id} run={run} />
              ))}
            </ol>
          )}
          {nextBefore ? (
            <Link
              href={`${path}?${new URLSearchParams({ ...(status ? { statut: status } : {}), avant: nextBefore.toISOString() })}`}
              className={buttonVariants({ variant: "secondary", className: "self-start" })}
            >
              Plus anciennes
            </Link>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function RunLine({ run }: { run: SyncRunRow }) {
  return (
    <li className="flex flex-col gap-1 p-3 sm:flex-row sm:gap-4">
      <p className="shrink-0 text-sm text-muted-foreground tabular-nums sm:w-32">{formatAdminDateTime(run.startedAt)}</p>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2">
          <Chip tone={SYNC_STATUS[run.status]?.tone}>{statusLabel(SYNC_STATUS, run.status)}</Chip>
          <span className="text-sm text-muted-foreground">
            {labelOf(SYNC_TRIGGERS, run.trigger)}
            {run.durationMs === null ? "" : ` · ${(run.durationMs / 1000).toFixed(1).replace(".", ",")} s`}
            {run.duesCount === null ? "" : ` · ${run.openBefore ?? 0} → ${run.duesCount} à payer`}
          </span>
        </p>
        {run.error ? <p className="text-sm break-words">{run.error}</p> : null}
      </div>
    </li>
  );
}
