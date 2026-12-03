/**
 * Lecture de la session courante (couche d'accès aux données, guide Next.js « Authentication »).
 *
 * - `getCurrentSession()` : session valide ou null, lue une seule fois par requête (`cache`).
 * - `requireUser()` : redirige vers /connexion sans session valide.
 * - `requireMember()` : exige en plus l'acceptation des conditions en vigueur (sinon /bienvenue).
 *
 * Avec cacheComponents, tout appel lit les cookies : il doit se trouver sous <Suspense>.
 * Chaque page, action et route revérifie la session elle-même : proxy.ts n'est qu'un raccourci.
 */
import "server-only";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { type ValidSession, validateSession } from "@/core/auth";
import { hasAcceptedCurrentTerms } from "@/core/consent";
import { COOKIES } from "./cookies";
import { authDeps } from "./deps";

export type CurrentSession = ValidSession;

export const getCurrentSession = cache(async (): Promise<CurrentSession | null> => {
  const token = (await cookies()).get(COOKIES.session)?.value;
  // La validation compare la session à l'heure actuelle (expiration, prolongation) : elle doit
  // toujours s'exécuter à la requête, jamais pendant un pré-rendu, y compris le pré-rendu par
  // session des navigations instantanées (où les cookies sont disponibles).
  // Erreur évitée : « encountered the unstable value `new Date()` while prerendering ».
  await io();
  return validateSession(authDeps(), token);
});

export async function requireUser(): Promise<CurrentSession> {
  const session = await getCurrentSession();
  if (!session) redirect("/connexion");
  return session;
}

export const hasAcceptedTerms = cache(async (userId: string) => hasAcceptedCurrentTerms(authDeps().consents, userId));

/** Utilisateur connecté ET ayant accepté les conditions en vigueur. */
export async function requireMember(): Promise<CurrentSession> {
  const session = await requireUser();
  if (!(await hasAcceptedTerms(session.userId))) redirect("/bienvenue");
  return session;
}
