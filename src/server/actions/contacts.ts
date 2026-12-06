"use server";

/**
 * Destinataires supplémentaires (documentation/idéé.md, section 11.3).
 * L'invitation WhatsApp elle-même part avec les rappels (étapes 7 et 8) : ici, elle est
 * enregistrée « en attente », avec toutes ses règles (refus, STOP, limites).
 */
import { refresh } from "next/cache";
import { inviteContact, removeContact } from "@/core/use-cases";
import { isWhatsAppEnabled, WHATSAPP_PAUSED } from "@/lib/whatsapp-pause";
import { serviceDeps } from "@/server/services/deps";
import { type ActionState, idFrom, memberSession, text, toActionState } from "./helpers";

export async function inviteContactAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  if (!isWhatsAppEnabled()) return { error: WHATSAPP_PAUSED.contacts };
  try {
    const session = await memberSession();
    await inviteContact(serviceDeps(), {
      userId: session.userId,
      phone: text(formData, "phone", 40) ?? "",
      label: text(formData, "label", 80) || null,
      via: "web",
    });
    refresh();
    return { ok: "Ajouté. Nous lui demanderons son accord sur WhatsApp avant de lui envoyer quoi que ce soit." };
  } catch (error) {
    return toActionState(error, "inviter un destinataire");
  }
}

export async function removeContactAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const contactId = idFrom(formData, "contactId");
  if (!contactId) return { error: "Destinataire introuvable." };
  try {
    const session = await memberSession();
    await removeContact(serviceDeps(), { userId: session.userId, contactId, via: "web" });
    refresh();
    return { ok: "Destinataire retiré." };
  } catch (error) {
    return toActionState(error, "retirer un destinataire");
  }
}
