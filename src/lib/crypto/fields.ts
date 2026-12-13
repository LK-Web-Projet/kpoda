/**
 * Champs chiffrés par l'application (🔒 dans prisma/schema.prisma) et logique pure
 * de l'extension Prisma (prisma-encryption.ts), testable sans base de données.
 *
 * Fonctionnement :
 * - écriture de premier niveau (create, update, upsert…) sur un modèle listé ici :
 *   les champs en clair sont chiffrés automatiquement ;
 * - écriture imbriquée (ex. user.create({ data: { contacts: { create: { address } } } })) :
 *   refusée si un champ sensible est en clair ; le chiffrer avec `sealValue()` avant,
 *   ou écrire le modèle séparément ;
 * - lecture : tout champ sensible chiffré, à n'importe quelle profondeur (include, select),
 *   est déchiffré ;
 * - filtre (`where`) sur un champ chiffré : refusé, car il ne correspondrait jamais.
 *   Rechercher par l'empreinte (phoneHash, addressHash, referenceKey).
 *
 * Dernier filet : la base refuse elle-même toute valeur en clair dans ces colonnes
 * (contraintes CHECK, migration 20261203120000_securite_chiffrement_audit).
 */
import { isEncrypted } from "./aead";

// ⚠️ Un champ chiffré est reconnu par son NOM seul (filtres, écritures et lectures imbriquées) :
// ce nom ne doit exister dans aucun autre modèle du schéma (d'où StaffUser.workEmail).
// Vérifié par tests/lib/crypto.test.ts.
export const ENCRYPTED_FIELDS = {
  User: ["phone", "email", "lastName"],
  AuthToken: ["target"],
  Contact: ["address"],
  ServiceAccount: ["identifiers", "holderName"],
  Message: ["body"],
  SupportTicket: ["firstMessage"],
  TicketNote: ["noteText"],
  Notification: ["messageText"],
  StaffUser: ["mfaSecret"],
  BotSession: ["draft"],
  PushDevice: ["pushEndpoint", "pushAuth"],
  PushKey: ["vapidSecret"],
} as const satisfies Record<string, readonly string[]>;

export type EncryptedModel = keyof typeof ENCRYPTED_FIELDS;
export type EncryptedField = (typeof ENCRYPTED_FIELDS)[EncryptedModel][number];

/** Tous les noms de champs chiffrés (ils sont uniques dans le schéma : le nom suffit à les reconnaître). */
export const ENCRYPTED_FIELD_NAMES: ReadonlySet<string> = new Set(Object.values(ENCRYPTED_FIELDS).flat());

export type EncryptFn = (plaintext: string, field: string) => string;
export type DecryptFn = (envelope: string, field: string) => string;

export class EncryptedFieldMisuseError extends Error {
  override readonly name = "EncryptedFieldMisuseError";
}

const WRITE_OPERATIONS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
]);

type PlainObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is PlainObject {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function fieldsOf(model: string | undefined): readonly string[] {
  return model && model in ENCRYPTED_FIELDS ? ENCRYPTED_FIELDS[model as EncryptedModel] : [];
}

/** Refuse tout filtre sur un champ chiffré, à n'importe quelle profondeur. */
export function assertNoEncryptedFilter(where: unknown, path = "where"): void {
  if (Array.isArray(where)) {
    where.forEach((item, index) => assertNoEncryptedFilter(item, `${path}[${index}]`));
    return;
  }
  if (!isPlainObject(where)) return;
  for (const [key, value] of Object.entries(where)) {
    if (value === undefined) continue;
    if (ENCRYPTED_FIELD_NAMES.has(key)) {
      throw new EncryptedFieldMisuseError(
        `Filtre sur le champ chiffré « ${key} » (${path}) : rechercher par son empreinte (phoneHash, addressHash, referenceKey…).`,
      );
    }
    assertNoEncryptedFilter(value, `${path}.${key}`);
  }
}

/** Refuse un champ sensible en clair dans une écriture imbriquée. */
function assertNoPlaintextNested(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoPlaintextNested(item, `${path}[${index}]`));
    return;
  }
  if (!isPlainObject(value)) return;
  for (const [key, child] of Object.entries(value)) {
    if (ENCRYPTED_FIELD_NAMES.has(key) && typeof child === "string" && !isEncrypted(child)) {
      throw new EncryptedFieldMisuseError(
        `Champ sensible « ${key} » en clair dans une écriture imbriquée (${path}) : le chiffrer avec sealValue() ou écrire ce modèle séparément.`,
      );
    }
    assertNoPlaintextNested(child, `${path}.${key}`);
  }
}

function sealValueIfPlain(value: unknown, field: string, encrypt: EncryptFn): unknown {
  if (typeof value === "string") return isEncrypted(value) ? value : encrypt(value, field);
  // Forme « opération » de Prisma : { set: "…" }
  if (isPlainObject(value) && typeof value.set === "string") {
    return { ...value, set: isEncrypted(value.set) ? value.set : encrypt(value.set, field) };
  }
  return value; // null, undefined
}

function sealRecord(record: unknown, fields: readonly string[], encrypt: EncryptFn, path: string): unknown {
  if (!isPlainObject(record)) return record;
  const sealed: PlainObject = { ...record };
  for (const field of fields) {
    if (field in sealed) sealed[field] = sealValueIfPlain(sealed[field], field, encrypt);
  }
  for (const [key, child] of Object.entries(sealed)) {
    if (!fields.includes(key)) assertNoPlaintextNested(child, `${path}.${key}`);
  }
  return sealed;
}

function sealData(data: unknown, fields: readonly string[], encrypt: EncryptFn, path: string): unknown {
  return Array.isArray(data)
    ? data.map((record, index) => sealRecord(record, fields, encrypt, `${path}[${index}]`))
    : sealRecord(data, fields, encrypt, path);
}

/**
 * Prépare les arguments d'une opération Prisma : vérifie les filtres, chiffre les champs
 * sensibles en clair. Ne modifie pas l'objet reçu (copie superficielle des niveaux touchés).
 */
export function sealArgs(model: string | undefined, operation: string, args: unknown, encrypt: EncryptFn): unknown {
  if (!isPlainObject(args)) return args;
  assertNoEncryptedFilter(args.where);
  if (!WRITE_OPERATIONS.has(operation)) return args;

  const fields = fieldsOf(model);
  const next: PlainObject = { ...args };
  if ("data" in next) next.data = sealData(next.data, fields, encrypt, "data");
  if (operation === "upsert") {
    next.create = sealData(next.create, fields, encrypt, "create");
    next.update = sealData(next.update, fields, encrypt, "update");
  }
  return next;
}

/** Déchiffre en place tout champ sensible chiffré d'un résultat Prisma, à n'importe quelle profondeur. */
export function openResult<T>(result: T, decrypt: DecryptFn): T {
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!isPlainObject(value)) return;
    for (const [key, child] of Object.entries(value)) {
      if (ENCRYPTED_FIELD_NAMES.has(key) && isEncrypted(child)) {
        value[key] = decrypt(child, key);
      } else {
        visit(child);
      }
    }
  };
  visit(result);
  return result;
}
