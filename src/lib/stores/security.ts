/**
 * Stockages PostgreSQL des briques de sécurité du noyau (src/core/security).
 * Ils acceptent le client `db` ou une transaction (`tx`).
 */
import type { Prisma } from "@/generated/prisma/client";
import type { AuditStore, BlocklistStore, RateLimitStore } from "@/core/security";
import type { Db } from "@/lib/db";

/**
 * Compteur atomique : une seule requête, sans course possible entre deux appels simultanés
 * (INSERT … ON CONFLICT DO UPDATE). Requête paramétrée : aucune concaténation de SQL.
 */
export function prismaRateLimitStore(db: Pick<Db, "$queryRaw">): RateLimitStore {
  return {
    async hit(key, windowMs, now) {
      const resetAt = new Date(now.getTime() + windowMs);
      const rows = await db.$queryRaw<{ count: number; resetAt: Date }[]>`
        INSERT INTO "RateLimitBucket" ("key", "count", "resetAt")
        VALUES (${key}, 1, ${resetAt})
        ON CONFLICT ("key") DO UPDATE SET
          "count" = CASE WHEN "RateLimitBucket"."resetAt" <= ${now}
                         THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
          "resetAt" = CASE WHEN "RateLimitBucket"."resetAt" <= ${now}
                           THEN ${resetAt} ELSE "RateLimitBucket"."resetAt" END
        RETURNING "count", "resetAt"`;
      const row = rows[0];
      if (!row) throw new Error("Limite de débit : aucune ligne renvoyée.");
      return { count: Number(row.count), resetAt: new Date(row.resetAt) };
    },
  };
}

export function prismaBlocklistStore(db: Pick<Db, "blockedIdentity">): BlocklistStore {
  return {
    async find(type, valueHash) {
      const row = await db.blockedIdentity.findUnique({
        where: { type_valueHash: { type, valueHash } },
        select: { until: true, reason: true },
      });
      return row;
    },
  };
}

export function prismaAuditStore(db: Pick<Db, "auditLog">): AuditStore {
  return {
    async append(entry) {
      await db.auditLog.create({
        data: {
          action: entry.action,
          actorType: entry.actorType,
          actorId: entry.actorId ?? null,
          targetType: entry.targetType ?? null,
          targetId: entry.targetId ?? null,
          reason: entry.reason ?? null,
          ipHash: entry.ipHash ?? null,
          ...(entry.metadata ? { metadata: entry.metadata as Prisma.InputJsonObject } : {}),
        },
      });
    },
  };
}
