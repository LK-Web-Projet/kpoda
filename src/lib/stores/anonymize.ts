/**
 * Compteurs que plus personne ne suit : plus rien n'y désigne quelqu'un, les montants et les dates restent
 * pour les statistiques (documentation/donnees-et-ia.md, section 6).
 *
 * Effacés : référence, nom du titulaire, réponse du fournisseur, numéro et titre de chaque facture
 * (le titre d'une échéance saisie à la main reprend le nom choisi par la personne), liens de paiement.
 * Un compteur encore suivi par quelqu'un n'est jamais touché : la requête elle-même le vérifie.
 */
import "server-only";
import { sealValue } from "@/lib/crypto";
import type { Db } from "@/lib/db";

type AnonymizeDb = Pick<Db, "$queryRaw" | "$executeRaw">;

export async function anonymizeUnfollowedAccounts(db: AnonymizeDb, accountIds: readonly string[]): Promise<number> {
  if (accountIds.length === 0) return 0;
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    UPDATE "ServiceAccount" a
    SET "status" = 'PAUSED', "identifiers" = ${sealValue("identifiers", "{}")}, "holderName" = NULL, "referenceKey" = 'supprime:' || a."id"
    WHERE a."id" = ANY(${[...accountIds]}::text[]) AND a."referenceKey" NOT LIKE 'supprime:%'
      AND NOT EXISTS (SELECT 1 FROM "Follow" f WHERE f."serviceAccountId" = a."id")
    RETURNING a."id"`;
  const done = rows.map((r) => r.id);
  if (done.length === 0) return 0;
  await db.$executeRaw`UPDATE "Due" SET "title" = NULL, "raw" = NULL, "data" = NULL, "externalId" = "id" WHERE "serviceAccountId" = ANY(${done}::text[])`;
  await db.$executeRaw`DELETE FROM "PaymentLink" WHERE "serviceAccountId" = ANY(${done}::text[])`;
  return done.length;
}

/** Comptes à effacer par passage : le reste attend la nuit suivante. */
const PER_RUN = 500;

/**
 * Chaque nuit : note depuis quand un compteur n'est plus suivi, l'oublie s'il l'est de nouveau,
 * puis anonymise ceux que personne ne suit depuis `before`.
 */
export async function purgeUnfollowedAccounts(db: AnonymizeDb, before: Date, now: Date): Promise<number> {
  await db.$executeRaw`
    UPDATE "ServiceAccount" a SET "unfollowedAt" = NULL
    WHERE a."unfollowedAt" IS NOT NULL AND EXISTS (SELECT 1 FROM "Follow" f WHERE f."serviceAccountId" = a."id")`;
  await db.$executeRaw`
    UPDATE "ServiceAccount" a SET "unfollowedAt" = ${now}
    WHERE a."unfollowedAt" IS NULL AND a."referenceKey" NOT LIKE 'supprime:%'
      AND NOT EXISTS (SELECT 1 FROM "Follow" f WHERE f."serviceAccountId" = a."id")`;
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "ServiceAccount" WHERE "unfollowedAt" < ${before} AND "referenceKey" NOT LIKE 'supprime:%' LIMIT ${PER_RUN}`;
  return anonymizeUnfollowedAccounts(db, rows.map((r) => r.id));
}
