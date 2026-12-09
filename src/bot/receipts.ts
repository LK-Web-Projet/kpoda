/**
 * Accusés de WhatsApp (envoyé, reçu, lu, échec) : statut des notifications (indicateur
 * « rappel lu ») et des réponses du bot gardées pour l'historique.
 */
import "server-only";
import type { DeliveryReceipt } from "@/channels/whatsapp/payload";
import { applyDeliveryStatuses } from "@/core/notifications";
import { db } from "@/lib/db";
import { prismaNotificationStore } from "@/lib/stores/notifications";
import { serviceDeps } from "@/server/services/deps";

/** Statuts qu'un accusé peut remplacer (jamais de retour en arrière). */
const BEFORE: Readonly<Record<DeliveryReceipt["status"], readonly string[]>> = {
  sent: [],
  delivered: ["sent"],
  read: ["sent", "delivered"],
  failed: ["sent"],
};

export async function applyReceipts(receipts: readonly DeliveryReceipt[]): Promise<void> {
  if (receipts.length === 0) return;
  await applyDeliveryStatuses({ store: prismaNotificationStore(db), services: serviceDeps() }, receipts);
  for (const r of receipts) {
    const previous = BEFORE[r.status];
    if (previous.length === 0) continue;
    await db.message.updateMany({
      where: { waMessageId: r.providerMessageId, direction: "out", status: { in: [...previous] } },
      data: { status: r.status },
    });
  }
}
