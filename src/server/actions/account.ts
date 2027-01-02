"use server";

/**
 * Réglages (profil, email, canaux de réception), inscription, « Mes données » et « Nous contacter »
 * (documentation/idéé.md, sections 12.1, 12.2 et 12.5).
 */
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getEmailSender } from "@/channels/email";
import { confirmEmailVerification, phoneVerificationStatus, startEmailVerification, startPhoneVerification } from "@/core/auth";
import { track } from "@/core/analytics";
import {
  completeOnboarding,
  effectiveChannels,
  getProfile,
  type OptionalPurpose,
  updateConsents,
  updateProfile,
  updateReceptionChannels,
  updateReminderSettings,
} from "@/core/profile";
import { openTicketFromSite, rateTicket, replyFromSite, SUPPORT_MESSAGE_MAX } from "@/core/support";
import { ValidationError } from "@/core/errors";
import { isWhatsAppEnabled, WHATSAPP_PAUSED } from "@/lib/whatsapp-pause";
import { DELETE_CONFIRMATION, deleteUserAccount } from "@/server/account/data-rights";
import { COOKIES } from "@/server/auth/cookies";
import { authDeps } from "@/server/auth/deps";
import { requestContext } from "@/server/auth/request";
import { profileDeps, serviceDeps } from "@/server/services/deps";
import { noticeCustomerWaiting, supportDeps } from "@/server/support/deps";
import { whatsAppLink } from "@/server/whatsapp-link";
import { type ActionState, idFrom, memberSession, text, toActionState } from "./helpers";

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
      lastName: text(formData, "lastName", 120) ?? null,
      commune: text(formData, "commune", 60) ?? null,
      householdType: text(formData, "householdType", 20) ?? null,
    });
    refresh();
    return { ok: "Profil enregistré." };
  } catch (error) {
    return toActionState(error, "profil");
  }
}

// ───────────────────────────── Mon profil : canaux et email ─────────────────────────────

/** Cases cochées parmi celles affichées (champ caché « channels ») ; les autres ne changent pas. */
async function saveChannels(userId: string, formData: FormData): Promise<void> {
  const shown = (text(formData, "channels", 40) ?? "").split(",");
  const profile = await getProfile(profileDeps(), userId);
  await updateReceptionChannels(profileDeps(), {
    userId,
    email: shown.includes("email") ? formData.get("notifyByEmail") === "1" : profile.notifyByEmail,
    whatsapp: shown.includes("whatsapp") ? formData.get("notifyByWhatsapp") === "1" : profile.notifyByWhatsapp,
    via: "web",
  });
}

/** « Recevoir mes rappels par » : email, WhatsApp, ou les deux. */
export async function updateChannelsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const session = await memberSession();
    await saveChannels(session.userId, formData);
    refresh();
    const profile = await getProfile(profileDeps(), session.userId);
    // Même règle que l'envoi : une case WhatsApp cochée ne compte pas sans numéro relié, ou pendant une pause.
    const none = effectiveChannels(profile, isWhatsAppEnabled()).length === 0;
    return none ? { error: "Enregistré, mais vous ne recevrez aucun rappel pour le moment." } : { ok: "Choix enregistrés." };
  } catch (error) {
    return toActionState(error, "canaux de réception");
  }
}

export type EmailChangeState =
  | null
  | { readonly step: "email"; readonly error?: string }
  | { readonly step: "code"; readonly tokenId: string; readonly masked: string; readonly error?: string }
  | { readonly step: "done"; readonly masked: string };

/**
 * Ajouter ou changer son email : 1. l'adresse → un code y est envoyé ; 2. le code → l'adresse
 * est enregistrée. Un seul formulaire à deux étapes (champ caché « intent »).
 */
export async function emailChangeAction(prev: EmailChangeState, formData: FormData): Promise<EmailChangeState> {
  const intent = text(formData, "intent", 10);
  try {
    const session = await memberSession();
    const context = await requestContext();
    if (intent === "verifier" && prev?.step === "code") {
      await confirmEmailVerification(authDeps(), { userId: session.userId, tokenId: prev.tokenId, code: text(formData, "code", 20) ?? "" }, context);
      await track(profileDeps().analytics, "settings.updated", { section: "email", via: "web" }, { source: "web", userId: session.userId, now: new Date() });
      refresh();
      return { step: "done", masked: prev.masked };
    }
    if (intent === "autre") return { step: "email" };
    const started = await startEmailVerification(
      authDeps(),
      { userId: session.userId, email: text(formData, "email", 320) ?? "" },
      context,
      (to, code) => getEmailSender().sendLoginCode(to, code, "verify"),
    );
    return { step: "code", tokenId: started.tokenId, masked: started.maskedTarget };
  } catch (error) {
    const message = toActionState(error, "changer d'email")?.error;
    return prev?.step === "code" && intent === "verifier" ? { ...prev, error: message } : { step: "email", error: message };
  }
}

// ───────────────────────────── Inscription : étape « Vous » ─────────────────────────────

/** Prénom, nom et canaux de réception ; puis le numéro WhatsApp si on l'a coché, sinon le premier service. */
export async function onboardingYouAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let next = "/bienvenue/service";
  try {
    const session = await memberSession();
    await updateProfile(profileDeps(), {
      userId: session.userId,
      via: "web",
      displayName: text(formData, "displayName", 80) ?? null,
      lastName: text(formData, "lastName", 120) ?? null,
    });
    await saveChannels(session.userId, formData);
    const profile = await getProfile(profileDeps(), session.userId);
    if (!profile.notifyByEmail && !profile.notifyByWhatsapp) {
      return { error: "Cochez au moins une case : sinon, nous ne pourrons pas vous prévenir." };
    }
    if (isWhatsAppEnabled() && profile.notifyByWhatsapp && !profile.phoneVerified) next = "/bienvenue/numero";
  } catch (error) {
    return toActionState(error, "inscription");
  }
  redirect(next);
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
  // Dernière page de l'inscription : installer Kpoda sur l'appareil (facultatif), puis l'accueil.
  redirect("/bienvenue/installer");
}

// ───────────────────────────── Nous contacter ─────────────────────────────

export async function contactSupportAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const session = await memberSession();
    await openTicketFromSite(supportDeps(), {
      userId: session.userId,
      category: text(formData, "category", 40) ?? "",
      message: text(formData, "message", SUPPORT_MESSAGE_MAX + 1) ?? "",
    });
    await noticeCustomerWaiting(new Date());
    refresh();
    return { ok: "Message envoyé. Le service client vous répond sous 24 h ouvrées. La réponse s'affichera aussi sur cette page." };
  } catch (error) {
    return toActionState(error, "nous contacter");
  }
}

/** « Mes demandes » : répondre au service client. */
export async function replySupportAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ticketId = idFrom(formData, "ticketId");
  if (!ticketId) return { error: "Demande introuvable." };
  try {
    const session = await memberSession();
    await replyFromSite(supportDeps(), { userId: session.userId, ticketId, message: text(formData, "message", SUPPORT_MESSAGE_MAX + 1) ?? "" });
    await noticeCustomerWaiting(new Date());
    refresh();
    return { ok: "Message envoyé." };
  } catch (error) {
    return toActionState(error, "répondre au service client");
  }
}

/** « Mes demandes » : satisfait ou non, une fois la demande terminée. */
export async function rateSupportAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ticketId = idFrom(formData, "ticketId");
  if (!ticketId) return { error: "Demande introuvable." };
  try {
    const session = await memberSession();
    const satisfied = formData.get("answer") === "oui";
    await rateTicket(supportDeps(), { userId: session.userId, ticketId, satisfied });
    await track(serviceDeps().analytics, "support.rated", { satisfied, via: "web" }, { source: "web", userId: session.userId, now: new Date() });
    refresh();
    return { ok: "Merci pour votre réponse 🙏" };
  } catch (error) {
    return toActionState(error, "satisfaction");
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
