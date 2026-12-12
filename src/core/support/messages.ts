/**
 * Contenu lisible d'un message gardé en base (Message.body, déchiffré) : le bot enregistre du
 * JSON (texte, bouton touché, liste envoyée…), l'équipe doit lire une phrase.
 */
import { MENU_ROWS } from "../bot/replies";
import { MAIN_IDS } from "../bot/router";

const BUTTON_LABELS: ReadonlyMap<string, string> = new Map([
  ...MENU_ROWS.map((row) => [row.id, row.title] as const),
  [MAIN_IDS.paid, "J'ai payé"],
  [MAIN_IDS.menu, "Menu"],
]);

const KIND_LABELS: Readonly<Record<string, string>> = {
  audio: "message vocal",
  image: "photo",
  video: "vidéo",
  document: "document",
  sticker: "autocollant",
  location: "position",
  contacts: "contact partagé",
};

export type ReadableMessage = {
  readonly text: string;
  /** Vrai pour une description (« a touché un bouton ») plutôt qu'une citation. */
  readonly note: boolean;
};

export function readableMessage(kind: string, body: string | null): ReadableMessage {
  if (!body) return { text: "Message de service (contenu non gardé)", note: true };
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return { text: body, note: false };
  }
  if (!value || typeof value !== "object") return { text: body, note: false };
  const v = value as { text?: unknown; body?: unknown; buttonId?: unknown; type?: unknown };
  if (typeof v.text === "string") return { text: v.text, note: false };
  if (typeof v.body === "string") return { text: v.body, note: false };
  if (typeof v.buttonId === "string") {
    const label = BUTTON_LABELS.get(v.buttonId);
    return { text: label ? `A touché « ${label} »` : "A touché un bouton", note: true };
  }
  const type = typeof v.type === "string" ? v.type : kind;
  return { text: `A envoyé : ${KIND_LABELS[type] ?? "un contenu que Kpoda ne lit pas"}`, note: true };
}

/** Forme enregistrée d'un texte écrit par l'équipe ou par le client sur le site. */
export const storedText = (text: string): string => JSON.stringify({ text });

/** Caractères de contrôle remplacés par une espace (retours à la ligne gardés). */
export function cleanMessage(value: string): string {
  return [...value.replace(/\r\n?/g, "\n")]
    .map((c) => (c === "\n" || (c >= " " && c !== "\u007f") ? c : " "))
    .join("")
    .trim();
}
