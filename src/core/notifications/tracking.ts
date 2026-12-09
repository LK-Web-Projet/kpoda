/**
 * Suivi des messages WhatsApp envoyés (pipeline, étape 8, partie 3) :
 * - accusés de WhatsApp (envoyé → reçu → lu, ou échec) : statut de la notification, et
 *   l'indicateur « rappel lu » (temps entre l'envoi et la lecture) ;
 * - bouton [Voir le message] d'un modèle : le texte complet, seulement pour son destinataire.
 */
import { track } from "../analytics";
import type { DeliveryStatus, NotificationDeps } from "./types";

/** Ordre des statuts : un accusé en retard (« reçu » après « lu ») ne fait jamais reculer. */
const RANK: Readonly<Record<string, number>> = { queued: 0, failed: 1, sent: 1, delivered: 2, read: 3 };

export type DeliveryStatusUpdate = {
  readonly providerMessageId: string;
  readonly status: DeliveryStatus;
  readonly at: Date;
  /** Code d'erreur de WhatsApp (jamais le contenu du message). */
  readonly error: string | null;
};

export async function applyDeliveryStatuses(
  deps: Pick<NotificationDeps, "store" | "services">,
  updates: readonly DeliveryStatusUpdate[],
): Promise<{ updated: number }> {
  let updated = 0;
  for (const u of updates) {
    const n = await deps.store.findByProviderMessageId(u.providerMessageId);
    if (!n) continue; // réponse du bot, code de connexion… : pas une notification
    const current = RANK[n.status] ?? 0;
    // « échec » seulement tant que rien n'est arrivé ; sinon, seulement vers l'avant.
    const forward = u.status === "failed" ? current <= 1 && n.status !== "failed" : (RANK[u.status] ?? 0) > current;
    if (!forward) continue;
    await deps.store.setDeliveryStatus(n.id, u.status, u.status === "failed" ? (u.error ?? "échec WhatsApp").slice(0, 300) : null);
    updated += 1;
    if (u.status === "read") {
      const minutesToRead = n.sentAt ? Math.max(0, Math.floor((u.at.getTime() - n.sentAt.getTime()) / 60_000)) : 0;
      await track(deps.services.analytics, "reminder.read", { type: n.eventType, minutesToRead }, { source: "whatsapp", userId: n.userId, now: u.at });
    }
  }
  return { updated };
}

/**
 * [Voir le message] : texte complet d'une notification, ou null si ce numéro n'en est pas le
 * destinataire (identifiant deviné, proche retiré, numéro changé…). Rien n'est dit sur la raison.
 */
export async function notificationDetail(
  deps: Pick<NotificationDeps, "store">,
  input: { notificationId: string; phone: string },
): Promise<string | null> {
  const n = await deps.store.findForDetail(input.notificationId);
  if (!n || n.channel !== "whatsapp" || !n.to || n.to !== input.phone) return null;
  return n.messageText;
}
