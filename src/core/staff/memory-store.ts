/**
 * Stockage en mémoire de l'équipe : tests, et référence du comportement attendu du stockage
 * PostgreSQL (src/lib/stores/staff.ts).
 */
import type { AuditStore } from "../security";
import { type AuditRow, DuplicateStaffError, type StaffRecord, type StaffSessionRecord, type StaffStore } from "./types";

export type MemoryStaffStore = StaffStore & {
  readonly members: Map<string, StaffRecord & { mfaLastStep: number | null }>;
  readonly sessions: Map<string, StaffSessionRecord & { tokenHash: string }>;
  readonly auditRows: AuditRow[];
  /** Journal d'audit branché sur `auditRows` (horloge fournie par le test). */
  auditSink(now: () => Date): AuditStore;
};

export function createMemoryStaffStore(): MemoryStaffStore {
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}_${++seq}`;
  const members = new Map<string, StaffRecord & { mfaLastStep: number | null }>();
  const sessions = new Map<string, StaffSessionRecord & { tokenHash: string }>();
  const auditRows: AuditRow[] = [];
  const pub = (member: StaffRecord & { mfaLastStep: number | null }): StaffRecord => ({
    id: member.id,
    workEmail: member.workEmail,
    name: member.name,
    role: member.role,
    mfaSecret: member.mfaSecret,
    active: member.active,
    lastLoginAt: member.lastLoginAt,
    createdAt: member.createdAt,
  });

  return {
    members,
    sessions,
    auditRows,
    auditSink: (now) => ({
      async append(entry) {
        auditRows.push({
          id: nextId("audit"),
          actorType: entry.actorType,
          actorId: entry.actorId ?? null,
          action: entry.action,
          targetType: entry.targetType ?? null,
          targetId: entry.targetId ?? null,
          reason: entry.reason ?? null,
          metadata: entry.metadata ?? null,
          createdAt: now(),
        });
      },
    }),

    async findByEmail(workEmail) {
      for (const member of members.values()) if (member.workEmail === workEmail) return pub(member);
      return null;
    },
    async find(id) {
      const member = members.get(id);
      return member ? pub(member) : null;
    },
    async list() {
      return [...members.values()].map(pub);
    },
    async create(data, now) {
      for (const member of members.values()) {
        if (member.workEmail === data.workEmail) throw new DuplicateStaffError(data.workEmail);
      }
      const record = {
        id: nextId("staff"),
        ...data,
        mfaSecret: null,
        active: true,
        lastLoginAt: null,
        createdAt: now,
        mfaLastStep: null,
      };
      members.set(record.id, record);
      return pub(record);
    },
    async update(id, patch) {
      const member = members.get(id);
      if (member) members.set(id, { ...member, ...patch });
    },
    async claimMfaStep(id, step) {
      const member = members.get(id);
      if (!member || (member.mfaLastStep !== null && step <= member.mfaLastStep)) return false;
      members.set(id, { ...member, mfaLastStep: step });
      return true;
    },
    async resetMfaStep(id) {
      const member = members.get(id);
      if (member) members.set(id, { ...member, mfaLastStep: null });
    },
    async countActiveSuperAdmins() {
      return [...members.values()].filter((m) => m.active && m.role === "SUPER_ADMIN").length;
    },

    async createSession(data) {
      const record = { id: nextId("ss"), staffId: data.staffId, expiresAt: data.expiresAt, tokenHash: data.tokenHash };
      sessions.set(record.id, record);
      return { id: record.id, staffId: record.staffId, expiresAt: record.expiresAt };
    },
    async findSession(tokenHash) {
      for (const session of sessions.values()) {
        if (session.tokenHash === tokenHash) return { id: session.id, staffId: session.staffId, expiresAt: session.expiresAt };
      }
      return null;
    },
    async deleteSession(id) {
      sessions.delete(id);
    },
    async deleteSessionsOf(staffId) {
      let count = 0;
      for (const [id, session] of sessions) {
        if (session.staffId === staffId) {
          sessions.delete(id);
          count += 1;
        }
      }
      return count;
    },

    async listAudit(filter) {
      return auditRows
        .filter(
          (row) =>
            (!filter.action || row.action === filter.action) &&
            (!filter.actorType || row.actorType === filter.actorType) &&
            (!filter.actorId || row.actorId === filter.actorId) &&
            (!filter.targetId || row.targetId === filter.targetId) &&
            (!filter.before || row.createdAt.getTime() < filter.before.getTime()),
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, filter.limit);
    },
  };
}
