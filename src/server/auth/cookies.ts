/**
 * Cookies de l'authentification (documentation/securite.md, section 4.1).
 * Tous HttpOnly, SameSite=Lax, Secure en production.
 * En production, le préfixe __Host- interdit qu'un sous-domaine les pose ou les remplace.
 */
import "server-only";
import { SESSION_TTL_MS } from "@/core/auth";

const production = process.env.NODE_ENV === "production";
const prefix = production ? "__Host-" : "";

export const COOKIES = {
  /** Jeton de session (30 jours glissants). */
  session: `${prefix}kpoda-session`,
  /** Connexion par code en cours : identifiant de la demande + adresse masquée. */
  pendingCode: `${prefix}kpoda-code`,
  /** Connexion WhatsApp en cours : secret du navigateur + code du message. */
  pendingWhatsApp: `${prefix}kpoda-whatsapp`,
  /** OAuth Google : état, vérificateur PKCE, page de retour. */
  googleOAuth: `${prefix}kpoda-google`,
  /** Back-office : session de l'équipe (8 h). */
  staffSession: `${prefix}kpoda-staff`,
  /** Back-office : code demandé (identifiant de la demande + adresse masquée). */
  staffCode: `${prefix}kpoda-staff-code`,
  /** Back-office : double authentification en cours (identifiant + secret du navigateur). */
  staffMfa: `${prefix}kpoda-staff-mfa`,
} as const;

export const baseCookie = {
  httpOnly: true,
  secure: production,
  sameSite: "lax",
  path: "/",
} as const;

/** Équipe : SameSite=Strict, aucun lien venu d'ailleurs n'emporte la session du back-office. */
export const staffCookie = { ...baseCookie, sameSite: "strict" } as const;

export const SESSION_COOKIE_MAX_AGE = Math.floor(SESSION_TTL_MS / 1000);
/** Demandes en cours : 10 minutes, comme les codes. */
export const PENDING_COOKIE_MAX_AGE = 10 * 60;
