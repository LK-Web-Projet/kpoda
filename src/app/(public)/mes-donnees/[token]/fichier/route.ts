/**
 * Fichier « Mes données » depuis le lien envoyé à l'adresse vérifiée du compte. POST seulement : les
 * antivirus de messagerie ouvrent les liens tout seuls. Le jeton suffit, il est lu à chaque demande.
 */
import { NextResponse } from "next/server";
import { readDataExportLink } from "@/core/auth";
import { RateLimitedError } from "@/core/errors";
import { exportFile } from "@/server/account/data-rights";
import { authDeps } from "@/server/auth/deps";

export async function POST(request: Request, { params }: RouteContext<"/mes-donnees/[token]/fichier">) {
  const { token } = await params;
  const back = `/mes-donnees/${encodeURIComponent(token)}`;
  const userId = await readDataExportLink(authDeps(), token);
  if (!userId) return NextResponse.redirect(new URL(back, request.url), 303);
  try {
    return await exportFile(userId, new Date(), "link");
  } catch (error) {
    if (error instanceof RateLimitedError) return NextResponse.redirect(new URL(`${back}?limite=1`, request.url), 303);
    throw error;
  }
}
