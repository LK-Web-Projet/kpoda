/**
 * Départ de la connexion Google : état + vérificateur PKCE en cookie, puis redirection vers Google.
 */
import { generateCodeVerifier, generateState } from "arctic";
import { cookies } from "next/headers";
import { connection, type NextRequest, NextResponse } from "next/server";
import { enforce } from "@/core/security";
import { type LoginErrorCode, loginErrorCode } from "@/lib/login-errors";
import { safeNextPath } from "@/lib/safe-path";
import { baseCookie, COOKIES, PENDING_COOKIE_MAX_AGE } from "@/server/auth/cookies";
import { authDeps } from "@/server/auth/deps";
import { GOOGLE_SCOPES, googleClient } from "@/server/auth/google";
import { requestContext } from "@/server/auth/request";

const backToLogin = (request: NextRequest, code: LoginErrorCode) => {
  const url = new URL("/connexion", request.url);
  url.searchParams.set("erreur", code);
  return NextResponse.redirect(url);
};

export async function GET(request: NextRequest) {
  // Toujours à la requête : jamais pré-rendue au build (configuration lue à l'exécution).
  await connection();
  const google = googleClient();
  if (!google) return backToLogin(request, "google_indisponible");

  const context = await requestContext();
  if (context.ipHash) {
    try {
      await enforce(authDeps().rateLimits, [["googleLoginStartPerIpHour", context.ipHash]]);
    } catch (error) {
      return backToLogin(request, loginErrorCode(error));
    }
  }

  const state = generateState();
  const codeVerifier = generateCodeVerifier();
  const next = safeNextPath(request.nextUrl.searchParams.get("suivant"));
  const url = google.client.createAuthorizationURL(state, codeVerifier, GOOGLE_SCOPES);
  url.searchParams.set("prompt", "select_account");

  (await cookies()).set(
    COOKIES.googleOAuth,
    `${state}.${codeVerifier}.${Buffer.from(next, "utf8").toString("base64url")}`,
    { ...baseCookie, maxAge: PENDING_COOKIE_MAX_AGE },
  );
  return NextResponse.redirect(url);
}
