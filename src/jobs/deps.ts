/**
 * Assemblage du worker : mêmes cas d'usage que le site (serviceDeps), plus les stockages
 * des notifications et des tâches planifiées, et l'envoi WhatsApp.
 *
 * Le worker est lancé avec la condition « react-server » (package.json, scripts worker) :
 * les modules marqués "server-only" se chargent donc normalement hors de Next.js.
 */
import "server-only";
import type { AutomationDeps } from "@/core/automation";
import type { NotificationDeps } from "@/core/notifications";
import { getWhatsAppSender } from "@/channels/whatsapp/client";
import { getConfig } from "@/lib/config";
import { db } from "@/lib/db";
import { prismaAutomationStore } from "@/lib/stores/automation";
import { prismaNotificationStore } from "@/lib/stores/notifications";
import { serviceDeps } from "@/server/services/deps";

let notifications: NotificationDeps | undefined;
let automation: AutomationDeps | undefined;

export function notificationDeps(): NotificationDeps {
  notifications ??= {
    store: prismaNotificationStore(db),
    services: serviceDeps(),
    sender: getWhatsAppSender(),
    appUrl: getConfig().appUrl,
  };
  return notifications;
}

export function automationDeps(): AutomationDeps {
  automation ??= { store: prismaAutomationStore(db), services: serviceDeps() };
  return automation;
}
