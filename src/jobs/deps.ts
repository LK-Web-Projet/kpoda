/**
 * Assemblage du worker : mêmes cas d'usage que le site (serviceDeps), plus les stockages
 * des notifications et des tâches planifiées, et les envois (WhatsApp, email).
 *
 * Le worker est lancé avec la condition « react-server » (package.json, scripts worker) :
 * les modules marqués "server-only" se chargent donc normalement hors de Next.js.
 */
import "server-only";
import type { AutomationDeps } from "@/core/automation";
import type { NotificationDeps } from "@/core/notifications";
import { getEmailSender } from "@/channels/email";
import { getWhatsAppSender } from "@/channels/whatsapp/client";
import { pushToUser } from "@/core/push";
import { getConfig } from "@/lib/config";
import { phoneIndex } from "@/lib/crypto";
import { db } from "@/lib/db";
import { prismaAutomationStore } from "@/lib/stores/automation";
import { prismaNotificationStore } from "@/lib/stores/notifications";
import { pushDeps } from "@/server/push/deps";
import { serviceDeps } from "@/server/services/deps";

let notifications: NotificationDeps | undefined;
let automation: AutomationDeps | undefined;

export function notificationDeps(): NotificationDeps {
  const config = getConfig();
  notifications ??= {
    store: prismaNotificationStore(db),
    services: serviceDeps(),
    sender: getWhatsAppSender(),
    // WHATSAPP_ENABLED=false : rien ne part sur WhatsApp, les rappels partent par email.
    whatsappEnabled: config.whatsapp.enabled,
    // Fenêtre de 24 h : ouverte si le numéro a écrit au bot depuis moins d'un jour (BotSession.windowEndsAt).
    async whatsappWindowOpen(phone, now) {
      const session = await db.botSession.findUnique({ where: { phoneHash: phoneIndex(phone) }, select: { windowEndsAt: true } });
      return session?.windowEndsAt != null && session.windowEndsAt.getTime() > now.getTime();
    },
    emailSender: getEmailSender(),
    push: (userId, message, now) => pushToUser(pushDeps(), userId, message, now),
    appUrl: config.appUrl,
  };
  return notifications;
}

export function automationDeps(): AutomationDeps {
  automation ??= { store: prismaAutomationStore(db), services: serviceDeps() };
  return automation;
}
