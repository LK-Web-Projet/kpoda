"use server";

/** Cloche : la personne a vu sa liste, ou revient dans Kpoda (étape 9 quater, parties 1 et 4). */
import { getCurrentSession, hasAcceptedTerms } from "@/server/auth/session";
import { type BellCount, bellCount } from "@/server/notifications/bell";
import { markInboxSeen } from "@/core/use-cases";
import { serviceDeps } from "@/server/services/deps";
import { memberSession, toActionState } from "./helpers";

/** Nombre à jour, sans recharger la page. null : plus connecté (la page le dira au prochain clic), ou indisponible. */
export async function bellCountAction(): Promise<BellCount | null> {
  const session = await getCurrentSession();
  return session && (await hasAcceptedTerms(session.userId)) ? bellCount(session.userId) : null;
}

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
