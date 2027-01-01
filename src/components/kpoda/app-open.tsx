"use client";

/**
 * Note que Kpoda est ouvert depuis l'icône de l'application installée : le back-office sait ainsi
 * qui l'a installée (fiche client, liste « Application installée », rubrique « Visites »).
 * Une fois par lancement de l'app ; rien n'est envoyé quand la page est ouverte dans le navigateur.
 */
import { useEffect } from "react";
import { openedFromIcon } from "@/lib/install";
import { appOpenedAction } from "@/server/actions/app-open";

let sent = false;

export function AppOpen() {
  useEffect(() => {
    if (sent || !openedFromIcon(window)) return;
    sent = true;
    appOpenedAction().catch(() => undefined);
  }, []);
  return null;
}
