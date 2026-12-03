import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getSecrets } from "@/lib/crypto/keys";
import { encryptionExtension } from "@/lib/crypto/prisma-encryption";
import { env } from "@/lib/env";

/**
 * Client Prisma unique (Prisma 7 : adaptateur PostgreSQL obligatoire).
 * Partagé par l'application web et le worker.
 *
 * Les champs sensibles (🔒 dans le schéma) sont chiffrés et déchiffrés automatiquement :
 * voir src/lib/crypto/fields.ts. Les clés ne sont lues qu'au premier accès à l'un d'eux.
 */
function createClient() {
  const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
  return new PrismaClient({ adapter }).$extends(encryptionExtension(() => getSecrets().keyring));
}

export type Db = ReturnType<typeof createClient>;

const globalForPrisma = globalThis as unknown as { prisma?: Db };

export const db = globalForPrisma.prisma ?? createClient();

if (env.NODE_ENV !== "production") globalForPrisma.prisma = db;
