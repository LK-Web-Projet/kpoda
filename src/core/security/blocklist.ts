/**
 * Identités bloquées : numéros, adresses email, IP (table BlockedIdentity).
 * On ne stocke et ne compare que des empreintes (index aveugles), jamais la valeur.
 */
import { BlockedError } from "../errors";

export type BlockedIdentityType = "phone" | "email" | "ip";

export type BlockEntry = { readonly until: Date | null; readonly reason: string };

export interface BlocklistStore {
  find(type: BlockedIdentityType, valueHash: string): Promise<BlockEntry | null>;
}

export function isActiveBlock(entry: BlockEntry | null, now: Date): boolean {
  return entry !== null && (entry.until === null || entry.until.getTime() > now.getTime());
}

export async function isBlocked(
  store: BlocklistStore,
  type: BlockedIdentityType,
  valueHash: string,
  now: Date = new Date(),
): Promise<boolean> {
  return isActiveBlock(await store.find(type, valueHash), now);
}

/** Lève BlockedError si l'une des identités est bloquée. */
export async function assertNotBlocked(
  store: BlocklistStore,
  identities: ReadonlyArray<readonly [BlockedIdentityType, string]>,
  now: Date = new Date(),
): Promise<void> {
  for (const [type, valueHash] of identities) {
    if (await isBlocked(store, type, valueHash, now)) throw new BlockedError(type);
  }
}

/** Écriture dans la liste : blocage temporaire après des échecs répétés (src/core/auth). */
export interface BlocklistWriter {
  /** Crée ou prolonge le blocage (jamais raccourci : la date la plus lointaine l'emporte). */
  block(type: BlockedIdentityType, valueHash: string, until: Date, reason: string): Promise<void>;
}
