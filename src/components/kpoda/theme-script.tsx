import { THEME_SCRIPT } from "@/lib/theme";

/**
 * Applique le thème avant le premier affichage (à placer dans <head>).
 * Seule exception à l'interdiction de dangerouslySetInnerHTML : le script est une
 * constante du code (aucune donnée extérieure), c'est la méthode du guide Next.js
 * « Preventing flash before hydration ». À l'étape 11, la CSP lui donnera un nonce.
 */
export function ThemeScript() {
  return (
    // eslint-disable-next-line no-restricted-syntax -- script constant, sans donnée extérieure
    <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /> // nosemgrep
  );
}
