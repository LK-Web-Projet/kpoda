/**
 * Calendrier des échéances : un mois, jour par jour (page « Calendrier », bot, agenda du téléphone).
 *
 * Trois sortes de dates, toujours dites à la personne :
 *   - confirmed : une vraie échéance (facture parue, échéance créée, réabonnement) ;
 *   - planned   : une échéance saisie à la main qui revient (loyer, scolarité…), pas encore créée
 *                 (elles ne le sont que 7 jours avant) : date et montant donnés par la personne ;
 *   - estimated : la prochaine facture SBEE, SONEB ou le prochain réabonnement, devinés à partir des
 *                 mois précédents (jour habituel, montant habituel). Affichés « ≈ », en pointillés ;
 *                 remplacés par la vraie facture dès qu'elle paraît.
 *
 * Les dates d'échéance sont des JOURS (minuit UTC du jour) ; « aujourd'hui » est le jour au Bénin.
 * Calcul pur, sans base : la lecture des services est dans use-cases/calendar.ts.
 */
import { dueDisplayStatus, type DueDisplayStatus } from "./due-display";
import { type ManualScheduleInput, manualExternalId, MAX_RECURRING_DAY, nextOccurrence } from "./engines/manual";
import type { SubscriptionInfo } from "./engines/subscription";
import type { LocalDue } from "./engines/types";
import { DEFAULT_TIMEZONE, localParts } from "./format/date";
import type { ProviderCategory, ProviderDefinition } from "./providers/contract";

export type Certainty = "confirmed" | "planned" | "estimated";

/** Un service, tel que le calendrier a besoin de le lire. */
export type CalendarSource = {
  readonly followId: string;
  readonly name: string;
  readonly providerLabel: string;
  readonly providerCode: string;
  readonly category: ProviderCategory;
  readonly kind: ProviderDefinition["kind"];
  /** Service d'un proche (lecture seule) : son prénom, ou null s'il est inconnu. */
  readonly shared: { readonly ownerName: string | null } | null;
  /** Le fournisseur a un site de paiement. */
  readonly payable: boolean;
  readonly providerUnavailable: boolean;
  readonly dues: readonly LocalDue[];
  readonly schedule: ManualScheduleInput | null;
  readonly subscription: SubscriptionInfo | null;
};

export type CalendarEntry = {
  /** Clé stable : l'échéance, ou le service et le jour pour une date à venir. */
  readonly key: string;
  readonly followId: string;
  /** Échéance réelle (confirmed) ; null pour une date prévue ou estimée. */
  readonly dueId: string | null;
  readonly name: string;
  readonly providerLabel: string;
  readonly providerCode: string;
  readonly category: ProviderCategory;
  /** Jour, « AAAA-MM-JJ ». */
  readonly date: string;
  /** Reste à payer (échéance ouverte), montant (réglée, prévue, estimée), ou null s'il est inconnu. */
  readonly amount: number | null;
  readonly status: DueDisplayStatus;
  readonly certainty: Certainty;
  readonly shared: boolean;
  readonly ownerName: string | null;
  /** pay : lien vers le site du fournisseur ; paid : « J'ai payé » (échéance à soi, saisie à la main). */
  readonly action: "pay" | "paid" | null;
};

export type CalendarWeek = {
  /** Lundi de la semaine, « AAAA-MM-JJ » (peut être dans le mois précédent). */
  readonly start: string;
  /** À payer cette semaine, à vous (dates estimées comprises), dans le mois. */
  readonly total: number;
};

export type CalendarSummary = {
  /** Reste à payer ce mois, à vous : échéances réelles et prévues, hors réglées. */
  readonly toPay: number;
  /** En plus, à vous : montant des dates estimées (≈). */
  readonly estimated: number;
  readonly openCount: number;
  readonly lateCount: number;
  /** Déjà réglé ce mois, à vous. */
  readonly paid: number;
  readonly weeks: readonly CalendarWeek[];
  /** Index de la semaine la plus chargée, ou null si rien à payer. */
  readonly busiest: number | null;
};

/** Mois repéré par un entier : année × 12 + (mois − 1). */
export type MonthIndex = number;

/** Jusqu'où le calendrier montre le passé et l'avenir, en mois. */
export const CALENDAR_RANGE_MONTHS = 12;
/** Les factures estimées ne vont pas plus loin que ce nombre de mois après le mois en cours. */
export const ESTIMATE_MONTHS = 3;

const MONTH_KEY = /^(\d{4})-(0[1-9]|1[0-2])$/;
const pad = (n: number) => String(n).padStart(2, "0");

export const monthIndex = (year: number, month: number): MonthIndex => year * 12 + (month - 1);
export const monthKey = (m: MonthIndex) => `${Math.floor(m / 12)}-${pad((m % 12) + 1)}`;

/** « 2026-12 » → index ; null si le texte n'est pas un mois valide. */
export function parseMonthKey(value: unknown): MonthIndex | null {
  if (typeof value !== "string") return null;
  const m = MONTH_KEY.exec(value);
  return m ? monthIndex(Number(m[1]), Number(m[2])) : null;
}

export const daysInMonth = (m: MonthIndex) => new Date(Date.UTC(Math.floor(m / 12), (m % 12) + 1, 0)).getUTCDate();
const dayKey = (m: MonthIndex, day: number) => `${monthKey(m)}-${pad(day)}`;
/** Jour d'une date d'échéance (minuit UTC). */
const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const monthOfDay = (day: string): MonthIndex => monthIndex(Number(day.slice(0, 4)), Number(day.slice(5, 7)));
const dateOfDay = (day: string) => new Date(`${day}T00:00:00Z`);
const addDays = (day: string, n: number) => isoDay(new Date(dateOfDay(day).getTime() + n * 86_400_000));

/** Lundi = 0 … dimanche = 6. */
export const weekdayOf = (day: string) => (dateOfDay(day).getUTCDay() + 6) % 7;

/** Aujourd'hui au Bénin, « AAAA-MM-JJ ». */
export function todayKey(now: Date, timeZone = DEFAULT_TIMEZONE): string {
  const p = localParts(now, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

type Window = { readonly from: string; readonly to: string; readonly today: string; readonly now: Date; readonly timeZone: string };

function base(src: CalendarSource) {
  return {
    followId: src.followId,
    name: src.name,
    providerLabel: src.providerLabel,
    providerCode: src.providerCode,
    category: src.category,
    shared: src.shared !== null,
    ownerName: src.shared?.ownerName ?? null,
  };
}

/** Une date à venir (prévue ou estimée) : « Bientôt » à 3 jours ou moins, sinon « À payer ». */
function upcoming(src: CalendarSource, day: string, amount: number | null, certainty: Exclude<Certainty, "confirmed">, w: Window): CalendarEntry {
  return {
    ...base(src),
    key: `${certainty}:${src.followId}:${day}`,
    dueId: null,
    date: day,
    amount,
    status: dueDisplayStatus({ status: "OPEN", dueDate: dateOfDay(day) }, w.now, { timeZone: w.timeZone }),
    certainty,
    action: null,
  };
}

function confirmedEntries(src: CalendarSource, w: Window): CalendarEntry[] {
  const out: CalendarEntry[] = [];
  for (const due of src.dues) {
    if (!due.dueDate || due.status === "CANCELLED") continue;
    const day = isoDay(due.dueDate);
    if (day < w.from || day > w.to) continue;
    const open = due.status === "OPEN" || due.status === "PARTIAL";
    const status = dueDisplayStatus({ status: due.status, dueDate: due.dueDate }, w.now, {
      providerUnavailable: src.providerUnavailable,
      timeZone: w.timeZone,
    });
    out.push({
      ...base(src),
      key: `due:${due.id}`,
      dueId: due.id,
      date: day,
      amount: open ? (due.balance ?? due.amount) : due.amount,
      status,
      certainty: "confirmed",
      // « J'ai payé » règle l'échéance pour tous ceux qui la suivent : jamais sur le service d'un proche.
      action: !open ? null : src.kind === "MANUAL" ? (src.shared ? null : "paid") : src.payable ? "pay" : null,
    });
  }
  return out;
}

/** Loyer, scolarité… qui reviennent : les dates après celles déjà créées. */
function plannedEntries(src: CalendarSource, w: Window): CalendarEntry[] {
  const schedule = src.schedule;
  if (!schedule) return [];
  const existing = new Set(src.dues.map((d) => d.externalId));
  const out: CalendarEntry[] = [];
  let next: Date | null = schedule.nextDueDate;
  for (let i = 0; i < 400 && next; i += 1) {
    if (schedule.endsAt && next.getTime() > schedule.endsAt.getTime()) break;
    const day = isoDay(next);
    if (day > w.to) break;
    if (day >= w.from && day >= w.today && !existing.has(manualExternalId(next))) out.push(upcoming(src, day, schedule.amount, "planned", w));
    next = nextOccurrence(next, schedule.frequency, schedule.dayOfMonth);
  }
  return out;
}

/** Mois suivants : un jour du mois `day`, pour chaque mois de `after + 1` à la limite, sans facture connue. */
function monthlyEstimates(src: CalendarSource, after: MonthIndex, day: number, amount: number | null, known: ReadonlySet<MonthIndex>, w: Window) {
  const out: CalendarEntry[] = [];
  const last = Math.min(monthOfDay(w.to), monthOfDay(w.today) + ESTIMATE_MONTHS);
  for (let m = Math.max(after + 1, monthOfDay(w.from)); m <= last; m += 1) {
    if (known.has(m)) continue;
    const date = dayKey(m, Math.min(day, daysInMonth(m)));
    if (date < w.today || date < w.from || date > w.to) continue;
    out.push(upcoming(src, date, amount, "estimated", w));
  }
  return out;
}

/** SBEE, SONEB : prochaine facture, d'après les précédentes (au moins deux, sur deux mois différents). */
function estimatedBills(src: CalendarSource, w: Window): CalendarEntry[] {
  if (src.kind !== "BILLS") return [];
  const dated = src.dues.filter((d) => d.dueDate && d.status !== "CANCELLED").sort((a, b) => a.dueDate!.getTime() - b.dueDate!.getTime());
  const recent = dated.slice(-6);
  const months = new Set(dated.map((d) => monthOfDay(isoDay(d.dueDate!))));
  if (recent.length < 2 || new Set(recent.map((d) => monthOfDay(isoDay(d.dueDate!)))).size < 2) return [];
  const lastMonth = monthOfDay(isoDay(dated.at(-1)!.dueDate!));
  // Plus aucune facture depuis 3 mois : le compteur ne sert peut-être plus, on ne devine rien.
  if (monthOfDay(w.today) - lastMonth > ESTIMATE_MONTHS) return [];
  const day = Math.min(Math.round(median(recent.map((d) => d.dueDate!.getUTCDate()))), MAX_RECURRING_DAY);
  const amounts = dated.flatMap((d) => (d.amount === null ? [] : [d.amount])).slice(-3);
  const amount = amounts.length > 0 ? Math.round(median(amounts)) : null;
  return monthlyEstimates(src, lastMonth, day, amount, months, w);
}

/** Abonnement (CanalBox) : la fin connue, puis un réabonnement par mois au prix de la formule. */
function subscriptionEntries(src: CalendarSource, w: Window): CalendarEntry[] {
  const sub = src.subscription;
  if (src.kind !== "SUBSCRIPTION" || !sub) return [];
  const end = todayKey(sub.expiresAt, w.timeZone);
  if (end < w.today) return [];
  const out: CalendarEntry[] = [];
  // Le réabonnement déjà créé (à ±3 jours de la fin) tient lieu de date prévue.
  const covered = src.dues.some((d) => d.dueDate && d.status !== "CANCELLED" && Math.abs(dateOfDay(isoDay(d.dueDate)).getTime() - dateOfDay(end).getTime()) <= 3 * 86_400_000);
  if (!covered && end >= w.from && end <= w.to) out.push(upcoming(src, end, sub.amount, "planned", w));
  const known = new Set(src.dues.filter((d) => d.dueDate && d.status !== "CANCELLED").map((d) => monthOfDay(isoDay(d.dueDate!))));
  known.add(monthOfDay(end));
  out.push(...monthlyEstimates(src, monthOfDay(end), Number(end.slice(8, 10)), sub.amount, known, w));
  return out;
}

/** Toutes les dates du mois, triées par jour, puis vos services avant ceux de vos proches, puis par nom. */
export function calendarEntries(sources: readonly CalendarSource[], options: { month: MonthIndex; now: Date; timeZone?: string }): CalendarEntry[] {
  const timeZone = options.timeZone ?? DEFAULT_TIMEZONE;
  const w: Window = {
    from: dayKey(options.month, 1),
    to: dayKey(options.month, daysInMonth(options.month)),
    today: todayKey(options.now, timeZone),
    now: options.now,
    timeZone,
  };
  return sources
    .flatMap((src) => [...confirmedEntries(src, w), ...plannedEntries(src, w), ...estimatedBills(src, w), ...subscriptionEntries(src, w)])
    .sort((a, b) => a.date.localeCompare(b.date) || Number(a.shared) - Number(b.shared) || a.name.localeCompare(b.name, "fr"));
}

const isLate = (e: CalendarEntry) => e.status === "late" || e.status === "expired";

/** Bandeau du mois : seulement vos services (ceux de vos proches ne comptent jamais dans vos totaux). */
export function calendarSummary(entries: readonly CalendarEntry[], month: MonthIndex): CalendarSummary {
  const mine = entries.filter((e) => !e.shared);
  const open = mine.filter((e) => e.status !== "settled");
  const sum = (list: readonly CalendarEntry[]) => list.reduce((n, e) => n + (e.amount ?? 0), 0);

  const first = dayKey(month, 1);
  const last = dayKey(month, daysInMonth(month));
  const weeks: CalendarWeek[] = [];
  for (let start = addDays(first, -weekdayOf(first)); start <= last; start = addDays(start, 7)) {
    const end = addDays(start, 6);
    weeks.push({ start, total: sum(open.filter((e) => e.date >= start && e.date <= end)) });
  }
  const max = Math.max(0, ...weeks.map((wk) => wk.total));
  return {
    toPay: sum(open.filter((e) => e.certainty !== "estimated")),
    estimated: sum(open.filter((e) => e.certainty === "estimated")),
    openCount: open.length,
    lateCount: open.filter(isLate).length,
    paid: sum(mine.filter((e) => e.status === "settled")),
    weeks,
    busiest: max > 0 ? weeks.findIndex((wk) => wk.total === max) : null,
  };
}
