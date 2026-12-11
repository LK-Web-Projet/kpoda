/**
 * Stockage PostgreSQL de l'équipe (contrat : src/core/staff/types.ts).
 * Comportement de référence : src/core/staff/memory-store.ts, couvert par tests/core/staff.test.ts.
 *
 * `mfaSecret` est chiffré et déchiffré par l'extension de src/lib/crypto/fields.ts.
 * L'anti-rejeu TOTP passe par `updateMany` avec la condition dans le `where` : atomique.
 */
import "server-only";
import { isStaffRole, type StaffRole } from "@/core/security";
import { type AuditRow, DuplicateStaffError, type StaffRecord, type StaffStore } from "@/core/staff/types";
import { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/lib/db";

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

const STAFF_SELECT = {
  id: true,
  workEmail: true,
  name: true,
  role: true,
  mfaSecret: true,
  active: true,
  lastLoginAt: true,
  createdAt: true,
} as const;

type StaffRow = {
  id: string;
  workEmail: string;
  name: string;
  role: string;
  mfaSecret: string | null;
  active: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
};

function toStaff(row: StaffRow): StaffRecord {
  if (!isStaffRole(row.role)) throw new Error(`Rôle d'équipe inconnu : ${row.role}`);
  return { ...row, role: row.role as StaffRole };
}

export function prismaStaffStore(db: Pick<Db, "staffUser" | "staffSession" | "auditLog">): StaffStore {
  return {
    async findByEmail(workEmail) {
      const row = await db.staffUser.findUnique({ where: { workEmail }, select: STAFF_SELECT });
      return row ? toStaff(row) : null;
    },
    async find(id) {
      const row = await db.staffUser.findUnique({ where: { id }, select: STAFF_SELECT });
      return row ? toStaff(row) : null;
    },
    async list() {
      const rows = await db.staffUser.findMany({ select: STAFF_SELECT, orderBy: { createdAt: "asc" } });
      return rows.map(toStaff);
    },
    async create(data, now) {
      try {
        const row = await db.staffUser.create({ data: { ...data, createdAt: now }, select: STAFF_SELECT });
        return toStaff(row);
      } catch (error) {
        if (isUniqueViolation(error)) throw new DuplicateStaffError("Adresse professionnelle déjà utilisée");
        throw error;
      }
    },
    async update(id, patch) {
      await db.staffUser.update({ where: { id }, data: patch });
    },
    async claimMfaStep(id, step) {
      const { count } = await db.staffUser.updateMany({
        where: { id, OR: [{ mfaLastStep: null }, { mfaLastStep: { lt: step } }] },
        data: { mfaLastStep: step },
      });
      return count === 1;
    },
    async resetMfaStep(id) {
      await db.staffUser.update({ where: { id }, data: { mfaLastStep: null } });
    },
    async countActiveSuperAdmins() {
      return db.staffUser.count({ where: { active: true, role: "SUPER_ADMIN" } });
    },

    async createSession(data, now) {
      return db.staffSession.create({
        data: { ...data, createdAt: now },
        select: { id: true, staffId: true, expiresAt: true },
      });
    },
    async findSession(tokenHash) {
      return db.staffSession.findUnique({ where: { tokenHash }, select: { id: true, staffId: true, expiresAt: true } });
    },
    async deleteSession(id) {
      await db.staffSession.deleteMany({ where: { id } });
    },
    async deleteSessionsOf(staffId) {
      const { count } = await db.staffSession.deleteMany({ where: { staffId } });
      return count;
    },

    async listAudit(filter): Promise<AuditRow[]> {
      return db.auditLog.findMany({
        where: {
          ...(filter.action ? { action: filter.action } : {}),
          ...(filter.actorType ? { actorType: filter.actorType } : {}),
          ...(filter.actorId ? { actorId: filter.actorId } : {}),
          ...(filter.targetId ? { targetId: filter.targetId } : {}),
          ...(filter.before ? { createdAt: { lt: filter.before } } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: filter.limit,
        select: {
          id: true,
          actorType: true,
          actorId: true,
          action: true,
          targetType: true,
          targetId: true,
          reason: true,
          metadata: true,
          createdAt: true,
        },
      });
    },
  };
}
