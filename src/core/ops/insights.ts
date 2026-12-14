/**
 * Tableaux de bord de la rubrique « Données » (back-office.md, 3.7 ; donnees-et-ia.md, section 5).
 * Tout vient du schéma `analytics` : des vues sans nom, numéro, adresse, référence ni identifiant
 * de compte. Metabase lit les mêmes vues : les chiffres sont les mêmes des deux côtés.
 */
import { OPTIONAL_PURPOSES, type OptionalPurpose } from "../profile";
import { assertCan, type StaffActor } from "../staff/team";

const DAY_MS = 86_400_000;
/** Bénin : UTC+1, sans heure d'été. */
const BENIN_OFFSET_MS = 3_600_000;

export const INSIGHT_PERIODS = { 30: "30 jours", 90: "3 mois", 365: "12 mois" } as const;
export type InsightDays = 30 | 90 | 365;
export type CohortUnit = "week" | "month";

/** Choix reçu dans l'adresse de la page : toute autre valeur donne le choix par défaut. */
export const insightDays = (value: unknown): InsightDays => (value === "90" ? 90 : value === "365" ? 365 : 30);
export const cohortUnit = (value: unknown): CohortUnit => (value === "semaine" ? "week" : "month");

// ─── Lignes lues en base. Les jours sont écrits AAAA-MM-JJ (heure du Bénin). ───

export type StartRow = { readonly signedUp: number; readonly withService: number; readonly onboarded: number; readonly reminded: number; readonly deleted: number };

export type RemindedBillsRow = {
  readonly reminded: number;
  readonly settled: number;
  readonly onTime: number;
  readonly late: number;
  /** Pas encore réglées, et la date limite n'est pas passée. */
  readonly stillInTime: number;
  readonly medianHours: number | null;
};

export type MessagesRow = { readonly channel: string; readonly status: string; readonly total: number };
/** `period` : premier jour de la semaine (lundi) ou du mois où ces personnes sont revenues. */
export type CohortRow = { readonly cohort: string; readonly period: string; readonly people: number };
export type ProviderDayRow = { readonly provider: string; readonly day: string; readonly status: string; readonly total: number; readonly averageMs: number | null };
export type ConsentRow = { readonly purpose: string; readonly granted: boolean; readonly accounts: number };

export interface InsightsStore {
  /** Comptes créés depuis ce jour. */
  start(since: string): Promise<StartRow>;
  /** Factures rappelées pour la première fois depuis ce jour. */
  remindedBills(since: string, today: string): Promise<RemindedBillsRow>;
  messages(since: string): Promise<MessagesRow[]>;
  payClicks(since: string): Promise<number>;
  cohorts(unit: CohortUnit, since: string): Promise<CohortRow[]>;
  providerDays(since: string): Promise<ProviderDayRow[]>;
  consents(): Promise<{ accounts: number; rows: ConsentRow[] }>;
  providerLabels(): Promise<Readonly<Record<string, string>>>;
}

export type InsightsDeps = { readonly insights: InsightsStore; readonly now: () => Date };

// ─── Calculs ───

/** Part en pour cent, ou null s'il n'y a rien à mesurer. */
export const percent = (part: number, total: number): number | null => (total > 0 ? Math.round((100 * part) / total) : null);

export const beninDay = (date: Date): string => new Date(date.getTime() + BENIN_OFFSET_MS).toISOString().slice(0, 10);
const addDays = (day: string, days: number): string => new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);

/** Premier jour de la semaine (lundi) ou du mois, comme date_trunc de PostgreSQL. */
export function periodStart(day: string, unit: CohortUnit): string {
  if (unit === "month") return `${day.slice(0, 7)}-01`;
  return addDays(day, -((new Date(day).getUTCDay() + 6) % 7));
}

export function shiftPeriod(start: string, unit: CohortUnit, steps: number): string {
  if (unit === "week") return addDays(start, 7 * steps);
  const months = Number(start.slice(0, 4)) * 12 + Number(start.slice(5, 7)) - 1 + steps;
  return `${String(Math.floor(months / 12)).padStart(4, "0")}-${String((months % 12) + 1).padStart(2, "0")}-01`;
}

export type CohortCell = { readonly people: number; readonly percent: number; /** Période pas encore finie. */ readonly running: boolean };
export type Cohort = { readonly start: string; readonly size: number; /** Case vide : période à venir. */ readonly cells: ReadonlyArray<CohortCell | null> };
export type Retention = { readonly unit: CohortUnit; readonly cohorts: readonly Cohort[] };

/** Nombre de groupes, et de périodes suivies après la première. */
export const COHORT_SPAN = 6;

/** Parmi les personnes arrivées une semaine (ou un mois) donnée, combien sont revenues les suivantes ? */
export function retention(rows: readonly CohortRow[], unit: CohortUnit, now: Date): Retention {
  const current = periodStart(beninDay(now), unit);
  const people = new Map(rows.map((r) => [`${r.cohort}|${r.period}`, r.people]));
  const cohorts: Cohort[] = [];
  for (let back = COHORT_SPAN - 1; back >= 0; back -= 1) {
    const start = shiftPeriod(current, unit, -back);
    const size = people.get(`${start}|${start}`) ?? 0;
    if (size === 0) continue;
    const cells = Array.from({ length: COHORT_SPAN }, (_, step) => {
      const period = shiftPeriod(start, unit, step);
      if (period > current) return null;
      const count = people.get(`${start}|${period}`) ?? 0;
      return { people: count, percent: Math.round((100 * count) / size), running: period === current };
    });
    cohorts.push({ start, size, cells });
  }
  return { unit, cohorts };
}

export type ProviderDay = { readonly day: string; readonly checks: number; readonly failed: number; /** Null : aucune vérification ce jour-là. */ readonly percent: number | null };
export type ProviderTrend = {
  readonly code: string;
  readonly label: string;
  readonly checks: number;
  readonly percent: number | null;
  readonly averageMs: number | null;
  readonly formatErrors: number;
  readonly days: readonly ProviderDay[];
};

export const PROVIDER_TREND_DAYS = 30;
const FAILED = new Set(["unavailable", "format_error"]);

/** Réussite jour par jour. Une référence refusée (« invalid ») n'est pas une panne du fournisseur : elle compte comme une réponse. */
export function providerTrends(rows: readonly ProviderDayRow[], labels: Readonly<Record<string, string>>, now: Date): ProviderTrend[] {
  const today = beninDay(now);
  const days = Array.from({ length: PROVIDER_TREND_DAYS }, (_, i) => addDays(today, i - PROVIDER_TREND_DAYS + 1));
  const sum = (list: readonly ProviderDayRow[]) => list.reduce((n, r) => n + r.total, 0);
  return [...new Set(rows.map((r) => r.provider))].sort().map((code) => {
    const mine = rows.filter((r) => r.provider === code && days.includes(r.day));
    const checks = sum(mine);
    const timed = mine.filter((r) => r.averageMs !== null);
    return {
      code,
      label: labels[code] ?? code,
      checks,
      percent: percent(checks - sum(mine.filter((r) => FAILED.has(r.status))), checks),
      averageMs: timed.length > 0 ? Math.round(timed.reduce((n, r) => n + r.averageMs! * r.total, 0) / sum(timed)) : null,
      formatErrors: sum(mine.filter((r) => r.status === "format_error")),
      days: days.map((day) => {
        const list = mine.filter((r) => r.day === day);
        const total = sum(list);
        const failed = sum(list.filter((r) => FAILED.has(r.status)));
        return { day, checks: total, failed, percent: percent(total - failed, total) };
      }),
    };
  });
}

export type ChannelMessages = { readonly channel: string; readonly sent: number; readonly failed: number; /** Null : ce moyen ne dit pas si le message est lu. */ readonly read: number | null };

export function messagesByChannel(rows: readonly MessagesRow[]): ChannelMessages[] {
  const count = (channel: string, statuses: readonly string[]) =>
    rows.filter((r) => r.channel === channel && statuses.includes(r.status)).reduce((n, r) => n + r.total, 0);
  return ["email", "whatsapp", "push"]
    .filter((channel) => rows.some((r) => r.channel === channel))
    .map((channel) => ({
      channel,
      sent: count(channel, ["sent", "delivered", "read"]),
      failed: count(channel, ["failed"]),
      read: channel === "whatsapp" ? count(channel, ["read"]) : null,
    }));
}

export type ConsentShare = { readonly purpose: OptionalPurpose; readonly accepted: number; readonly total: number; readonly percent: number | null };

/** Sans réponse, c'est le choix par défaut de la finalité qui vaut. */
export function consentShares(accounts: number, rows: readonly ConsentRow[]): ConsentShare[] {
  return (Object.keys(OPTIONAL_PURPOSES) as OptionalPurpose[]).map((purpose) => {
    const of = (granted: boolean) => rows.filter((r) => r.purpose === purpose && r.granted === granted).reduce((n, r) => n + r.accounts, 0);
    const accepted = OPTIONAL_PURPOSES[purpose].default ? accounts - of(false) : of(true);
    return { purpose, accepted, total: accounts, percent: percent(accepted, accounts) };
  });
}

// ─── Cas d'usage ───

export type Insights = {
  readonly start: StartRow;
  readonly bills: RemindedBillsRow;
  readonly messages: readonly ChannelMessages[];
  readonly payClicks: number;
  readonly retention: Retention;
  readonly providers: readonly ProviderTrend[];
  readonly consents: readonly ConsentShare[];
};

export async function getInsights(deps: InsightsDeps, actor: StaffActor, input: { days: InsightDays; unit: CohortUnit }): Promise<Insights> {
  assertCan(actor, "analytics.read");
  const now = deps.now();
  const today = beninDay(now);
  const since = addDays(today, 1 - input.days);
  const store = deps.insights;
  const [start, bills, messages, payClicks, cohorts, providerDays, consents, labels] = await Promise.all([
    store.start(since),
    store.remindedBills(since, today),
    store.messages(since),
    store.payClicks(since),
    store.cohorts(input.unit, shiftPeriod(periodStart(today, input.unit), input.unit, 1 - COHORT_SPAN)),
    store.providerDays(addDays(today, 1 - PROVIDER_TREND_DAYS)),
    store.consents(),
    store.providerLabels(),
  ]);
  return {
    start,
    bills,
    messages: messagesByChannel(messages),
    payClicks,
    retention: retention(cohorts, input.unit, now),
    providers: providerTrends(providerDays, labels, now),
    consents: consentShares(consents.accounts, consents.rows),
  };
}
