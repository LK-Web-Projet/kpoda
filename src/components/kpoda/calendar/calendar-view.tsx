"use client";

/**
 * Calendrier du mois (page « Calendrier ») : grille ou liste, filtre « Tout / Les miens / Mes proches »,
 * et le détail du jour touché, avec [Payer] ou [J'ai payé].
 *
 * Tout est déjà calculé par le serveur (src/core/calendar.ts) : ici, seulement le choix de la vue,
 * du filtre et du jour, sans rechargement. Chaque état garde sa couleur, son icône et son mot (charte).
 */
import { CreditCard } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CategoryGlyph, CategoryIcon } from "@/components/kpoda/category-icon";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { StatusBadge } from "@/components/kpoda/status-badge";
import { buttonVariants } from "@/components/ui/button";
import type { CalendarEntry } from "@/core/calendar";
import type { DueDisplayStatus } from "@/core/due-display";
import { formatAmount } from "@/core/format/money";
import { cn } from "@/lib/utils";
import { markDuePaidAction } from "@/server/actions/services";

const WEEKDAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"] as const;
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"] as const;

type View = "mois" | "liste";
type Who = "tout" | "miens" | "proches";

const pad = (n: number) => String(n).padStart(2, "0");
const dateOf = (day: string) => new Date(`${day}T00:00:00Z`);
const weekdayOf = (day: string) => (dateOf(day).getUTCDay() + 6) % 7;
const addDays = (day: string, n: number) => new Date(dateOf(day).getTime() + n * 86_400_000).toISOString().slice(0, 10);
/** « mardi 15 décembre » */
const dayLabel = (day: string) => `${WEEKDAYS[weekdayOf(day)]} ${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
const fcfa = (n: number) => `${formatAmount(n)} FCFA`;

/** Ordre de gravité pour colorer une case : le pire état du jour. */
const WORST: readonly DueDisplayStatus[] = ["late", "expired", "soon", "due", "unavailable", "settled"];
const CELL: Record<DueDisplayStatus, string> = {
  late: "bg-late-bg/70",
  expired: "bg-late-bg/70",
  soon: "bg-soon-bg/70",
  due: "bg-brand-50/70 dark:bg-brand-50/10",
  unavailable: "bg-muted",
  settled: "bg-ok-bg/60",
};
const CHIP: Record<DueDisplayStatus, string> = {
  late: "bg-late-bg text-late",
  expired: "bg-late-bg text-late",
  soon: "bg-soon-bg text-soon",
  due: "bg-brand-50 text-brand-800",
  unavailable: "bg-muted text-muted-foreground",
  settled: "bg-ok-bg text-ok",
};

const estimated = (e: CalendarEntry) => e.certainty === "estimated";
const amountText = (e: CalendarEntry) => (e.amount === null ? "Montant à définir" : `${estimated(e) ? "≈ " : ""}${fcfa(e.amount)}`);
const openSum = (list: readonly CalendarEntry[]) => list.reduce((n, e) => n + (e.status === "settled" ? 0 : (e.amount ?? 0)), 0);
/** Totaux de la liste : vos services seulement, comme le bandeau. */
const ownSum = (list: readonly CalendarEntry[]) => openSum(list.filter((e) => !e.shared));

export function CalendarView({
  entries,
  month,
  today,
  hasShared,
}: {
  entries: readonly CalendarEntry[];
  /** « 2026-12 » */
  month: string;
  today: string;
  hasShared: boolean;
}) {
  const [view, setView] = useState<View>("mois");
  const [who, setWho] = useState<Who>("tout");
  const inMonth = today.startsWith(month);
  const [selected, setSelected] = useState(() => (inMonth ? today : (entries[0]?.date ?? `${month}-01`)));

  const shown = useMemo(() => entries.filter((e) => who === "tout" || (who === "proches") === e.shared), [entries, who]);
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEntry[]>();
    for (const e of shown) map.set(e.date, [...(map.get(e.date) ?? []), e]);
    return map;
  }, [shown]);

  const first = `${month}-01`;
  const length = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const last = `${month}-${pad(length)}`;
  const weeks: string[] = [];
  for (let start = addDays(first, -weekdayOf(first)); start <= last; start = addDays(start, 7)) weeks.push(start);
  const dayItems = byDay.get(selected) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented label="Affichage" value={view} onChange={setView} options={[["mois", "Mois"], ["liste", "Liste"]]} />
        {hasShared ? (
          <Segmented label="Services montrés" value={who} onChange={setWho} options={[["tout", "Tout"], ["miens", "Les miens"], ["proches", "Mes proches"]]} />
        ) : null}
      </div>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="min-w-0 lg:flex-[2]">
          {view === "mois" ? (
            <section aria-label="Mois" className="rounded-card bg-card p-2 ring-1 ring-border sm:p-3">
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5" role="presentation">
                {WEEKDAYS.map((d) => (
                  <span key={d} aria-hidden className="pt-1 pb-1.5 text-center text-sm font-semibold text-muted-foreground capitalize">
                    {d.slice(0, 3)}
                  </span>
                ))}
                {weeks.flatMap((start) =>
                  Array.from({ length: 7 }, (_, i) => {
                    const day = addDays(start, i);
                    if (day < first || day > last) return <span key={day} aria-hidden />;
                    const items = byDay.get(day) ?? [];
                    return (
                      <DayCell key={day} day={day} items={items} today={day === today} selected={day === selected} onSelect={() => setSelected(day)} />
                    );
                  }),
                )}
              </div>
              <Legend />
            </section>
          ) : (
            <ListView weeks={weeks} first={first} last={last} items={shown} />
          )}
        </div>

        {view === "mois" ? (
          <section aria-labelledby="jour-choisi" aria-live="polite" className="flex min-w-0 flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border lg:flex-1">
            <h2 id="jour-choisi" className="font-heading text-xl font-bold first-letter:uppercase">
              {dayLabel(selected)}
            </h2>
            {dayItems.length > 0 ? (
              <ul className="flex flex-col gap-3">
                {dayItems.map((e) => (
                  <li key={e.key}>
                    <EntryRow entry={e} withActions />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-base text-muted-foreground">Aucune échéance ce jour-là. Touchez un jour avec une icône.</p>
            )}
            <p className="border-t border-border pt-3 text-sm text-muted-foreground">
              Une date estimée (≈) vient de vos mois précédents : elle devient sûre dès que la facture paraît.
              {hasShared ? " Les services de vos proches sont bordés d'un trait et ne comptent pas dans vos totaux." : null}
            </p>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: ReadonlyArray<readonly [T, string]>;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex gap-1 rounded-control bg-muted p-1">
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "min-h-11 rounded-[calc(var(--radius-control)-4px)] px-3.5 text-base font-semibold outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
            value === v ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function DayCell({
  day,
  items,
  today,
  selected,
  onSelect,
}: {
  day: string;
  items: readonly CalendarEntry[];
  today: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const sure = items.filter((e) => !estimated(e));
  const worst = WORST.find((s) => sure.some((e) => e.status === s));
  const onlyEstimated = items.length > 0 && sure.length === 0;
  const total = openSum(items);
  const label = [
    dayLabel(day),
    today ? "aujourd'hui" : null,
    items.length === 0 ? "aucune échéance" : items.map((e) => `${e.name}, ${amountText(e)}, ${estimated(e) ? "date estimée" : statusWord(e)}`).join(" ; "),
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={label}
      onClick={onSelect}
      className={cn(
        "flex min-h-14 min-w-0 flex-col items-start gap-1 rounded-[10px] border-2 p-1 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-24 sm:p-1.5",
        worst ? CELL[worst] : "bg-transparent",
        selected ? "border-primary" : onlyEstimated ? "border-dashed border-border" : "border-transparent hover:border-border",
      )}
    >
      <span
        className={cn(
          "inline-flex size-6 items-center justify-center rounded-full text-sm font-bold tabular-nums",
          today && "bg-primary text-primary-foreground",
        )}
      >
        {Number(day.slice(8, 10))}
      </span>
      {items.length > 0 ? (
        <span className="flex w-full flex-wrap gap-0.5">
          {/* Sur un petit téléphone, une case ne tient qu'une icône par ligne : une icône, puis « +n ». */}
          {items.slice(0, 3).map((e, i) => (
            <Chip key={e.key} entry={e} className={i > 0 ? "hidden sm:inline-flex" : undefined} />
          ))}
          {items.length > 1 ? <span className="text-xs leading-[18px] font-bold text-muted-foreground sm:hidden">+{items.length - 1}</span> : null}
          {items.length > 3 ? <span className="hidden text-xs font-bold text-muted-foreground sm:inline">+{items.length - 3}</span> : null}
        </span>
      ) : null}
      {total > 0 ? <span className="hidden text-xs font-bold tabular-nums text-foreground/80 sm:block">{formatAmount(total)}&nbsp;F</span> : null}
    </button>
  );
}

function Chip({ entry, className }: { entry: CalendarEntry; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-[18px] items-center justify-center rounded-[5px]",
        estimated(entry) ? "border border-dashed border-muted-foreground bg-card text-muted-foreground" : CHIP[entry.status],
        entry.shared && !estimated(entry) && "ring-1 ring-primary/60",
        className,
      )}
    >
      <CategoryGlyph category={entry.category} providerCode={entry.providerCode} className="size-3" />
    </span>
  );
}

const statusWord = (e: CalendarEntry) =>
  ({ late: "en retard", expired: "expiré", soon: "bientôt", due: "à payer", unavailable: "à vérifier", settled: "réglée" })[e.status];

function EntryRow({ entry: e, withActions, withDate }: { entry: CalendarEntry; withActions?: boolean; withDate?: boolean }) {
  const href = e.dueId ? `/echeances/${e.dueId}` : `/services/${e.followId}`;
  const sub = [
    withDate ? dayLabel(e.date) : null,
    e.shared ? `Partagé par ${e.ownerName ?? "un proche"}` : e.name === e.providerLabel ? null : e.providerLabel,
    e.certainty === "estimated" ? "date estimée" : e.certainty === "planned" ? "prévue" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-control p-3",
        estimated(e) ? "border border-dashed border-border" : e.shared ? "border border-primary/40" : "bg-muted/50",
      )}
    >
      <div className="flex items-start gap-3">
        <CategoryIcon category={e.category} providerCode={e.providerCode} size="sm" />
        <div className="min-w-0 flex-1">
          <Link href={href} className="block truncate text-base font-semibold underline-offset-4 hover:underline">
            {e.name}
          </Link>
          {sub ? <p className="text-sm text-muted-foreground first-letter:uppercase">{sub}</p> : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className="text-base font-bold tabular-nums">{amountText(e)}</span>
          {estimated(e) ? (
            <span className="rounded-full border border-dashed border-muted-foreground px-2.5 py-0.5 text-sm font-semibold text-muted-foreground">Estimée</span>
          ) : (
            <StatusBadge status={e.status} />
          )}
        </div>
      </div>
      {withActions && e.action === "paid" && e.dueId ? (
        <ActionForm action={markDuePaidAction} hidden={{ dueId: e.dueId }} className="items-end">
          <SubmitButton size="sm" variant="secondary" pendingLabel="Un instant…">
            J&apos;ai payé
          </SubmitButton>
        </ActionForm>
      ) : null}
      {withActions && e.action === "pay" ? (
        <Link href={`/services/${e.followId}#payer`} className={buttonVariants({ size: "sm", className: "self-end" })}>
          <CreditCard aria-hidden />
          Payer
        </Link>
      ) : null}
    </div>
  );
}

function ListView({ weeks, first, last, items }: { weeks: readonly string[]; first: string; last: string; items: readonly CalendarEntry[] }) {
  const groups = weeks
    .map((start) => {
      const end = addDays(start, 6);
      const list = items.filter((e) => e.date >= start && e.date <= end);
      const from = start < first ? first : start;
      return { start, title: `Semaine du ${Number(from.slice(8, 10))} ${MONTHS[Number(from.slice(5, 7)) - 1]}`, list, end: end > last ? last : end };
    })
    .filter((g) => g.list.length > 0);
  if (groups.length === 0) {
    return <p className="rounded-card bg-card p-6 text-center text-base text-muted-foreground ring-1 ring-border">Aucune échéance ce mois-ci.</p>;
  }
  return (
    <div className="flex flex-col gap-5">
      {groups.map((g) => (
        <section key={g.start} aria-label={g.title} className="flex flex-col gap-2">
          <h2 className="flex items-baseline justify-between gap-3 font-heading text-lg font-bold">
            <span>{g.title}</span>
            {ownSum(g.list) > 0 ? <span className="text-base tabular-nums text-muted-foreground">{fcfa(ownSum(g.list))} à vous</span> : null}
          </h2>
          <ul className="flex flex-col gap-2">
            {g.list.map((e) => (
              <li key={e.key} className="rounded-control bg-card ring-1 ring-border">
                <EntryRow entry={e} withActions withDate />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Legend() {
  const items: ReadonlyArray<[string, string]> = [
    ["bg-late-bg border-late", "En retard"],
    ["bg-soon-bg border-soon", "Dans 3 jours ou moins"],
    ["bg-brand-50 border-primary", "À payer"],
    ["bg-ok-bg border-ok", "Réglée"],
    ["bg-card border-dashed border-muted-foreground", "Date estimée"],
  ];
  return (
    <ul aria-label="Légende" className="flex flex-wrap gap-x-4 gap-y-1.5 px-1 pt-3 pb-1 text-sm text-muted-foreground">
      {items.map(([swatch, text]) => (
        <li key={text} className="inline-flex items-center gap-1.5">
          <span aria-hidden className={cn("size-3.5 rounded-[4px] border-[1.5px]", swatch)} />
          {text}
        </li>
      ))}
    </ul>
  );
}
