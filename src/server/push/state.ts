/** Ce que l'écran doit savoir des notifications de cet appareil. */
import "server-only";
import { logger } from "@/lib/logger";
import { pushKeys } from "@/lib/push/keys";
import { pushDeps } from "./deps";

export type PushState = {
  /** Clé publique de Kpoda, demandée par le navigateur à l'abonnement. */
  readonly publicKey: string;
  /** Cet appareil (cette connexion) est abonné. */
  readonly registered: boolean;
};

/** null si l'information manque : la page s'affiche sans cette rubrique. */
export async function pushStateOf(sessionId: string): Promise<PushState | null> {
  try {
    const [{ publicKey }, device] = await Promise.all([pushKeys(), pushDeps().store.ofSession(sessionId)]);
    return { publicKey, registered: device !== null };
  } catch (error) {
    logger.error("Notifications du téléphone : état indisponible", { error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}
