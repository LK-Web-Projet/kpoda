/**
 * « Ajouter à mon agenda » : fichier iCalendar des échéances des 12 prochains mois (src/core/calendar-ics.ts).
 *
 * POST seulement, depuis le site lui-même (en-tête Origin vérifié, cookie SameSite=Lax), comme
 * l'export de « Mes données » ; session et conditions vérifiées ici. Rien n'est gardé côté serveur.
 */
import { NextResponse } from "next/server";
import { hasAcceptedCurrentTerms } from "@/core/consent";
import { calendarIcs } from "@/core/calendar-ics";
import { getAgenda } from "@/core/use-cases";
import { getConfig } from "@/lib/config";
import { authDeps } from "@/server/auth/deps";
import { getCurrentSession } from "@/server/auth/session";
import { serviceDeps } from "@/server/services/deps";

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new NextResponse("Requête refusée.", { status: 403 });
  const session = await getCurrentSession();
  if (!session || !(await hasAcceptedCurrentTerms(authDeps().consents, session.userId))) {
    return NextResponse.redirect(new URL("/connexion", request.url), 303);
  }
  const deps = serviceDeps();
  const entries = await getAgenda(deps, { userId: session.userId, via: "web" });
  const body = calendarIcs(entries, { now: deps.now(), appUrl: getConfig().appUrl });
  return new Response(body, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'attachment; filename="kpoda-echeances.ics"',
      "cache-control": "no-store",
    },
  });
}
