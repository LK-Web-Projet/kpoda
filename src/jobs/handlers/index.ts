/**
 * Les tâches du worker (documentation/idéé.md, section 10) : nom de la file, horaire, réglages
 * pg-boss, et ce qu'elles font. La logique est dans le noyau (src/core/automation,
 * src/core/notifications) ; ici, seulement l'assemblage et le journal.
 *
 * Horaires à l'heure du Bénin (Africa/Porto-Novo).
 */
import "server-only";
import {
  accountsDueForSync,
  generateManualDues,
  produceDailyReminders,
  providerAlerts,
  retentionCutoffs,
  SECURITY_WINDOW_MS,
  securityAlerts,
  WATCHED_ACTIONS,
} from "@/core/automation";
import { processPendingInbound } from "@/bot/inbound";
import { getWhatsAppSender } from "@/channels/whatsapp/client";
import { dispatchNotifications, sendContactInvitations } from "@/core/notifications";
import { syncAccount } from "@/core/use-cases";
import { getConfig } from "@/lib/config";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { countAuditActions, providerRunStats, purgeExpiredData } from "@/lib/stores/automation";
import { alertOverdueTickets } from "@/core/support";
import { emailSupportTeam, supportDeps } from "@/server/support/deps";
import { raiseAlerts } from "../alerts";
import { automationDeps, notificationDeps } from "../deps";

export const TIME_ZONE = "Africa/Porto-Novo";

export type SyncJobData = { readonly accountId: string; readonly providerCode: string };

export type JobContext = {
  /** Met en file une synchronisation (une seule en attente par compte, une à la fois par fournisseur). */
  enqueueSync(data: SyncJobData): Promise<boolean>;
};

export type JobDefinition = {
  readonly name: string;
  /** Expression cron (heure du Bénin) ; absente = tâche mise en file par une autre. */
  readonly cron?: string;
  /** Lancée aussi au démarrage du worker (rattrape une journée manquée). */
  readonly runOnStart?: boolean;
  readonly expireInSeconds: number;
  readonly retryLimit: number;
  readonly run: (data: unknown, ctx: JobContext) => Promise<Record<string, unknown>>;
};

const HOUR_MS = 3_600_000;
const errorLogger = (job: string) => (id: string, error: unknown) =>
  logger.error("Compte non traité", { job, compte: id, error: error instanceof Error ? error.message : String(error) });

export const SYNC_ACCOUNT = "sync-account";

export const JOBS: readonly JobDefinition[] = [
  {
    // Toutes les 15 minutes : met en file les comptes dont la synchronisation quotidienne est due.
    // nextSyncAt (24 h après la précédente, 6 h après une panne) étale naturellement les appels.
    name: "plan-sync",
    cron: "*/15 * * * *",
    expireInSeconds: 300,
    retryLimit: 0,
    async run(_data, ctx) {
      const due = await accountsDueForSync(automationDeps());
      let queued = 0;
      for (const account of due) if (await ctx.enqueueSync({ accountId: account.id, providerCode: account.providerCode })) queued += 1;
      return { due: due.length, queued };
    },
  },
  {
    name: SYNC_ACCOUNT,
    expireInSeconds: 120,
    retryLimit: 2,
    async run(data) {
      const { accountId } = data as SyncJobData;
      const outcome = await syncAccount(automationDeps().services, { accountId, trigger: "schedule" });
      return { status: outcome.status, openDues: outcome.openDues, events: outcome.eventsCreated };
    },
  },
  {
    name: "generate-manual-dues",
    cron: "0 4 * * *",
    runOnStart: true,
    expireInSeconds: 900,
    retryLimit: 2,
    run: async () => ({ ...(await generateManualDues(automationDeps(), errorLogger("generate-manual-dues"))) }),
  },
  {
    name: "daily-reminders",
    cron: "30 7 * * *",
    runOnStart: true,
    expireInSeconds: 900,
    retryLimit: 2,
    run: async () => ({ ...(await produceDailyReminders(automationDeps(), errorLogger("daily-reminders"))) }),
  },
  {
    // Toutes les 15 minutes : chaque personne reçoit ses messages à partir de l'heure qu'elle a choisie.
    name: "dispatch-notifications",
    cron: "*/15 * * * *",
    expireInSeconds: 600,
    retryLimit: 0,
    run: async () => ({ ...(await dispatchNotifications(notificationDeps())) }),
  },
  {
    // Messages WhatsApp reçus mais pas encore traités (serveur arrêté juste après le webhook…) :
    // repris après 1 minute, dans l'ordre d'arrivée ; abandonnés après 1 heure (src/bot/inbound.ts).
    name: "handle-inbound",
    cron: "* * * * *",
    expireInSeconds: 300,
    retryLimit: 0,
    async run() {
      if (!getConfig().whatsapp.enabled) return { skipped: "whatsapp_en_pause" };
      return { ...(await processPendingInbound(getWhatsAppSender(), new Date())) };
    },
  },
  {
    name: "send-invitations",
    cron: "*/15 * * * *",
    expireInSeconds: 300,
    retryLimit: 0,
    run: async () => ({ ...(await sendContactInvitations(notificationDeps())) }),
  },
  {
    name: "retention-purge",
    cron: "30 2 * * *",
    expireInSeconds: 1800,
    retryLimit: 1,
    async run() {
      const now = new Date();
      return { ...(await purgeExpiredData(db, retentionCutoffs(now), now)) };
    },
  },
  {
    name: "security-watch",
    cron: "*/5 * * * *",
    expireInSeconds: 120,
    retryLimit: 0,
    async run() {
      const now = new Date();
      const counts = await countAuditActions(db, WATCHED_ACTIONS, new Date(now.getTime() - SECURITY_WINDOW_MS));
      return { alerts: await raiseAlerts(securityAlerts(counts), now) };
    },
  },
  {
    // Demandes d'aide sans réponse depuis 4 h (en journée) : email à l'équipe, et alerte d'astreinte.
    name: "support-sla",
    cron: "*/15 * * * *",
    expireInSeconds: 120,
    retryLimit: 0,
    run: async () => ({
      ...(await alertOverdueTickets(supportDeps(), async ({ count, oldestHours }) => {
        const text = `${count} demande${count > 1 ? "s" : ""} de client sans réponse (la plus ancienne depuis ${oldestHours} h).`;
        await emailSupportTeam({ subject: "Des clients attendent une réponse", text });
        await raiseAlerts([{ key: "support:sla", message: text }], new Date());
      })),
    }),
  },
  {
    name: "provider-health",
    cron: "5 * * * *",
    expireInSeconds: 120,
    retryLimit: 0,
    async run() {
      const now = new Date();
      const stats = await providerRunStats(db, new Date(now.getTime() - HOUR_MS));
      return { providers: stats.length, alerts: await raiseAlerts(providerAlerts(stats), now) };
    },
  },
];
