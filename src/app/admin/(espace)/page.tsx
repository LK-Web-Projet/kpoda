import { ChevronRight, CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { FormError } from "@/components/kpoda/auth/form-error";
import { formatAdminDateTime, formatDuration } from "@/components/kpoda/admin/format";
import { Metric, metricGrid } from "@/components/kpoda/admin/metric";
import { alertLabel, HealthChip, WorkerChip } from "@/components/kpoda/admin/ops-bits";
import { formatAmount, formatFcfa } from "@/core/format";
import { type AttentionItem, getDashboard } from "@/core/ops";
import { can, STAFF_ROLE_LABELS, type StaffRole } from "@/core/security";
import { cn } from "@/lib/utils";
import { opsDeps } from "@/server/ops/deps";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Vue d'ensemble" };

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/** Accueil du back-office : ce qui demande une action d'abord, puis les chiffres. */
export default async function Page({ searchParams }: PageProps<"/admin">) {
  const { staff } = await requireStaff("dashboard.view");
  const refused = (await searchParams).refus === "1";
  const now = new Date();
  const { attention, counts, providers, worker, reminders } = await getDashboard(opsDeps(), { id: staff.id, role: staff.role });
  const { users, tickets } = counts;
  const { email, whatsapp } = reminders;
  const failed = email.failed + whatsapp.failed;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-extrabold">Bonjour {staff.name}</h1>
        <p className="text-base text-muted-foreground">{STAFF_ROLE_LABELS[staff.role]}</p>
      </header>
      {refused ? <FormError message="Cette rubrique n'est pas accessible avec votre rôle." /> : null}

      <section aria-labelledby="a-regarder" className="flex flex-col gap-3">
        <h2 id="a-regarder" className="font-heading text-lg font-bold">
          À regarder
        </h2>
        {attention.some((item) => item.level !== "info") ? null : (
          <p className="flex items-center gap-2 rounded-card bg-ok-bg p-4 font-medium text-ok">
            <CircleCheck aria-hidden className="size-5 shrink-0" />
            Rien d&apos;urgent : tout fonctionne.
          </p>
        )}
        {attention.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {attention.map((item) => (
              <li key={item.text}>
                <Attention item={item} role={staff.role} />
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <Block title="Clients">
        <Metric label="Comptes" value={formatAmount(users.total)} detail={users.suspended > 0 ? `dont ${plural(users.suspended, "suspendu")}` : undefined} />
        <Metric label="Nouveaux (30 jours)" value={formatAmount(users.new30)} detail={`${users.new7} en 7 jours · ${users.new30Whatsapp} par WhatsApp`} />
        <Metric label="Actifs (30 jours)" value={formatAmount(users.active30)} detail={`${users.active7} en 7 jours · ${users.active1} en 24 h`} />
        <Metric
          label="Demandes d'aide à traiter"
          value={tickets.open}
          detail={tickets.oldestWaitingSince ? `attente : ${formatDuration(Math.floor((now.getTime() - tickets.oldestWaitingSince.getTime()) / 60_000))}` : undefined}
        />
      </Block>

      <Block title="Factures et rappels">
        <Metric label="Factures à payer" value={formatAmount(counts.openDues.count)} detail={formatFcfa(counts.openDues.amount)} />
        <Metric label="Réglées (30 jours)" value={formatAmount(counts.settled30.count)} detail={formatFcfa(counts.settled30.amount)} />
        <Metric
          label="Rappels envoyés (30 jours)"
          value={formatAmount(email.sent + whatsapp.sent)}
          detail={`${plural(email.sent, "email")} · ${whatsapp.sent} WhatsApp${failed > 0 ? ` · ${plural(failed, "échec")}` : ""}`}
        />
        <Metric
          label="Clics sur « Payer » (30 jours)"
          value={formatAmount(counts.payClicks30)}
          detail={whatsapp.sent > 0 ? `WhatsApp lus : ${Math.round((100 * whatsapp.read) / whatsapp.sent)} %` : undefined}
        />
      </Block>

      <section aria-labelledby="sante" className="flex flex-col gap-3">
        <h2 id="sante" className="font-heading text-lg font-bold">
          Santé
        </h2>
        <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
          <li className="flex flex-wrap items-center justify-between gap-2 p-4">
            <span className="font-semibold">Worker (vérifications et rappels)</span>
            <WorkerChip worker={worker} />
          </li>
          {providers.map((provider) =>
            provider.checks ? (
              <li key={provider.code} className="flex flex-wrap items-center justify-between gap-2 p-4">
                <span>
                  <span className="font-semibold">{provider.label}</span>
                  <span className="text-sm text-muted-foreground">
                    {" "}
                    · {plural(provider.accounts, "service")} suivi{provider.accounts > 1 ? "s" : ""}
                  </span>
                </span>
                <HealthChip health={provider.checks.health} />
              </li>
            ) : null,
          )}
        </ul>
        {counts.alerts24.length > 0 ? (
          <p className="text-sm text-muted-foreground">
            Alertes en 24 h :{" "}
            {counts.alerts24
              .slice(0, 5)
              .map((alert) => `${alertLabel(alert.key)} (${formatAdminDateTime(alert.at)})`)
              .join(" · ")}
            .
          </p>
        ) : null}
      </section>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-heading text-lg font-bold">{title}</h2>
      <dl className={metricGrid}>{children}</dl>
    </section>
  );
}

const LEVELS = {
  urgent: { icon: CircleAlert, className: "bg-late-bg text-late" },
  watch: { icon: TriangleAlert, className: "bg-soon-bg text-soon" },
  info: { icon: Info, className: "bg-muted text-foreground" },
} as const;

function Attention({ item, role }: { item: AttentionItem; role: StaffRole }) {
  const { icon: Icon, className } = LEVELS[item.level];
  const content = (
    <>
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <span className="min-w-0 flex-1">{item.text}</span>
    </>
  );
  const box = cn("flex items-start gap-2 rounded-card p-4 font-medium", className);
  if (!can(role, item.permission)) return <p className={box}>{content}</p>;
  return (
    <Link href={item.href} prefetch={false} className={cn(box, "outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50")}>
      {content}
      <ChevronRight aria-hidden className="mt-0.5 size-5 shrink-0" />
    </Link>
  );
}
