/**
 * Journal applicatif : une ligne JSON par événement, **sans donnée personnelle**
 * (documentation/securite.md, section 5.2).
 *
 * Masquage automatique, à n'importe quelle profondeur :
 * - secrets (jeton, code, mot de passe, clé, cookie…) → « [secret] » ;
 * - données personnelles (numéro, adresse, référence, contenu de message…) → masquées ;
 * - numéros et emails repérés dans un texte libre → masqués.
 *
 * Usage : logger.info("Facture détectée", { provider: "SBEE", accountId })
 *         const log = logger.child({ job: "daily-sync" })
 */
import { findPhoneNumbersInText } from "libphonenumber-js/max";
import { maskPhone } from "@/core/format/phone";

export type LogLevel = "debug" | "info" | "warn" | "error";
type Context = Record<string, unknown>;

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const SECRET_KEYS = /^(.*token.*|.*secret.*|.*password.*|.*pepper.*|.*apikey.*|authorization|cookie|set-cookie|code|otp|key)$/i;
const PERSONAL_KEYS = /^(phone|address|email|body|text|reference|identifiers|holdername|displayname|name|ip)$/i;

const EMAIL_IN_TEXT = /\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;

/**
 * Numéros valides repérés dans le texte (le Bénin comme pays par défaut).
 * Le détecteur de libphonenumber ne retient que des numéros valides : une date
 * (2026-12-03) ou un montant ne sont pas pris pour des numéros.
 */
function scrubPhones(text: string): string {
  if (!/\d{4}/.test(text.replace(/[\s.-]/g, ""))) return text;
  const found = findPhoneNumbersInText(text, "BJ");
  if (found.length === 0) return text;
  let out = "";
  let last = 0;
  for (const match of found) {
    out += text.slice(last, match.startsAt) + maskPhone(match.number.number);
    last = match.endsAt;
  }
  return out + text.slice(last);
}

/** Masque les numéros et emails présents dans un texte libre. */
export function scrubText(text: string): string {
  return scrubPhones(text.replace(EMAIL_IN_TEXT, (_match, first: string, domain: string) => `${first}***@${domain}`));
}

function maskPersonal(key: string, value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string" && /^phone$/i.test(key)) return maskPhone(value);
  return "[masqué]";
}

/** Copie d'une valeur, prête à journaliser (profondeur limitée, références circulaires coupées). */
export function redact(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") return scrubText(value);
  if (value === null || typeof value !== "object") return value;
  if (depth > 6) return "[…]";
  if (seen.has(value)) return "[circulaire]";
  seen.add(value);

  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return { name: value.name, message: scrubText(value.message), stack: value.stack ? scrubText(value.stack) : undefined };
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1, seen));

  const out: Context = {};
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_KEYS.test(key)) out[key] = "[secret]";
    else if (PERSONAL_KEYS.test(key)) out[key] = maskPersonal(key, child);
    else out[key] = redact(child, depth + 1, seen);
  }
  return out;
}

export type Logger = {
  debug(message: string, context?: Context): void;
  info(message: string, context?: Context): void;
  warn(message: string, context?: Context): void;
  error(message: string, context?: Context): void;
  child(bindings: Context): Logger;
};

type Sink = (level: LogLevel, line: string) => void;

const consoleSink: Sink = (level, line) => {
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
};

export function createLogger(options: { level?: LogLevel; bindings?: Context; sink?: Sink } = {}): Logger {
  const minimum = LEVELS[options.level ?? "info"];
  const bindings = options.bindings ?? {};
  const sink = options.sink ?? consoleSink;

  const write = (level: LogLevel, message: string, context?: Context) => {
    if (LEVELS[level] < minimum) return;
    const record = redact({ ...bindings, ...context }) as Context;
    sink(level, JSON.stringify({ time: new Date().toISOString(), level, msg: scrubText(message), ...record }));
  };

  return {
    debug: (message, context) => write("debug", message, context),
    info: (message, context) => write("info", message, context),
    warn: (message, context) => write("warn", message, context),
    error: (message, context) => write("error", message, context),
    child: (extra) => createLogger({ ...options, bindings: { ...bindings, ...extra } }),
  };
}

function levelFromEnv(): LogLevel {
  const configured = process.env.LOG_LEVEL;
  if (configured === "debug" || configured === "info" || configured === "warn" || configured === "error") {
    return configured;
  }
  return process.env.NODE_ENV === "production" ? "info" : "debug";
}

export const logger = createLogger({ level: levelFromEnv() });
