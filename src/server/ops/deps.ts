/**
 * Assemblage de l'exploitation (src/core/ops) : PostgreSQL, file pg-boss, réglages, fournisseurs.
 */
import "server-only";
import { type OpsDeps, type SettingsDeps, withAlarm } from "@/core/ops";
import { db } from "@/lib/db";
import { prismaAlarmStore } from "@/lib/stores/alarm";
import { pgBossQueue } from "@/lib/stores/job-queue";
import { prismaOpsStore, prismaSettingsStore } from "@/lib/stores/ops";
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

export const settingsDeps = (): SettingsDeps => ({ settings: opsDeps().settings, audit: serviceDeps().audit });
