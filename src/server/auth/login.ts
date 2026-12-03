/**
 * Dernière étape commune à toutes les méthodes : ouvrir la session et poser le cookie.
 * Utilisable seulement dans une Server Action ou une route (écriture de cookie).
 */
import "server-only";
import { cookies } from "next/headers";
import { type AuthMethod, startSession } from "@/core/auth";
import { baseCookie, COOKIES, SESSION_COOKIE_MAX_AGE } from "./cookies";
import { authDeps } from "./deps";
import type { RequestContext } from "./request";

export async function openSession(userId: string, method: AuthMethod, context: RequestContext): Promise<void> {
  const session = await startSession(authDeps(), {
    userId,
    method,
    device: context.device,
    ipHash: context.ipHash,
  });
  const jar = await cookies();
  // Un nouveau jeton à chaque connexion : un éventuel ancien cookie est simplement remplacé.
  jar.set(COOKIES.session, session.token, { ...baseCookie, maxAge: SESSION_COOKIE_MAX_AGE });
  jar.delete(COOKIES.pendingCode);
  jar.delete(COOKIES.pendingWhatsApp);
}
