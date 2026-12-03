/**
 * Cloudflare Turnstile (captcha invisible) : vérification côté serveur du jeton du formulaire.
 * documentation/securite.md, section 3.3. Sans clés, en développement seulement : ignoré.
 */
import "server-only";
import { z } from "zod";
import { getConfig } from "@/lib/config";

const responseSchema = z.object({ success: z.boolean() }).loose();

export async function verifyTurnstile(token: FormDataEntryValue | null, ip: string | null): Promise<boolean> {
  const config = getConfig();
  if (!config.turnstile) return !config.production;
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) return false;

  const body = new URLSearchParams({ secret: config.turnstile.secretKey, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(8_000),
    });
    const parsed = responseSchema.safeParse(await response.json());
    return parsed.success && parsed.data.success;
  } catch {
    return false;
  }
}

/** Clé publique du widget, ou null quand Turnstile n'est pas configuré (développement). */
export const turnstileSiteKey = () => getConfig().turnstile?.siteKey ?? null;
