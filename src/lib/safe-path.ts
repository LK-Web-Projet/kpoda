/**
 * Page de retour après connexion (« ?suivant=/services/abc »).
 * Seul un chemin interne est accepté : jamais une autre origine (redirection ouverte).
 */
export const DEFAULT_AFTER_LOGIN = "/accueil";

export function safeNextPath(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 200) return DEFAULT_AFTER_LOGIN;
  // « //exemple.com » et « /\exemple.com » sont interprétés comme une autre origine par les navigateurs.
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return DEFAULT_AFTER_LOGIN;
  // Caractères de contrôle (retours à la ligne, tabulations) : refusés.
  for (let i = 0; i < value.length; i += 1) {
    const c = value.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return DEFAULT_AFTER_LOGIN;
  }
  try {
    const url = new URL(value, "https://kpoda.invalid");
    if (url.origin !== "https://kpoda.invalid") return DEFAULT_AFTER_LOGIN;
    // Les pages de connexion ne sont pas une destination après connexion.
    if (url.pathname === "/connexion" || url.pathname.startsWith("/connexion/")) return DEFAULT_AFTER_LOGIN;
    return `${url.pathname}${url.search}`;
  } catch {
    return DEFAULT_AFTER_LOGIN;
  }
}
