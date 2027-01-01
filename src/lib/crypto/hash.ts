/**
 * Empreintes, jetons et codes à usage unique.
 *
 * - Index aveugle : HMAC-SHA256 avec une clé dédiée, pour rechercher une valeur chiffrée
 *   (« ce numéro existe-t-il ? ») sans jamais la stocker en clair.
 *   Un domaine sépare les usages : la même valeur donne une empreinte différente
 *   selon qu'il s'agit d'un numéro, d'une adresse ou d'une référence.
 * - Jetons : aléatoires (256 bits par défaut) ; seule leur empreinte SHA-256 est stockée.
 * - Codes : 6 chiffres, stockés sous forme de HMAC poivré, comparés à temps constant.
 */
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export type BlindIndexDomain =
  | "phone"
  | "email"
  | "ip"
  | "google"
  | `contact:${string}`
  | `reference:${string}`;

export function blindIndex(value: string, key: Buffer, domain: BlindIndexDomain): string {
  return createHmac("sha256", key).update(`${domain}\u0000${value}`, "utf8").digest("base64url");
}

/** Pseudonyme stable pour l'analytics : impossible de remonter à l'identifiant sans la clé. */
export function pseudonymize(subjectId: string, key: Buffer): string {
  return createHmac("sha256", key).update(`analytics\u0000${subjectId}`, "utf8").digest("base64url");
}

/**
 * Empreinte d'un visiteur de la vitrine pour UN jour : le jour entre dans le calcul, donc la même
 * personne a une autre empreinte le lendemain. Compte les visiteurs d'une journée, ne suit personne.
 */
export function dailyVisitor(day: string, ip: string, userAgent: string, key: Buffer): string {
  return createHmac("sha256", key).update(`visite\u0000${day}\u0000${ip}\u0000${userAgent}`, "utf8").digest("base64url").slice(0, 22);
}

const MIN_TOKEN_BYTES = 16; // 128 bits (documentation/securite.md, règle 4)

export function randomToken(bytes = 32): string {
  if (!Number.isInteger(bytes) || bytes < MIN_TOKEN_BYTES) {
    throw new RangeError(`Un jeton doit faire au moins ${MIN_TOKEN_BYTES} octets.`);
  }
  return randomBytes(bytes).toString("base64url");
}

/** Empreinte d'un jeton aléatoire (session, lien de paiement…) : c'est elle qui va en base. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("base64url");
}

/** Comparaison à temps constant de deux chaînes, quelle que soit leur longueur. */
export function safeEqual(a: string, b: string): boolean {
  const da = createHash("sha256").update(a, "utf8").digest();
  const db = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(da, db) && a.length === b.length;
}

export function generateOtp(digits = 6): string {
  if (!Number.isInteger(digits) || digits < 4 || digits > 10) {
    throw new RangeError("Un code fait entre 4 et 10 chiffres.");
  }
  return randomInt(0, 10 ** digits)
    .toString()
    .padStart(digits, "0");
}

/**
 * Empreinte d'un code, liée à son contexte (ex. « email:<emailHash> ») :
 * un code émis pour une adresse ne vaut pas pour une autre.
 */
export function hashOtp(code: string, pepper: Buffer, context: string): string {
  return createHmac("sha256", pepper).update(`otp\u0000${context}\u0000${code}`, "utf8").digest("base64url");
}

export function verifyOtp(code: string, expectedHash: string, pepper: Buffer, context: string): boolean {
  return safeEqual(hashOtp(code.trim(), pepper, context), expectedHash);
}

/**
 * Code lisible tiré au hasard dans `alphabet` (ex. 8 caractères parmi 31 ≈ 40 bits),
 * pour un code à recopier ou à envoyer dans un message.
 */
export function generateReadableCode(alphabet: string, length: number): string {
  if (alphabet.length < 16 || length < 6) throw new RangeError("Alphabet ou longueur trop courts.");
  let code = "";
  for (let i = 0; i < length; i += 1) code += alphabet.charAt(randomInt(0, alphabet.length));
  return code;
}
