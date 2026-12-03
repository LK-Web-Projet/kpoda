/**
 * Chiffrement authentifié des champs sensibles : AES-256-GCM.
 *
 * Format stocké : `enc:v<version>:<base64url(iv | texte chiffré | étiquette)>`
 * - iv aléatoire de 12 octets, différent à chaque chiffrement ;
 * - étiquette d'authentification de 16 octets : toute modification est détectée ;
 * - un « contexte » (le nom du champ) est lié au chiffré comme donnée associée :
 *   un chiffré copié d'un champ vers un autre ne se déchiffre pas.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Keyring } from "./keys";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const PREFIX = "enc:";
const ENVELOPE = /^enc:v([1-9][0-9]{0,3}):([A-Za-z0-9_-]+)$/;

export class DecryptionError extends Error {
  override readonly name = "DecryptionError";
}

/** Vrai si la valeur a le format d'un champ chiffré (ne garantit pas qu'elle se déchiffre). */
export function isEncrypted(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(PREFIX);
}

export function encrypt(plaintext: string, keyring: Keyring, context: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, keyring.current.key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const payload = Buffer.concat([iv, ciphertext, cipher.getAuthTag()]).toString("base64url");
  return `${PREFIX}v${keyring.current.version}:${payload}`;
}

export function decrypt(envelope: string, keyring: Keyring, context: string): string {
  const match = ENVELOPE.exec(envelope);
  if (!match) throw new DecryptionError("Format de champ chiffré invalide.");

  const version = Number(match[1]);
  const key = keyring.keys.get(version);
  if (!key) throw new DecryptionError(`Clé de chiffrement v${version} absente du trousseau.`);

  const raw = Buffer.from(match[2]!, "base64url");
  if (raw.length < IV_BYTES + TAG_BYTES) throw new DecryptionError("Champ chiffré tronqué.");

  const iv = raw.subarray(0, IV_BYTES);
  const tag = raw.subarray(raw.length - TAG_BYTES);
  const ciphertext = raw.subarray(IV_BYTES, raw.length - TAG_BYTES);
  try {
    const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    // Volontairement vague : ne rien révéler sur la cause (clé, contexte ou altération).
    throw new DecryptionError("Champ chiffré illisible (altéré, mauvaise clé ou mauvais champ).");
  }
}

/** Vrai si la valeur a été chiffrée avec une ancienne clé et doit être rechiffrée (rotation). */
export function needsReencryption(envelope: string, keyring: Keyring): boolean {
  const match = ENVELOPE.exec(envelope);
  return match !== null && Number(match[1]) !== keyring.current.version;
}
