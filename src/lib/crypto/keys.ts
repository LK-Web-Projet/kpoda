/**
 * Clés de l'application (documentation/securite.md, section 5.1).
 *
 * Règles :
 * - une clé par usage, jamais réutilisée (chiffrement ≠ index aveugle ≠ pseudonymes ≠ codes) ;
 * - chaque clé fait 32 octets, encodée en base64 (générée par `pnpm secrets:init`) ;
 * - les clés de chiffrement sont versionnées (ENCRYPTION_KEY_V1, ENCRYPTION_KEY_V2…) :
 *   la plus haute version chiffre, toutes les versions présentes déchiffrent (rotation sans coupure).
 *
 * Aucun message d'erreur ne contient la valeur d'une clé.
 */

export type Keyring = {
  /** Version utilisée pour chiffrer. */
  readonly current: { readonly version: number; readonly key: Buffer };
  /** Toutes les versions disponibles pour déchiffrer. */
  readonly keys: ReadonlyMap<number, Buffer>;
};

export type Secrets = {
  readonly keyring: Keyring;
  /** HMAC des index aveugles : phoneHash, addressHash, referenceKey… */
  readonly blindIndexKey: Buffer;
  /** HMAC des pseudonymes d'analytics. */
  readonly analyticsPseudoKey: Buffer;
  /** Poivre des codes à usage unique. */
  readonly otpPepper: Buffer;
};

export class SecretsConfigError extends Error {
  override readonly name = "SecretsConfigError";
}

const KEY_BYTES = 32;
const BASE64_32_BYTES = /^[A-Za-z0-9+/]{43}=$/;
const ENCRYPTION_KEY_NAME = /^ENCRYPTION_KEY_V([1-9][0-9]{0,3})$/;

function decodeKey(name: string, value: string | undefined): Buffer {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new SecretsConfigError(`${name} est absente : lancer « pnpm secrets:init » (voir .env.example).`);
  }
  if (!BASE64_32_BYTES.test(trimmed)) {
    throw new SecretsConfigError(`${name} est invalide : 32 octets encodés en base64 attendus.`);
  }
  const key = Buffer.from(trimmed, "base64");
  if (key.length !== KEY_BYTES) {
    throw new SecretsConfigError(`${name} est invalide : 32 octets attendus.`);
  }
  return key;
}

/** Construit le trousseau de chiffrement à partir des variables ENCRYPTION_KEY_V<n>. */
export function parseKeyring(source: Readonly<Record<string, string | undefined>>): Keyring {
  const keys = new Map<number, Buffer>();
  for (const [name, value] of Object.entries(source)) {
    const match = ENCRYPTION_KEY_NAME.exec(name);
    if (match) keys.set(Number(match[1]), decodeKey(name, value));
  }
  if (keys.size === 0) {
    throw new SecretsConfigError(
      "Aucune clé de chiffrement (ENCRYPTION_KEY_V1…) : lancer « pnpm secrets:init » (voir .env.example).",
    );
  }
  const version = Math.max(...keys.keys());
  return { current: { version, key: keys.get(version)! }, keys };
}

/** Lit et valide toutes les clés. Lève SecretsConfigError si l'une manque, est invalide ou est réutilisée. */
export function parseSecrets(source: Readonly<Record<string, string | undefined>>): Secrets {
  const keyring = parseKeyring(source);
  const blindIndexKey = decodeKey("BLIND_INDEX_KEY", source.BLIND_INDEX_KEY);
  const analyticsPseudoKey = decodeKey("ANALYTICS_PSEUDO_KEY", source.ANALYTICS_PSEUDO_KEY);
  const otpPepper = decodeKey("OTP_PEPPER", source.OTP_PEPPER);

  const all = [...keyring.keys.values(), blindIndexKey, analyticsPseudoKey, otpPepper];
  const distinct = new Set(all.map((key) => key.toString("base64")));
  if (distinct.size !== all.length) {
    throw new SecretsConfigError("Deux clés sont identiques : chaque usage doit avoir sa propre clé.");
  }

  return { keyring, blindIndexKey, analyticsPseudoKey, otpPepper };
}

let cached: Secrets | undefined;

/**
 * Clés lues dans l'environnement, validées au premier usage seulement
 * (le build et les commandes qui ne touchent pas aux données sensibles n'en ont pas besoin).
 */
export function getSecrets(): Secrets {
  cached ??= parseSecrets(process.env);
  return cached;
}
