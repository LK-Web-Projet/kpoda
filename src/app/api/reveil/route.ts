/**
 * Réveil automatique (documentation/pipeline.md, étape 9 quater) : appelé toutes les 15 minutes par la base
 * hébergée, il fait le travail du worker tant que celui-ci ne tourne pas (src/jobs/alarm.ts).
 *
 * Protégé par un secret que seule la base connaît (`pnpm reveil activer`) ; Kpoda n'en garde que l'empreinte.
 * Réponse immédiate (202), travail juste après (after()) : l'appelant n'attend pas.
 */
import { after, type NextRequest, NextResponse } from "next/server";
import { runAlarmPass } from "@/jobs/alarm";
import { getConfig } from "@/lib/config";
import { hashToken, safeEqual } from "@/lib/crypto";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { prismaAlarmStore } from "@/lib/stores/alarm";

/** Accepté par toutes les offres de l'hébergeur ; un passage s'arrête de lui-même avant (ALARM_TASK_BUDGET_MS). */
export const maxDuration = 60;

/** Forme du secret : 32 octets en base64url. Le reste est refusé sans interroger la base. */
const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/;

export async function POST(request: NextRequest) {
  const token = BEARER.exec(request.headers.get("authorization") ?? "")?.[1];
  const expected = token ? await prismaAlarmStore(db).tokenHash() : null;
  if (!token || !expected || !safeEqual(hashToken(token), expected)) return new NextResponse(null, { status: 404 });

  // Les liens des messages sont faits avec APP_URL : si ce n'est pas l'adresse de ce site, rien ne part.
  if (new URL(getConfig().appUrl).host !== request.headers.get("host")) {
    logger.error("Réveil refusé : APP_URL n'est pas l'adresse de ce site");
    return NextResponse.json({ erreur: "APP_URL" }, { status: 409 });
  }

  after(async () => {
    try {
      await runAlarmPass();
    } catch (error) {
      logger.error("Réveil : passage interrompu", { error: error instanceof Error ? error.message : String(error) });
    }
  });
  return new NextResponse(null, { status: 202 });
}
