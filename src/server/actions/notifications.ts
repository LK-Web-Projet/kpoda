"use server";

/** Cloche : la personne a vu sa liste (étape 9 quater, partie 1). */
import { markInboxSeen } from "@/core/use-cases";
import { serviceDeps } from "@/server/services/deps";
import { memberSession, toActionState } from "./helpers";

/** Rend l'heure du serveur (la pastille comptée avant s'efface), ou null si rien n'a été enregistré. */
export async function markNotificationsSeenAction(upTo: number): Promise<number | null> {
  if (!Number.isSafeInteger(upTo) || upTo <= 0) return null;
  try {
    const session = await memberSession();
    await markInboxSeen(serviceDeps(), { userId: session.userId, upTo: new Date(upTo) });
    return Date.now();
  } catch (error) {
    toActionState(error, "marquer les notifications comme vues");
    return null;
  }
}
