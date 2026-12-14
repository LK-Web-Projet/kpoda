/**
 * Assemblage du service client (src/core/support) : PostgreSQL, WhatsApp, email.
 * Utilisé par la page Aide, le back-office, le bot et le worker.
 */
import "server-only";
import { getEmailSender } from "@/channels/email";
import { getWhatsAppSender } from "@/channels/whatsapp/client";
import { can, consume, isStaffRole } from "@/core/security";
import type { SupportDeps } from "@/core/support";
import { getConfig } from "@/lib/config";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { prismaBotSessionStore } from "@/lib/stores/bot";
import { prismaSupportStore } from "@/lib/stores/support";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { announce } from "@/server/notifications/announce";
import { serviceDeps } from "@/server/services/deps";

const log = logger.child({ module: "support" });

let cached: SupportDeps | undefined;

export function supportDeps(): SupportDeps {
  if (!cached) {
    const services = serviceDeps();
    cached = {
      store: prismaSupportStore(db),
      senders: {
        whatsapp: isWhatsAppEnabled() ? getWhatsAppSender() : null,
        emailReply: (to, message) => getEmailSender().sendSupportReply(to, message),
      },
      sessions: prismaBotSessionStore(db),
      rateLimits: services.rateLimits,
      audit: services.audit,
      analytics: services.analytics,
      announce,
    };
  }
  return cached;
}

/** Adresse de la boîte de réception (le back-office a son propre domaine en production). */
function inboxUrl(): string {
  const host = process.env.ADMIN_HOST?.trim().toLowerCase();
  const config = getConfig();
  return config.production && host ? `https://${host}/admin/support` : `${config.appUrl}/admin/support`;
}

/** Email aux membres actifs qui traitent les demandes. Jamais de contenu ni de nom de client. */
export async function emailSupportTeam(message: { subject: string; text: string }): Promise<number> {
  const members = await db.staffUser.findMany({ where: { active: true }, select: { workEmail: true, role: true } });
  let sent = 0;
  for (const member of members) {
    if (!isStaffRole(member.role) || !can(member.role, "support.inbox")) continue;
    try {
      await getEmailSender().sendTeamNotice(member.workEmail, { ...message, url: inboxUrl() });
      sent += 1;
    } catch (error) {
      log.error("Email à l'équipe non envoyé", { error: error instanceof Error ? error.message : String(error) });
    }
  }
  return sent;
}

/**
 * Nouvelle demande ou nouvelle réponse d'un client : prévient l'équipe, une fois par heure au plus.
 * Ne fait jamais échouer l'action du client.
 */
export async function noticeCustomerWaiting(now: Date): Promise<void> {
  try {
    if (!(await consume(serviceDeps().rateLimits, "supportNoticePerHour", "equipe", now)).allowed) return;
    await emailSupportTeam({
      subject: "Un client attend une réponse",
      text: "Une demande vient d'arriver au service client.",
    });
  } catch (error) {
    log.error("Équipe non prévenue d'une demande", { error: error instanceof Error ? error.message : String(error) });
  }
}
