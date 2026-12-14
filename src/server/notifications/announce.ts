/**
 * Notifications immédiates (src/core/notifications/alerts.ts), branchées sur le site, le bot et le worker.
 * L'action répond d'abord ; l'envoi suit (after() de Next.js). Une panne d'envoi est journalisée, jamais montrée :
 * la cloche, elle, a déjà la nouvelle.
 */
import "server-only";
import { after } from "next/server";
import { alertPeople } from "@/core/notifications";
import { pushToUser } from "@/core/push";
import type { PersonNews } from "@/core/use-cases";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { prismaNotificationStore } from "@/lib/stores/notifications";
import { pushDeps } from "@/server/push/deps";

const log = logger.child({ module: "alerts" });

async function run(news: PersonNews): Promise<void> {
  try {
    // Chargé ici : les cas d'usage (deps.ts) ont eux-mêmes besoin de ce fichier.
    const { serviceDeps } = await import("@/server/services/deps");
    const { sent, failed } = await alertPeople(
      { services: serviceDeps(), store: prismaNotificationStore(db), push: (userId, message, now) => pushToUser(pushDeps(), userId, message, now) },
      news,
    );
    if (sent + failed > 0) log.info("Notification immédiate", { kind: news.kind, sent, failed });
  } catch (error) {
    log.error("Notification immédiate non envoyée", { kind: news.kind, error: error instanceof Error ? error.message : String(error) });
  }
}

export function announce(news: PersonNews): void {
  try {
    after(() => run(news));
  } catch {
    // Hors d'une requête (worker, scripts) : after() n'existe pas, le programme continue de tourner.
    void run(news);
  }
}
