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

const anyMessage = z.object({ id: z.string().min(1).max(256), from: z.string(), type: z.string() }).loose();

const notification = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z
    .array(
      z.object({
        changes: z.array(
          z.object({
            field: z.string(),
            value: z.object({ messages: z.array(anyMessage).optional() }).loose(),
          }),
        ),
      }),
    )
    .max(100),
});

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
