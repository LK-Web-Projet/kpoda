"use client";

/**
 * Compte une visite de la vitrine (rubrique « Visites » du back-office, route /api/visite).
 * Rien n'est gardé dans le navigateur (ni cookie, ni stockage local) et rien ne part ailleurs que chez Kpoda.
 *
 * - Seules les pages de TRACKED_PATHS partent : les autres pages publiques portent parfois un jeton dans l'adresse.
 * - Le navigateur qui demande à ne pas être suivi (« Do Not Track », « Global Privacy Control ») n'envoie rien.
 * - La provenance (site précédent, étiquettes ?utm_) n'est envoyée qu'à la première page ouverte :
 *   passer ensuite d'une page de Kpoda à l'autre n'est pas une nouvelle provenance. Du site précédent,
 *   seule son adresse de base part (https://exemple.com), jamais le reste de son lien.
 */
import { usePathname } from "next/navigation";
import { Suspense, useEffect } from "react";
import { isTrackedPath } from "@/core/analytics/site-visit";

let firstPage = true;
let lastSent: { path: string; at: number } | null = null;

function optedOut(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.globalPrivacyControl === true || nav.doNotTrack === "1";
}

function originOf(url: string): string | undefined {
  try {
    return url ? new URL(url).origin : undefined;
  } catch {
    return undefined;
  }
}

function send(path: string) {
  // Même page deux fois d'affilée en moins de 2 s (double rendu de développement, retour arrière rapide) : une seule visite.
  const now = Date.now();
  if (lastSent && lastSent.path === path && now - lastSent.at < 2000) return;
  lastSent = { path, at: now };

  const params = new URLSearchParams(window.location.search);
  const body = JSON.stringify(
    firstPage
      ? { path, referrer: originOf(document.referrer), utmSource: params.get("utm_source") ?? undefined, utmCampaign: params.get("utm_campaign") ?? undefined }
      : { path },
  );
  firstPage = false;
  // Texte simple : envoyé sans demande préalable, même si la personne quitte la page aussitôt.
  if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon("/api/visite", body)) return;
  void fetch("/api/visite", { method: "POST", body, keepalive: true, credentials: "same-origin" }).catch(() => {});
}

function Beacon() {
  const pathname = usePathname();
  useEffect(() => {
    if (!isTrackedPath(pathname) || optedOut()) return;
    send(pathname);
  }, [pathname]);
  return null;
}

export function VisitBeacon() {
  return (
    <Suspense fallback={null}>
      <Beacon />
    </Suspense>
  );
}
