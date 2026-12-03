/**
 * Adresses email et appareils : normalisation, masquage, libellé lisible.
 */
import { z } from "zod";

const emailSchema = z.email().max(254);

/** Adresse normalisée (espaces retirés, minuscules) ou null si invalide. */
export function normalizeEmail(input: string): string | null {
  const value = input.trim().toLowerCase();
  return emailSchema.safeParse(value).success ? value : null;
}

/** « j••••@gmail.com » : rappel discret de l'adresse à laquelle le code est parti. */
export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  const visible = local.slice(0, Math.min(2, Math.max(1, local.length - 1)));
  return `${visible}${"•".repeat(Math.max(2, Math.min(6, local.length - visible.length)))}@${domain}`;
}

/**
 * Libellé court d'un appareil à partir de l'en-tête User-Agent : « Chrome · Android ».
 * Sert seulement à l'affichage (« Mes appareils », demande de confirmation WhatsApp) :
 * jamais à une décision de sécurité, l'en-tête étant falsifiable.
 */
export function describeDevice(userAgent: string | null | undefined): string {
  const ua = (userAgent ?? "").slice(0, 512);
  if (!ua) return "Appareil inconnu";

  const os = /Android/i.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/i.test(ua)
      ? "iPhone"
      : /Windows/i.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/i.test(ua)
          ? "Mac"
          : /Linux/i.test(ua)
            ? "Linux"
            : null;

  const browser = /EdgA?\//i.test(ua)
    ? "Edge"
    : /OPR\/|Opera/i.test(ua)
      ? "Opera"
      : /SamsungBrowser/i.test(ua)
        ? "Samsung Internet"
        : /Firefox|FxiOS/i.test(ua)
          ? "Firefox"
          : /Chrome|CriOS/i.test(ua)
            ? "Chrome"
            : /Safari/i.test(ua)
              ? "Safari"
              : null;

  return [browser, os].filter(Boolean).join(" · ") || "Appareil inconnu";
}
