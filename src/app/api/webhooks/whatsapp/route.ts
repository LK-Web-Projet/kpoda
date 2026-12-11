/**
 * Webhook WhatsApp Cloud API (documentation/idéé.md, section 11.4 ; securite.md, section 6).
 *
 * - GET  : vérification de l'abonnement par Meta (hub.verify_token).
 * - POST : signature X-Hub-Signature-256 vérifiée sur le corps BRUT, avant toute lecture ;
 *          messages ENREGISTRÉS (idempotent, contenu chiffré) et accusés appliqués, puis
 *          réponse 200 tout de suite (Meta renvoie un message si la réponse tarde) ;
 *          le traitement suit juste après la réponse (after()). Ce qui n'a pas pu être traité
 *          est repris chaque minute par le worker (tâche « handle-inbound », src/bot/inbound.ts).
 */
import { after, connection, type NextRequest, NextResponse } from "next/server";
import { processInboundIds, recordInboundMessages } from "@/bot/inbound";
import { applyReceipts } from "@/bot/receipts";
import { getWhatsAppSender } from "@/channels/whatsapp/client";
import { parseDeliveryReceipts, parseInboundMessages } from "@/channels/whatsapp/payload";
import { verifyWebhookSignature } from "@/channels/whatsapp/signature";
import { recordAudit } from "@/core/security";
import { getConfig } from "@/lib/config";
import { safeEqual } from "@/lib/crypto";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { prismaAuditStore } from "@/lib/stores/security";

const MAX_BODY_BYTES = 256 * 1024;

export async function GET(request: NextRequest) {
  // Toujours à la requête : jamais pré-rendue au build (configuration lue à l'exécution).
  await connection();
  const expected = getConfig().whatsapp.webhookVerifyToken;
  const params = request.nextUrl.searchParams;
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  if (expected && params.get("hub.mode") === "subscribe" && token && challenge && safeEqual(token, expected)) {
    return new NextResponse(challenge.slice(0, 100), { status: 200, headers: { "content-type": "text/plain" } });
  }
  return new NextResponse(null, { status: 403 });
}

export async function POST(request: NextRequest) {
  const { cloudApi, enabled } = getConfig().whatsapp;
  if (!cloudApi) return new NextResponse(null, { status: 404 });
  // WhatsApp en pause : rien n'est lu ni traité ; 200 pour que Meta ne renvoie pas le message.
  // (La vérification GET reste ouverte : le webhook peut être branché chez Meta pendant la pause.)
  if (!enabled) return new NextResponse(null, { status: 200 });

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) return new NextResponse(null, { status: 413 });
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return new NextResponse(null, { status: 413 });

  if (!verifyWebhookSignature(raw, request.headers.get("x-hub-signature-256"), cloudApi.appSecret)) {
    await recordAudit(prismaAuditStore(db), { action: "security.webhook_signature_invalid", actorType: "system" });
    return new NextResponse(null, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse(null, { status: 400 });
  }

  const ids = await recordInboundMessages(parseInboundMessages(body));
  try {
    await applyReceipts(parseDeliveryReceipts(body));
  } catch (error) {
    // Un accusé perdu ne vaut pas un renvoi de Meta : on le note et on continue.
    logger.error("Accusés WhatsApp non appliqués", { error: error instanceof Error ? error.message : String(error) });
  }
  if (ids.length > 0) after(() => processInboundIds(ids, getWhatsAppSender()));
  return new NextResponse(null, { status: 200 });
}
