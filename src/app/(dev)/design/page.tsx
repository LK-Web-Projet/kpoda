import { MessageCircle, RefreshCw } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Amount } from "@/components/kpoda/amount";
import { CategoryIcon, type ServiceCategory } from "@/components/kpoda/category-icon";
import { FieldWithHelp } from "@/components/kpoda/field-with-help";
import { whereToFindHelp } from "@/components/kpoda/where-to-find-help";
import { ProviderTile } from "@/components/kpoda/provider-tile";
import { ServiceCard } from "@/components/kpoda/service-card";
import { MonthlyChart } from "@/components/kpoda/spending/monthly-chart";
import { ServiceShares } from "@/components/kpoda/spending/service-shares";
import { SpendingFilters } from "@/components/kpoda/spending/spending-filters";
import { SpendingTiles } from "@/components/kpoda/spending/spending-tiles";
import { StatusBadge } from "@/components/kpoda/status-badge";
import { SyncStamp } from "@/components/kpoda/sync-stamp";
import { ThemeSwitcher } from "@/components/kpoda/theme-switcher";
import { TotalCard } from "@/components/kpoda/total-card";
import { Wordmark } from "@/components/kpoda/wordmark";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { DUE_STATUS_LABELS, type DueDisplayStatus } from "@/core/due-display";
import { canalBox } from "@/core/providers/canalbox";
import { sbee } from "@/core/providers/sbee";
import { formatDueHint } from "@/core/format/date";
import type { SpendingStats } from "@/core/use-cases";
import { GlassTabsDemo } from "./glass-tabs-demo";

/**
 * Vitrine du design system — DÉVELOPPEMENT UNIQUEMENT (404 en production).
 * Sert à valider chaque composant en clair et en sombre, sur un écran de 360 px.
 * Données fictives, dates fixes (rendu identique à chaque chargement).
 */
export const metadata: Metadata = { title: "Design system", robots: { index: false, follow: false } };

const NOW = new Date("2026-12-03T09:00:00+01:00");
const day = (offset: number) => new Date(NOW.getTime() + offset * 86_400_000);

const STATUSES = Object.keys(DUE_STATUS_LABELS) as DueDisplayStatus[];
const CATEGORIES: ServiceCategory[] = ["electricity", "water", "tv", "internet", "housing", "school", "other"];

/** Statistiques FICTIVES pour la section « Mes dépenses ». */
const MONTH_TOTALS = [["juil.", "juillet", 0, 0], ["août", "août", 56_000, 2], ["sept.", "septembre", 63_200, 3], ["oct.", "octobre", 59_400, 3], ["nov.", "novembre", 61_850, 3], ["déc.", "décembre", 6_354, 1]] as const;
const SPENDING: SpendingStats = {
  period: "6m",
  periodLabel: "6 derniers mois",
  followId: null,
  scopeName: null,
  services: [
    { followId: "f1", name: "Maison", providerCode: "SBEE", category: "electricity" },
    { followId: "f2", name: "Loyer Cotonou", providerCode: "LOYER", category: "housing" },
    { followId: "f3", name: "Chez maman", providerCode: "SONEB", category: "water" },
  ],
  total: 246_804,
  toPay: 18_354,
  bills: 12,
  monthsWithData: 5,
  averagePerMonth: 49_361,
  trend: 0.08,
  highest: { serviceName: "Loyer Cotonou", title: "Loyer", amount: 40_000, month: "novembre 2026" },
  lowest: { serviceName: "Chez maman", title: "Facture d'octobre 2026", amount: 3_100, month: "octobre 2026" },
  months: MONTH_TOTALS.map(([label, month, total, bills], i) => ({ key: `2026-${String(i + 7).padStart(2, "0")}`, label, fullLabel: `${month} 2026`, total, bills })),
  byService: [
    { followId: "f2", name: "Loyer Cotonou", providerLabel: "Loyer", providerCode: "LOYER", category: "housing", total: 160_000, share: 0.648, bills: 4 },
    { followId: "f1", name: "Maison", providerLabel: "SBEE – Électricité", providerCode: "SBEE", category: "electricity", total: 72_104, share: 0.292, bills: 4 },
    { followId: "f3", name: "Chez maman", providerLabel: "SONEB – Eau", providerCode: "SONEB", category: "water", total: 14_700, share: 0.06, bills: 4 },
  ],
  punctuality: { onTime: 9, late: 2, overdue: 1, averageDaysToPay: 6 },
  since: "août 2026",
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-border pt-6">
      <h2 className="font-heading text-xl font-bold">{title}</h2>
      {children}
    </section>
  );
}

export default function DesignPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <main id="contenu" className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-8">
      <header className="flex flex-col gap-2">
        <Wordmark />
        <h1 className="font-heading text-3xl font-bold">Design system</h1>
        <p className="text-muted-foreground">
          Page de contrôle (développement seulement). Vérifier chaque bloc en clair et en sombre, à 360 px de large.
        </p>
      </header>

      <Section title="Apparence">
        <ThemeSwitcher />
      </Section>

      <section id="barre-iphone" className="flex flex-col gap-4 border-t border-border pt-6">
        <h2 className="font-heading text-xl font-bold">Barre iPhone (bulle qui suit le doigt)</h2>
        <p className="text-sm text-muted-foreground">Sur un fond coloré, pour voir le verre. Posez le doigt et glissez d&apos;un onglet à l&apos;autre.</p>
        <Suspense fallback={<Skeleton className="h-[66px] w-full rounded-full" />}>
          <GlassTabsDemo />
        </Suspense>
      </section>

      <Section title="Typographie">
        <p className="font-heading text-4xl font-extrabold">Titre 36 – Plus Jakarta Sans</p>
        <p className="font-heading text-2xl font-bold">Titre 24</p>
        <p className="text-lg">Texte courant 18 px</p>
        <p className="text-base">Texte courant 16 px — le minimum pour lire confortablement.</p>
        <p className="text-sm text-muted-foreground">Texte secondaire 14 px</p>
      </Section>

      <Section title="Montants">
        <div className="flex flex-col gap-2">
          <Amount value={47_250} size="xl" />
          <Amount value={18_500} size="lg" />
          <Amount value={4_000} size="md" />
          <Amount value={0} size="sm" />
        </div>
      </Section>

      <Section title="États d'une échéance">
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <StatusBadge key={s} status={s} />
          ))}
        </div>
      </Section>

      <Section title="Catégories">
        <div className="flex flex-wrap gap-3">
          {CATEGORIES.map((c) => (
            <CategoryIcon key={c} category={c} />
          ))}
          <CategoryIcon category="other" providerCode="TONTINE" />
        </div>
      </Section>

      <Section title="Total à payer">
        <TotalCard
          total={47_250}
          openCount={3}
          lateCount={1}
          action={
            <Button size="lg" variant="secondary" className="w-full">
              <MessageCircle aria-hidden />
              Recevoir sur WhatsApp
            </Button>
          }
        />
        <TotalCard total={0} openCount={0} lateCount={0} />
      </Section>

      <Section title="Cartes de service">
        <SyncStamp
          at={new Date("2026-12-03T06:12:00+01:00")}
          now={NOW}
          refresh={
            <Button variant="ghost" size="sm">
              <RefreshCw aria-hidden />
              Actualiser
            </Button>
          }
        />
        <ServiceCard
          href="/services/demo-sbee"
          category="electricity"
          providerCode="SBEE"
          title="SBEE"
          subtitle="Maison de Fidjrossè"
          amount={18_500}
          status="late"
          hint={formatDueHint(day(-2), NOW)}
          actions={
            <>
              <Button size="sm">Payer</Button>
              <Button size="sm" variant="outline">
                J&apos;ai payé
              </Button>
            </>
          }
        />
        <ServiceCard
          href="/services/demo-soneb"
          category="water"
          providerCode="SONEB"
          title="SONEB"
          subtitle="Maison de Fidjrossè"
          amount={6_750}
          status="soon"
          hint={formatDueHint(day(2), NOW)}
        />
        <ServiceCard
          href="/services/demo-loyer"
          category="housing"
          providerCode="LOYER"
          title="Loyer"
          subtitle="Appartement Cadjèhoun"
          amount={22_000}
          status="due"
          hint={formatDueHint(day(12), NOW)}
        />
        <ServiceCard
          href="/services/demo-tv"
          category="tv"
          title="Abonnement TV"
          amount={null}
          status="settled"
        />
        <ServiceCard
          href="/services/demo-indispo"
          category="electricity"
          providerCode="SBEE"
          title="SBEE"
          subtitle="Boutique"
          amount={null}
          status="unavailable"
          hint="Le site de la SBEE ne répond pas. Nouvel essai dans 1 heure."
        />
        <SyncStamp at={null} now={NOW} />
      </Section>

      <Section title="Choix d'un service">
        <div className="grid grid-cols-2 gap-3">
          <ProviderTile href="#" category="electricity" providerCode="SBEE" label="SBEE" description="Électricité" />
          <ProviderTile href="#" category="water" providerCode="SONEB" label="SONEB" description="Eau" />
        </div>
        <fieldset className="grid grid-cols-2 gap-3">
          <legend className="mb-2 text-base font-semibold">Version formulaire (radio)</legend>
          <ProviderTile name="demo-provider" value="LOYER" category="housing" label="Loyer" defaultChecked />
          <ProviderTile name="demo-provider" value="SCOLARITE" category="school" label="Scolarité" />
          <ProviderTile name="demo-provider" value="TONTINE" category="other" providerCode="TONTINE" label="Tontine" />
          <ProviderTile name="demo-provider" value="AUTRE" category="other" label="Autre" />
        </fieldset>
      </Section>

      <Section title="Champs de saisie">
        <FieldWithHelp
          id="demo-reference"
          label={sbee.fields[0].label}
          hint={sbee.fields[0].hint}
          autoComplete="off"
          help={whereToFindHelp(sbee, sbee.fields[0])}
        />
        <FieldWithHelp
          id="demo-box"
          label={canalBox.fields[0].label}
          hint={canalBox.fields[0].hint}
          autoComplete="off"
          help={whereToFindHelp(canalBox, canalBox.fields[0])}
        />
        <FieldWithHelp
          id="demo-montant"
          label="Montant du loyer"
          inputMode="numeric"
          defaultValue="22 000 abc"
          error="Écrivez seulement des chiffres, par exemple 22000."
        />
        <div className="flex flex-col gap-2">
          <Label htmlFor="demo-simple">Champ simple</Label>
          <Input id="demo-simple" placeholder="Votre prénom" />
        </div>
      </Section>

      <Section title="Mes dépenses">
        <SpendingFilters stats={SPENDING} now={NOW} />
        <SpendingTiles stats={SPENDING} />
        <div className="rounded-card bg-card p-4 ring-1 ring-border">
          <MonthlyChart months={SPENDING.months} title="Dépenses par mois – tous vos services" />
        </div>
        <div className="rounded-card bg-card p-4 ring-1 ring-border">
          <ServiceShares services={SPENDING.byService} period="6m" />
        </div>
      </Section>

      <Section title="Boutons">
        <div className="flex flex-wrap gap-2">
          <Button size="lg">Action principale</Button>
          <Button>Par défaut</Button>
          <Button variant="secondary">Secondaire</Button>
          <Button variant="outline">Contour</Button>
          <Button variant="ghost">Discret</Button>
          <Button variant="destructive">Supprimer</Button>
          <Button variant="link">Lien</Button>
          <Button disabled>Désactivé</Button>
        </div>
      </Section>

      <Section title="Carte et chargement">
        <Card>
          <CardHeader>
            <CardTitle>Carte standard</CardTitle>
            <CardDescription>Fond, bordure et ombre de la charte.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-12 w-full" />
          </CardContent>
        </Card>
      </Section>
    </main>
  );
}
