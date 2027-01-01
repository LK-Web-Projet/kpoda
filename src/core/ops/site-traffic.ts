/**
 * Rubrique « Visites » du back-office : fréquentation de la vitrine, mesurée par Kpoda lui-même
 * (src/core/analytics/site-visit.ts). Tout vient du schéma `analytics` (vue site_visits, comptes) :
 * ni nom, ni adresse IP, ni cookie.
 *
 * « Visiteurs » = personnes différentes chaque jour, additionnées : l'empreinte change chaque jour,
 * donc une personne revenue le lendemain compte à nouveau. C'est voulu (personne n'est suivi).
 */
import { assertCan, type StaffActor } from "../staff/team";
import { beninDay, percent, periodStart, shiftPeriod } from "./insights";

const DAY_MS = 86_400_000;

export const VISIT_PERIODS = { 7: "7 jours", 30: "30 jours", 90: "3 mois", 365: "12 mois" } as const;
export type VisitDays = keyof typeof VISIT_PERIODS;
export type TrafficUnit = "day" | "week" | "month";

/** Choix reçu dans l'adresse de la page : toute autre valeur donne 30 jours. */
export const visitDays = (value: unknown): VisitDays => (value === "7" ? 7 : value === "90" ? 90 : value === "365" ? 365 : 30);
/** Une barre par jour jusqu'à 30 jours, par semaine sur 3 mois, par mois sur un an. */
export const trafficUnit = (days: VisitDays): TrafficUnit => (days <= 30 ? "day" : days === 90 ? "week" : "month");

/** « En ce moment » : visiteurs des dernières minutes. */
export const LIVE_MINUTES = 30;
/** Au-delà, les lignes d'un tableau sont regroupées dans « Autres ». */
export const BREAKDOWN_TOP = 8;

export const TRAFFIC_DIMENSIONS = ["source", "referrer", "campaign", "device", "country", "path"] as const;
export type TrafficDimension = (typeof TRAFFIC_DIMENSIONS)[number];

// ─── Lignes lues en base. Les jours sont écrits AAAA-MM-JJ (heure du Bénin). ───

export type TrafficTotalsRow = { readonly visits: number; readonly visitors: number };
/** `period` : premier jour du jour, de la semaine (lundi) ou du mois. */
export type TrafficPeriodRow = { readonly period: string; readonly visits: number; readonly visitors: number };
export type SignupPeriodRow = { readonly period: string; readonly signups: number };
export type TrafficBreakdownRow = { readonly dimension: TrafficDimension; readonly key: string; readonly visits: number; readonly visitors: number };
export type HeardFromRow = { readonly source: string | null; readonly accounts: number };
/** Comptes avec l'application installée, par appareil : en tout, installée pendant la période, ouverte depuis l'icône ces 30 derniers jours. */
export type AppInstallRow = { readonly platform: string | null; readonly total: number; readonly recent: number; readonly active: number };

export interface SiteTrafficStore {
  /** Visites du jour `since` inclus au jour `until` exclu. */
  totals(since: string, until: string): Promise<TrafficTotalsRow>;
  /** Visiteurs différents depuis cet instant. */
  liveVisitors(since: Date): Promise<number>;
  periods(unit: TrafficUnit, since: string): Promise<TrafficPeriodRow[]>;
  breakdown(since: string): Promise<TrafficBreakdownRow[]>;
  /** Comptes créés sur le site (pas par le bot), par période. */
  signups(unit: TrafficUnit, since: string): Promise<SignupPeriodRow[]>;
  /** Comptes créés sur le site depuis ce jour, par réponse à « Comment avez-vous connu Kpoda ? » (null : pas répondu). */
  heardFrom(since: string): Promise<HeardFromRow[]>;
  appInstalls(since: string, activeSince: string): Promise<AppInstallRow[]>;
}

export type SiteTrafficDeps = { readonly traffic: SiteTrafficStore; readonly now: () => Date };

// ─── Calculs ───

const addDays = (day: string, days: number): string => new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);
const startOf = (day: string, unit: TrafficUnit) => (unit === "day" ? day : periodStart(day, unit));
const nextOf = (start: string, unit: TrafficUnit) => (unit === "day" ? addDays(start, 1) : shiftPeriod(start, unit, 1));

export type TrafficPoint = { readonly start: string; readonly visits: number; readonly visitors: number; readonly signups: number };

/** Une entrée par jour (semaine, mois) de la période, même sans visite : le trou se voit. */
export function trafficSeries(rows: readonly TrafficPeriodRow[], signups: readonly SignupPeriodRow[], unit: TrafficUnit, since: string, today: string): TrafficPoint[] {
  const visits = new Map(rows.map((r) => [r.period, r]));
  const joined = new Map(signups.map((r) => [r.period, r.signups]));
  const points: TrafficPoint[] = [];
  const last = startOf(today, unit);
  for (let start = startOf(since, unit); start <= last; start = nextOf(start, unit)) {
    const row = visits.get(start);
    points.push({ start, visits: row?.visits ?? 0, visitors: row?.visitors ?? 0, signups: joined.get(start) ?? 0 });
  }
  return points;
}

export type TrafficShare = { readonly key: string; readonly visits: number; readonly visitors: number };

/** Lignes d'un tableau, les plus fréquentes d'abord ; au-delà de `top`, regroupées sous « autres ». */
export function topShares(rows: readonly TrafficBreakdownRow[], dimension: TrafficDimension, top = BREAKDOWN_TOP): TrafficShare[] {
  const mine = rows
    .filter((r) => r.dimension === dimension)
    .map(({ key, visits, visitors }) => ({ key, visits, visitors }))
    .sort((a, b) => b.visitors - a.visitors || b.visits - a.visits || a.key.localeCompare(b.key));
  if (mine.length <= top) return mine;
  const rest = mine.slice(top - 1);
  return [...mine.slice(0, top - 1), { key: "autres", visits: rest.reduce((n, r) => n + r.visits, 0), visitors: rest.reduce((n, r) => n + r.visitors, 0) }];
}

/** Évolution en pour cent par rapport à la période d'avant ; null s'il n'y avait rien avant. */
export const trend = (current: number, previous: number): number | null => (previous > 0 ? Math.round((100 * (current - previous)) / previous) : null);

// ─── Cas d'usage ───

export type SiteTraffic = {
  readonly days: VisitDays;
  readonly unit: TrafficUnit;
  readonly visits: number;
  readonly visitors: number;
  /** Évolution des visiteurs par rapport à la même durée juste avant. */
  readonly visitorsTrend: number | null;
  readonly today: TrafficTotalsRow;
  readonly live: number;
  /** Comptes créés sur le site pendant la période. */
  readonly signups: number;
  /** Part des visiteurs qui ont créé un compte (approchée : un visiteur peut revenir plusieurs jours). */
  readonly conversion: number | null;
  readonly series: readonly TrafficPoint[];
  readonly breakdown: Readonly<Record<TrafficDimension, readonly TrafficShare[]>>;
  readonly heardFrom: readonly HeardFromRow[];
  readonly apps: { readonly total: number; readonly recent: number; readonly active: number; readonly platforms: readonly AppInstallRow[] };
};

export async function getSiteTraffic(deps: SiteTrafficDeps, actor: StaffActor, input: { days: VisitDays }): Promise<SiteTraffic> {
  assertCan(actor, "analytics.read");
  const now = deps.now();
  const today = beninDay(now);
  const tomorrow = addDays(today, 1);
  const since = addDays(today, 1 - input.days);
  const unit = trafficUnit(input.days);
  const store = deps.traffic;
  const [current, previous, todayTotals, live, periods, signups, breakdown, heardFrom, apps] = await Promise.all([
    store.totals(since, tomorrow),
    store.totals(addDays(since, -input.days), since),
    store.totals(today, tomorrow),
    store.liveVisitors(new Date(now.getTime() - LIVE_MINUTES * 60_000)),
    store.periods(unit, startOf(since, unit)),
    store.signups(unit, startOf(since, unit)),
    store.breakdown(since),
    store.heardFrom(since),
    store.appInstalls(since, addDays(today, -29)),
  ]);
  // Les barres commencent au début de la semaine (du mois) ; le total, lui, suit la période exacte.
  const signupsInPeriod = heardFrom.reduce((n, r) => n + r.accounts, 0);
  return {
    days: input.days,
    unit,
    visits: current.visits,
    visitors: current.visitors,
    visitorsTrend: trend(current.visitors, previous.visitors),
    today: todayTotals,
    live,
    signups: signupsInPeriod,
    conversion: percent(signupsInPeriod, current.visitors),
    series: trafficSeries(periods, signups, unit, since, today),
    breakdown: Object.fromEntries(TRAFFIC_DIMENSIONS.map((d) => [d, topShares(breakdown, d)])) as Record<TrafficDimension, TrafficShare[]>,
    heardFrom: [...heardFrom].sort((a, b) => b.accounts - a.accounts),
    apps: {
      total: apps.reduce((n, r) => n + r.total, 0),
      recent: apps.reduce((n, r) => n + r.recent, 0),
      active: apps.reduce((n, r) => n + r.active, 0),
      platforms: [...apps].sort((a, b) => b.total - a.total),
    },
  };
}
