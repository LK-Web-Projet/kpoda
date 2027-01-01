/**
 * Application installée : première et dernière ouverture depuis l'icône, et l'appareil.
 * La date de première ouverture ne change plus ensuite.
 */
import "server-only";
import type { AppPlatform } from "@/lib/install";
import type { Db } from "@/lib/db";

export async function recordAppOpen(db: Pick<Db, "$executeRaw">, userId: string, platform: AppPlatform, now: Date): Promise<void> {
  await db.$executeRaw`
    UPDATE "User" SET "appInstalledAt" = COALESCE("appInstalledAt", ${now}), "appOpenedAt" = ${now}, "appPlatform" = ${platform}
    WHERE "id" = ${userId} AND "deletedAt" IS NULL`;
}
