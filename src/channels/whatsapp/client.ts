/**
 * Envoi de messages WhatsApp (Cloud API de Meta).
 *
 * - Avec WA_PHONE_NUMBER_ID / WA_TOKEN / WA_APP_SECRET : envoi réel.
 * - Sinon, en développement seulement : les messages sont gardés dans une boîte d'envoi locale et affichés
 *   par le simulateur (/simulateur-whatsapp). Aucun envoi, aucun coût.
 */
import "server-only";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

// ─── Mode développement : boîte d'envoi lue par le simulateur ───
// Un petit fichier dans le dossier temporaire du système : le site (réponses du bot) et le
// worker (rappels planifiés) sont deux processus, ils doivent voir la même boîte.

export type DevOutboxMessage = {
  readonly at: Date;
  readonly to: string;
  readonly body: string;
  readonly buttons: readonly WaButton[];
};

const OUTBOX_FILE = join(tmpdir(), "kpoda-simulateur-whatsapp.jsonl");
const OUTBOX_MAX = 100;

export function devOutbox(): DevOutboxMessage[] {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- chemin fixe, développement seulement
  if (!existsSync(OUTBOX_FILE)) return [];
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- chemin fixe, développement seulement
  return readFileSync(OUTBOX_FILE, "utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      try {
        const m = JSON.parse(line) as Omit<DevOutboxMessage, "at"> & { at: string };
        return [{ ...m, at: new Date(m.at) }];
      } catch {
        return [];
      }
    });
}

function devSender(): WhatsAppSender {
  const push = (to: string, body: string, buttons: readonly WaButton[] = []) => {
    const box = [...devOutbox(), { at: new Date(), to, body, buttons }].slice(-OUTBOX_MAX);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- chemin fixe, développement seulement
    writeFileSync(OUTBOX_FILE, `${box.map((m) => JSON.stringify(m)).join("\n")}\n`);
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
