/**
 * Webhook WhatsApp Cloud API (documentation/idéé.md, section 11.4 ; securite.md, section 6).
 *
 * - GET  : vérification de l'abonnement par Meta (hub.verify_token).
 * - POST : signature X-Hub-Signature-256 vérifiée sur le corps BRUT, avant toute lecture ;
 *          messages traités de façon idempotente (src/bot/inbound.ts), réponse 200.
 *
 * Étape 3 : traitement direct (connexion seulement). La mise en file pg-boss
 * (« handle-inbound ») arrive avec l'étape WhatsApp de la pipeline.
 */
import { connection, type NextRequest, NextResponse } from "next/server";
import { handleInboundMessages } from "@/bot/inbound";
import { getWhatsAppSender } from "@/channels/whatsapp/client";
import { parseInboundMessages } from "@/channels/whatsapp/payload";
import { verifyWebhookSignature } from "@/channels/whatsapp/signature";
import { recordAudit } from "@/core/security";
import { getConfig } from "@/lib/config";
import { safeEqual } from "@/lib/crypto";
import { prismaAuditStore } from "@/lib/stores/security";
import { db } from "@/lib/db";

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

  await handleInboundMessages(parseInboundMessages(body), getWhatsAppSender());
  return new NextResponse(null, { status: 200 });
}
