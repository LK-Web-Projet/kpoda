/** Notifications du téléphone, branchées sur la base et les services des navigateurs (src/core/push). */
import "server-only";
import type { PushDeps } from "@/core/push";
import { getConfig } from "@/lib/config";
import { hashToken } from "@/lib/crypto";
import { db } from "@/lib/db";
import { pushKeys } from "@/lib/push/keys";
import { createPushTransport } from "@/lib/push/transport";
import { prismaPushStore } from "@/lib/stores/push";

let cached: PushDeps | undefined;

export function pushDeps(): PushDeps {
  cached ??= { store: prismaPushStore(db), transport: createPushTransport({ keys: pushKeys, appUrl: getConfig().appUrl }) };
  return cached;
}

/**
 * Marque gardée sur l'appareil : dit si la personne connectée est celle qui y a activé les notifications,
 * sans rien apprendre à qui la lirait.
 */
export const pushOwnerTag = (userId: string) => hashToken(`kpoda-push:${userId}`).slice(0, 24);
