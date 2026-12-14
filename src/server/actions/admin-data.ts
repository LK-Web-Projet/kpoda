"use server";

/**
 * Demandes de droits dans le back-office (documentation/back-office.md, 3.7).
 * Session de l'équipe + permission, puis noyau (src/core/staff/data-requests.ts), qui revérifie et journalise.
 */
import { refresh, revalidatePath } from "next/cache";
import { closeDataRequest, deleteRequestedAccount, recordDataRequest, sendRequestedExport } from "@/core/staff";
import { staffActor } from "@/server/staff/actor";
import { dataRequestDeps } from "@/server/staff/data-requests-deps";
import { type ActionState, idFrom, text, toActionState } from "./helpers";

const reasonOf = (formData: FormData) => text(formData, "reason", 501) ?? "";
const NOT_FOUND = { error: "Demande introuvable." } as const;

function refreshLists(): void {
  revalidatePath("/admin/donnees");
  refresh();
}

export async function recordDataRequestAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = idFrom(formData, "userId");
  if (!userId) return { error: "Client introuvable." };
  try {
    const { actor, context } = await staffActor("data.requests");
    await recordDataRequest(dataRequestDeps(), actor, { userId, type: text(formData, "type", 20), reason: reasonOf(formData) }, context);
    refreshLists();
    return { ok: "Demande enregistrée : elle est maintenant à traiter." };
  } catch (error) {
    return toActionState(error, "demande de droits : enregistrer");
  }
}

export async function sendExportAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const requestId = idFrom(formData, "requestId");
  if (!requestId) return NOT_FOUND;
  try {
    const { actor, context } = await staffActor("data.requests");
    await sendRequestedExport(dataRequestDeps(), actor, { requestId, reason: reasonOf(formData) }, context);
    refreshLists();
    return { ok: "Lien envoyé à l'adresse du client." };
  } catch (error) {
    return toActionState(error, "demande de droits : envoyer les données");
  }
}

export async function deleteAccountByStaffAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const requestId = idFrom(formData, "requestId");
  if (!requestId) return NOT_FOUND;
  try {
    const { actor, context } = await staffActor("data.requests");
    await deleteRequestedAccount(dataRequestDeps(), actor, { requestId, confirmation: text(formData, "confirmation", 20) ?? "", reason: reasonOf(formData) }, context);
    refreshLists();
    return { ok: "Compte supprimé." };
  } catch (error) {
    return toActionState(error, "demande de droits : supprimer le compte");
  }
}

export async function closeDataRequestAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const requestId = idFrom(formData, "requestId");
  if (!requestId) return NOT_FOUND;
  const done = formData.get("done") === "1";
  try {
    const { actor, context } = await staffActor("data.requests");
    await closeDataRequest(dataRequestDeps(), actor, { requestId, done, reason: reasonOf(formData) }, context);
    refreshLists();
    return { ok: done ? "Demande terminée." : "Demande refusée." };
  } catch (error) {
    return toActionState(error, "demande de droits : terminer");
  }
}
