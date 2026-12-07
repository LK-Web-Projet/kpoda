/**
 * Connexions en cours, gardées dans des cookies HttpOnly de 10 minutes :
 * - code : identifiant de la demande + cible masquée (« aw••••@gmail.com ») + page de retour ;
 * - WhatsApp : secret du navigateur + code du message + page de retour.
 * Aucune donnée en clair n'y figure ; le secret WhatsApp n'est connu que de ce navigateur.
 */
import "server-only";
import { cookies } from "next/headers";
import { safeNextPath } from "@/lib/safe-path";
import { COOKIES } from "./cookies";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const unb64 = (s: string | undefined) => (s ? Buffer.from(s, "base64url").toString("utf8").slice(0, 200) : "");

export type PendingCode = { readonly tokenId: string; readonly maskedTarget: string; readonly next: string };

export const encodePendingCode = (p: PendingCode) => `${p.tokenId}.${b64(p.maskedTarget)}.${b64(p.next)}`;

export async function readPendingCode(): Promise<PendingCode | null> {
  const [tokenId, masked, next] = (await cookies()).get(COOKIES.pendingCode)?.value.split(".") ?? [];
  if (!tokenId || !masked || !/^[a-z0-9]{10,40}$/.test(tokenId)) return null;
  return { tokenId, maskedTarget: unb64(masked), next: safeNextPath(unb64(next)) };
}

export type PendingWhatsApp = { readonly browserSecret: string; readonly code: string; readonly next: string };

export const encodePendingWhatsApp = (p: PendingWhatsApp) => `${p.browserSecret}.${p.code}.${b64(p.next)}`;

export async function readPendingWhatsApp(): Promise<PendingWhatsApp | null> {
  const [browserSecret, code, next] = (await cookies()).get(COOKIES.pendingWhatsApp)?.value.split(".") ?? [];
  if (!browserSecret || !/^[A-Za-z0-9_-]{43,128}$/.test(browserSecret) || !code || !/^[A-HJKMNP-Z2-9]{8}$/.test(code)) {
    return null;
  }
  return { browserSecret, code, next: safeNextPath(unb64(next)) };
}
