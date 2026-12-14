/**
 * Vue d'ensemble du back-office (back-office.md, 3.1) : ce qui demande une action d'abord,
 * puis les chiffres. Agrégats seulement : accessible à tous les rôles.
 */
import { assertCan, type StaffActor } from "../staff/team";
import type { Permission } from "../security";
import { dataRequestDeadline } from "../staff/data-requests";
import { SUPPORT_SLA_MS } from "../support/watch";
import { JOB_CATALOG, isJobName } from "./job-catalog";
import { type QueueSummary, queueSummary, type WorkerState } from "./jobs";
import { type ChannelSummary, channelSummary, templateCost } from "./notifications";
import { providerBoard, type ProviderBoardItem } from "./providers";
import { parseSettings, type Settings } from "./settings";
import type { DashboardCounts, NotificationStat, OpsDeps } from "./types";

const DAY_MS = 86_400_000;
/** Au-delà de 20 % d'échecs (au moins 5 envois) : à regarder. */
const SEND_FAILURE_RATE = 0.2;
const SEND_MIN = 5;
/** Demande de droits : urgente à une semaine de la fin du délai. */
const DATA_REQUEST_URGENT_DAYS = 7;

export type AttentionItem = {
  readonly level: "urgent" | "watch" | "info";
  readonly text: string;
  readonly href: string;
  /** Permission de la page liée : sans elle, le texte s'affiche sans lien. */
  readonly permission: Permission;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

export function attentionItems(input: {
  readonly now: Date;
  readonly settings: Settings;
  readonly whatsappEnabled: boolean;
  readonly jobs: QueueSummary;
  readonly providers: readonly ProviderBoardItem[];
  /** Envois des dernières 24 h. */
  readonly sends: readonly NotificationStat[];
  readonly tickets: DashboardCounts["tickets"];
  readonly dataRequests: DashboardCounts["dataRequests"];
}): AttentionItem[] {
  const items: AttentionItem[] = [];
  const add = (level: AttentionItem["level"], text: string, href: string, permission: Permission) => items.push({ level, text, href, permission });

  if (input.jobs.worker.status !== "running") {
    add("urgent", "Ni le worker ni le réveil automatique ne tournent : aucune vérification automatique, aucun rappel envoyé.", "/admin/taches", "jobs.manage");
  }
  for (const provider of input.providers) {
    if (provider.status === "DISABLED") continue;
    const href = `/admin/fournisseurs/${provider.code}`;
    if (provider.checks?.health === "degraded") {
      const failed = provider.checks.unavailable + provider.checks.formatErrors;
      add("urgent", `${provider.label} : ${plural(failed, "vérification")} en échec sur ${provider.checks.total} en 24 h.`, href, "providers.read");
    }
    // Même une seule : c'est peut-être un client dont le service n'affiche plus rien.
    if (provider.checks && provider.checks.health !== "degraded" && provider.checks.formatErrors > 0) {
      add("watch", `${provider.label} : ${plural(provider.checks.formatErrors, "réponse")} illisible${provider.checks.formatErrors > 1 ? "s" : ""} en 24 h.`, `${href}?statut=format_error`, "providers.read");
    }
    if (provider.checks && provider.checks.warnings > 0) {
      add("watch", `${provider.label} : ${plural(provider.checks.warnings, "vérification")} avec une date illisible en 24 h (factures gardées).`, href, "providers.read");
    }
    if (provider.breaker?.hold) {
      add("urgent", `${provider.label} : messages « réglée » retenus (${provider.breaker.percent} % des comptes soldés d'un coup).`, href, "providers.read");
    }
  }
  const attempted = input.sends.reduce((n, s) => n + s.count, 0);
  const failed = input.sends.filter((s) => s.status === "failed").reduce((n, s) => n + s.count, 0);
  if (attempted >= SEND_MIN && failed / attempted > SEND_FAILURE_RATE) {
    add("urgent", `${plural(failed, "rappel")} non envoyé${failed > 1 ? "s" : ""} sur ${attempted} en 24 h.`, "/admin/notifications?statut=failed", "notifications.read");
  }
  const { oldestWaitingSince } = input.tickets;
  if (oldestWaitingSince && input.now.getTime() - oldestWaitingSince.getTime() >= SUPPORT_SLA_MS) {
    const hours = Math.floor((input.now.getTime() - oldestWaitingSince.getTime()) / 3_600_000);
    add("urgent", `Un client attend une réponse depuis ${hours} h.`, "/admin/support", "support.inbox");
  }
  const { pending, oldestAt } = input.dataRequests;
  if (pending > 0 && oldestAt) {
    const daysLeft = Math.ceil((dataRequestDeadline(oldestAt).getTime() - input.now.getTime()) / DAY_MS);
    add(
      daysLeft <= DATA_REQUEST_URGENT_DAYS ? "urgent" : "watch",
      `${plural(pending, "demande")} sur des données personnelles à traiter${daysLeft > 0 ? `, sous ${plural(daysLeft, "jour")}` : " : délai dépassé"}.`,
      "/admin/donnees",
      "data.requests",
    );
  }
  for (const queue of input.jobs.queues) {
    if (queue.failed === 0 || !isJobName(queue.name)) continue;
    add("watch", `Tâche « ${JOB_CATALOG[queue.name].label} » : ${plural(queue.failed, "échec")} en 24 h.`, "/admin/taches", "jobs.manage");
  }
  if (input.settings["reminders.paused"]) add("watch", "Les rappels sont en pause.", "/admin/reglages", "settings.manage");
  if (input.settings["sync.paused"]) add("watch", "Les vérifications automatiques sont en pause.", "/admin/reglages", "settings.manage");
  if (!input.settings["signups.open"]) add("watch", "Les inscriptions sont fermées.", "/admin/reglages", "settings.manage");
  if (!input.whatsappEnabled) add("info", "WhatsApp est désactivé : les rappels partent par email.", "/admin/reglages", "settings.manage");
  return items;
}

export type Dashboard = {
  readonly attention: readonly AttentionItem[];
  readonly counts: DashboardCounts;
  readonly providers: readonly ProviderBoardItem[];
  readonly worker: WorkerState;
  readonly reminders: {
    readonly email: ChannelSummary;
    readonly whatsapp: ChannelSummary;
    readonly templates: { readonly count: number; readonly amount: number | null };
  };
};

export async function getDashboard(deps: OpsDeps, actor: StaffActor): Promise<Dashboard> {
  assertCan(actor, "dashboard.view");
  const now = deps.services.now();
  const [counts, providers, jobs, sends30, sends1, values] = await Promise.all([
    deps.store.dashboard(now),
    providerBoard(deps),
    queueSummary(deps.queue, now),
    deps.store.notificationStats(new Date(now.getTime() - 30 * DAY_MS)),
    deps.store.notificationStats(new Date(now.getTime() - DAY_MS)),
    deps.settings.values(),
  ]);
  const settings = parseSettings(values);
  return {
    attention: attentionItems({ now, settings, whatsappEnabled: deps.whatsappEnabled, jobs, providers, sends: sends1, tickets: counts.tickets, dataRequests: counts.dataRequests }),
    counts,
    providers,
    worker: jobs.worker,
    reminders: {
      email: channelSummary(sends30, "email"),
      whatsapp: channelSummary(sends30, "whatsapp"),
      templates: templateCost(sends30, settings["whatsapp.template_price"]),
    },
  };
}
