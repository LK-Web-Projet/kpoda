import { INSTALL_SCRIPT } from "@/lib/install";

/** Retient la proposition d'installation du navigateur avant le démarrage de React (à placer dans <head>). */
export function InstallScript() {
  return (
    // eslint-disable-next-line no-restricted-syntax -- script constant, sans donnée extérieure
    <script dangerouslySetInnerHTML={{ __html: INSTALL_SCRIPT }} /> // nosemgrep
  );
}
