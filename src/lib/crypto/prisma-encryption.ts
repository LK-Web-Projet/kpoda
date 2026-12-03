/**
 * Extension du client Prisma : chiffrement et déchiffrement automatiques des champs sensibles.
 * Règles détaillées : fields.ts. Les requêtes SQL brutes ($queryRaw) ne passent pas par ici.
 */
import { Prisma } from "@/generated/prisma/client";
import { decrypt, encrypt } from "./aead";
import { openResult, sealArgs } from "./fields";
import type { Keyring } from "./keys";

/** `getKeyring` n'est appelé que si un champ sensible est réellement lu ou écrit. */
export function encryptionExtension(getKeyring: () => Keyring) {
  return Prisma.defineExtension({
    name: "kpoda-encryption",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const sealed = sealArgs(model, operation, args, (plaintext, field) =>
            encrypt(plaintext, getKeyring(), field),
          );
          const result = await query(sealed as typeof args);
          return openResult(result, (envelope, field) => decrypt(envelope, getKeyring(), field));
        },
      },
    },
  });
}
