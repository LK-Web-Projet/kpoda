/**
 * Thème clair / sombre (documentation/charte-graphique.md, section 3 bis).
 *
 * - Par défaut, Kpoda suit le réglage du téléphone (« Automatique »).
 * - La personne peut forcer Clair ou Sombre dans Paramètres ; le choix est mémorisé
 *   dans le navigateur (localStorage), pas sur le serveur : les pages restent pré-rendues.
 * - Un petit script en tête de page applique le bon thème AVANT le premier affichage
 *   (aucun flash) : guide Next.js « Preventing flash before hydration ».
 */

export const THEME_STORAGE_KEY = "kpoda-theme";

export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = "light" | "dark";

/** Couleur de la barre du navigateur mobile (fond de page de chaque thème). */
export const THEME_BAR_COLORS: Record<ResolvedTheme, string> = { light: "#FBF8F3", dark: "#0A1428" };

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value);
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (preference === "system") return systemPrefersDark ? "dark" : "light";
  return preference;
}

/**
 * Script exécuté pendant la lecture du HTML, avant tout affichage.
 * Volontairement minimal, sans dépendance, tolérant aux erreurs (stockage indisponible).
 * Il doit rester équivalent à `applyTheme()` ci-dessous.
 */
export const THEME_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_STORAGE_KEY}");var d=p==="dark"||(p!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light"}catch(x){}})()`;

/** Lit la préférence enregistrée (navigateur uniquement). */
export function readThemePreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

export function systemPrefersDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** Applique un thème au document (classe `dark`, `color-scheme`, barre du navigateur). */
export function applyTheme(preference: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(preference, systemPrefersDark());
  const root = document.documentElement;
  root.classList.toggle("dark", resolved === "dark");
  root.style.colorScheme = resolved;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = THEME_BAR_COLORS[resolved];
  }
  return resolved;
}
