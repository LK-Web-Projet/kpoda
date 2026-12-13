"use server";

/**
 * Actions de la boîte de réception (documentation/back-office.md, section 4).
 * Session de l'équipe + permission (src/server/staff/actor.ts), puis cas d'usage du noyau
 * (src/core/support), qui revérifie la permission et journalise.
 */
import { revalidatePath } from "next/cache";
import {
  addStarterResponses,
  addTicketNote,
  deleteCanned,
  reopenTicket,
  type ReplyRoute,
  replyToTicket,
  resolveTicket,
  saveCanned,
  SUPPORT_REPLY_MAX,
  updateTicket,
} from "@/core/support";
import { staffActor } from "@/server/staff/actor";
import { supportDeps } from "@/server/support/deps";
import { type ActionState, idFrom, text, toActionState } from "./helpers";

const NOT_FOUND: ActionState = { error: "Demande introuvable." };

function refreshTicket(ticketId: string): void {
  revalidatePath("/admin/support");
  revalidatePath(`/admin/support/${ticketId}`);
}

const SENT: Record<ReplyRoute, string> = {
  whatsapp: "Réponse envoyée sur WhatsApp. Le bot se tait pendant l'échange.",
  whatsapp_template: "Le client reçoit un message WhatsApp avec le bouton « Voir la réponse ».",
  email: "Réponse envoyée par email.",
  site: "Réponse enregistrée : le client la lira sur sa page Aide (aucun email ni numéro vérifié).",
};

export async function replyTicketAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ticketId = idFrom(formData, "ticketId");
  if (!ticketId) return NOT_FOUND;
  try {
    const { actor, context } = await staffActor("support.inbox");
    const { via } = await replyToTicket(supportDeps(), actor, { ticketId, text: text(formData, "text", SUPPORT_REPLY_MAX + 1) ?? "" }, context);
    refreshTicket(ticketId);
    return { ok: SENT[via] };
  } catch (error) {
    return toActionState(error, "support : réponse");
  }
}

export async function resolveTicketAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ticketId = idFrom(formData, "ticketId");
  if (!ticketId) return NOT_FOUND;
  try {
    const { actor, context } = await staffActor("support.inbox");
    const { asked } = await resolveTicket(supportDeps(), actor, { ticketId }, context);
    refreshTicket(ticketId);
    return { ok: asked ? "Demande terminée. Le client est invité à dire s'il est satisfait." : "Demande terminée." };
  } catch (error) {
    return toActionState(error, "support : résolution");
  }
}

export async function reopenTicketAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ticketId = idFrom(formData, "ticketId");
  if (!ticketId) return NOT_FOUND;
  try {
    const { actor, context } = await staffActor("support.inbox");
    await reopenTicket(supportDeps(), actor, { ticketId }, context);
    refreshTicket(ticketId);
    return { ok: "Demande rouverte." };
  } catch (error) {
    return toActionState(error, "support : réouverture");
  }
}

export async function updateTicketAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ticketId = idFrom(formData, "ticketId");
  if (!ticketId) return NOT_FOUND;
  try {
    const { actor, context } = await staffActor("support.inbox");
    await updateTicket(
      supportDeps(),
      actor,
      { ticketId, category: text(formData, "category", 40), priority: text(formData, "priority", 10), assigneeId: idFrom(formData, "assigneeId") },
      context,
    );
    refreshTicket(ticketId);
    return { ok: "Enregistré." };
  } catch (error) {
    return toActionState(error, "support : classement");
  }
}

export async function addNoteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ticketId = idFrom(formData, "ticketId");
  if (!ticketId) return NOT_FOUND;
  try {
    const { actor, context } = await staffActor("support.inbox");
    await addTicketNote(supportDeps(), actor, { ticketId, text: text(formData, "text", SUPPORT_REPLY_MAX + 1) ?? "" }, context);
    refreshTicket(ticketId);
    return { ok: "Note ajoutée." };
  } catch (error) {
    return toActionState(error, "support : note");
  }
}

// ─── Réponses types ───

const CANNED_PATH = "/admin/support/reponses";

export async function saveCannedAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const id = idFrom(formData, "id");
  try {
    const { actor, context } = await staffActor("support.canned");
    await saveCanned(
      supportDeps(),
      actor,
      { id, title: text(formData, "title", 200) ?? "", text: text(formData, "text", SUPPORT_REPLY_MAX + 1) ?? "" },
      context,
    );
    revalidatePath(CANNED_PATH);
    return { ok: id ? "Réponse modifiée." : "Réponse ajoutée." };
  } catch (error) {
    return toActionState(error, "réponses types : enregistrement");
  }
}

export async function deleteCannedAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const id = idFrom(formData, "id");
  if (!id) return { error: "Réponse introuvable." };
  try {
    const { actor, context } = await staffActor("support.canned");
    await deleteCanned(supportDeps(), actor, { id }, context);
    revalidatePath(CANNED_PATH);
    return { ok: "Réponse supprimée." };
  } catch (error) {
    return toActionState(error, "réponses types : suppression");
  }
}

export async function addStarterResponsesAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  void _prev;
  void _formData;
  try {
    const { actor, context } = await staffActor("support.canned");
    const { added } = await addStarterResponses(supportDeps(), actor, context);
    revalidatePath(CANNED_PATH);
    return { ok: added > 0 ? `${added} réponse${added > 1 ? "s" : ""} ajoutée${added > 1 ? "s" : ""}.` : "Elles sont déjà toutes là." };
  } catch (error) {
    return toActionState(error, "réponses types : départ");
  }
}
