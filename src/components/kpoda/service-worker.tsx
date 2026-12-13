"use client";

/**
 * Enregistre /sw.js (public/sw.js) : sans réseau, l'application affiche « Pas de connexion »
 * au lieu de l'erreur du navigateur. Rien d'autre n'est gardé sur l'appareil.
 * Production seulement, et jamais pour l'administration.
 */
import { useEffect } from "react";

export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    if (window.location.pathname.startsWith("/admin")) return;
    // Échec (navigation privée, navigateur ancien) : le site marche sans.
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
  }, []);
  return null;
}
