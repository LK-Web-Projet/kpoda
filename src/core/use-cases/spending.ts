/**
 * Statistiques de dépenses (page « Mes dépenses » et récap de chaque service) :
 * combien coûtent ses services, mois par mois, avec des filtres (un service ou tous, une période).
 *
 * - Une facture compte dans le mois qu'elle concerne : mois de consommation (SBEE, SONEB),
 *   sinon mois de sa date limite (loyer, réabonnement), sinon mois où Kpoda l'a vue.
 * - « Dépenses » = montant des factures du mois, réglées ou non ; la part encore à payer
 *   est donnée à part. Les échéances annulées ou expirées (abonnement non renouvelé) ne comptent pas.
 * - L'historique commence au premier suivi du compteur : SBEE et SONEB ne renvoient que les
 *   factures non payées. `since` dit d'où partent les données.
 * - Autorisation : seulement les services que la personne suit ; un autre identifiant donne
 *   NotFoundError, comme partout.
 */
import { track } from "../analytics";
import type { LocalDue } from "../engines/types";
import { DEFAULT_TIMEZONE, localParts } from "../format/date";
import type { ProviderCategory } from "../providers/contract";
import { dueTitle, requireReadableFollow, serviceName, serviceType } from "./services";
import { loadAccount } from "./sync";
import type { FollowRecord, ServiceDeps, Via } from "./types";

export const SPENDING_PERIODS = ["3m", "6m", "12m", "year"] as const;
export type SpendingPeriod = (typeof SPENDING_PERIODS)[number];
export const DEFAULT_SPENDING_PERIOD: SpendingPeriod = "6m";

export function isSpendingPeriod(value: unknown): value is SpendingPeriod {
  return typeof value === "string" && (SPENDING_PERIODS as readonly string[]).includes(value);
}

/** Délai de détection : un paiement vu par Kpoda à la vérification du lendemain reste « à temps ». */
const API_DETECTION_GRACE_DAYS = 1;
const DAY_MS = 86_400_000;

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"] as const;
const SHORT_MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."] as const;

/** Mois repéré par un entier : année × 12 + (mois − 1). */
type MonthIndex = number;
const monthIndexOf = (date: Date, timeZone: string): MonthIndex => {
  const p = localParts(date, timeZone);
  return p.year * 12 + (p.month - 1);
};
const yearOf = (m: MonthIndex) => Math.floor(m / 12);
const monthOf = (m: MonthIndex) => m % 12;
const monthKey = (m: MonthIndex) => `${yearOf(m)}-${String(monthOf(m) + 1).padStart(2, "0")}`;
const monthLabel = (m: MonthIndex) => `${MONTHS[monthOf(m)]} ${yearOf(m)}`;

/** Le mois qu'une facture concerne (voir l'en-tête). */
function billMonth(due: LocalDue, timeZone: string): MonthIndex {
  // periodStart et dueDate sont des jours (minuit UTC) : lus en UTC pour ne pas glisser de mois.
  const day = due.periodStart ?? due.dueDate;
  if (day) return day.getUTCFullYear() * 12 + day.getUTCMonth();
  return monthIndexOf(due.firstSeenAt, timeZone);
}

const counts = (due: LocalDue) => due.status !== "CANCELLED" && due.status !== "EXPIRED" && due.amount !== null;
const billed = (due: LocalDue) => due.amount ?? 0;
const unpaid = (due: LocalDue) => (due.status === "OPEN" || due.status === "PARTIAL" ? (due.balance ?? due.amount ?? 0) : 0);

export function periodMonths(period: SpendingPeriod, now: Date, timeZone = DEFAULT_TIMEZONE): { from: MonthIndex; to: MonthIndex } {
  const to = monthIndexOf(now, timeZone);
  switch (period) {
    case "3m":
      return { from: to - 2, to };
    case "6m":
      return { from: to - 5, to };
    case "12m":
      return { from: to - 11, to };
    case "year":
      return { from: yearOf(to) * 12, to };
  }
}

export function periodLabel(period: SpendingPeriod, now: Date, timeZone = DEFAULT_TIMEZONE): string {
  if (period === "year") return `Depuis janvier ${yearOf(monthIndexOf(now, timeZone))}`;
  return { "3m": "3 derniers mois", "6m": "6 derniers mois", "12m": "12 derniers mois" }[period];
}

/** Libellé court du bouton de filtre. */
export function periodChipLabel(period: SpendingPeriod, now: Date, timeZone = DEFAULT_TIMEZONE): string {
  if (period === "year") return String(yearOf(monthIndexOf(now, timeZone)));
  return { "3m": "3 mois", "6m": "6 mois", "12m": "12 mois" }[period];
}

export type SpendingMonth = {
  /** « 2026-11 » */
  readonly key: string;
  /** « nov. » (axe) */
  readonly label: string;
  /** « novembre 2026 » (bulle, tableau) */
  readonly fullLabel: string;
  readonly total: number;
  readonly bills: number;
};

export type SpendingService = {
  readonly followId: string;
  readonly name: string;
  readonly providerLabel: string;
  readonly providerCode: string;
  readonly category: ProviderCategory;
  readonly total: number;
  /** Part des dépenses de la période, entre 0 et 1. */
  readonly share: number;
  readonly bills: number;
};

export type SpendingBill = {
  readonly serviceName: string;
  readonly title: string;
  readonly amount: number;
  /** « novembre 2026 » */
  readonly month: string;
};

export type SpendingPunctuality = {
  /** Factures de la période réglées à temps / après la date limite. */
  readonly onTime: number;
  readonly late: number;
  /** Encore à payer alors que la date limite est passée. */
  readonly overdue: number;
  /** Nombre moyen de jours entre l'arrivée d'une facture et son paiement, ou null. */
  readonly averageDaysToPay: number | null;
};

export type SpendingStats = {
  readonly period: SpendingPeriod;
  readonly periodLabel: string;
  /** Service filtré, ou null pour « Tous mes services ». */
  readonly followId: string | null;
  readonly scopeName: string | null;
  /** Tous les services suivis (boutons de filtre). */
  readonly services: ReadonlyArray<{ readonly followId: string; readonly name: string; readonly providerCode: string; readonly category: ProviderCategory }>;
  /** Montant des factures de la période (réglées ou non). */
  readonly total: number;
  /** Dont encore à payer. */
  readonly toPay: number;
  readonly bills: number;
  /** Mois de la période qui ont au moins une facture. */
  readonly monthsWithData: number;
  /** Moyenne par mois (sur les mois qui ont des factures), ou null. */
  readonly averagePerMonth: number | null;
  /** Évolution de la moyenne mensuelle par rapport à la période d'avant (0,08 = +8 %), ou null. */
  readonly trend: number | null;
  readonly highest: SpendingBill | null;
  readonly lowest: SpendingBill | null;
  /** Un point par mois de la période, du plus ancien au plus récent. */
  readonly months: readonly SpendingMonth[];
  /** Répartition par service (vue « Tous »), de la plus grosse dépense à la plus petite. */
  readonly byService: readonly SpendingService[];
  readonly punctuality: SpendingPunctuality;
  /** « novembre 2026 » : mois de la plus ancienne facture connue (tous mois confondus), ou null. */
  readonly since: string | null;
};

export type SpendingEntry = { follow: FollowRecord; name: string; providerLabel: string; providerCode: string; category: ProviderCategory; dues: LocalDue[] };

export async function getSpendingStats(
  deps: ServiceDeps,
  input: {
    userId: string;
    followId?: string | null;
    period: SpendingPeriod;
    via: Via;
    /** Où les statistiques sont montrées (analytics) : page « Mes dépenses » par défaut. */
    place?: "page" | "service";
    timeZone?: string;
  },
): Promise<SpendingStats> {
  const now = deps.now();
  const timeZone = input.timeZone ?? DEFAULT_TIMEZONE;
  const scope = input.followId ? (await requireReadableFollow(deps, input.userId, input.followId)).follow : null; // NotFoundError sinon
  // « Mes dépenses » : seulement ses propres services. Un service partagé n'a de chiffres que sur sa page.
  const follows = scope?.role === "viewer" ? [scope] : await deps.store.listFollows(input.userId);

  const entries: SpendingEntry[] = [];
  for (const follow of follows) {
    const { account, provider } = await loadAccount(deps, follow.serviceAccountId);
    entries.push({
      follow,
      name: serviceName(follow, account, provider),
      providerLabel: serviceType(account, provider),
      providerCode: provider.code,
      category: provider.category,
      dues: (await deps.store.listDues(account.id)).filter(counts),
    });
  }
  const scoped = input.followId ? entries.filter((e) => e.follow.id === input.followId) : entries;
  const stats = computeSpending(scoped, { period: input.period, now, timeZone });

  await track(
    deps.analytics,
    "spending.viewed",
    { via: input.via, place: input.place ?? "page", period: input.period, filtered: Boolean(input.followId), services: entries.length },
    { source: input.via, userId: input.userId, now },
  );
  return {
    ...stats,
    period: input.period,
    periodLabel: periodLabel(input.period, now, timeZone),
    followId: input.followId ?? null,
    scopeName: input.followId ? (scoped[0]?.name ?? null) : null,
    services: entries.map((e) => ({ followId: e.follow.id, name: e.name, providerCode: e.providerCode, category: e.category })),
  };
}

type Computed = Omit<SpendingStats, "period" | "periodLabel" | "followId" | "scopeName" | "services">;

/** Calcul pur (testé à part) : factures déjà filtrées par service. */
export function computeSpending(entries: readonly SpendingEntry[], options: { period: SpendingPeriod; now: Date; timeZone: string }): Computed {
  const { from, to } = periodMonths(options.period, options.now, options.timeZone);
  const length = to - from + 1;
  const previous = { from: options.period === "year" ? from - 12 : from - length, to: options.period === "year" ? to - 12 : from - 1 };

  const all = entries.flatMap((e) => e.dues.map((due) => ({ entry: e, due, month: billMonth(due, options.timeZone) })));
  const inPeriod = all.filter((b) => b.month >= from && b.month <= to);
  const inPrevious = all.filter((b) => b.month >= previous.from && b.month <= previous.to);

  const months: SpendingMonth[] = [];
  for (let m = from; m <= to; m += 1) {
    const bills = inPeriod.filter((b) => b.month === m);
    months.push({
      key: monthKey(m),
      label: SHORT_MONTHS[monthOf(m)]!,
      fullLabel: monthLabel(m),
      total: bills.reduce((sum, b) => sum + billed(b.due), 0),
      bills: bills.length,
    });
  }

  const total = inPeriod.reduce((sum, b) => sum + billed(b.due), 0);
  const monthsWithData = months.filter((m) => m.bills > 0).length;
  const averagePerMonth = monthsWithData > 0 ? Math.round(total / monthsWithData) : null;
  const previousMonths = new Set(inPrevious.map((b) => b.month)).size;
  const previousAverage = previousMonths > 0 ? inPrevious.reduce((sum, b) => sum + billed(b.due), 0) / previousMonths : null;
  const trend = averagePerMonth !== null && previousAverage ? (averagePerMonth - previousAverage) / previousAverage : null;

  const toBill = (b: (typeof inPeriod)[number]): SpendingBill => ({
    serviceName: b.entry.name,
    title: dueTitle(b.due, b.entry.name) ?? "Échéance",
    amount: billed(b.due),
    month: monthLabel(b.month),
  });
  const sorted = [...inPeriod].sort((a, b) => billed(b.due) - billed(a.due) || a.month - b.month);

  const byService = entries
    .map((e) => {
      const bills = inPeriod.filter((b) => b.entry === e);
      const sum = bills.reduce((s, b) => s + billed(b.due), 0);
      return {
        followId: e.follow.id,
        name: e.name,
        providerLabel: e.providerLabel,
        providerCode: e.providerCode,
        category: e.category,
        total: sum,
        share: total > 0 ? sum / total : 0,
        bills: bills.length,
      };
    })
    .filter((s) => s.bills > 0)
    .sort((a, b) => b.total - a.total);

  const earliest = all.length > 0 ? Math.min(...all.map((b) => b.month)) : null;

  return {
    total,
    toPay: inPeriod.reduce((sum, b) => sum + unpaid(b.due), 0),
    bills: inPeriod.length,
    monthsWithData,
    averagePerMonth,
    trend,
    highest: sorted[0] ? toBill(sorted[0]) : null,
    lowest: sorted.length > 1 ? toBill(sorted.at(-1)!) : null,
    months,
    byService,
    punctuality: punctualityOf(inPeriod.map((b) => b.due), options.now),
    since: earliest === null ? null : monthLabel(earliest),
  };
}

function punctualityOf(dues: readonly LocalDue[], now: Date): SpendingPunctuality {
  let onTime = 0;
  let late = 0;
  let overdue = 0;
  const delays: number[] = [];
  for (const due of dues) {
    if (due.status === "SETTLED" && due.settledAt) {
      delays.push(Math.max(0, (due.settledAt.getTime() - due.firstSeenAt.getTime()) / DAY_MS));
      if (!due.dueDate) continue;
      const grace = due.settledBy === "api" ? API_DETECTION_GRACE_DAYS : 0;
      // dueDate = jour limite (minuit UTC) : payé à temps jusqu'à la fin de ce jour, plus le délai de détection.
      const deadline = due.dueDate.getTime() + (1 + grace) * DAY_MS;
      if (due.settledAt.getTime() < deadline) onTime += 1;
      else late += 1;
    } else if ((due.status === "OPEN" || due.status === "PARTIAL") && due.dueDate && due.dueDate.getTime() + DAY_MS <= now.getTime()) {
      overdue += 1;
    }
  }
  return {
    onTime,
    late,
    overdue,
    averageDaysToPay: delays.length > 0 ? Math.round(delays.reduce((a, b) => a + b, 0) / delays.length) : null,
  };
}
