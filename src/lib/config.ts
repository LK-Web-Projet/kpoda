/**
 * Réglages des services extérieurs (Google, Brevo, Turnstile, WhatsApp), lus au premier usage.
 *
 * En développement, un service sans clé passe en mode local : code affiché dans le terminal,
 * captcha ignoré, messages WhatsApp gardés en mémoire (simulateur /simulateur-whatsapp).
 * En production, une clé manquante est une erreur : rien ne part en mode local.
 */
import "server-only";
import { z } from "zod";
import { normalizePhone } from "@/core/format/phone";

const optional = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url().default("http://localhost:3000"),
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  BREVO_API_KEY: optional,
  EMAIL_FROM: z.string().trim().default("Kpoda <no-reply@kpoda.bj>"),
  TURNSTILE_SITE_KEY: optional,
  TURNSTILE_SECRET_KEY: optional,
  // « false » : WhatsApp en pause (connexion, numéro, destinataires, rappels) ; les rappels partent par email.
  WHATSAPP_ENABLED: z.stringbool().default(true),
  WA_PHONE_NUMBER_ID: optional,
  WA_BUSINESS_NUMBER: optional,
  WA_TOKEN: optional,
  WA_WEBHOOK_VERIFY_TOKEN: optional,
  WA_APP_SECRET: optional,
  WA_AUTH_TEMPLATE: z.string().trim().default("kpoda_code_connexion"),
  ALLOWED_PHONE_COUNTRIES: z.string().trim().default("229"),
  ADMIN_ALERT_PHONE: optional,
});

export class ConfigError extends Error {
  override readonly name = "ConfigError";
}

export type AppConfig = {
  readonly production: boolean;
  readonly appUrl: string;
  readonly google: { clientId: string; clientSecret: string } | null;
  readonly email: { brevoApiKey: string; from: { name: string; email: string } } | null;
  readonly turnstile: { siteKey: string; secretKey: string } | null;
  readonly whatsapp: {
    /** false : WhatsApp en pause. Rien ne part ni n'est proposé sur WhatsApp ; les rappels partent par email. */
    readonly enabled: boolean;
    readonly cloudApi: { phoneNumberId: string; token: string; appSecret: string } | null;
    readonly businessNumber: string | null;
    readonly webhookVerifyToken: string | null;
    readonly authTemplate: string;
  };
  readonly allowedCallingCodes: readonly string[];
  /** Numéro d'astreinte : alertes de sécurité et pannes de fournisseurs (worker). */
  readonly adminAlertPhone: string | null;
};

function parseFrom(raw: string): { name: string; email: string } {
  const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(raw);
  return match ? { name: match[1] || "Kpoda", email: match[2] ?? raw } : { name: "Kpoda", email: raw.trim() };
}

function pair<A, B>(a: A | undefined, b: B | undefined, name: string): [A, B] | null {
  if (a && b) return [a, b];
  if (a || b) throw new ConfigError(`${name} : les deux valeurs sont nécessaires (ou aucune).`);
  return null;
}

export function loadConfig(source: Readonly<Record<string, string | undefined>> = process.env): AppConfig {
  const env = schema.parse(source);
  const production = env.NODE_ENV === "production";

  const google = pair(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET");
  const turnstile = pair(env.TURNSTILE_SITE_KEY, env.TURNSTILE_SECRET_KEY, "TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY");
  const cloudApiComplete = env.WA_PHONE_NUMBER_ID && env.WA_TOKEN && env.WA_APP_SECRET;

  const config: AppConfig = {
    production,
    appUrl: env.APP_URL.replace(/\/$/, ""),
    google: google ? { clientId: google[0], clientSecret: google[1] } : null,
    email: env.BREVO_API_KEY ? { brevoApiKey: env.BREVO_API_KEY, from: parseFrom(env.EMAIL_FROM) } : null,
    turnstile: turnstile ? { siteKey: turnstile[0], secretKey: turnstile[1] } : null,
    whatsapp: {
      enabled: env.WHATSAPP_ENABLED,
      cloudApi: cloudApiComplete
        ? { phoneNumberId: env.WA_PHONE_NUMBER_ID!, token: env.WA_TOKEN!, appSecret: env.WA_APP_SECRET! }
        : null,
      businessNumber: env.WA_BUSINESS_NUMBER?.replace(/\D/g, "") || null,
      webhookVerifyToken: env.WA_WEBHOOK_VERIFY_TOKEN ?? null,
      authTemplate: env.WA_AUTH_TEMPLATE,
    },
    allowedCallingCodes: env.ALLOWED_PHONE_COUNTRIES.split(/[,\s]+/).filter((c) => /^\d{1,4}$/.test(c)),
    adminAlertPhone: env.ADMIN_ALERT_PHONE ? normalizePhone(env.ADMIN_ALERT_PHONE) : null,
  };

  if (production) {
    const missing = [
      !config.email && "BREVO_API_KEY",
      !config.turnstile && "TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY",
      // WhatsApp en pause : ses clés ne sont pas exigées.
      config.whatsapp.enabled && !config.whatsapp.cloudApi && "WA_PHONE_NUMBER_ID / WA_TOKEN / WA_APP_SECRET",
      config.whatsapp.enabled && !config.whatsapp.businessNumber && "WA_BUSINESS_NUMBER",
      config.whatsapp.enabled && !config.whatsapp.webhookVerifyToken && "WA_WEBHOOK_VERIFY_TOKEN",
    ].filter(Boolean);
    if (missing.length > 0) throw new ConfigError(`Configuration manquante en production : ${missing.join(", ")}.`);
  }
  return config;
}

let cached: AppConfig | undefined;

/** Configuration de l'application, validée au premier appel. */
export function getConfig(): AppConfig {
  cached ??= loadConfig();
  return cached;
}
