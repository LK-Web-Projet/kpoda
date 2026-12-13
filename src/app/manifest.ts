import type { MetadataRoute } from "next";
import { APP_ICON_COLOR } from "@/lib/install";

/**
 * Carte d'identité de l'application installée (PWA) : nom, icône, écran d'ouverture.
 * Chrome, Edge et Safari s'en servent pour « Installer l'application ».
 *
 * Sans session, /accueil mène à la connexion (src/proxy.ts), puis revient à l'accueil.
 * Sur l'hôte du back-office, le proxy ne sert pas ce fichier : l'administration ne s'installe pas.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Kpoda",
    short_name: "Kpoda",
    description: "Suivez toutes vos factures au même endroit.",
    lang: "fr",
    dir: "ltr",
    start_url: "/accueil",
    scope: "/",
    display: "standalone",
    background_color: APP_ICON_COLOR,
    theme_color: APP_ICON_COLOR,
    categories: ["finance", "utilities"],
    icons: [
      { src: "/icones/icone-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icones/icone-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icones/icone-masque-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icones/icone-masque-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Appui long sur l'icône.
    shortcuts: [
      { name: "Mes services", url: "/services", icons: [{ src: "/icones/icone-192.png", sizes: "192x192" }] },
      { name: "Ajouter un service", short_name: "Ajouter", url: "/services/ajouter", icons: [{ src: "/icones/icone-192.png", sizes: "192x192" }] },
    ],
  };
}
