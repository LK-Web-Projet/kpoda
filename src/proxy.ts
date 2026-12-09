/**
 * Proxy (ex-middleware) : raccourci de navigation, JAMAIS une barrière de sécurité.
 * documentation/securite.md, section 3.1, règle 1 : chaque page, action et route vérifie
 * elle-même la session (src/server/auth/session.ts). Ici, aucune base de données n'est lue.
 *
 * - Espace client sans cookie de session → /connexion?suivant=<page demandée>.
 * - Cookie présent → sa durée de vie est prolongée (30 jours glissants côté navigateur ;
 *   la base décide seule si la session est encore valable).
 * - Administration : introuvable en production tant que la connexion de l'équipe
 *   (étape back-office) n'existe pas.
 */
import { type NextRequest, NextResponse } from "next/server";

const production = process.env.NODE_ENV === "production";
const SESSION_COOKIE = `${production ? "__Host-" : ""}kpoda-session`;
const SESSION_MAX_AGE = 30 * 24 * 60 * 60;

const PROTECTED_PREFIXES = ["/accueil", "/services", "/depenses", "/echeances", "/destinataires", "/parametres", "/aide", "/bienvenue"];

const isProtected = (pathname: string) =>
  PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (production) return new NextResponse(null, { status: 404 });
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value;

  if (!token && isProtected(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/connexion";
    url.search = "";
    url.searchParams.set("suivant", `${pathname}${search}`);
    return NextResponse.redirect(url);
  }

  const response = NextResponse.next();
  // Prolonge le cookie lors d'une vraie navigation (pas pour les préchargements).
  if (token && request.method === "GET" && !request.headers.has("next-router-prefetch")) {
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: production,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_MAX_AGE,
    });
  }
  return response;
}

export const config = {
  // Ni les fichiers statiques, ni les images, ni les routes d'API (le webhook a sa propre signature).
  matcher: ["/((?!_next/static|_next/image|api/|favicon.ico|.*\.(?:png|jpg|jpeg|svg|webp|ico|txt|xml)$).*)"],
};
