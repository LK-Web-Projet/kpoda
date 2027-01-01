import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { percentText, type Step, StepBars } from "@/components/kpoda/admin/insight-charts";
import { Metric, metricGrid } from "@/components/kpoda/admin/metric";
import { FilterLink } from "@/components/kpoda/admin/ops-bits";
import { countryLabel, deviceLabel, pageLabel, sourceLabel, TrafficBars } from "@/components/kpoda/admin/traffic-charts";
import { formatAmount } from "@/core/format";
import { getSiteTraffic, LIVE_MINUTES, type TrafficShare, VISIT_PERIODS, type VisitDays, visitDays } from "@/core/ops";
import { ACQUISITION_SOURCES } from "@/core/profile";
import { can } from "@/core/security";
import { APP_PLATFORM_LABELS, type AppPlatform } from "@/lib/install";
import { siteTrafficDeps } from "@/server/ops/deps";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Visites" };

const UNIT_TITLES = { day: "par jour", week: "par semaine", month: "par mois" } as const;

const shares = (rows: readonly TrafficShare[], label: (key: string) => string, by: "visitors" | "visits" = "visitors"): Step[] =>
  rows.map((r) => ({ label: label(r.key), count: r[by] }));

/** Fréquentation de la vitrine, mesurée par Kpoda : ni cookie, ni adresse IP, ni nom. */
export default async function Page({ searchParams }: PageProps<"/admin/visites">) {
  const { staff } = await requireStaff("analytics.read");
  const days = visitDays((await searchParams).periode);
  const traffic = await getSiteTraffic(siteTrafficDeps(), { id: staff.id, role: staff.role }, { days });
  const { breakdown } = traffic;
  const period = VISIT_PERIODS[days];
  const trendText =
    traffic.visitorsTrend === null
      ? "rien à comparer avant"
      : `${traffic.visitorsTrend > 0 ? "+" : ""}${traffic.visitorsTrend} % par rapport aux ${period} d'avant`;
  const empty = traffic.visits === 0 && "Aucune visite sur cette période. Les visites sont comptées depuis la mise en ligne de cette rubrique.";

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-extrabold">Visites du site</h1>
        <p className="text-base text-muted-foreground">
          Qui vient voir la page de présentation. Mesuré par Kpoda lui-même : ni cookie, ni adresse IP, ni nom. Les robots et les clients déjà connectés ne comptent pas.
        </p>
      </header>

      <nav aria-label="Période" className="flex flex-wrap gap-2">
        {(Object.keys(VISIT_PERIODS).map(Number) as VisitDays[]).map((value) => (
          <FilterLink key={value} href={`/admin/visites?periode=${value}`} active={value === days}>
            {VISIT_PERIODS[value]}
          </FilterLink>
        ))}
      </nav>

      <dl className={metricGrid}>
        <Metric label="En ce moment" value={formatAmount(traffic.live)} detail={`visiteur${traffic.live > 1 ? "s" : ""} depuis ${LIVE_MINUTES} min`} />
        <Metric label="Aujourd'hui" value={formatAmount(traffic.today.visitors)} detail={`visiteur${traffic.today.visitors > 1 ? "s" : ""} · ${formatAmount(traffic.today.visits)} page${traffic.today.visits > 1 ? "s" : ""} vue${traffic.today.visits > 1 ? "s" : ""}`} />
        <Metric label={`Visiteurs sur ${period}`} value={formatAmount(traffic.visitors)} detail={trendText} />
        <Metric
          label="Inscriptions sur le site"
          value={formatAmount(traffic.signups)}
          detail={traffic.conversion === null ? "aucun visiteur pour comparer" : `${percentText(traffic.conversion)} des visiteurs`}
        />
      </dl>

      <Block
        title={`Visiteurs ${UNIT_TITLES[traffic.unit]}`}
        intro="Une personne revenue un autre jour compte à nouveau : personne n'est suivi d'un jour à l'autre. Survolez une barre pour le détail."
      >
        <Panel empty={empty}>
          <TrafficBars points={traffic.series} unit={traffic.unit} />
        </Panel>
      </Block>

      <div className="grid gap-8 lg:grid-cols-2">
        <Block title="D'où ils viennent" intro="« Direct » : adresse tapée, favori, ou lien partagé sans étiquette (WhatsApp ne dit pas d'où vient un lien).">
          <Panel empty={empty}>
            <StepBars total={traffic.visitors} steps={shares(breakdown.source, sourceLabel)} />
          </Panel>
        </Block>

        <Block title="Sur quel appareil">
          <Panel empty={empty}>
            <StepBars total={traffic.visitors} steps={shares(breakdown.device, deviceLabel)} />
          </Panel>
        </Block>

        <Block title="Depuis quel pays" intro="Donné par l'hébergeur d'après le réseau, pas par la personne.">
          <Panel empty={empty}>
            <StepBars total={traffic.visitors} steps={shares(breakdown.country, countryLabel)} />
          </Panel>
        </Block>

        <Block title="Pages vues">
          <Panel empty={empty}>
            <StepBars total={traffic.visits} steps={shares(breakdown.path, pageLabel, "visits")} />
          </Panel>
        </Block>

        {breakdown.campaign.length > 0 ? (
          <Block title="Campagnes" intro="Liens avec ?utm_campaign=… (par exemple une publication précise).">
            <Panel empty={false}>
              <StepBars total={traffic.visitors} steps={shares(breakdown.campaign, (key) => (key === "autres" ? "Autres" : key))} />
            </Panel>
          </Block>
        ) : null}

        {breakdown.referrer.length > 0 ? (
          <Block title="Autres sites" intro="Sites qui ont un lien vers Kpoda (le nom du site seulement).">
            <Panel empty={false}>
              <StepBars total={traffic.visitors} steps={shares(breakdown.referrer, (key) => (key === "autres" ? "Autres" : key))} />
            </Panel>
          </Block>
        ) : null}

        <Block title="Comment les inscrits ont connu Kpoda" intro="Réponse donnée à l'inscription sur le site, pendant cette période.">
          <Panel empty={traffic.signups === 0 && "Aucune inscription sur le site pendant cette période."}>
            <StepBars
              total={traffic.signups}
              steps={traffic.heardFrom.map((r) => ({
                label: r.source === null ? "Pas répondu" : (ACQUISITION_SOURCES[r.source as keyof typeof ACQUISITION_SOURCES] ?? r.source),
                count: r.accounts,
              }))}
            />
          </Panel>
        </Block>
      </div>

      <Block
        title="Application installée"
        intro="Comptes qui ont ouvert Kpoda au moins une fois depuis l'icône de leur téléphone ou ordinateur. Un compte est noté à sa première ouverture depuis l'icône."
      >
        <dl className={metricGrid}>
          <Metric label="En tout" value={formatAmount(traffic.apps.total)} detail={`compte${traffic.apps.total > 1 ? "s" : ""} avec l'application`} />
          <Metric label={`Sur ${period}`} value={formatAmount(traffic.apps.recent)} detail={`nouvelle${traffic.apps.recent > 1 ? "s" : ""} installation${traffic.apps.recent > 1 ? "s" : ""}`} />
          <Metric label="Ouverte ces 30 jours" value={formatAmount(traffic.apps.active)} detail={traffic.apps.total > 0 ? `${percentText(Math.round((100 * traffic.apps.active) / traffic.apps.total))} des installées` : "—"} />
        </dl>
        {traffic.apps.total > 0 ? (
          <Panel empty={false}>
            <StepBars
              total={traffic.apps.total}
              steps={traffic.apps.platforms.map((p) => ({ label: p.platform ? (APP_PLATFORM_LABELS[p.platform as AppPlatform] ?? p.platform) : "Inconnu", count: p.total }))}
            />
            {can(staff.role, "users.read") ? (
              <Link href="/admin/utilisateurs?filtre=application" className="text-[0.9375rem] font-semibold text-primary underline-offset-4 hover:underline">
                Voir qui l&apos;a installée
              </Link>
            ) : null}
          </Panel>
        ) : null}
      </Block>

      <Block title="Savoir quelle publication marche" intro="Ajoutez une étiquette à la fin du lien que vous partagez : elle apparaît dans « D'où ils viennent ».">
        <div className="flex flex-col gap-2 rounded-card border border-border bg-card p-4 text-[0.9375rem]">
          <p>
            <code className="rounded bg-muted px-1.5 py-0.5 break-all sm:whitespace-nowrap sm:break-normal">?utm_source=whatsapp</code> pour un statut ou un groupe WhatsApp,{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 break-all sm:whitespace-nowrap sm:break-normal">?utm_source=facebook</code> pour Facebook,{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 break-all sm:whitespace-nowrap sm:break-normal">?utm_source=affiche</code> pour un QR code imprimé.
          </p>
          <p className="text-muted-foreground">
            Pour distinguer deux publications : <code className="rounded bg-muted px-1.5 py-0.5 break-all sm:whitespace-nowrap sm:break-normal">?utm_source=whatsapp&amp;utm_campaign=nouvel-an</code> (elles
            apparaissent alors dans « Campagnes »).
          </p>
        </div>
      </Block>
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
