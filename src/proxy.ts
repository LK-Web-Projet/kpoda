/**
 * Proxy (ex-middleware) : raccourci de navigation, JAMAIS une barrière de sécurité.
 * documentation/securite.md, section 3.1, règle 1 : chaque page, action et route vérifie
 * elle-même la session (src/server/auth/session.ts). Ici, aucune base de données n'est lue.
 *
 * - Espace client sans cookie de session → /connexion?suivant=<page demandée>.
 * - Cookie présent → sa durée de vie est prolongée (30 jours glissants côté navigateur ;
 *   la base décide seule si la session est encore valable).
 * - Administration (/admin) : en production, servie seulement sur l'hôte ADMIN_HOST
 *   (ex. admin.kpoda.bj) ; ailleurs, introuvable (404). Sur cet hôte, la racine mène à /admin.
 *   Sans cookie de l'équipe → /admin/connexion (la session est revérifiée par chaque page).
 */
import { type NextRequest, NextResponse } from "next/server";

const production = process.env.NODE_ENV === "production";
const SESSION_COOKIE = `${production ? "__Host-" : ""}kpoda-session`;
const SESSION_MAX_AGE = 30 * 24 * 60 * 60;
const STAFF_COOKIE = `${production ? "__Host-" : ""}kpoda-staff`;
/** Hôte du back-office en production (sans port), ex. admin.kpoda.bj. Absent : back-office fermé. */
const ADMIN_HOST = process.env.ADMIN_HOST?.trim().toLowerCase() || null;

const PROTECTED_PREFIXES = ["/accueil", "/services", "/depenses", "/calendrier", "/echeances", "/notifications", "/destinataires", "/parametres", "/aide", "/bienvenue"];

const isProtected = (pathname: string) =>
  PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const isAdminPath = pathname === "/admin" || pathname.startsWith("/admin/");
  const onAdminHost = ADMIN_HOST !== null && request.nextUrl.hostname.toLowerCase() === ADMIN_HOST;

  if (production && onAdminHost && !isAdminPath) {
    const url = request.nextUrl.clone();
    url.pathname = "/admin";
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (isAdminPath) {
    if (production && !onAdminHost) return new NextResponse(null, { status: 404 });
    const isLogin = pathname === "/admin/connexion" || pathname.startsWith("/admin/connexion/");
    if (!isLogin && !request.cookies.has(STAFF_COOKIE)) {
      const url = request.nextUrl.clone();
      url.pathname = "/admin/connexion";
      url.search = "";
      return NextResponse.redirect(url);
    }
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
