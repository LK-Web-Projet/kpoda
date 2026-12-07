"use client";

/**
 * Thème : composants et hooks côté navigateur. Logique pure : src/lib/theme.ts.
 *
 * - <ThemeWatcher /> (une fois, dans la mise en page racine) : suit le réglage du téléphone
 *   en mode Automatique, synchronise les onglets ouverts, et réapplique le thème après le
 *   remontage du mode strict de React en développement.
 * - useThemePreference() : préférence courante + fonction pour la changer.
 * - useResolvedTheme() : « light » ou « dark », effectivement affiché.
 */
import { useCallback, useLayoutEffect, useSyncExternalStore } from "react";
import {
  applyTheme,
  readThemePreference,
  type ResolvedTheme,
  resolveTheme,
  systemPrefersDark,
  THEME_STORAGE_KEY,
  type ThemePreference,
} from "@/lib/theme";

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) listener();
  };
  media.addEventListener("change", listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    media.removeEventListener("change", listener);
    window.removeEventListener("storage", onStorage);
  };
}

// Côté serveur (et pendant l'hydratation) : « Automatique » en clair, comme le HTML pré-rendu.
const serverPreference = (): ThemePreference => "system";
const serverResolved = (): ResolvedTheme => "light";

export function useThemePreference(): [ThemePreference, (next: ThemePreference) => void] {
  const preference = useSyncExternalStore(subscribe, readThemePreference, serverPreference);
  const setPreference = useCallback((next: ThemePreference) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Stockage indisponible (navigation privée stricte) : le choix vaut pour cette page seulement.
    }
    applyTheme(next);
    notify();
  }, []);
  return [preference, setPreference];
}

export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(
    subscribe,
    () => resolveTheme(readThemePreference(), systemPrefersDark()),
    serverResolved,
  );
}

export function ThemeWatcher() {
  const preference = useSyncExternalStore(subscribe, readThemePreference, serverPreference);
  const systemDark = useSyncExternalStore(subscribe, systemPrefersDark, () => false);

  // Avant l'affichage : réapplique le thème (remontage du mode strict en développement,
  // changement du réglage du téléphone, choix fait dans un autre onglet).
  // On relit la préférence enregistrée plutôt que `preference` : pendant l'hydratation,
  // `preference` vaut encore la valeur « serveur » (Automatique) et effacerait un choix Sombre.
  useLayoutEffect(() => {
    applyTheme(readThemePreference());
  }, [preference, systemDark]);

  return null;
}
