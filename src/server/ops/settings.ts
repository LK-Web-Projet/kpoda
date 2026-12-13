/**
 * Réglages système lus par le site, le bot et le worker. Gardés 30 s en mémoire : une pause décidée
 * dans le back-office est suivie partout en une demi-minute, sans une requête de plus par page.
 */
import "server-only";
import { DEFAULT_SETTINGS, parseSettings, type Settings } from "@/core/ops/settings";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { prismaSettingsStore } from "@/lib/stores/ops";

const TTL_MS = 30_000;
let cached: { readonly at: number; readonly values: Settings } | undefined;

export async function currentSettings(): Promise<Settings> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.values;
  try {
    cached = { at: Date.now(), values: parseSettings(await prismaSettingsStore(db).values()) };
    return cached.values;
  } catch (error) {
    // Base injoignable un instant : derniers réglages connus, sinon ceux par défaut.
    logger.error("Réglages illisibles", { error: error instanceof Error ? error.message : String(error) });
    return cached?.values ?? DEFAULT_SETTINGS;
  }
}

/** Après une modification : prise en compte tout de suite par ce serveur. */
export function forgetSettings(): void {
  cached = undefined;
}
