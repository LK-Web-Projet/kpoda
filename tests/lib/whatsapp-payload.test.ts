/**
 * Lecture du webhook WhatsApp (étape 8, partie 3) : boutons des modèles, listes, accusés.
 * Corps au format de la Cloud API de Meta ; numéros fictifs.
 */
import { describe, expect, it } from "vitest";
import { parseDeliveryReceipts, parseInboundMessages } from "@/channels/whatsapp/payload";

const wrap = (value: Record<string, unknown>) => ({
  object: "whatsapp_business_account",
  entry: [{ changes: [{ field: "messages", value: { messaging_product: "whatsapp", ...value } }] }],
});

describe("messages entrants", () => {
  it("texte, bouton, ligne de liste et bouton de modèle ; le reste est « other »", () => {
    const body = wrap({
      messages: [
        { from: "2290197000081", id: "wamid.a", type: "text", text: { body: "menu" } },
        { from: "2290197000081", id: "wamid.b", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "bot:factures", title: "Mes factures" } } },
        { from: "2290197000081", id: "wamid.c", type: "interactive", interactive: { type: "list_reply", list_reply: { id: "bot:aide", title: "Aide" } } },
        { from: "2290197000081", id: "wamid.d", type: "button", button: { payload: "bot:detail:ntf_1", text: "Voir le message" } },
        { from: "2290197000081", id: "wamid.e", type: "audio", audio: { id: "media" } },
        { from: "pas-un-numero", id: "wamid.f", type: "text", text: { body: "x" } },
      ],
    });
    expect(parseInboundMessages(body)).toEqual([
      { kind: "text", id: "wamid.a", from: "+2290197000081", text: "menu" },
      { kind: "button", id: "wamid.b", from: "+2290197000081", buttonId: "bot:factures" },
      { kind: "button", id: "wamid.c", from: "+2290197000081", buttonId: "bot:aide" },
      { kind: "button", id: "wamid.d", from: "+2290197000081", buttonId: "bot:detail:ntf_1" },
      { kind: "other", id: "wamid.e", from: "+2290197000081", type: "audio" },
    ]);
  });

  it("corps inattendu : rien", () => {
    expect(parseInboundMessages({ object: "page" })).toEqual([]);
    expect(parseInboundMessages(null)).toEqual([]);
  });
});

describe("accusés de réception et de lecture", () => {
  it("statuts reconnus, date lue, code d'erreur seulement ; un accusé illisible est ignoré", () => {
    const body = wrap({
      statuses: [
        { id: "wamid.1", status: "delivered", timestamp: "1796630400", recipient_id: "2290197000081" },
        { id: "wamid.1", status: "read", timestamp: "1796632200", recipient_id: "2290197000081" },
        { id: "wamid.2", status: "failed", timestamp: "1796630400", errors: [{ code: 131047, title: "Re-engagement message", message: "texte libre de Meta" }] },
        { id: "wamid.3", status: "deleted", timestamp: "1796630400" },
        { id: "wamid.4", status: "read" },
      ],
    });
    expect(parseDeliveryReceipts(body)).toEqual([
      { providerMessageId: "wamid.1", status: "delivered", at: new Date(1796630400_000), error: null },
      { providerMessageId: "wamid.1", status: "read", at: new Date(1796632200_000), error: null },
      { providerMessageId: "wamid.2", status: "failed", at: new Date(1796630400_000), error: "WhatsApp 131047" },
    ]);
  });

  it("messages et accusés dans le même envoi : chacun est lu de son côté", () => {
    const body = wrap({
      messages: [{ from: "2290197000081", id: "wamid.a", type: "text", text: { body: "menu" } }],
      statuses: [{ id: "wamid.9", status: "sent", timestamp: "1796630400" }],
    });
    expect(parseInboundMessages(body)).toHaveLength(1);
    expect(parseDeliveryReceipts(body)).toHaveLength(1);
  });
});
