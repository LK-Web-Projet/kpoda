import { BellRing, Headset, Settings, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CategoryIcon } from "@/components/kpoda/category-icon";
import { NotificationsSeen } from "@/components/kpoda/notification-bell-link";
import { Skeleton } from "@/components/ui/skeleton";
import { calendarDaysFrom, formatDayMonth, formatTime } from "@/core/format";
import { getProfile } from "@/core/profile";
import { type InboxItem, type InboxTone, listInbox } from "@/core/use-cases";
import { cn } from "@/lib/utils";
import { requireMember } from "@/server/auth/session";
import { profileDeps, serviceDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Notifications" };

/** La cloche (documentation/idéé.md, section 12.2) : ce qui est arrivé ces 30 derniers jours. */
export default function Page() {
  return (
    <div className="flex flex-col gap-5 py-2">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-bold">Notifications</h1>
        <Link
          href="/parametres/rappels"
          className="inline-flex min-h-12 items-center gap-2 text-base font-semibold text-primary underline-offset-4 hover:underline"
        >
          <Settings aria-hidden className="size-5" />
          Choisir
          <span className="sr-only"> ce que je reçois</span>
        </Link>
      </div>
      <Suspense fallback={<ListSkeleton />}>
        <Inbox />
      </Suspense>
    </div>
  );
}

const TONES: Record<InboxTone, string> = { late: "text-late", soon: "text-soon", ok: "text-ok", info: "text-muted-foreground" };
const TARGETS = { offer: "/accueil", contacts: "/destinataires", support: "/aide#demandes" } as const;

async function Inbox() {
  const session = await requireMember();
  const { notifications } = await getProfile(profileDeps(), session.userId);
  const { items, now } = await listInbox(serviceDeps(), { userId: session.userId, preferences: notifications });

  return (
    <>
      {items.length === 0 ? (
        <section className="flex flex-col items-center gap-3 rounded-card bg-card p-6 text-center ring-1 ring-border">
          <BellRing aria-hidden className="size-10 text-primary" />
          <p className="text-lg font-semibold">Rien de nouveau pour le moment</p>
          <p className="text-base text-muted-foreground">
            Nouvelle facture, date limite qui approche, facture réglée, réponse d&apos;un proche ou du service client : tout s&apos;affichera ici.
          </p>
        </section>
      ) : (
        groupByDay(items, now).map(({ title, items: group }) => (
          <section key={title} aria-label={title} className="flex flex-col gap-2">
            <h2 className="text-base font-semibold text-muted-foreground">{title}</h2>
            <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-card bg-card ring-1 ring-border">
              {group.map((item) => (
                <li key={item.id}>
                  <Row item={item} now={now} />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      <NotificationsSeen upTo={now.getTime()} />
    </>
  );
}

function Row({ item, now }: { item: InboxItem; now: Date }) {
  const { target } = item;
  const Icon = target.kind === "support" ? Headset : Users;
  const look = cn("flex min-h-16 items-start gap-3 p-4", item.unread && "bg-accent/40");
  const content = (
    <>
      {item.service ? (
        <CategoryIcon category={item.service.category} providerCode={item.service.providerCode} size="sm" />
      ) : (
        <span aria-hidden className="inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-accent text-accent-foreground">
          <Icon className="size-[18px]" />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline justify-between gap-3">
          <span className={cn("min-w-0 text-base break-words", item.unread ? "font-bold" : "font-semibold")}>{item.title}</span>
          {item.at ? (
            <time dateTime={item.at.toISOString()} className="shrink-0 text-sm text-muted-foreground">
              {calendarDaysFrom(now, item.at) >= -1 ? formatTime(item.at) : formatDayMonth(item.at)}
            </time>
          ) : null}
        </span>
        <span className={cn("text-base", TONES[item.tone], item.tone !== "info" && "font-medium")}>{item.text}</span>
        {item.note ? <span className="text-sm text-muted-foreground">{item.note}</span> : null}
      </span>
      {item.unread ? (
        <span className="mt-2 size-2.5 shrink-0 rounded-full bg-primary">
          <span className="sr-only">Nouveau</span>
        </span>
      ) : null}
    </>
  );
  // Simple information : rien à ouvrir.
  if (target.kind === "none") return <div className={look}>{content}</div>;
  return (
    <Link
      href={target.kind === "due" ? `/echeances/${target.dueId}` : TARGETS[target.kind]}
      className={cn(look, "outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset")}
    >
      {content}
    </Link>
  );
}

const GROUPS = ["À répondre", "Aujourd'hui", "Hier", "Cette semaine", "Plus ancien"] as const;

function groupByDay(items: readonly InboxItem[], now: Date) {
  const indexOf = ({ at }: InboxItem) => {
    if (at === null) return 0;
    const days = calendarDaysFrom(now, at);
    return days >= 0 ? 1 : days === -1 ? 2 : days >= -7 ? 3 : 4;
  };
  return GROUPS.map((title, i) => ({ title, items: items.filter((item) => indexOf(item) === i) })).filter((g) => g.items.length > 0);
}

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label="Chargement">
      <Skeleton className="h-20 w-full rounded-card" />
      <Skeleton className="h-20 w-full rounded-card" />
      <Skeleton className="h-20 w-full rounded-card" />
    </div>
  );
}
