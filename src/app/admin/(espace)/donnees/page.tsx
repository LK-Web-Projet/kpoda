import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CONSENT_PURPOSES, labelOf, SEND_CHANNELS } from "@/components/kpoda/admin/customer-bits";
import { PendingRequests, RecentRequests } from "@/components/kpoda/admin/data-requests";
import { formatDuration } from "@/components/kpoda/admin/format";
import { percentText, ProviderStrip, RetentionTable, StepBars } from "@/components/kpoda/admin/insight-charts";
import { Metric, metricGrid } from "@/components/kpoda/admin/metric";
import { FilterLink } from "@/components/kpoda/admin/ops-bits";
import { formatAmount } from "@/core/format";
import { type CohortUnit, cohortUnit, getInsights, INSIGHT_PERIODS, type InsightDays, insightDays, percent, PROVIDER_TREND_DAYS } from "@/core/ops";
import { can } from "@/core/security";
import { listDataRequests } from "@/core/staff";
import { insightsDeps } from "@/server/ops/deps";
import { dataRequestDeps } from "@/server/staff/data-requests-deps";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Données" };

const href = (days: InsightDays, unit: CohortUnit) => `/admin/donnees?periode=${days}&groupes=${unit === "week" ? "semaine" : "mois"}`;

/** Chiffres sans donnée nominative (schéma analytics), consentements et demandes de droits. */
export default async function Page({ searchParams }: PageProps<"/admin/donnees">) {
  const { staff } = await requireStaff("analytics.read");
  const actor = { id: staff.id, role: staff.role };
  const params = await searchParams;
  const days = insightDays(params.periode);
  const unit = cohortUnit(params.groupes);
  const now = new Date();
  const [insights, requests] = await Promise.all([
    getInsights(insightsDeps(), actor, { days, unit }),
    can(staff.role, "data.requests") ? listDataRequests(dataRequestDeps(), actor) : null,
  ]);
  const { start, bills, retention } = insights;
  const decided = bills.onTime + bills.late;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-extrabold">Données</h1>
        <p className="text-base text-muted-foreground">Aucun nom, numéro, adresse ni référence dans ces chiffres.</p>
      </header>

      {requests && requests.pending.length > 0 ? (
        <Block title="Demandes à traiter" intro="Un client veut recevoir, corriger ou effacer ses données. Ouvrez sa fiche pour répondre.">
          <PendingRequests requests={requests.pending} now={now} />
        </Block>
      ) : null}

      <nav aria-label="Période" className="flex flex-wrap gap-2">
        {(Object.keys(INSIGHT_PERIODS).map(Number) as InsightDays[]).map((value) => (
          <FilterLink key={value} href={href(value, unit)} active={value === days}>
            {INSIGHT_PERIODS[value]}
          </FilterLink>
        ))}
      </nav>

      <div className="grid gap-8 lg:grid-cols-2">
        <Block title="Les rappels font-ils payer ?" intro="Factures annoncées ou rappelées pour la première fois pendant cette période.">
          <Panel empty={bills.reminded === 0 && "Aucun rappel envoyé sur cette période."}>
            <StepBars
              total={bills.reminded}
              steps={[
                { label: "Rappelées", count: bills.reminded },
                {
                  label: "Réglées ensuite",
                  count: bills.settled,
                  detail: bills.medianHours !== null ? `La moitié en moins de ${formatDuration(Math.max(1, Math.round(bills.medianHours * 60)))} après le premier message.` : undefined,
                },
                {
                  label: "Réglées avant la date limite",
                  count: bills.onTime,
                  detail: decided > 0 ? `${percentText(percent(bills.onTime, decided))} des factures réglées qui ont une date limite.` : undefined,
                },
              ]}
            />
            {bills.stillInTime > 0 ? (
              <p className="text-sm text-muted-foreground">
                {bills.stillInTime > 1 ? `${bills.stillInTime} factures ne sont pas réglées mais ont` : "1 facture n'est pas réglée mais a"} encore le temps.
              </p>
            ) : null}
          </Panel>
        </Block>

        <Block title="Les débuts" intro="Comptes créés pendant cette période.">
          <Panel empty={start.signedUp === 0 && "Aucun compte créé sur cette période."}>
            <StepBars
              total={start.signedUp}
              steps={[
                { label: "Inscrits", count: start.signedUp },
                { label: "Suivent au moins un service", count: start.withService },
                { label: "Ont fini l'inscription", count: start.onboarded },
                { label: "Ont reçu un rappel", count: start.reminded },
              ]}
            />
            {start.deleted > 0 ? (
              <p className="text-sm text-muted-foreground">
                En plus, {start.deleted} compte{start.deleted > 1 ? "s" : ""} créé{start.deleted > 1 ? "s" : ""} puis supprimé{start.deleted > 1 ? "s" : ""}.
              </p>
            ) : null}
          </Panel>
        </Block>
      </div>

      <Block title="Messages">
        <dl className={metricGrid}>
          {insights.messages.map((m) => (
            <Metric
              key={m.channel}
              label={labelOf(SEND_CHANNELS, m.channel)}
              value={formatAmount(m.sent)}
              detail={[m.read !== null ? `${percentText(percent(m.read, m.sent))} lus` : null, m.failed > 0 ? `${m.failed} échec${m.failed > 1 ? "s" : ""}` : "aucun échec"].filter(Boolean).join(" · ")}
            />
          ))}
          <Metric label="Clics sur « Payer »" value={formatAmount(insights.payClicks)} />
        </dl>
      </Block>

      <Block
        title="Les gens reviennent-ils ?"
        intro="Chaque ligne suit les personnes arrivées en même temps : combien ont rouvert Kpoda ensuite, sur le site ou par le bot ? Sans celles qui refusent la mesure d'usage."
      >
        <nav aria-label="Regrouper par" className="flex flex-wrap gap-2">
          <FilterLink href={href(days, "month")} active={unit === "month"}>
            Par mois
          </FilterLink>
          <FilterLink href={href(days, "week")} active={unit === "week"}>
            Par semaine
          </FilterLink>
        </nav>
        <Panel empty={retention.cohorts.length === 0 && "Aucune activité mesurée pour le moment."}>
          <RetentionTable retention={retention} />
          <p className="text-sm text-muted-foreground">* Période pas encore finie : le chiffre peut encore monter.</p>
        </Panel>
      </Block>

      <Block title="Santé des fournisseurs" intro={`Vérifications réussies chaque jour, sur ${PROVIDER_TREND_DAYS} jours. Une barre courte est un mauvais jour.`}>
        <Panel empty={insights.providers.length === 0 && "Aucune vérification sur 30 jours."}>
          <ul className="flex flex-col gap-6">
            {insights.providers.map((trend) => (
              <li key={trend.code} className="flex flex-col gap-2">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-semibold">{trend.label}</span>
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {percentText(trend.percent)} de réussite · {formatAmount(trend.checks)} vérification{trend.checks > 1 ? "s" : ""}
                    {trend.averageMs !== null ? ` · ${(trend.averageMs / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} s en moyenne` : ""}
                    {trend.formatErrors > 0 ? ` · ${trend.formatErrors} réponse${trend.formatErrors > 1 ? "s" : ""} illisible${trend.formatErrors > 1 ? "s" : ""}` : ""}
                  </span>
                </p>
                <ProviderStrip trend={trend} />
              </li>
            ))}
          </ul>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <Legend className="bg-ok">95 % et plus</Legend>
            <Legend className="bg-soon">80 à 94 %</Legend>
            <Legend className="bg-late">moins de 80 %</Legend>
            <Legend className="bg-muted">aucune vérification</Legend>
          </p>
        </Panel>
      </Block>

      <div className="grid gap-8 lg:grid-cols-2">
        <Block title="Consentements" intro="Comptes actuels qui acceptent chaque usage de leurs données.">
          <Panel empty={(insights.consents[0]?.total ?? 0) === 0 && "Aucun compte."}>
            <StepBars total={insights.consents[0]?.total ?? 0} steps={insights.consents.map((c) => ({ label: labelOf(CONSENT_PURPOSES, c.purpose), count: c.accepted }))} />
          </Panel>
        </Block>
        {requests ? (
          <Block title="Demandes terminées" intro="Les 20 dernières : données reçues, corrigées ou effacées.">
            <Panel empty={requests.recent.length === 0 && "Aucune demande pour le moment."}>
              <RecentRequests requests={requests.recent} />
            </Panel>
          </Block>
        ) : null}
      </div>
    </div>
  );
}

function Block({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 className="font-heading text-lg font-bold">{title}</h2>
        {intro ? <p className="text-[0.9375rem] text-muted-foreground">{intro}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** Carte ; `empty` remplace le contenu quand il n'y a rien à montrer. */
function Panel({ empty, children }: { empty: string | false; children: ReactNode }) {
  return <div className="flex flex-col gap-4 rounded-card border border-border bg-card p-4">{empty ? <p className="text-[0.9375rem] text-muted-foreground">{empty}</p> : children}</div>;
}

function Legend({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={`size-3 rounded-[2px] ${className}`} />
      {children}
    </span>
  );
}
