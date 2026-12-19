/**
 * Briques communes des parcours du bot : fabrication des réponses (dans les limites de WhatsApp),
 * menu principal, et contexte d'un message.
 */
import { MAIN_IDS } from "./router";
import { BOT_COPY } from "./texts";
import type { BotButton, BotDeps, BotDraft, BotInput, BotListRow, BotReply, BotState, BotUser } from "./types";

/** Limite de WhatsApp pour le texte d'un message à boutons ou à liste. */
const INTERACTIVE_BODY_MAX = 1024;

export const text = (body: string): BotReply => ({ kind: "text", body });

export const clip = (value: string, max: number) => (value.length <= max ? value : `${value.slice(0, max - 1)}…`);

/** Message à boutons (3 au plus, 20 caractères) ; un texte trop long part d'abord seul, suivi des boutons. */
export function withButtons(body: string, buttons: readonly BotButton[]): BotReply[] {
  const safe = buttons.slice(0, 3).map((b) => ({ id: b.id, title: clip(b.title, 20) }));
  if (body.length <= INTERACTIVE_BODY_MAX) return [{ kind: "buttons", body, buttons: safe }];
  return [text(body), { kind: "buttons", body: "Et maintenant ?", buttons: safe }];
}

/** Liste interactive : 10 lignes au plus (titre de 24 caractères, description de 72). */
export function list(body: string, button: string, rows: readonly BotListRow[]): BotReply {
  return {
    kind: "list",
    body: clip(body, INTERACTIVE_BODY_MAX),
    button: clip(button, 20),
    rows: rows.slice(0, 10).map((r) => ({
      id: r.id,
      title: clip(r.title, 24),
      ...(r.description ? { description: clip(r.description, 72) } : {}),
    })),
  };
}

/** Menu principal : les 10 lignes de documentation/idéé.md, section 11.4 (le maximum d'une liste). */
export const MENU_ROWS: readonly BotListRow[] = [
  { id: MAIN_IDS.bills, title: "📋 Mes factures", description: "Ce qu'il reste à payer" },
  // « Actualiser » reste un bouton de « Mes factures » et un mot-clé.
  { id: MAIN_IDS.calendar, title: "📅 Calendrier", description: "Vos échéances du mois, jour par jour" },
  { id: MAIN_IDS.add, title: "➕ Ajouter un service", description: "Compteur, loyer, abonnement…" },
  { id: MAIN_IDS.pay, title: "💳 Payer", description: "Le lien vers le site officiel, ou « J'ai payé »" },
  { id: MAIN_IDS.contacts, title: "👥 Mes proches", description: "Qui reçoit aussi vos rappels" },
  { id: MAIN_IDS.settings, title: "⚙️ Réglages", description: "Jour du résumé, où recevoir, types de messages" },
  { id: MAIN_IDS.data, title: "🔐 Mes données", description: "Consentements, téléchargement, suppression" },
  { id: MAIN_IDS.site, title: "🌐 Ouvrir le site", description: "Lien de connexion, valable 15 minutes" },
  { id: MAIN_IDS.help, title: "❓ Aide", description: "Comment ça marche" },
  { id: MAIN_IDS.support, title: "🙋 Parler à un conseiller", description: "Une personne vous répond ici" },
];

export const menuReply = (intro?: string) =>
  list(intro ? `${intro}\n\n${BOT_COPY.menuBody}` : BOT_COPY.menuBody, BOT_COPY.menuButton, MENU_ROWS);

export const BACK_BUTTONS: readonly BotButton[] = [
  { id: MAIN_IDS.bills, title: BOT_COPY.myBills },
  { id: MAIN_IDS.menu, title: BOT_COPY.menu },
];

/** Tout ce qu'il faut pour traiter un message. */
export type Turn = {
  readonly deps: BotDeps;
  readonly phone: string;
  readonly phoneHash: string;
  readonly input: BotInput;
  readonly now: Date;
  readonly state: BotState;
  readonly draft: BotDraft;
  readonly user: BotUser | null;
};

/**
 * Résultat d'un message : réponses, étape suivante, réponses en cours.
 * `forget` : ne rien garder de la conversation (compte supprimé).
 */
export type Step = { readonly replies: BotReply[]; readonly state: BotState; readonly draft?: BotDraft; readonly forget?: boolean };

export const done = (replies: BotReply[]): Step => ({ replies, state: "idle" });
