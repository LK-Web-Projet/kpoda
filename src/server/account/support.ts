/**
 * « Nous contacter » (page Aide) : ouvre un ticket pour le service client (documentation/back-office.md).
 * Le message est chiffré en base (SupportTicket.firstMessage, 🔒).
 */
import "server-only";
import { db } from "@/lib/db";

export const SUPPORT_CATEGORIES = {
  reference_not_found: "Ma référence n'est pas reconnue",
  bill_not_updated: "Une facture n'est pas à jour",
  false_settled: "Une facture est marquée réglée à tort",
  payment: "Paiement",
  reminders: "Je ne reçois pas mes rappels",
  account: "Mon compte",
  other: "Autre question",
} as const;
export type SupportCategory = keyof typeof SUPPORT_CATEGORIES;

export const SUPPORT_MESSAGE_MAX = 1000;

export async function openSupportTicket(input: {
  userId: string;
  category: SupportCategory;
  message: string;
  now: Date;
  /** web : page Aide ; whatsapp : « Parler à un conseiller » dans le bot. */
  channel?: "web" | "whatsapp";
}): Promise<string> {
  const ticket = await db.supportTicket.create({
    data: {
      userId: input.userId,
      channel: input.channel ?? "web",
      category: input.category,
      subject: SUPPORT_CATEGORIES[input.category],
      firstMessage: input.message,
      createdAt: input.now,
    },
    select: { id: true },
  });
  return ticket.id;
}
