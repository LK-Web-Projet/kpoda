"use server";

/** Notifications du téléphone : activer, essayer, couper, détails (étape 9 quater, partie 3). */
import { refresh } from "next/cache";
import { disablePush, enablePush, sendTestPush, setPushDetails } from "@/core/push";
import { pushKeys } from "@/lib/push/keys";
import { pushDeps, pushOwnerTag } from "@/server/push/deps";
import { serviceDeps } from "@/server/services/deps";
import { type ActionState, GENERIC_ERROR, memberSession, toActionState } from "./helpers";

const deps = () => ({ ...pushDeps(), services: serviceDeps() });

export type PushEnabled = { readonly owner: string } | { readonly error: string };

/** L'accord est donné au navigateur : on enregistre l'appareil. Rend la marque à garder dessus. */
export async function enablePushAction(subscription: unknown): Promise<PushEnabled> {
  try {
    const session = await memberSession();
    await enablePush(deps(), { userId: session.userId, sessionId: session.sessionId, subscription });
    refresh();
    return { owner: pushOwnerTag(session.userId) };
  } catch (error) {
    return { error: toActionState(error, "activer les notifications")?.error ?? GENERIC_ERROR };
  }
}

export async function disablePushAction(): Promise<ActionState> {
  try {
    const session = await memberSession();
    await disablePush(deps(), session);
    refresh();
    return { ok: "Notifications coupées sur cet appareil." };
  } catch (error) {
    return toActionState(error, "couper les notifications");
  }
}

export async function testPushAction(): Promise<ActionState> {
  try {
    const session = await memberSession();
    await sendTestPush(deps(), session);
    return { ok: "Essai envoyé : il arrive dans quelques secondes." };
  } catch (error) {
    const state = toActionState(error, "essayer les notifications");
    // Appareil retiré parce qu'il ne reçoit plus : l'écran propose à nouveau « Activer ».
    refresh();
    return state;
  }
}

export async function pushDetailsAction(details: boolean): Promise<ActionState> {
  try {
    const session = await memberSession();
    await setPushDetails(deps(), { userId: session.userId, details: details === true });
    refresh();
    return { ok: "Choix enregistré." };
  } catch (error) {
    return toActionState(error, "détails des notifications");
  }
}

export type PushUpkeep = { readonly status: "other" } | { readonly status: "same"; readonly publicKey: string; readonly registered: boolean };

/**
 * À l'ouverture de l'application, sur un appareil où les notifications ont été activées :
 * est-ce la même personne, et l'appareil est-il toujours abonné (nouvelle connexion, adresse changée) ?
 */
export async function pushUpkeepAction(owner: string, endpoint: string | null): Promise<PushUpkeep | null> {
  try {
    const session = await memberSession();
    if (owner !== pushOwnerTag(session.userId)) return { status: "other" };
    const [device, { publicKey }] = await Promise.all([pushDeps().store.ofSession(session.sessionId), pushKeys()]);
    return { status: "same", publicKey, registered: device !== null && device.endpoint === endpoint };
  } catch (error) {
    toActionState(error, "vérifier les notifications");
    return null;
  }
}
