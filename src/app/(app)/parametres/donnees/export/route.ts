/**
 * Export de « Mes données » (fichier JSON téléchargé) : documentation/donnees-et-ia.md, section 6.
 *
 * POST seulement, depuis le site lui-même (en-tête Origin vérifié, cookie SameSite=Lax) ;
 * session et conditions vérifiées ici ; 3 exports par jour ; chaque export est tracé.
 */
import { NextResponse } from "next/server";
import { RateLimitedError } from "@/core/errors";
import { hasAcceptedCurrentTerms } from "@/core/consent";
import { enforce } from "@/core/security";
import { exportUserData, recordExport } from "@/server/account/data-rights";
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
  const now = new Date();
  try {
    await enforce(serviceDeps().rateLimits, [["dataExportPerUserDay", session.userId]], now);
  } catch (error) {
    if (error instanceof RateLimitedError) return NextResponse.redirect(new URL("/parametres/donnees?export=limite", request.url), 303);
    throw error;
  }
  const data = await exportUserData(session.userId, now);
  await recordExport(session.userId, now);
  const day = now.toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="kpoda-mes-donnees-${day}.json"`,
      "cache-control": "no-store",
    },
  });
}
