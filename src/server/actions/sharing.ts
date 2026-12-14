"use server";

/**
 * Services partagés par un proche, côté de la personne qui les reçoit (étape 9 bis, partie 2) :
 * accepter ou refuser, quitter, et partager les siens en retour. L'autre côté (ouvrir ou fermer l'accès) est dans contacts.ts.
 */
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { answerShareOffer, leaveShare, shareBack, shareBackBlock } from "@/core/use-cases";
import { serviceDeps } from "@/server/services/deps";
import { type ActionState, idFrom, memberSession, servicesFrom, text, toActionState } from "./helpers";

export async function answerShareOfferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const offerId = idFrom(formData, "offerId");
  const answer = text(formData, "answer", 3);
  if (!offerId || (answer !== "oui" && answer !== "non")) return { error: "Partage introuvable." };
  let shareId: string;
  try {
    const session = await memberSession();
    const deps = serviceDeps();
    const result = await answerShareOffer(deps, { userId: session.userId, offerId, accept: answer === "oui", via: "web" });
    shareId = result.shareId;
    if (!result.accepted || (await shareBackBlock(deps, { userId: session.userId, shareId })) !== null) {
      refresh();
      return { ok: result.accepted ? "C'est fait." : "C'est noté." };
    }
  } catch (error) {
    return toActionState(error, "répondre à un partage");
  }
  // C'est le moment où l'on pense à partager aussi les siens : proposé, jamais fait d'office.
  redirect(`/destinataires?accepte=${shareId}`);
}

/** « Partager aussi mes services » avec une personne dont on a accepté le partage. */
export async function shareBackAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const shareId = idFrom(formData, "shareId");
  if (!shareId) return { error: "Partage introuvable." };
  const services = servicesFrom(formData);
  if (services === null) return { error: "Service introuvable." };
  try {
    const session = await memberSession();
    await shareBack(serviceDeps(), { userId: session.userId, shareId, services, via: "web" });
  } catch (error) {
    return toActionState(error, "partager en retour");
  }
  redirect("/destinataires?propose=1");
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
  redirect(text(formData, "from", 10) === "proches" ? "/destinataires?quitte=1" : "/services?quitte=1");
}
