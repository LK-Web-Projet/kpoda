/**
 * Aiguillage des messages (documentation/idéé.md, section 11.4) :
 * identifiant de bouton ou de ligne → intention ; sinon mots-clés ; sinon rien (aide + menu).
 *
 * Les identifiants commencent tous par « bot: » ; ceux des autres traitements (connexion,
 * numéro, invitation) sont reconnus avant d'arriver ici (src/bot/inbound.ts).
 */
import type { BotInput } from "./types";

export type MainIntent = "menu" | "bills" | "refresh" | "add" | "pay" | "paid" | "site" | "help";

/** Identifiants des lignes du menu principal (et des boutons qui y renvoient). */
export const MAIN_IDS: Record<MainIntent, string> = {
  menu: "bot:menu",
  bills: "bot:factures",
  refresh: "bot:actualiser",
  add: "bot:ajouter",
  pay: "bot:payer",
  paid: "bot:paye",
  site: "bot:site",
  help: "bot:aide",
};

const BY_ID = new Map(Object.entries(MAIN_IDS).map(([intent, id]) => [id, intent as MainIntent]));

/** Minuscules, sans accents ni ponctuation, espaces resserrés. */
export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’']/g, " ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// L'ordre compte : « j'ai payé » avant « payer ».
const KEYWORDS: ReadonlyArray<readonly [MainIntent, RegExp]> = [
  ["menu", /^(menu|bonjour|bonsoir|salut|hello|bjr|slt|coucou|start|accueil|annuler|retour)( kpoda)?$/],
  ["paid", /\b(j ai paye|jai paye|deja paye|c est paye|regle|reglee)\b/],
  ["bills", /\b(factures?|echeances?|mes factures|combien|solde|dette)\b/],
  ["refresh", /\b(actualiser|actualise|mise a jour|mettre a jour|rafraichir|verifier)\b/],
  ["add", /\b(ajouter|ajoute|nouveau service|ajout)\b/],
  ["pay", /\b(payer|paiement|payement|regler)\b/],
  ["site", /\b(site|connexion|connecter|web|ordinateur|lien)\b/],
  ["help", /^(aide|help|\?|comment ca marche|info|infos)$/],
];

/** Intention principale d'un message, ou null (texte libre à interpréter selon l'étape en cours). */
export function mainIntentOf(input: BotInput): { intent: MainIntent; via: "button" | "keyword" } | null {
  if (input.kind === "choice") {
    const intent = BY_ID.get(input.id);
    return intent ? { intent, via: "button" } : null;
  }
  const text = normalizeText(input.text);
  if (text === "" || text.length > 60) return null;
  for (const [intent, pattern] of KEYWORDS) {
    if (pattern.test(text)) return { intent, via: "keyword" };
  }
  return null;
}

/** Mots qui interrompent un parcours en cours (en plus des choix du menu). */
export function isCancel(input: BotInput): boolean {
  return input.kind === "text" && /^(menu|annuler|retour|stop menu)$/.test(normalizeText(input.text));
}
