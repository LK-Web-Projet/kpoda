import { ArrowLeft, ChartColumn, ChevronRight, CircleCheck, ExternalLink, Eye } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Amount } from "@/components/kpoda/amount";
import { CategoryIcon } from "@/components/kpoda/category-icon";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { AmountBars } from "@/components/kpoda/services/amount-bars";
import { CopyButton } from "@/components/kpoda/services/copy-button";
import { LeaveShareDialog } from "@/components/kpoda/services/leave-share-dialog";
import { RevealHolder } from "@/components/kpoda/services/reveal-holder";
import { SharePaymentLink } from "@/components/kpoda/services/share-payment-link";
import { SuggestionField } from "@/components/kpoda/services/suggestion-field";
import { UnfollowDialog } from "@/components/kpoda/services/unfollow-dialog";
import { StatusBadge } from "@/components/kpoda/status-badge";
import { SyncStamp } from "@/components/kpoda/sync-stamp";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { NotFoundError } from "@/core/errors";
import { calendarDaysFrom, DUE_DATE_PENDING, formatDueHint, formatFullDate } from "@/core/format";
import { findProvider } from "@/core/providers/registry";
import {
  CUSTOM_CATEGORY_PROVIDER,
  type CustomCategory,
  type DueView,
  getServiceHistory,
  getSpendingStats,
  listCustomCategories,
  mergeSuggestions,
  type ServiceView,
  sharedByLabel,
  type SpendingStats,
} from "@/core/use-cases";
import {
  markDuePaidAction,
  muteServiceAction,
  refreshServiceAction,
  renameServiceAction,
  serviceAlertsAction,
} from "@/server/actions/services";
import { requireMember } from "@/server/auth/session";
import { serviceDeps } from "@/server/services/deps";
import { providerStateOf } from "@/server/services/health";

export const metadata: Metadata = { title: "Détail du service" };

/** Un service suivi (documentation/idéé.md, sections 12.2 et 12.4). L'identifiant est celui du suivi. */
export default function Page({ params, searchParams }: PageProps<"/services/[id]">) {
  return (
    <div className="flex flex-col gap-6 py-2">
      <Link href="/services" className="inline-flex min-h-12 items-center gap-2 self-start text-base font-semibold text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden className="size-5" />
        Mes services
      </Link>
      <Suspense fallback={<DetailSkeleton />}>
        <Detail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const shortMonth = (date: Date) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Porto-Novo", month: "short", year: "2-digit" }).format(date);

async function Detail({ params, searchParams }: Pick<PageProps<"/services/[id]">, "params" | "searchParams">) {
  const session = await requireMember();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  let data;
  let spending: SpendingStats;
  try {
    data = await getServiceHistory(serviceDeps(), { userId: session.userId, followId: id });
    spending = await getSpendingStats(serviceDeps(), { userId: session.userId, followId: id, period: "12m", via: "web", place: "service" });
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const { service, history, averageAmount } = data;
  const now = new Date();
  const automatic = service.kind !== "MANUAL";
  // Fournisseur arrêté, vérifications en pause ou site qui répond mal : on le dit ici aussi, pas seulement dans l'Aide.
  const providerState = automatic ? await providerStateOf(service.providerCode, new Date()) : null;
  const providerName = findProvider(service.providerCode)?.shortLabel ?? service.providerLabel;
  // « Autre échéance » : ses propres catégories en tête des suggestions.
  const mine = service.providerCode === CUSTOM_CATEGORY_PROVIDER && !service.shared ? await listCustomCategories(serviceDeps(), session.userId) : [];
  const subscription = service.kind === "SUBSCRIPTION";
  const bars = [...service.openDues, ...history]
    .filter((d): d is DueView & { amount: number; dueDate: Date } => d.amount !== null && d.dueDate !== null)
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())
    .slice(-6)
    .map((d) => ({ key: d.id, label: shortMonth(d.dueDate), amount: d.amount }));

  return (
    <>
      {query.ajoute === "1" ? (
        <p role="status" className="flex items-start gap-2 rounded-control bg-ok-bg px-3.5 py-3 text-base font-medium text-ok">
          <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0" />
          Service ajouté ! Nous vous préviendrons avant chaque échéance.
        </p>
      ) : null}

      <header className="flex items-start gap-3">
        <CategoryIcon category={service.category} providerCode={service.providerCode} size="lg" />
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="font-heading text-2xl font-bold leading-tight">{service.name}</h1>
          <p className="text-base text-muted-foreground">{service.providerLabel}</p>
        </div>
      </header>

      {service.shared ? (
        <p role="note" className="flex items-start gap-2 rounded-control bg-accent px-3.5 py-3 text-base text-accent-foreground">
          <Eye aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span>
            <strong className="font-semibold">{sharedByLabel(service.shared.ownerName)}.</strong> Vous pouvez consulter ses factures et régler vos propres alertes.
          </span>
        </p>
      ) : null}

      {automatic ? (
        <section aria-label={subscription ? "Abonnement" : "Compteur"} className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
          {service.reference ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex flex-col">
                <span className="text-sm text-muted-foreground">{service.referenceLabel}</span>
                <span className="font-heading text-lg font-bold tracking-wider">{service.reference}</span>
              </p>
              <CopyButton value={service.reference} />
            </div>
          ) : null}
          {service.holderNameMasked ? (
            <div className="flex flex-col">
              <span className="text-sm text-muted-foreground">Titulaire</span>
              {service.shared ? (
                <span className="text-base font-semibold">{service.holderNameMasked}</span>
              ) : (
                <RevealHolder followId={service.followId} masked={service.holderNameMasked} />
              )}
            </div>
          ) : null}
          {subscription ? <SubscriptionDetails service={service} now={now} /> : null}
          <SyncStamp
            at={service.lastSyncedAt}
            now={now}
            refresh={
              <ActionForm action={refreshServiceAction} hidden={{ followId: service.followId }} messageClassName="w-full">
                <SubmitButton variant="outline" size="sm" pendingLabel="Vérification…">
                  Actualiser
                </SubmitButton>
              </ActionForm>
            }
          />
          {service.providerUnavailable ? (
            <p className="rounded-control bg-muted px-3.5 py-3 text-base">
              Le site du fournisseur ne répond pas : les montants affichés sont ceux de la dernière vérification réussie.
            </p>
          ) : providerState === "degraded" ? (
            <ProviderNotice>Le site de {providerName} répond mal en ce moment : le montant peut avoir quelques heures de retard.</ProviderNotice>
          ) : null}
          {providerState === "paused" ? (
            <ProviderNotice>Les vérifications automatiques sont en pause pour le moment. Touchez « Actualiser » pour avoir le dernier montant.</ProviderNotice>
          ) : providerState === "stopped" ? (
            <ProviderNotice>
              {providerName} n&apos;est plus vérifié automatiquement. Vos factures déjà connues restent ici ; pour le dernier montant,
              voyez le site officiel.
            </ProviderNotice>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="en-cours" className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="en-cours" className="font-heading text-xl font-bold">
            À payer
          </h2>
          {service.openDues.length > 0 && service.amountDue > 0 ? <Amount value={service.amountDue} size="lg" /> : null}
        </div>
        {service.openDues.length === 0 ? (
          <p className="flex items-center gap-2 rounded-card bg-ok-bg p-4 text-base font-medium text-ok">
            <CircleCheck aria-hidden className="size-5" /> Rien à payer pour le moment.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {service.openDues.map((due) => (
              <li key={due.id} className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
                <DueLine due={due} now={now} />
                {!automatic && !service.shared ? (
                  <ActionForm action={markDuePaidAction} hidden={{ dueId: due.id }}>
                    <SubmitButton variant="secondary" size="sm" className="self-start" pendingLabel="Un instant…">
                      J&apos;ai payé
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {automatic && !subscription && service.openDues.length > 0 ? (
        <section id="payer" aria-labelledby="payer-titre" className="flex scroll-mt-20 flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
          <h2 id="payer-titre" className="font-heading text-xl font-bold">
            Payer
          </h2>
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-base">
            <li>Copiez votre référence ci-dessus.</li>
            <li>Ouvrez le site officiel et collez-la.</li>
            <li>Payez par Mobile Money ou par carte.</li>
          </ol>
          <p className="text-sm text-muted-foreground">Kpoda ne prend jamais votre argent : vous payez directement le fournisseur.</p>
          {service.paymentUrl ? (
            <a href={service.paymentUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "lg" })}>
              <ExternalLink aria-hidden />
              Payer sur le site officiel
            </a>
          ) : null}
          {service.shared ? null : <SharePaymentLink followId={service.followId} serviceName={service.providerLabel} />}
        </section>
      ) : null}

      {spending.bills > 0 ? <SpendingRecap stats={spending} followId={service.shared ? null : service.followId} /> : null}

      {history.length > 0 || averageAmount !== null ? (
        <section aria-labelledby="historique" className="flex flex-col gap-3">
          <h2 id="historique" className="font-heading text-xl font-bold">
            Historique
          </h2>
          {averageAmount !== null ? (
            <p className="text-base">
              Moyenne des dernières échéances : <strong className="font-heading tabular-nums">{averageAmount.toLocaleString("fr-FR")} FCFA</strong>
            </p>
          ) : null}
          <AmountBars bars={bars} title="Montant des dernières échéances" />
          {history.length > 0 ? (
            <ul className="flex flex-col divide-y divide-border rounded-card bg-card ring-1 ring-border">
              {history.slice(0, 24).map((due) => (
                <li key={due.id} className="px-4 py-3">
                  <DueLine due={due} now={now} shared={service.shared !== null} />
                </li>
              ))}
            </ul>
          ) : null}
          {automatic ? (
            <p className="text-sm text-muted-foreground">L&apos;historique commence au jour où le compteur a été ajouté à Kpoda.</p>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="reglages-service" className="flex flex-col gap-4 rounded-card bg-card p-4 ring-1 ring-border">
        <h2 id="reglages-service" className="font-heading text-xl font-bold">
          {service.shared ? "Mes alertes pour ce service" : "Réglages de ce service"}
        </h2>
        {service.shared ? null : (
          <ActionForm action={renameServiceAction} hidden={{ followId: service.followId }}>
            <Label htmlFor="nom-service" className="text-base font-semibold">
              Nom du service
            </Label>
            {service.customCategory === undefined ? (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input id="nom-service" name="label" defaultValue={service.name} maxLength={40} placeholder="ex. Maison Calavi" />
                <SubmitButton variant="outline" className="shrink-0">
                  Enregistrer
                </SubmitButton>
              </div>
            ) : (
              <>
                <Input id="nom-service" name="label" defaultValue={service.name} maxLength={40} placeholder="ex. Toyota de Koffi" />
                <CategoryChoice service={service} mine={mine} />
                <SubmitButton variant="outline" className="self-start">
                  Enregistrer
                </SubmitButton>
              </>
            )}
          </ActionForm>
        )}
        <ServiceAlerts service={service} />
        <ActionForm action={muteServiceAction} hidden={{ followId: service.followId, muted: service.muted ? "0" : "1" }}>
          <p className="text-base">
            {service.muted ? "Les rappels de ce service sont coupés." : "Vous recevez les rappels de ce service."}
          </p>
          <SubmitButton variant="outline" className="self-start">
            {service.muted ? "Réactiver les rappels" : "Couper les rappels de ce service"}
          </SubmitButton>
        </ActionForm>
        <div>
          {service.shared ? (
            <LeaveShareDialog shareId={service.shared.shareId} ownerName={service.shared.ownerName} />
          ) : (
            <UnfollowDialog followId={service.followId} name={service.name} />
          )}
        </div>
      </section>
    </>
  );
}

/** Catégorie d'une « Autre échéance », sous son nom. */
function CategoryChoice({ service, mine }: { service: ServiceView; mine: readonly CustomCategory[] }) {
  const field = findProvider(service.providerCode)?.fields.find((f) => f.key === "category");
  if (!field) return null;
  return (
    <SuggestionField
      id="categorie-service"
      name="category"
      label={field.label}
      hint={field.hint}
      suggestions={mergeSuggestions(mine, field.suggestions ?? [])}
      maxLength={field.maxLength}
      autoComplete="off"
      defaultValue={service.customCategory ?? ""}
    />
  );
}

/** Abonnement (CanalBox…) : date de fin, état de la connexion, formule, bouton « Renouveler ». */
function SubscriptionDetails({ service, now }: { service: ServiceView; now: Date }) {
  const info = service.subscription;
  const ended = info ? calendarDaysFrom(now, info.expiresAt) < 0 : false;
  // L'état donné par le fournisseur prime ; à défaut, la date de fin.
  const active = info?.active ?? (info ? !ended : null);
  return (
    <div className="flex flex-col gap-3">
      {info ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex flex-col">
              <span className="text-sm text-muted-foreground">Fin de l&apos;abonnement</span>
              <span className="font-heading text-lg font-bold">{formatFullDate(info.expiresAt)}</span>
              <span className="text-sm text-muted-foreground">{ended ? "Date dépassée" : formatDueHint(info.expiresAt, now)}</span>
            </p>
            {active === null ? null : active ? (
              <StatusBadge status="settled" label="Connexion active" />
            ) : (
              <StatusBadge status="expired" label="Connexion coupée" />
            )}
          </div>
          {info.formula ? (
            <p className="flex flex-col">
              <span className="text-sm text-muted-foreground">Formule</span>
              <span className="text-base font-semibold">
                {info.formula}
                {info.speed ? ` · ${info.speed}` : ""}
                {info.amount !== null ? ` · ${info.amount.toLocaleString("fr-FR")} FCFA par mois` : ""}
              </span>
            </p>
          ) : null}
          {info.freeDays ? <p className="text-base">Jours offerts : {info.freeDays}</p> : null}
        </>
      ) : (
        <p className="text-base">Date de fin pas encore connue : touchez « Actualiser ».</p>
      )}
      {service.paymentUrl ? (
        <a href={service.paymentUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "lg" })}>
          <ExternalLink aria-hidden />
          Renouveler sur le site officiel
        </a>
      ) : null}
      <p className="text-sm text-muted-foreground">Kpoda ne prend jamais votre argent : vous payez directement le fournisseur.</p>
    </div>
  );
}

const checkRow =
  "flex cursor-pointer items-start gap-3 rounded-control bg-card p-3 ring-1 ring-border has-checked:ring-2 has-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50";

/** Les deux cases d'un service : ce qu'on reçoit pour lui (sur WhatsApp, ou par email). */
function ServiceAlerts({ service }: { service: ServiceView }) {
  const switches =
    service.kind === "SUBSCRIPTION"
      ? [
          {
            key: "notifyReminders",
            checked: service.notifyReminders,
            label: "Rappel avant la fin de l'abonnement",
            hint: "7 jours, 3 jours et 1 jour avant, le jour même, puis si l'abonnement est coupé",
          },
        ]
      : [
          {
            key: "notifyNew",
            checked: service.notifyNew,
            label: service.kind === "MANUAL" ? "Annonce de la prochaine échéance" : "Nouvelle facture disponible",
            hint: service.kind === "MANUAL" ? "Une semaine avant la date" : "Dès que la facture apparaît chez le fournisseur",
          },
          {
            key: "notifyReminders",
            checked: service.notifyReminders,
            label: "Rappel avant la date limite",
            hint: "Quelques jours avant, le jour même, puis en cas de retard",
          },
        ];
  return (
    <ActionForm action={serviceAlertsAction} hidden={{ followId: service.followId, switches: switches.map((s) => s.key).join(",") }}>
      <fieldset className="flex flex-col gap-2" disabled={service.muted}>
        <legend className="mb-2 text-base font-semibold">Messages pour ce service</legend>
        {switches.map((s) => (
          <label key={s.key} className={checkRow}>
            <input type="checkbox" name={s.key} value="1" defaultChecked={s.checked} className="mt-0.5 size-6 shrink-0 accent-primary" />
            <span className="flex flex-col">
              <span className="text-base font-medium">{s.label}</span>
              <span className="text-sm text-muted-foreground">{s.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {service.muted ? <p className="text-sm text-muted-foreground">Réactivez d&apos;abord les rappels de ce service (ci-dessous).</p> : null}
      <SubmitButton variant="outline" className="self-start" disabled={service.muted}>
        Enregistrer mes choix
      </SubmitButton>
    </ActionForm>
  );
}

function DueLine({ due, now, shared = false }: { due: DueView; now: Date; shared?: boolean }) {
  const settled = due.display === "settled";
  return (
    <Link href={`/echeances/${due.id}`} className="flex items-center gap-3 rounded-control outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="font-semibold">{due.title ?? "Échéance"}</span>
        <span className="text-sm text-muted-foreground">
          {settled
            ? due.settledAt
              ? `Réglée le ${formatFullDate(due.settledAt)}${due.settledBy === "user" && !shared ? " (déclarée par vous)" : ""}`
              : "Réglée"
            : due.dueDate
              ? `${formatDueHint(due.dueDate, now)} · limite ${formatFullDate(due.dueDate)}`
              : DUE_DATE_PENDING}
        </span>
      </span>
      <span className="flex flex-col items-end gap-1">
        {due.balance !== null && !settled ? <Amount value={due.balance} size="sm" /> : due.amount !== null ? <Amount value={due.amount} size="sm" /> : null}
        <StatusBadge status={due.display} label={due.displayLabel} />
      </span>
      <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
    </Link>
  );
}

function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Chargement">
      <Skeleton className="h-14 w-2/3" />
      <Skeleton className="h-36 w-full rounded-card" />
      <Skeleton className="h-28 w-full rounded-card" />
    </div>
  );
}

/** Récap des dépenses de ce service sur 12 mois, avec un lien vers « Mes dépenses » déjà filtré. */
function SpendingRecap({ stats, followId }: { stats: SpendingStats; /** null : service partagé, absent de « Mes dépenses ». */ followId: string | null }) {
  const settled = stats.punctuality.onTime + stats.punctuality.late;
  return (
    <section aria-labelledby="statistiques" className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
      <h2 id="statistiques" className="font-heading text-xl font-bold">
        Statistiques
      </h2>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <dt className="text-sm font-semibold text-muted-foreground">Sur 12 mois</dt>
          <dd>
            <Amount value={stats.total} size="md" />
          </dd>
        </div>
        {stats.averagePerMonth !== null ? (
          <div className="flex flex-col gap-1">
            <dt className="text-sm font-semibold text-muted-foreground">En moyenne par mois</dt>
            <dd>
              <Amount value={stats.averagePerMonth} size="md" />
            </dd>
          </div>
        ) : null}
        {settled > 0 ? (
          <div className="flex flex-col gap-1">
            <dt className="text-sm font-semibold text-muted-foreground">Payées à temps</dt>
            <dd className="font-heading text-lg font-bold tabular-nums">
              {stats.punctuality.onTime} sur {settled}
            </dd>
          </div>
        ) : null}
      </dl>
      {stats.highest && stats.lowest ? (
        <p className="text-sm text-muted-foreground">
          La plus élevée : {stats.highest.amount.toLocaleString("fr-FR")} FCFA ({stats.highest.month}) · la plus basse : {stats.lowest.amount.toLocaleString("fr-FR")} FCFA ({stats.lowest.month})
        </p>
      ) : null}
      {followId ? (
        <Link href={`/depenses?service=${followId}&periode=12m`} className={buttonVariants({ variant: "outline", className: "self-start" })}>
          <ChartColumn aria-hidden />
          Voir toutes les statistiques
        </Link>
      ) : null}
    </section>
  );
}

/** Message sur l'état du fournisseur (même ton que l'Aide : ce qui se passe, puis quoi faire). */
function ProviderNotice({ children }: { children: React.ReactNode }) {
  return <p className="rounded-control bg-soon-bg px-3.5 py-3 text-base text-soon">{children}</p>;
}
