"use client";

import { type RefObject, useEffect, useState } from "react";

/**
 * Nombre de remises à zéro du formulaire qui contient `ref`, à mettre en `key` des cases pilotées
 * par un état React.
 *
 * Après chaque action serveur, même en erreur, React remet le formulaire à zéro : les cases
 * reprennent leur valeur de DÉPART à l'écran, sans que l'état le sache. La personne verrait, et
 * enverrait, autre chose que son choix. Changer la clé recrée les cases à partir de l'état.
 */
export function useFormResets(ref: RefObject<HTMLElement | null>): number {
  const [resets, setResets] = useState(0);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const onReset = () => setResets((n) => n + 1);
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [ref]);
  return resets;
}
