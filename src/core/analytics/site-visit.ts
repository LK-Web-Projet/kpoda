/**
 * Visites de la vitrine, mesurées par Kpoda lui-même : aucun service extérieur, aucun cookie,
 * rien n'est gardé dans le navigateur.
 *
 * Une visite garde seulement : la page, d'où vient la personne (réseau ou site, jamais l'adresse
 * complète), le type d'appareil, le pays, et une empreinte qui change chaque jour (compter les
 * visiteurs d'une journée sans pouvoir suivre quelqu'un d'un jour à l'autre). Ni adresse IP,
 * ni navigateur en clair.
 *
 * Module neutre : le navigateur (liste des pages) et le serveur (tri des visites) le partagent.
 */

/** Pages mesurées. Les autres pages publiques portent parfois un jeton dans leur adresse : jamais mesurées. */
export const TRACKED_PATHS = ["/", "/connexion", "/conditions", "/confidentialite"] as const;
export type TrackedPath = (typeof TRACKED_PATHS)[number];

export const isTrackedPath = (path: unknown): path is TrackedPath => typeof path === "string" && (TRACKED_PATHS as readonly string[]).includes(path);

export type VisitDevice = "mobile" | "tablet" | "desktop";

export type SiteVisitRecord = {
  readonly path: TrackedPath;
  readonly source: string;
  /** Site d'où vient la personne, quand ce n'est pas un réseau connu (nom de domaine seul). */
  readonly referrer: string | null;
  readonly campaign: string | null;
  readonly device: VisitDevice;
  readonly country: string | null;
  /** Empreinte du visiteur pour ce jour seulement. */
  readonly visitor: string;
};

export interface SiteVisitStore {
  append(visit: SiteVisitRecord): Promise<void>;
}

// ─── Robots ───

/**
 * Robots, aperçus de liens et outils de test : ils ne sont pas des visiteurs.
 * (L'aperçu d'un lien dans WhatsApp n'exécute pas la page : il n'arrive jamais jusqu'ici.
 * Le nom « WhatsApp » n'est donc pas filtré, pour ne pas écarter un vrai navigateur qui le porterait.)
 */
const BOT = /bot|crawl|spider|slurp|scrap|preview|externalhit|facebookcatalog|headless|lighthouse|pagespeed|pingdom|uptime|monitor|curl|wget|python|java\/|okhttp|node-fetch|axios|undici|go-http|postman|insomnia|vercel/i;

export function isBot(userAgent: string | null | undefined): boolean {
  const ua = (userAgent ?? "").trim();
  return ua.length < 20 || BOT.test(ua);
}

// ─── Appareil ───

export function deviceOf(userAgent: string | null | undefined): VisitDevice {
  const ua = userAgent ?? "";
  if (/iPad|Tablet|PlayBook|Silk|Kindle/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return "tablet";
  if (/Mobi|iPhone|iPod|Android|Opera Mini|IEMobile/i.test(ua)) return "mobile";
  return "desktop";
}

// ─── Source ───

/** Étiquette libre d'un lien (?utm_source=amie) : minuscules, chiffres, tiret et soulignement. */
export function cleanTag(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const tag = value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s.]+/g, "-")
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 40);
  return tag.length > 0 ? tag : null;
}

/** Réseaux et moteurs reconnus, par nom de domaine (sans « www. », « m. », « l. »…). */
const KNOWN_HOSTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/(^|\.)(whatsapp\.com|whatsapp\.net|wa\.me)$/, "whatsapp"],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, "facebook"],
  [/(^|\.)instagram\.com$/, "instagram"],
  [/(^|\.)tiktok\.com$/, "tiktok"],
  [/(^|\.)(twitter\.com|x\.com|t\.co)$/, "x"],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, "linkedin"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
  [/(^|\.)(t\.me|telegram\.org)$/, "telegram"],
  [/(^|\.)google\.[a-z.]+$/, "google"],
  [/(^|\.)bing\.com$/, "bing"],
  [/(^|\.)(yahoo\.com|duckduckgo\.com|qwant\.com|ecosia\.org)$/, "moteur"],
];

/** Étiquettes de lien courantes ramenées au même nom (?utm_source=wa → whatsapp). */
const TAG_ALIASES: Readonly<Record<string, string>> = {
  wa: "whatsapp",
  whatsapp: "whatsapp",
  "whatsapp-status": "whatsapp",
  statut: "whatsapp",
  fb: "facebook",
  facebook: "facebook",
  messenger: "facebook",
  ig: "instagram",
  insta: "instagram",
  instagram: "instagram",
  tiktok: "tiktok",
  tt: "tiktok",
  twitter: "x",
  x: "x",
  linkedin: "linkedin",
  google: "google",
  youtube: "youtube",
  telegram: "telegram",
};

/** Nom de domaine d'une adresse, sans sous-domaine de façade ; null si illisible. */
export function hostOf(url: unknown): string | null {
  if (typeof url !== "string" || url.length === 0 || url.length > 2048) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase().replace(/^(www\d?|m|l|lm|mobile|mbasic)\./, "");
    return /^[a-z0-9.-]{1,253}$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

/**
 * D'où vient la personne.
 * 1. L'étiquette du lien (?utm_source=…) a le dernier mot : c'est la seule trace des liens
 *    partagés dans WhatsApp, qui n'envoie pas l'adresse de provenance.
 * 2. Sinon, le site précédent : réseau connu, ou « site » avec son nom de domaine.
 * 3. Sinon « direct » : adresse tapée, favori, ou lien partagé sans étiquette.
 * Un passage d'une page de Kpoda à une autre n'est pas une provenance.
 */
export function sourceOf(input: { utmSource: unknown; referrer: unknown; ownHost: string | null }): { source: string; referrer: string | null } {
  const tag = cleanTag(input.utmSource);
  if (tag) return { source: TAG_ALIASES[tag] ?? tag, referrer: null };
  const host = hostOf(input.referrer);
  const own = input.ownHost?.toLowerCase().replace(/^www\./, "").replace(/:\d+$/, "") ?? null;
  if (!host || host === own) return { source: "direct", referrer: null };
  const known = KNOWN_HOSTS.find(([pattern]) => pattern.test(host));
  return known ? { source: known[1], referrer: null } : { source: "site", referrer: host };
}

// ─── Pays ───

/** Code pays à deux lettres posé par l'hébergeur (Vercel, Cloudflare) ; « XX », « T1 »… : inconnu. */
export function countryOf(headerValue: string | null | undefined): string | null {
  const code = (headerValue ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "T1" ? code : null;
}
