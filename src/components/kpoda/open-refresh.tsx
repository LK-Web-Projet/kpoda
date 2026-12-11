"use client";

/**
 * Actualisation au chargement de l'app : la page s'affiche tout de suite avec l'état connu,
 * puis les services pas vérifiés depuis plus d'une heure sont revérifiés chez le fournisseur ;
 * si quelque chose a changé (facture réglée, nouvelle facture…), la page se réaffiche seule.
 *
 * Une fois par chargement de l'app (pas à chaque changement de page) ; le serveur limite de son
 * côté à une vérification par 10 minutes et par compte.
 */
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { refreshOnOpenAction } from "@/server/actions/services";

let started = false;

export function OpenRefresh() {
  const router = useRouter();
  useEffect(() => {
    if (started) return;
    started = true;
    refreshOnOpenAction()
      .then(({ changed }) => {
        if (changed) router.refresh();
      })
      .catch(() => undefined);
  }, [router]);
  return null;
}
