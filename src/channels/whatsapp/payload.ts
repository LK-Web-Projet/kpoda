/**
 * Lecture des notifications du webhook WhatsApp Cloud API.
 * Seuls les champs utiles sont gardés ; tout le reste est ignoré. Rien n'est lu sans validation.
 */
import { z } from "zod";

const textMessage = z.object({
  from: z.string().regex(/^\d{6,15}$/),
  id: z.string().min(1).max(256),
  timestamp: z.string().optional(),
  type: z.literal("text"),
  text: z.object({ body: z.string().max(4096) }),
});

const buttonReply = z.object({
  from: z.string().regex(/^\d{6,15}$/),
  id: z.string().min(1).max(256),
  timestamp: z.string().optional(),
  type: z.literal("interactive"),
  interactive: z.object({
    type: z.literal("button_reply"),
    button_reply: z.object({ id: z.string().max(256), title: z.string().max(64) }),
  }),
});

/** Choix d'une ligne dans une liste interactive : traité comme un bouton (même identifiant). */
const listReply = z.object({
  from: z.string().regex(/^\d{6,15}$/),
  id: z.string().min(1).max(256),
  timestamp: z.string().optional(),
  type: z.literal("interactive"),
  interactive: z.object({
    type: z.literal("list_reply"),
    list_reply: z.object({ id: z.string().max(256), title: z.string().max(64) }),
  }),
});

/** Bouton « réponse rapide » d'un modèle (rappel hors fenêtre, invitation) : son `payload` est l'identifiant. */
const templateButton = z.object({
  from: z.string().regex(/^\d{6,15}$/),
  id: z.string().min(1).max(256),
  timestamp: z.string().optional(),
  type: z.literal("button"),
  button: z.object({ payload: z.string().max(256), text: z.string().max(64).optional() }),
});

const anyMessage = z.object({ id: z.string().min(1).max(256), from: z.string(), type: z.string() }).loose();

/** Accusé d'un message envoyé : envoyé, reçu, lu, ou échec (code d'erreur seulement). */
const status = z
  .object({
    id: z.string().min(1).max(256),
    status: z.enum(["sent", "delivered", "read", "failed"]),
    timestamp: z.string().regex(/^\d{1,12}$/),
    errors: z.array(z.object({ code: z.number().int() }).loose()).max(10).optional(),
  })
  .loose();

const notification = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z
    .array(
      z.object({
        changes: z.array(
          z.object({
            field: z.string(),
            value: z.object({ messages: z.array(anyMessage).optional(), statuses: z.array(z.unknown()).max(1000).optional() }).loose(),
          }),
        ),
      }),
    )
    .max(100),
});

export type DeliveryReceipt = {
  readonly providerMessageId: string;
  readonly status: "sent" | "delivered" | "read" | "failed";
  readonly at: Date;
  /** « WhatsApp 131047 » : code d'erreur seulement, jamais de texte venu de l'extérieur. */
  readonly error: string | null;
};

/** Accusés de réception et de lecture des messages envoyés. Un accusé illisible est ignoré. */
export function parseDeliveryReceipts(body: unknown): DeliveryReceipt[] {
  const parsed = notification.safeParse(body);
  if (!parsed.success) return [];
  const receipts: DeliveryReceipt[] = [];
  for (const entry of parsed.data.entry) {
    for (const change of entry.changes) {
      if (change.field !== "messages") continue;
      for (const raw of change.value.statuses ?? []) {
        const s = status.safeParse(raw);
        if (!s.success) continue;
        const code = s.data.errors?.[0]?.code;
        receipts.push({
          providerMessageId: s.data.id,
          status: s.data.status,
          at: new Date(Number(s.data.timestamp) * 1000),
          error: s.data.status === "failed" ? `WhatsApp ${code ?? "erreur"}` : null,
        });
      }
    }
  }
  return receipts;
}

export type InboundMessage =
  | { readonly kind: "text"; readonly id: string; readonly from: string; readonly text: string }
  | { readonly kind: "button"; readonly id: string; readonly from: string; readonly buttonId: string }
  | { readonly kind: "other"; readonly id: string; readonly from: string; readonly type: string };

/** Corps JSON du webhook → messages entrants reconnus (numéros au format E.164, avec « + »). */
export function parseInboundMessages(body: unknown): InboundMessage[] {
  const parsed = notification.safeParse(body);
  if (!parsed.success) return [];
  const messages: InboundMessage[] = [];
  for (const entry of parsed.data.entry) {
    for (const change of entry.changes) {
      if (change.field !== "messages") continue;
      for (const raw of change.value.messages ?? []) {
        const text = textMessage.safeParse(raw);
        if (text.success) {
          messages.push({ kind: "text", id: text.data.id, from: `+${text.data.from}`, text: text.data.text.body });
          continue;
        }
        const button = buttonReply.safeParse(raw);
        if (button.success) {
          messages.push({
            kind: "button",
            id: button.data.id,
            from: `+${button.data.from}`,
            buttonId: button.data.interactive.button_reply.id,
          });
          continue;
        }
        const templateReply = templateButton.safeParse(raw);
        if (templateReply.success) {
          messages.push({ kind: "button", id: templateReply.data.id, from: `+${templateReply.data.from}`, buttonId: templateReply.data.button.payload });
          continue;
        }
        const row = listReply.safeParse(raw);
        if (row.success) {
          messages.push({ kind: "button", id: row.data.id, from: `+${row.data.from}`, buttonId: row.data.interactive.list_reply.id });
          continue;
        }
        if (/^\d{6,15}$/.test(raw.from)) messages.push({ kind: "other", id: raw.id, from: `+${raw.from}`, type: raw.type });
      }
    }
  }
  return messages;
}
