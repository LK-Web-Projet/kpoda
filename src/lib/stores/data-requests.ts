/** Stockage PostgreSQL des demandes de droits (contrat : src/core/staff/data-requests.ts). */
import "server-only";
import type { DataRequestStore } from "@/core/staff";
import type { Db } from "@/lib/db";

export function prismaDataRequestStore(db: Pick<Db, "dataRequest">): DataRequestStore {
  return {
    async create({ userId, type, staffId, now }) {
      return (await db.dataRequest.create({ data: { userId, type, origin: "staff", handledBy: staffId, createdAt: now }, select: { id: true } })).id;
    },
    get: (id) => db.dataRequest.findUnique({ where: { id } }),
    pending: (take) => db.dataRequest.findMany({ where: { status: "pending" }, orderBy: { createdAt: "asc" }, take }),
    recent: (take) => db.dataRequest.findMany({ where: { status: { not: "pending" } }, orderBy: { completedAt: "desc" }, take }),
    pendingOf: (userId) => db.dataRequest.findMany({ where: { userId, status: "pending" }, orderBy: { createdAt: "asc" } }),
    recentOf: (userId, take) => db.dataRequest.findMany({ where: { userId, status: { not: "pending" } }, orderBy: { completedAt: "desc" }, take }),
    async close(id, { status, staffId, now }) {
      const { count } = await db.dataRequest.updateMany({ where: { id, status: "pending" }, data: { status, handledBy: staffId, completedAt: now } });
      return count === 1;
    },
  };
}
