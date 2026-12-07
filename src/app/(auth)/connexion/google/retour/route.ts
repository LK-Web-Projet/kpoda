/**
 * Retour de Google : vérification de l'état (anti-CSRF), échange du code avec le vérificateur
 * PKCE, contrôle du jeton d'identité, rattachement au compte, puis session.
 */
import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { loginWithGoogle } from "@/core/auth";
import { isDomainError } from "@/core/errors";
import { type LoginErrorCode, loginErrorCode } from "@/lib/login-errors";
import { safeEqual } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { safeNextPath } from "@/lib/safe-path";
import { COOKIES } from "@/server/auth/cookies";
import { authDeps } from "@/server/auth/deps";
import { exchangeGoogleCode, googleClient } from "@/server/auth/google";
import { openSession } from "@/server/auth/login";
import { requestContext } from "@/server/auth/request";

const backToLogin = (request: NextRequest, code: LoginErrorCode) => {
  const url = new URL("/connexion", request.url);
  url.searchParams.set("erreur", code);
  return NextResponse.redirect(url);
};

export async function GET(request: NextRequest) {
  const jar = await cookies();
  const stored = jar.get(COOKIES.googleOAuth)?.value;
  jar.delete(COOKIES.googleOAuth); // usage unique, quel que soit le résultat

  const params = request.nextUrl.searchParams;
  // La personne a annulé sur l'écran de Google.
  if (params.get("error")) return backToLogin(request, "google_annule");

  const [storedState, codeVerifier, nextB64] = stored?.split(".") ?? [];
  const state = params.get("state");
  const code = params.get("code");
  const google = googleClient();
  if (!google || !storedState || !codeVerifier || !state || !code || code.length > 2048 || !safeEqual(state, storedState)) {
    return backToLogin(request, "google_echec");
  }

  const context = await requestContext();
  try {
    const claims = await exchangeGoogleCode(google.client, code, codeVerifier);
    const account = await loginWithGoogle(authDeps(), claims, {
      clientId: google.clientId,
      now: new Date(),
      ipHash: context.ipHash,
    });
    await openSession(account.userId, "google", context);
  } catch (error) {
    if (isDomainError(error)) return backToLogin(request, loginErrorCode(error, "google_echec"));
    logger.error("Connexion Google : échec de l'échange", { error: error instanceof Error ? error.name : "inconnue" });
    return backToLogin(request, "google_echec");
  }

  const next = safeNextPath(nextB64 ? Buffer.from(nextB64, "base64url").toString("utf8") : "");
  return NextResponse.redirect(new URL(next, request.url));
}
