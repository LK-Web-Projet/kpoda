/**
 * Envoi de messages WhatsApp (Cloud API de Meta).
 *
 * - Avec WA_PHONE_NUMBER_ID / WA_TOKEN / WA_APP_SECRET : envoi réel.
 * - Sinon, en développement seulement : les messages sont gardés en mémoire et affichés
 *   par le simulateur (/simulateur-whatsapp). Aucun envoi, aucun coût.
 */
import "server-only";
import { getConfig } from "@/lib/config";

const GRAPH_VERSION = "v23.0";

export type WaButton = { readonly id: string; readonly title: string };

export interface WhatsAppSender {
  sendText(to: string, body: string): Promise<void>;
  /** Jusqu'à 3 boutons, 20 caractères au plus chacun. */
  sendButtons(to: string, body: string, buttons: readonly WaButton[]): Promise<void>;
  /** Code de connexion par le modèle « Authentication » de Meta (payant). */
  sendAuthCode(to: string, code: string): Promise<void>;
}

/** Numéro E.164 → format attendu par l'API (chiffres seuls). */
const toWaId = (e164: string) => e164.replace(/\D/g, "");

function cloudApiSender(config: { phoneNumberId: string; token: string }, authTemplate: string): WhatsAppSender {
  async function post(payload: Record<string, unknown>) {
    const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${config.phoneNumberId}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`WhatsApp : envoi refusé (HTTP ${response.status}).`);
  }

  return {
    sendText: (to, body) => post({ to: toWaId(to), type: "text", text: { body, preview_url: false } }),
    sendButtons: (to, body, buttons) =>
      post({
        to: toWaId(to),
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: body },
          action: {
            buttons: buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })),
          },
        },
      }),
    sendAuthCode: (to, code) =>
      post({
        to: toWaId(to),
        type: "template",
        template: {
          name: authTemplate,
          language: { code: "fr" },
          components: [
            { type: "body", parameters: [{ type: "text", text: code }] },
            { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
          ],
        },
      }),
  };
}

// ─── Mode développement : boîte d'envoi en mémoire, lue par le simulateur ───

export type DevOutboxMessage = {
  readonly at: Date;
  readonly to: string;
  readonly body: string;
  readonly buttons: readonly WaButton[];
};

const devStore = globalThis as unknown as { kpodaWaOutbox?: DevOutboxMessage[] };

export function devOutbox(): DevOutboxMessage[] {
  devStore.kpodaWaOutbox ??= [];
  return devStore.kpodaWaOutbox;
}

function devSender(): WhatsAppSender {
  const push = (to: string, body: string, buttons: readonly WaButton[] = []) => {
    const box = devOutbox();
    box.push({ at: new Date(), to, body, buttons });
    if (box.length > 50) box.splice(0, box.length - 50);
  };
  return {
    async sendText(to, body) {
      push(to, body);
    },
    async sendButtons(to, body, buttons) {
      push(to, body, buttons);
    },
    async sendAuthCode(to, code) {
      push(to, `*${code}* est votre code de vérification. Pour votre sécurité, ne le communiquez à personne.`);
    },
  };
}

export function getWhatsAppSender(): WhatsAppSender {
  const config = getConfig();
  if (config.whatsapp.cloudApi) return cloudApiSender(config.whatsapp.cloudApi, config.whatsapp.authTemplate);
  if (config.production) throw new Error("WhatsApp Cloud API non configurée en production.");
  return devSender();
}

/** Vrai quand les messages partent pour de vrai (sinon : simulateur de développement). */
export const isWhatsAppLive = () => getConfig().whatsapp.cloudApi !== null;
