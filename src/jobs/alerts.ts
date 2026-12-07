/**
 * Alertes à l'équipe (security-watch, provider-health) : journal d'erreurs, journal d'audit,
 * et message WhatsApp au numéro d'astreinte (ADMIN_ALERT_PHONE) s'il est configuré.
 * Une alerte par heure et par sujet au plus : pas de rafale pendant un incident.
 */
import "server-only";
import type { Alert } from "@/core/automation";
import { consume, recordAudit } from "@/core/security";
import { getWhatsAppSender } from "@/channels/whatsapp/client";
import { getConfig } from "@/lib/config";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { prismaAuditStore, prismaRateLimitStore } from "@/lib/stores/security";

const log = logger.child({ module: "alertes" });

export async function raiseAlerts(alerts: readonly Alert[], now: Date): Promise<number> {
  let raised = 0;
  for (const alert of alerts) {
    const { allowed } = await consume(prismaRateLimitStore(db), "adminAlertPerKeyHour", alert.key, now);
    if (!allowed) continue;
    raised += 1;
    log.error("Alerte à l'équipe", { sujet: alert.key, message: alert.message });
    await recordAudit(prismaAuditStore(db), { action: "security.alert", actorType: "system", metadata: { key: alert.key } });
    // WhatsApp en pause : l'alerte reste dans le journal et l'audit.
    const phone = getConfig().whatsapp.enabled ? getConfig().adminAlertPhone : null;
    if (!phone) continue;
    try {
      await getWhatsAppSender().sendText(phone, `🚨 *Kpoda – alerte*\n\n${alert.message}`);
    } catch (error) {
      log.error("Alerte non envoyée sur WhatsApp", { sujet: alert.key, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return raised;
}
