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
import type { TemplateMessage } from "@/core/notifications/templates";
import { getConfig } from "@/lib/config";

const GRAPH_VERSION = "v23.0";

export type WaButton = { readonly id: string; readonly title: string };
/** Ligne d'une liste interactive : titre de 24 caractères, description de 72 au plus. */
export type WaListRow = { readonly id: string; readonly title: string; readonly description?: string };

/** Chaque envoi renvoie l'identifiant WhatsApp du message (accusés de réception et de lecture), s'il est connu. */
export interface WhatsAppSender {
  sendText(to: string, body: string): Promise<string | undefined>;
  /** Jusqu'à 3 boutons, 20 caractères au plus chacun. */
  sendButtons(to: string, body: string, buttons: readonly WaButton[]): Promise<string | undefined>;
  /** Liste interactive : un bouton (20 caractères) qui ouvre jusqu'à 10 lignes. */
  sendList(to: string, body: string, button: string, rows: readonly WaListRow[]): Promise<string | undefined>;
  /** Modèle validé par Meta (hors de la fenêtre de 24 h) : src/core/notifications/templates.ts. */
  sendTemplate(to: string, template: TemplateMessage): Promise<string | undefined>;
  /** Code de connexion par le modèle « Authentication » de Meta (payant). */
  sendAuthCode(to: string, code: string): Promise<string | undefined>;
}

/** Numéro E.164 → format attendu par l'API (chiffres seuls). */
const toWaId = (e164: string) => e164.replace(/\D/g, "");

function cloudApiSender(config: { phoneNumberId: string; token: string }, authTemplate: string): WhatsAppSender {
  async function post(payload: Record<string, unknown>): Promise<string | undefined> {
    const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${config.phoneNumberId}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`WhatsApp : envoi refusé (HTTP ${response.status}).`);
    // { messages: [{ id: "wamid…" }] } : seul l'identifiant est lu.
    const json = (await response.json().catch(() => null)) as { messages?: Array<{ id?: unknown }> } | null;
    const id = json?.messages?.[0]?.id;
    return typeof id === "string" && id.length <= 256 ? id : undefined;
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
    sendList: (to, body, button, rows) =>
      post({
        to: toWaId(to),
        type: "interactive",
        interactive: {
          type: "list",
          body: { text: body },
          action: {
            button: button.slice(0, 20),
            sections: [
              {
                rows: rows.slice(0, 10).map((r) => ({
                  id: r.id,
                  title: r.title.slice(0, 24),
                  ...(r.description ? { description: r.description.slice(0, 72) } : {}),
                })),
              },
            ],
          },
        },
      }),
    sendTemplate: (to, template) =>
      post({
        to: toWaId(to),
        type: "template",
        template: {
          name: template.name,
          language: { code: template.language },
          components: [
            ...(template.params.length > 0
              ? [{ type: "body", parameters: template.params.map((text) => ({ type: "text", text })) }]
              : []),
            ...template.quickReplies.map((reply, index) => ({
              type: "button",
              sub_type: "quick_reply",
              index: String(index),
              parameters: [{ type: "payload", payload: reply.payload }],
            })),
          ],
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
  /** Liste interactive : libellé du bouton et lignes (affichées comme des boutons par le simulateur). */
  readonly list?: { readonly button: string; readonly rows: readonly WaListRow[] };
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
  const push = (to: string, body: string, buttons: readonly WaButton[] = [], list?: DevOutboxMessage["list"]) => {
    const box = [...devOutbox(), { at: new Date(), to, body, buttons, ...(list ? { list } : {}) }].slice(-OUTBOX_MAX);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- chemin fixe, développement seulement
    writeFileSync(OUTBOX_FILE, `${box.map((m) => JSON.stringify(m)).join("\n")}\n`);
  };
  return {
    async sendText(to, body) {
      push(to, body);
      return undefined;
    },
    async sendButtons(to, body, buttons) {
      push(to, body, buttons);
      return undefined;
    },
    async sendList(to, body, button, rows) {
      push(to, body, [], { button, rows });
      return undefined;
    },
    async sendTemplate(to, template) {
      // Le simulateur montre le modèle tel que la personne le verra ; ses boutons répondent comme chez Meta.
      const buttons = template.quickReplies.map((r) => ({ id: r.payload, title: r.title }));
      push(to, `📄 [modèle ${template.name}]\n\n${template.preview}`, buttons);
      return undefined;
    },
    async sendAuthCode(to, code) {
      push(to, `*${code}* est votre code de vérification. Pour votre sécurité, ne le communiquez à personne.`);
      return undefined;
    },
  };
}

/**
 * WhatsApp en pause et sans clés, en production : l'envoi échoue au moment d'écrire, pas avant.
 * Les tâches qui envoient aussi des emails (rappels, invitations) continuent donc leur travail.
 */
function pausedSender(): WhatsAppSender {
  const refuse = async (): Promise<never> => {
    throw new Error("WhatsApp en pause");
  };
  return { sendText: refuse, sendButtons: refuse, sendList: refuse, sendTemplate: refuse, sendAuthCode: refuse };
}

export function getWhatsAppSender(): WhatsAppSender {
  const config = getConfig();
  if (config.whatsapp.cloudApi) return cloudApiSender(config.whatsapp.cloudApi, config.whatsapp.authTemplate);
  // WhatsApp ouvert sans ses clés : la configuration est déjà refusée (src/lib/config.ts).
  if (config.production) return pausedSender();
  return devSender();
}

/** Vrai quand les messages partent pour de vrai (sinon : simulateur de développement). */
export const isWhatsAppLive = () => getConfig().whatsapp.cloudApi !== null;
