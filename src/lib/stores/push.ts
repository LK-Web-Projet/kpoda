/**
 * Appareils abonnés aux notifications (contrat : src/core/push/index.ts ; référence : memory-store.ts).
 * Adresse et secret de l'appareil sont chiffrés par l'extension Prisma (🔒) ; l'adresse se retrouve par son empreinte.
 */
import "server-only";
import type { PushDevice, PushStore } from "@/core/push";
import { hashToken } from "@/lib/crypto";
import type { Db } from "@/lib/db";

const SELECT = { id: true, pushEndpoint: true, pushPublic: true, pushAuth: true } as const;
const toDevice = (row: { id: string; pushEndpoint: string; pushPublic: string; pushAuth: string }): PushDevice => ({
  id: row.id,
  endpoint: row.pushEndpoint,
  publicKey: row.pushPublic,
  auth: row.pushAuth,
});

export function prismaPushStore(db: Pick<Db, "$transaction" | "pushDevice" | "user">): PushStore {
  return {
    async save({ userId, sessionId, endpoint, publicKey, auth, keep }, now) {
      const endpointHash = hashToken(endpoint);
      const keys = { userId, pushEndpoint: endpoint, endpointHash, pushPublic: publicKey, pushAuth: auth, createdAt: now, lastSentAt: null };
      await db.$transaction(async (tx) => {
        // Même appareil, autre connexion (reconnexion, ou autre personne) : l'ancienne n'y reçoit plus rien.
        await tx.pushDevice.deleteMany({ where: { endpointHash, sessionId: { not: sessionId } } });
        await tx.pushDevice.upsert({ where: { sessionId }, create: { sessionId, ...keys }, update: keys });
        const extra = await tx.pushDevice.findMany({ where: { userId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: keep, select: { id: true } });
        if (extra.length > 0) await tx.pushDevice.deleteMany({ where: { id: { in: extra.map((d) => d.id) } } });
      });
    },
    async ofSession(sessionId) {
      const row = await db.pushDevice.findUnique({ where: { sessionId }, select: SELECT });
      return row ? toDevice(row) : null;
    },
    async listForUser(userId) {
      return (await db.pushDevice.findMany({ where: { userId }, select: SELECT })).map(toDevice);
    },
    async removeForSession(sessionId) {
      await db.pushDevice.deleteMany({ where: { sessionId } });
    },
    async remove(id) {
      await db.pushDevice.deleteMany({ where: { id } });
    },
    async markSent(ids, now) {
      await db.pushDevice.updateMany({ where: { id: { in: [...ids] } }, data: { lastSentAt: now } });
    },
    async setDetails(userId, details) {
      await db.user.updateMany({ where: { id: userId, deletedAt: null }, data: { pushDetails: details } });
    },
  };
}
