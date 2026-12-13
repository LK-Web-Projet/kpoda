"use server";

/**
 * Services partagés par un proche, côté de la personne qui les reçoit (étape 9 bis, partie 2) :
 * accepter ou refuser, puis quitter. L'autre côté (ouvrir ou fermer l'accès) est dans contacts.ts.
 */
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { answerShareOffer, leaveShare } from "@/core/use-cases";
import { serviceDeps } from "@/server/services/deps";
import { type ActionState, idFrom, memberSession, text, toActionState } from "./helpers";

export async function answerShareOfferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const offerId = idFrom(formData, "offerId");
  const answer = text(formData, "answer", 3);
  if (!offerId || (answer !== "oui" && answer !== "non")) return { error: "Partage introuvable." };
  try {
    const session = await memberSession();
    await answerShareOffer(serviceDeps(), { userId: session.userId, offerId, accept: answer === "oui", via: "web" });
    refresh();
    return { ok: answer === "oui" ? "C'est fait." : "C'est noté." };
  } catch (error) {
    return toActionState(error, "répondre à un partage");
  }
}

export async function leaveShareAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const shareId = idFrom(formData, "shareId");
  if (!shareId) return { error: "Partage introuvable." };
  try {
    const session = await memberSession();
    await leaveShare(serviceDeps(), { userId: session.userId, shareId, via: "web" });
  } catch (error) {
    return toActionState(error, "quitter un partage");
  }
  redirect("/services?quitte=1");
}
