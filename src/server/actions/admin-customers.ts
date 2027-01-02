"use server";

/**
 * Actions de la fiche client du back-office (documentation/back-office.md, 3.2).
 * Session de l'équipe + permission (src/server/staff/actor.ts), puis cas d'usage du noyau
 * (src/core/staff/customers.ts), qui revérifie la permission et journalise.
 */
import { revalidatePath } from "next/cache";
import {
  forceCustomerSync,
  revealCustomerContact,
  revealServiceReference,
  revokeCustomerSessions,
  setCustomerSuspended,
  setCustomerTester,
  unblockCustomer,
} from "@/core/staff";
import { type E164, formatPhoneInternational } from "@/core/format/phone";
import { customerAdminDeps } from "@/server/staff/customers-deps";
import { staffActor } from "@/server/staff/actor";
import { type ActionState, idFrom, text, toActionState } from "./helpers";

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
const refresh = (userId: string) => revalidatePath(`/admin/utilisateurs/${userId}`);

/** Le numéro ou l'adresse en entier : renvoyé une fois, jamais gardé dans la page. */
export async function revealContactAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = idFrom(formData, "userId");
  const field = formData.get("field") === "email" ? "email" : "phone";
  if (!userId) return { error: "Client introuvable." };
  try {
    const { actor, context } = await staffActor("users.reveal");
    const value = await revealCustomerContact(customerAdminDeps(), actor, { userId, field, reason: text(formData, "reason", 500) ?? "" }, context);
    return { ok: field === "phone" ? formatPhoneInternational(value as E164) : value };
  } catch (error) {
    return toActionState(error, "fiche client : affichage");
  }
}

/** La référence d'un service en entier (compteur, abonné) : renvoyée une fois, jamais gardée dans la page. */
export async function revealReferenceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = idFrom(formData, "userId");
  const followId = idFrom(formData, "followId");
  if (!userId || !followId) return { error: "Service introuvable." };
  try {
    const { actor, context } = await staffActor("users.reveal");
    const references = await revealServiceReference(customerAdminDeps(), actor, { userId, followId, reason: text(formData, "reason", 500) ?? "" }, context);
    return { ok: references.map(({ label, value }) => `${label} : ${value}`).join(" · ") };
  } catch (error) {
    return toActionState(error, "fiche client : référence");
  }
}

export async function forceSyncAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = idFrom(formData, "userId");
  const followId = idFrom(formData, "followId");
  if (!userId || !followId) return { error: "Service introuvable." };
  try {
    const { actor, context } = await staffActor("users.assist");
    const result = await forceCustomerSync(customerAdminDeps(), actor, { userId, followId }, context);
    refresh(userId);
    if (result.status !== "ok") return { error: result.message ?? `Vérification sans réponse exploitable (${result.status}).` };
    return { ok: `Vérifié : ${plural(result.openDues, "facture")} à payer.` };
  } catch (error) {
    return toActionState(error, "fiche client : vérification");
  }
}

export async function revokeSessionsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = idFrom(formData, "userId");
  if (!userId) return { error: "Client introuvable." };
  try {
    const { actor, context } = await staffActor("users.assist");
    const { closed } = await revokeCustomerSessions(customerAdminDeps(), actor, { userId, reason: text(formData, "reason", 500) ?? "" }, context);
    refresh(userId);
    return { ok: closed > 0 ? `${plural(closed, "session")} fermée${closed > 1 ? "s" : ""}.` : "Aucune session ouverte." };
  } catch (error) {
    return toActionState(error, "fiche client : sessions");
  }
}

export async function setSuspendedAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = idFrom(formData, "userId");
  if (!userId) return { error: "Client introuvable." };
  const suspended = formData.get("suspended") === "1";
  try {
    const { actor, context } = await staffActor("users.suspend");
    await setCustomerSuspended(customerAdminDeps(), actor, { userId, suspended, reason: text(formData, "reason", 500) ?? "" }, context);
    refresh(userId);
    return { ok: suspended ? "Compte suspendu : sessions fermées, rappels et bot arrêtés." : "Compte réactivé." };
  } catch (error) {
    return toActionState(error, "fiche client : suspension");
  }
}

/** Membre testeur : voit aussi les fournisseurs en essai. Repasser en client ne touche à rien d'autre. */
export async function setTesterAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = idFrom(formData, "userId");
  if (!userId) return { error: "Client introuvable." };
  const tester = formData.get("tester") === "1";
  try {
    const { actor, context } = await staffActor("users.tester");
    const { changed } = await setCustomerTester(customerAdminDeps(), actor, { userId, tester, reason: text(formData, "reason", 500) }, context);
    refresh(userId);
    revalidatePath("/admin/utilisateurs");
    if (!changed) return { ok: tester ? "Déjà membre testeur." : "Déjà client." };
    return { ok: tester ? "Passé en membre testeur : il voit aussi les fournisseurs en essai." : "Repassé en client. Son ancienneté de membre testeur est gardée." };
  } catch (error) {
    return toActionState(error, "fiche client : membre testeur");
  }
}

export async function unblockAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = idFrom(formData, "userId");
  if (!userId) return { error: "Client introuvable." };
  try {
    const { actor, context } = await staffActor("users.assist");
    const { lifted } = await unblockCustomer(customerAdminDeps(), actor, { userId, reason: text(formData, "reason", 500) ?? "" }, context);
    refresh(userId);
    return { ok: lifted > 0 ? `${plural(lifted, "blocage")} levé${lifted > 1 ? "s" : ""}.` : "Aucun blocage en cours." };
  } catch (error) {
    return toActionState(error, "fiche client : déblocage");
  }
}
