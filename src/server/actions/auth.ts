"use server";

/**
 * Actions de connexion (documentation/idéé.md, section 12.1 ; securite.md, section 4.1).
 * Chaque action : validation Zod → limites et captcha → noyau (src/core/auth) → cookie.
 * Les messages renvoyés sont en français simple et ne disent jamais si un compte existe.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getEmailSender } from "@/channels/email";
import { getWhatsAppSender } from "@/channels/whatsapp/client";
import {
  checkWhatsAppLogin,
  consumeSiteLink,
  endSession,
  requestLoginCode,
  revokeSession as revokeSessionCore,
  startWhatsAppLogin,
  verifyLoginCode,
} from "@/core/auth";
import { acceptSignupConsents } from "@/core/consent";
import { isDomainError } from "@/core/errors";
import { getConfig } from "@/lib/config";
import { logger } from "@/lib/logger";
import { loginErrorCode } from "@/lib/login-errors";
import { safeNextPath } from "@/lib/safe-path";
import { isWhatsAppEnabled, WHATSAPP_PAUSED } from "@/lib/whatsapp-pause";
import { baseCookie, COOKIES, PENDING_COOKIE_MAX_AGE } from "@/server/auth/cookies";
import { authDeps } from "@/server/auth/deps";
import { openSession } from "@/server/auth/login";
import { encodePendingCode, encodePendingWhatsApp, readPendingCode, readPendingWhatsApp } from "@/server/auth/pending";
import { requestContext } from "@/server/auth/request";
import { getCurrentSession, requireUser } from "@/server/auth/session";
import { verifyTurnstile } from "@/server/auth/turnstile";

export type FormState = { readonly error?: string; readonly field?: string } | null;

const GENERIC_ERROR = "Un problème est survenu. Réessayez dans un instant.";

function toFormState(error: unknown, context: string): FormState {
  if (isDomainError(error)) {
    return { error: error.userMessage, field: "field" in error ? (error.field as string | undefined) : undefined };
  }
  logger.error(`Connexion : erreur inattendue (${context})`, {
    error: error instanceof Error ? error.message : String(error),
  });
  return { error: GENERIC_ERROR };
}

// ─── Code par email (ou par WhatsApp, en repli) ───

const requestSchema = z.discriminatedUnion("channel", [
  z.object({ channel: z.literal("email"), email: z.string().max(320) }),
  z.object({ channel: z.literal("whatsapp"), phone: z.string().max(40) }),
]);

export async function requestCodeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = requestSchema.safeParse({
    channel: formData.get("channel"),
    email: formData.get("email") ?? undefined,
    phone: formData.get("phone") ?? undefined,
  });
  if (!parsed.success) return { error: "Formulaire incomplet. Réessayez." };
  if (parsed.data.channel === "whatsapp" && !isWhatsAppEnabled()) return { error: WHATSAPP_PAUSED.login };

  const context = await requestContext();
  if (!(await verifyTurnstile(formData.get("cf-turnstile-response"), context.ip))) {
    return { error: "Vérification anti-robot échouée. Rechargez la page et réessayez." };
  }

  const next = safeNextPath(formData.get("suivant"));
  try {
    const deps = authDeps();
    const requested =
      parsed.data.channel === "email"
        ? await requestLoginCode(deps, { channel: "email", input: parsed.data.email }, context, (to, code) =>
            getEmailSender().sendLoginCode(to, code),
          )
        : await requestLoginCode(
            deps,
            { channel: "whatsapp", input: parsed.data.phone, allowedCallingCodes: getConfig().allowedCallingCodes },
            context,
            async (to, code) => {
              await getWhatsAppSender().sendAuthCode(to, code);
            },
          );
    const pending = encodePendingCode({ tokenId: requested.tokenId, maskedTarget: requested.maskedTarget, next });
    (await cookies()).set(COOKIES.pendingCode, pending, {
      ...baseCookie,
      maxAge: PENDING_COOKIE_MAX_AGE,
    });
  } catch (error) {
    return toFormState(error, "demande de code");
  }
  redirect("/connexion/code");
}

const verifySchema = z.object({ code: z.string().max(20) });

export async function verifyCodeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = verifySchema.safeParse({ code: formData.get("code") });
  if (!parsed.success) return { error: "Le code a 6 chiffres.", field: "code" };

  const pending = await readPendingCode();
  if (!pending) return { error: "Cette demande a expiré. Demandez un nouveau code." };

  const context = await requestContext();
  try {
    const login = await verifyLoginCode(authDeps(), { tokenId: pending.tokenId, code: parsed.data.code }, context);
    await openSession(login.userId, login.method, context);
  } catch (error) {
    return toFormState(error, "vérification du code");
  }
  redirect(pending.next);
}

// ─── WhatsApp (message prérempli) ───

export async function startWhatsAppAction(formData: FormData): Promise<void> {
  if (!isWhatsAppEnabled()) redirect("/connexion?erreur=whatsapp_indisponible");
  const context = await requestContext();
  const next = safeNextPath(formData.get("suivant"));
  try {
    const started = await startWhatsAppLogin(authDeps(), context);
    (await cookies()).set(
      COOKIES.pendingWhatsApp,
      encodePendingWhatsApp({ browserSecret: started.browserSecret, code: started.code, next }),
      { ...baseCookie, maxAge: PENDING_COOKIE_MAX_AGE },
    );
  } catch (error) {
    toFormState(error, "connexion WhatsApp");
    redirect(`/connexion?erreur=${loginErrorCode(error)}`);
  }
  redirect("/connexion/whatsapp");
}

export type WhatsAppPoll =
  | { readonly status: "waiting"; readonly messageReceived: boolean }
  | { readonly status: "expired" }
  | { readonly status: "confirmed"; readonly next: string };

/** Appelée toutes les quelques secondes par la page /connexion/whatsapp. */
export async function pollWhatsAppAction(): Promise<WhatsAppPoll> {
  const pending = await readPendingWhatsApp();
  if (!pending) return { status: "expired" };
  try {
    const result = await checkWhatsAppLogin(authDeps(), pending.browserSecret);
    if (result.status === "waiting") return { status: "waiting", messageReceived: result.messageReceived };
    if (result.status === "expired") return { status: "expired" };
    await openSession(result.userId, "whatsapp", await requestContext());
    return { status: "confirmed", next: pending.next };
  } catch (error) {
    toFormState(error, "suivi WhatsApp");
    return { status: "expired" };
  }
}

// ─── « Ouvrir le site » depuis le bot (lien à usage unique, 15 min) ───

/** Bouton « Se connecter » de la page /connexion/lien/<jeton> : consomme le lien, puis ouvre la session. */
export async function openSiteLinkAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const token = z.string().max(300).safeParse(formData.get("token"));
  if (!token.success) return { error: "Lien invalide." };
  const context = await requestContext();
  try {
    const { userId } = await consumeSiteLink(authDeps(), { token: token.data, ipHash: context.ipHash });
    await openSession(userId, "whatsapp", context);
  } catch (error) {
    return toFormState(error, "lien du bot");
  }
  redirect("/accueil");
}

// ─── Déconnexion, appareils, consentements ───

export async function logoutAction(): Promise<void> {
  const session = await getCurrentSession();
  if (session) await endSession(authDeps(), session);
  (await cookies()).delete(COOKIES.session);
  redirect("/connexion");
}

const revokeSchema = z.object({ sessionId: z.string().regex(/^[a-z0-9]{10,40}$/) });

export async function revokeSessionAction(formData: FormData): Promise<void> {
  const session = await requireUser();
  const parsed = revokeSchema.safeParse({ sessionId: formData.get("sessionId") });
  if (!parsed.success) redirect("/parametres/appareils");
  if (parsed.data.sessionId === session.sessionId) {
    // Se déconnecter soi-même : même effet que « Se déconnecter ».
    await logoutAction();
    return;
  }
  // Seule une session du même compte peut être supprimée (vérifié dans le noyau).
  await revokeSessionCore(authDeps(), { userId: session.userId, sessionId: parsed.data.sessionId });
  redirect("/parametres/appareils?deconnecte=1");
}

export async function acceptTermsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requireUser();
  if (formData.get("conditions") !== "on") {
    return { error: "Pour continuer, acceptez les conditions et la politique de confidentialité.", field: "conditions" };
  }
  try {
    const deps = authDeps();
    await acceptSignupConsents(
      { consents: deps.consents, audit: deps.audit },
      // Le choix « IA » est demandé à l'étape 3 de l'inscription (« Vos rappels ») : décoché ici.
      { userId: session.userId, modelTraining: false, channel: "web" },
    );
  } catch (error) {
    return toFormState(error, "consentements");
  }
  redirect("/bienvenue/vous");
}
