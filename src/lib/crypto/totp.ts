/**
 * Double authentification de l'équipe : codes TOTP (RFC 6238), compatibles avec Google
 * Authenticator, Microsoft Authenticator, Aegis, 1Password… (documentation/securite.md, 4.2).
 *
 * - secret de 160 bits (20 octets), encodé en Base32 pour l'application ;
 * - HMAC-SHA1, pas de 30 s, 6 chiffres (le réglage que toutes les applications comprennent) ;
 * - un pas d'écart accepté de chaque côté (horloge du téléphone un peu en avance ou en retard) ;
 * - `verifyTotp` renvoie le PAS du code accepté : l'appelant refuse un pas déjà utilisé (rejeu).
 *
 * Implémentation maison volontaire (quelques lignes, testées sur les vecteurs de la RFC) :
 * une dépendance de moins sur un point aussi sensible.
 */
import { createHmac, randomBytes } from "node:crypto";
import { safeEqual } from "./hash";

export const TOTP_PERIOD_S = 30;
export const TOTP_DIGITS = 6;
/** Pas acceptés autour de l'heure actuelle : −1, 0, +1. */
export const TOTP_WINDOW = 1;

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error("Secret TOTP invalide (Base32).");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Nouveau secret, en Base32 (à afficher en QR code, puis à chiffrer en base). */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export const totpStep = (now: Date) => Math.floor(now.getTime() / 1000 / TOTP_PERIOD_S);

/** Code du pas donné (RFC 4226, troncature dynamique). */
export function totpCode(secret: string, step: number, algorithm: "sha1" | "sha256" | "sha512" = "sha1"): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac(algorithm, base32Decode(secret)).update(counter).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary =
    ((digest[offset]! & 0x7f) << 24) | ((digest[offset + 1]! & 0xff) << 16) | ((digest[offset + 2]! & 0xff) << 8) | (digest[offset + 3]! & 0xff);
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

/** Code accepté → son pas (à mémoriser contre le rejeu) ; sinon null. Comparaison à temps constant. */
export function verifyTotp(secret: string, code: string, now: Date): number | null {
  const clean = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const current = totpStep(now);
  let accepted: number | null = null;
  for (let delta = -TOTP_WINDOW; delta <= TOTP_WINDOW; delta += 1) {
    // Toutes les comparaisons sont faites, même après une réussite (durée constante).
    if (safeEqual(totpCode(secret, current + delta), clean) && accepted === null) accepted = current + delta;
  }
  return accepted;
}

/** Adresse otpauth:// lue par les applications (QR code). */
export function totpUri(secret: string, account: string, issuer = "Kpoda Admin"): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({ secret, issuer, algorithm: "SHA1", digits: String(TOTP_DIGITS), period: String(TOTP_PERIOD_S) });
  // « %20 » et non « + » pour les espaces : certaines applications afficheraient « Kpoda+Admin ».
  return `otpauth://totp/${label}?${params.toString().replaceAll("+", "%20")}`;
}
