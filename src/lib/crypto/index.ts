/**
 * Point d'entrée du chiffrement (documentation/securite.md, section 5.1).
 *
 * Usage courant, avec les clés de l'environnement :
 *   phoneIndex("+2290197000081")       → empreinte pour User.phoneHash
 *   sealValue("phone", "+229…")        → chiffré, pour une écriture imbriquée
 */
import { encrypt } from "./aead";
import { type EncryptedField } from "./fields";
import { blindIndex, type BlindIndexDomain, dailyVisitor, hashOtp, pseudonymize, verifyOtp } from "./hash";
import { getSecrets } from "./keys";

export { decrypt, DecryptionError, encrypt, isEncrypted, needsReencryption } from "./aead";
export { ENCRYPTED_FIELDS, EncryptedFieldMisuseError, type EncryptedField } from "./fields";
export { generateOtp, generateReadableCode, hashToken, randomToken, safeEqual } from "./hash";
export { getSecrets, parseSecrets, SecretsConfigError, type Keyring, type Secrets } from "./keys";

/** Chiffre une valeur sensible à la main (écritures imbriquées). */
export function sealValue(field: EncryptedField, plaintext: string): string {
  return encrypt(plaintext, getSecrets().keyring, field);
}

/** Empreinte de recherche (index aveugle) d'une valeur déjà normalisée. */
export function indexValue(domain: BlindIndexDomain, normalizedValue: string): string {
  return blindIndex(normalizedValue, getSecrets().blindIndexKey, domain);
}

export const phoneIndex = (e164: string) => indexValue("phone", e164);
export const emailIndex = (email: string) => indexValue("email", email.trim().toLowerCase());
export const ipIndex = (ip: string) => indexValue("ip", ip);

export function analyticsSubject(userId: string): string {
  return pseudonymize(userId, getSecrets().analyticsPseudoKey);
}

/** Visiteur de la vitrine pour ce jour (AAAA-MM-JJ) : empreinte sans lien avec celle des autres jours. */
export function visitorOfDay(day: string, ip: string, userAgent: string): string {
  return dailyVisitor(day, ip, userAgent, getSecrets().analyticsPseudoKey);
}

export function otpHash(code: string, context: string): string {
  return hashOtp(code, getSecrets().otpPepper, context);
}

export function otpMatches(code: string, expectedHash: string, context: string): boolean {
  return verifyOtp(code, expectedHash, getSecrets().otpPepper, context);
}
