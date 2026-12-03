/**
 * Connexion Google (OAuth 2.0 + PKCE, bibliothèque Arctic côté serveur : src/server/auth/google.ts).
 *
 * Ici, seulement la règle métier : les informations du jeton d'identité, reçu directement de
 * Google par une connexion chiffrée, sont validées puis rattachées à un compte.
 * L'adresse doit être vérifiée par Google (securite.md, section 4.1).
 */
import { z } from "zod";
import { AuthError } from "../errors";
import { recordAudit } from "../security";
import { accountForGoogle, type ResolvedAccount } from "./accounts";
import { normalizeEmail } from "./identity";
import type { AuthDeps } from "./types";

const claimsSchema = z.object({
  iss: z.enum(["https://accounts.google.com", "accounts.google.com"]),
  aud: z.string().min(1),
  sub: z.string().min(1).max(255),
  email: z.string().optional(),
  email_verified: z.boolean().optional(),
  given_name: z.string().max(100).optional(),
  exp: z.number(),
});

export async function loginWithGoogle(
  deps: AuthDeps,
  claims: unknown,
  expected: { clientId: string; now: Date; ipHash: string | null },
): Promise<ResolvedAccount> {
  const parsed = claimsSchema.safeParse(claims);
  if (!parsed.success || parsed.data.aud !== expected.clientId || parsed.data.exp * 1000 <= expected.now.getTime()) {
    throw new AuthError("oauth_failed", "La connexion avec Google n'a pas abouti. Réessayez.");
  }

  const email = parsed.data.email ? normalizeEmail(parsed.data.email) : null;
  if (!email || parsed.data.email_verified !== true) {
    await recordAudit(deps.audit, {
      action: "security.login_refused",
      actorType: "system",
      ipHash: expected.ipHash,
      metadata: { method: "google", reason: "unverified_email" },
    });
    throw new AuthError(
      "unverified_email",
      "Votre adresse Google n'est pas vérifiée. Utilisez plutôt le code par email ou WhatsApp.",
    );
  }

  return accountForGoogle(deps, {
    sub: parsed.data.sub,
    email,
    givenName: parsed.data.given_name?.trim() || null,
  });
}
