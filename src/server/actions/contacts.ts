"use server";

/**
 * Proches (documentation/idéé.md, section 11.3) : par email, sur WhatsApp, ou les deux.
 * Les premiers messages partent avec les rappels (worker) : ici, le proche est enregistré
 * « en attente », avec toutes ses règles (refus, STOP, « Ne plus recevoir », limites).
 */
import { refresh } from "next/cache";
import { inviteContact, removeContact, unsubscribeContact } from "@/core/use-cases";
import { isWhatsAppEnabled, WHATSAPP_PAUSED } from "@/lib/whatsapp-pause";
import { serviceDeps } from "@/server/services/deps";
import { type ActionState, idFrom, memberSession, text, toActionState } from "./helpers";

export async function inviteContactAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const byEmail = formData.get("byEmail") === "1";
  const byWhatsapp = formData.get("byWhatsapp") === "1";
  if (!byEmail && !byWhatsapp) return { error: "Cochez « Par email » ou « Sur WhatsApp »." };
  if (byWhatsapp && !isWhatsAppEnabled()) return { error: WHATSAPP_PAUSED.contacts };
  const email = byEmail ? (text(formData, "email", 254) ?? "").trim() : null;
  const phone = byWhatsapp ? (text(formData, "phone", 40) ?? "").trim() : null;
  if (email === "") return { error: "Indiquez son adresse email.", field: "email" };
  if (phone === "") return { error: "Indiquez son numéro WhatsApp.", field: "phone" };
  try {
    const session = await memberSession();
    const contact = await inviteContact(serviceDeps(), {
      userId: session.userId,
      email,
      phone,
      label: text(formData, "label", 80) || null,
      via: "web",
    });
    refresh();
    const parts = [
      contact.email ? "Nous lui envoyons un premier email pour lui dire que vous l'avez ajouté." : null,
      contact.whatsapp ? "Sur WhatsApp, nous lui demanderons d'abord son accord." : null,
    ].filter(Boolean);
    return { ok: `Ajouté. ${parts.join(" ")}` };
  } catch (error) {
    return toActionState(error, "ajouter un proche");
  }
}

export async function removeContactAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const personId = idFrom(formData, "personId");
  if (!personId) return { error: "Proche introuvable." };
  try {
    const session = await memberSession();
    await removeContact(serviceDeps(), { userId: session.userId, personId, via: "web" });
    refresh();
    return { ok: "Proche retiré." };
  } catch (error) {
    return toActionState(error, "retirer un proche");
  }
}

/** « Ne plus recevoir » (page publique /arret/<jeton>, sans compte) : le jeton signé suffit. */
export async function unsubscribeContactAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const token = text(formData, "token", 200) ?? "";
  try {
    await unsubscribeContact(serviceDeps(), { token });
    refresh();
    return { ok: "C'est fait : vous ne recevrez plus d'emails de rappel de Kpoda à cette adresse." };
  } catch (error) {
    return toActionState(error, "ne plus recevoir");
  }
}
