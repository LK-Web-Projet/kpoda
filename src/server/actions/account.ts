"use server";

/**
 * Réglages, inscription (étapes 1 et 3), « Mes données » et « Nous contacter »
 * (documentation/idéé.md, sections 12.1, 12.2 et 12.5).
 */
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { phoneVerificationStatus, startPhoneVerification } from "@/core/auth";
import { track } from "@/core/analytics";
import { completeOnboarding, getProfile, type OptionalPurpose, updateConsents, updateProfile, updateReminderSettings } from "@/core/profile";
import { enforce } from "@/core/security";
import { ValidationError } from "@/core/errors";
import { isWhatsAppEnabled, WHATSAPP_PAUSED } from "@/lib/whatsapp-pause";
import { DELETE_CONFIRMATION, deleteUserAccount } from "@/server/account/data-rights";
import { openSupportTicket, SUPPORT_CATEGORIES, SUPPORT_MESSAGE_MAX, type SupportCategory } from "@/server/account/support";
import { COOKIES } from "@/server/auth/cookies";
import { authDeps } from "@/server/auth/deps";
import { requestContext } from "@/server/auth/request";
import { profileDeps, serviceDeps } from "@/server/services/deps";
import { whatsAppLink } from "@/server/whatsapp-link";
import { type ActionState, memberSession, text, toActionState } from "./helpers";

// ───────────────────────────── Numéro WhatsApp ─────────────────────────────

export type PhoneVerifyState =
  | null
  | { readonly error: string }
  | { readonly code: string; readonly href: string; readonly simulated: boolean };

/** « Vérifier sur WhatsApp » : crée la demande, renvoie le lien qui ouvre WhatsApp avec le message. */
export async function startPhoneVerificationAction(): Promise<PhoneVerifyState> {
  if (!isWhatsAppEnabled()) return { error: WHATSAPP_PAUSED.phone };
  try {
    const session = await memberSession();
    const { device } = await requestContext();
    const started = await startPhoneVerification(authDeps(), { userId: session.userId, device });
    return { code: started.code, ...whatsAppLink(started.message) };
  } catch (error) {
    return { error: toActionState(error, "vérifier le numéro")?.error ?? "Indisponible." };
  }
}

export type PhonePoll = { readonly verified: boolean; readonly messageReceived: boolean; readonly expired: boolean };

/** Interrogée toutes les quelques secondes par l'écran d'attente. */
export async function pollPhoneVerificationAction(): Promise<PhonePoll> {
  const session = await memberSession();
  const profile = await getProfile(profileDeps(), session.userId);
  if (profile.phoneVerified) return { verified: true, messageReceived: true, expired: false };
  return { verified: false, ...(await phoneVerificationStatus(authDeps(), session.userId)) };
}

// ───────────────────────────── Réglages ─────────────────────────────

export async function updateRemindersAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const session = await memberSession();
    await updateReminderSettings(profileDeps(), {
      userId: session.userId,
      via: "web",
      reminderDay: text(formData, "reminderDay", 4),
      reminderHour: text(formData, "reminderHour", 4),
      notifications: formData.getAll("notifications").filter((v): v is string => typeof v === "string"),
    });
    refresh();
    return { ok: "Rappels enregistrés." };
  } catch (error) {
    return toActionState(error, "rappels");
  }
}

export async function updateProfileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const session = await memberSession();
    await updateProfile(profileDeps(), {
      userId: session.userId,
      via: "web",
      displayName: text(formData, "displayName", 80) ?? null,
      commune: text(formData, "commune", 60) ?? null,
      householdType: text(formData, "householdType", 20) ?? null,
    });
    refresh();
    return { ok: "Profil enregistré." };
  } catch (error) {
    return toActionState(error, "profil");
  }
}

export async function updateConsentsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const session = await memberSession();
    const choices: Record<OptionalPurpose, boolean> = {
      analytics: formData.get("analytics") === "on",
      model_training: formData.get("model_training") === "on",
      marketing: formData.get("marketing") === "on",
    };
    const { changed } = await updateConsents(profileDeps(), { userId: session.userId, choices, via: "web" });
    refresh();
    return { ok: changed.length === 0 ? "Aucun changement." : "Vos choix sont enregistrés." };
  } catch (error) {
    return toActionState(error, "consentements");
  }
}

// ───────────────────────────── Inscription : dernière étape ─────────────────────────────

export async function completeOnboardingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const session = await memberSession();
    await completeOnboarding(profileDeps(), {
      userId: session.userId,
      reminderDay: text(formData, "reminderDay", 4),
      reminderHour: text(formData, "reminderHour", 4),
      notifications: formData.getAll("notifications").filter((v): v is string => typeof v === "string"),
      commune: text(formData, "commune", 60) ?? null,
      householdType: text(formData, "householdType", 20) ?? null,
      acquisitionSource: text(formData, "acquisitionSource", 20) ?? null,
      modelTraining: formData.get("ia") === "on",
    });
  } catch (error) {
    return toActionState(error, "fin de l'inscription");
  }
  redirect("/accueil?bienvenue=1");
}

// ───────────────────────────── Nous contacter ─────────────────────────────

/** Caractères de contrôle remplacés par une espace (retours à la ligne gardés). */
function withoutControlChars(value: string): string {
  return [...value].map((c) => (c === "\n" || (c >= " " && c !== "\u007f") ? c : " ")).join("");
}

export async function contactSupportAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const session = await memberSession();
    const category = text(formData, "category", 40) ?? "";
    const message = withoutControlChars(text(formData, "message", SUPPORT_MESSAGE_MAX + 1) ?? "").trim();
    if (!(category in SUPPORT_CATEGORIES)) throw new ValidationError("Choisissez le sujet de votre demande.", "category");
    if (message.length < 10) throw new ValidationError("Décrivez votre demande en quelques mots (10 caractères au moins).", "message");
    if (message.length > SUPPORT_MESSAGE_MAX) throw new ValidationError(`${SUPPORT_MESSAGE_MAX} caractères au plus.`, "message");
    const now = new Date();
    await enforce(serviceDeps().rateLimits, [["supportTicketPerUserDay", session.userId]], now);
    await openSupportTicket({ userId: session.userId, category: category as SupportCategory, message, now });
    await track(serviceDeps().analytics, "support.contacted", { category, via: "web" }, { source: "web", userId: session.userId, now });
    return { ok: "Message envoyé. Le service client vous répond sous 24 h ouvrées, sur WhatsApp ou par email." };
  } catch (error) {
    return toActionState(error, "nous contacter");
  }
}

// ───────────────────────────── Supprimer son compte ─────────────────────────────

export async function deleteAccountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const session = await memberSession();
    if ((text(formData, "confirmation", 20) ?? "").trim().toUpperCase() !== DELETE_CONFIRMATION) {
      throw new ValidationError(`Pour confirmer, écrivez ${DELETE_CONFIRMATION} dans la case.`, "confirmation");
    }
    const now = new Date();
    const stats = await deleteUserAccount(session.userId, now);
    // Sans pseudonyme : le compte n'existe plus.
    await track(serviceDeps().analytics, "account.deleted", stats, { source: "web", now });
    (await cookies()).delete(COOKIES.session);
  } catch (error) {
    return toActionState(error, "supprimer le compte");
  }
  redirect("/?compte=supprime");
}
