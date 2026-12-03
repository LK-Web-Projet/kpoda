"use server";

/**
 * Simulateur WhatsApp — DÉVELOPPEMENT UNIQUEMENT.
 * Fait passer un message « reçu » par exactement le même traitement que le webhook,
 * les réponses du bot restant en mémoire (src/channels/whatsapp/client.ts).
 * Refusé en production, et dès que la vraie API WhatsApp est configurée.
 */
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { handleInboundMessages } from "@/bot/inbound";
import { getWhatsAppSender, isWhatsAppLive } from "@/channels/whatsapp/client";
import { normalizePhone } from "@/core/format/phone";

function assertSimulatorAllowed() {
  if (process.env.NODE_ENV === "production" || isWhatsAppLive()) throw new Error("Simulateur indisponible.");
}

const schema = z.object({ phone: z.string().max(40), text: z.string().max(1000).optional(), button: z.string().max(256).optional() });

export async function simulateInboundAction(formData: FormData): Promise<void> {
  assertSimulatorAllowed();
  const parsed = schema.safeParse({
    phone: formData.get("phone"),
    text: formData.get("text") ?? undefined,
    button: formData.get("button") ?? undefined,
  });
  const phone = parsed.success ? normalizePhone(parsed.data.phone) : null;
  if (!parsed.success || !phone) redirect("/simulateur-whatsapp?erreur=numero");

  const id = `sim.${randomUUID()}`;
  const message = parsed.data.button
    ? ({ kind: "button", id, from: phone, buttonId: parsed.data.button } as const)
    : ({ kind: "text", id, from: phone, text: parsed.data.text ?? "" } as const);
  await handleInboundMessages([message], getWhatsAppSender());
  redirect(`/simulateur-whatsapp?numero=${encodeURIComponent(phone)}`);
}
