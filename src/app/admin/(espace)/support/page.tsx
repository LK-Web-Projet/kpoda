import { ChevronRight, MessageSquareText, RefreshCw } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Chip, TICKET_CHANNELS, TICKET_PRIORITY } from "@/components/kpoda/admin/customer-bits";
import { formatAdminDateTime, formatDuration } from "@/components/kpoda/admin/format";
import { buttonVariants } from "@/components/ui/button";
import { categoryLabel, getInbox, INBOX_LIMIT, type InboxItem, type InboxView } from "@/core/support";
import { cn } from "@/lib/utils";
import { requireStaff } from "@/server/staff/session";
import { supportDeps } from "@/server/support/deps";

export const metadata: Metadata = { title: "Back-office · Service client" };

const VIEWS: ReadonlyArray<{ view: InboxView; param: string; label: string; empty: string }> = [
  { view: "open", param: "a-traiter", label: "À traiter", empty: "Aucun client n'attend de réponse. 👏" },
  { view: "mine", param: "mes-demandes", label: "Les miennes", empty: "Aucune demande en cours ne vous est attribuée." },
  { view: "pending", param: "en-attente", label: "En attente du client", empty: "Aucune demande en attente du client." },
  { view: "resolved", param: "terminees", label: "Terminées", empty: "Aucune demande terminée." },
];

/** Boîte de réception : les clients qui attendent d'abord, les urgences en tête. */
export default async function Page({ searchParams }: PageProps<"/admin/support">) {
  const { staff } = await requireStaff("support.inbox");
  const param = (await searchParams).vue;
  const current = VIEWS.find((v) => v.param === param) ?? VIEWS[0]!;
  const now = new Date();
  const { items, counts, metrics } = await getInbox(supportDeps(), { id: staff.id, role: staff.role }, { view: current.view });
  const countOf: Partial<Record<InboxView, number>> = counts;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-3xl font-extrabold">Service client</h1>
          <p className="text-base text-muted-foreground">Les demandes de la page Aide et de WhatsApp.</p>
        </div>
        <div className="flex gap-2">
          <Link href="/admin/support/reponses" className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <MessageSquareText aria-hidden />
            Réponses types
          </Link>
          <Link href={`/admin/support?vue=${current.param}`} prefetch={false} className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <RefreshCw aria-hidden />
            Actualiser
          </Link>
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Demandes reçues" value={String(metrics.received)} />
        <Metric label="Première réponse" value={metrics.firstResponseMinutes === null ? "—" : formatDuration(metrics.firstResponseMinutes)} />
        <Metric label="Durée jusqu'à la fin" value={metrics.resolutionMinutes === null ? "—" : formatDuration(metrics.resolutionMinutes)} />
        <Metric
          label="Clients satisfaits"
          value={metrics.satisfaction === null ? "—" : `${metrics.satisfaction} %`}
          detail={metrics.ratings > 0 ? `${metrics.ratings} avis` : undefined}
        />
      </dl>
      <p className="-mt-3 text-sm text-muted-foreground">
        Sur 30 jours ; durées médianes.
        {metrics.categories.length > 0
          ? ` Sujets : ${metrics.categories
              .slice(0, 4)
              .map((c) => `${categoryLabel(c.category)} (${c.count})`)
              .join(", ")}.`
          : ""}
      </p>

      <nav aria-label="Demandes" className="flex flex-wrap gap-2">
        {VIEWS.map(({ view, param: value, label }) => {
          const active = view === current.view;
          const count = countOf[view];
          return (
            <Link
              key={view}
              href={`/admin/support?vue=${value}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-[0.9375rem] font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted/40",
              )}
            >
              {label}
              {count ? <span className="tabular-nums opacity-80">{count}</span> : null}
            </Link>
          );
        })}
      </nav>

      {items.length === 0 ? (
        <p className="rounded-card border border-dashed border-border p-6 text-center text-muted-foreground">{current.empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
          {items.map((item) => (
            <li key={item.id}>
              <TicketLink item={item} now={now} />
            </li>
          ))}
        </ul>
      )}
      {items.length === INBOX_LIMIT ? <p className="text-sm text-muted-foreground">Seules les {INBOX_LIMIT} premières sont affichées.</p> : null}
    </div>
  );
}

function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-card border border-border bg-card p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-heading text-2xl font-extrabold tabular-nums">
        {value}
        {detail ? <span className="ml-2 text-sm font-normal text-muted-foreground">{detail}</span> : null}
      </dd>
    </div>
  );
}

function TicketLink({ item, now }: { item: InboxItem; now: Date }) {
  const priority = TICKET_PRIORITY[item.priority];
  return (
    <Link
      href={`/admin/support/${item.id}`}
      prefetch={false}
      className="flex items-center gap-3 p-4 outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {item.customerName ?? (item.userId ? "Sans prénom" : "Compte supprimé")}
          <span className="font-normal text-muted-foreground">· {categoryLabel(item.category)}</span>
          {item.priority !== "normal" ? <Chip tone={priority.tone}>{priority.label}</Chip> : null}
          {item.csat !== null ? <span title="Avis du client">{item.csat >= 4 ? "👍" : "👎"}</span> : null}
        </p>
        {item.preview ? <p className="truncate text-[0.9375rem] text-muted-foreground">{item.preview}</p> : null}
        <p className="text-sm text-muted-foreground">
          {TICKET_CHANNELS[item.channel] ?? item.channel} · {formatAdminDateTime(item.createdAt)} · {item.assigneeName ?? "non attribuée"}
        </p>
      </div>
      {item.status === "open" && item.waitingSince ? (
        <Chip tone="soon">{formatDuration(Math.floor((now.getTime() - item.waitingSince.getTime()) / 60_000))}</Chip>
      ) : null}
      <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
    </Link>
  );
}
