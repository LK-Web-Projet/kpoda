/**
 * Assemblage de l'exploitation (src/core/ops) : PostgreSQL, file pg-boss, réglages, fournisseurs.
 */
import "server-only";
import { type InsightsDeps, type OpsDeps, type SettingsDeps, type SiteTrafficDeps, withAlarm } from "@/core/ops";
import { db } from "@/lib/db";
import { prismaAlarmStore } from "@/lib/stores/alarm";
import { prismaInsightsStore } from "@/lib/stores/insights";
import { pgBossQueue } from "@/lib/stores/job-queue";
import { prismaOpsStore, prismaSettingsStore } from "@/lib/stores/ops";
import { prismaSiteTrafficStore } from "@/lib/stores/site-visits";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { serviceDeps } from "@/server/services/deps";

let cached: OpsDeps | undefined;

export function opsDeps(): OpsDeps {
  cached ??= {
    store: prismaOpsStore(db),
    queue: withAlarm(pgBossQueue(db), prismaAlarmStore(db), () => new Date()),
    settings: prismaSettingsStore(db),
    services: serviceDeps(),
    whatsappEnabled: isWhatsAppEnabled(),
  };
  return cached;
}

/** Rubrique « Visites » : fréquentation de la vitrine, lue dans le schéma analytics. */
export const siteTrafficDeps = (): SiteTrafficDeps => ({ traffic: prismaSiteTrafficStore(db), now: () => new Date() });

/** Rubrique « Données » : chiffres lus dans le schéma analytics. */
export const insightsDeps = (): InsightsDeps => ({ insights: prismaInsightsStore(db), now: () => new Date() });

export const settingsDeps = (): SettingsDeps => ({ settings: opsDeps().settings, audit: serviceDeps().audit });
