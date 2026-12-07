/**
 * OAuth 2.0 Google avec PKCE (bibliothèque Arctic) : création de l'adresse d'autorisation
 * et échange du code. La règle métier (adresse vérifiée, rattachement) est dans src/core/auth/google.ts.
 */
import "server-only";
import { decodeIdToken, Google } from "arctic";
import { getConfig } from "@/lib/config";

export const GOOGLE_SCOPES = ["openid", "email", "profile"];
export const GOOGLE_CALLBACK_PATH = "/connexion/google/retour";

export function googleClient(): { client: Google; clientId: string } | null {
  const config = getConfig();
  if (!config.google) return null;
  return {
    client: new Google(config.google.clientId, config.google.clientSecret, `${config.appUrl}${GOOGLE_CALLBACK_PATH}`),
    clientId: config.google.clientId,
  };
}

/**
 * Échange le code contre les jetons et renvoie le contenu du jeton d'identité.
 * Le jeton vient directement de Google par une connexion TLS authentifiée : sa signature
 * n'a pas besoin d'être revérifiée (OpenID Connect Core, 3.1.3.7) ; audience, émetteur et
 * expiration le sont dans le noyau.
 */
export async function exchangeGoogleCode(client: Google, code: string, codeVerifier: string): Promise<unknown> {
  const tokens = await client.validateAuthorizationCode(code, codeVerifier);
  return decodeIdToken(tokens.idToken());
}
