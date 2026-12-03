/**
 * Contexte de la requête utile à la sécurité : empreinte de l'IP et appareil.
 * L'IP n'est jamais conservée en clair (empreinte HMAC, comme les numéros).
 */
import "server-only";
import { headers } from "next/headers";
import { describeDevice } from "@/core/auth";
import { ipIndex } from "@/lib/crypto";

/**
 * IP du client. Derrière Cloudflare puis Caddy (documentation/idéé.md, section 17) :
 * CF-Connecting-IP, sinon la première adresse de X-Forwarded-For posée par le proxy.
 * En développement local, aucune de ces en-têtes : on renvoie null.
 */
export function clientIp(h: Headers): string | null {
  const candidate =
    h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? null;
  const ip = candidate?.trim();
  return ip && ip.length <= 64 && /^[0-9a-fA-F:.]+$/.test(ip) ? ip : null;
}

export type RequestContext = { readonly ip: string | null; readonly ipHash: string | null; readonly device: string };

export async function requestContext(): Promise<RequestContext> {
  const h = await headers();
  const ip = clientIp(h);
  return { ip, ipHash: ip ? ipIndex(ip) : null, device: describeDevice(h.get("user-agent")) };
}
