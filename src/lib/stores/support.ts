/**
 * Stockage PostgreSQL du service client (contrat : src/core/support/types.ts).
 * Comportement de référence : src/core/support/memory-store.ts, couvert par tests/core/support.test.ts.
 * Les textes (question, messages, notes) sont chiffrés et déchiffrés par l'extension Prisma.
 */
import "server-only";
import { isStaffRole } from "@/core/security";
import { isTicketPriority, type SupportStore, TICKET_STATUSES, type TicketRow, type TicketStatus } from "@/core/support/types";
import type { Db } from "@/lib/db";

type SupportDb = Pick<Db, "supportTicket" | "ticketNote" | "message" | "cannedResponse" | "staffUser">;

const TICKET_SELECT = {
  id: true,
  userId: true,
  channel: true,
  status: true,
  priority: true,
  category: true,
  subject: true,
  firstMessage: true,
  assigneeId: true,
  createdAt: true,
  waitingSince: true,
  firstResponseAt: true,
  resolvedAt: true,
  csat: true,
  assignee: { select: { name: true } },
  user: { select: { displayName: true } },
} as const;

type SelectedTicket = Omit<TicketRow, "status" | "priority" | "assigneeName" | "customerName"> & {
  status: string;
  priority: string;
  assignee: { name: string } | null;
  user: { displayName: string | null } | null;
};

function toTicket({ assignee, user, status, priority, ...row }: SelectedTicket): TicketRow {
  return {
    ...row,
    status: (TICKET_STATUSES as readonly string[]).includes(status) ? (status as TicketStatus) : "open",
    priority: isTicketPriority(priority) ? priority : "normal",
    assigneeName: assignee?.name ?? null,
    customerName: user?.displayName ?? null,
  };
}

/** Prénoms des membres de l'équipe (Message.staffId et TicketNote.staffId ne sont pas des relations). */
async function staffNames(db: SupportDb, ids: ReadonlyArray<string | null>): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => id !== null))];
  if (unique.length === 0) return new Map();
  const rows = await db.staffUser.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}

export function prismaSupportStore(db: SupportDb): SupportStore {
  return {
    async create({ now, ...data }) {
      const row = await db.supportTicket.create({ data: { ...data, createdAt: now, waitingSince: now }, select: { id: true } });
      return row.id;
    },
    async list(view, staffId, limit) {
      const where = {
        open: { status: "open" },
        mine: { assigneeId: staffId, status: { not: "resolved" } },
        pending: { status: "pending_user" },
        resolved: { status: "resolved" },
      }[view];
      const rows = await db.supportTicket.findMany({
        where,
        select: TICKET_SELECT,
        orderBy: view === "resolved" ? { resolvedAt: "desc" } : view === "pending" ? { createdAt: "desc" } : { createdAt: "asc" },
        take: limit,
      });
      return rows.map(toTicket);
    },
    async counts(staffId) {
      const [open, mine, pending] = await Promise.all([
        db.supportTicket.count({ where: { status: "open" } }),
        db.supportTicket.count({ where: { assigneeId: staffId, status: { not: "resolved" } } }),
        db.supportTicket.count({ where: { status: "pending_user" } }),
      ]);
      return { open, mine, pending };
    },
    async metrics(since) {
      return db.supportTicket.findMany({
        where: { createdAt: { gte: since } },
        select: { createdAt: true, firstResponseAt: true, resolvedAt: true, csat: true, category: true },
        take: 5000,
      });
    },
    async find(id) {
      const row = await db.supportTicket.findUnique({
        where: { id },
        select: {
          ...TICKET_SELECT,
          user: {
            select: { id: true, displayName: true, phone: true, phoneHash: true, phoneVerifiedAt: true, email: true, emailVerifiedAt: true, deletedAt: true },
          },
        },
      });
      if (!row) return null;
      const { user } = row;
      return {
        ticket: toTicket({ ...row, user: user ? { displayName: user.displayName } : null }),
        // On n'écrit qu'à un numéro ou une adresse vérifiés.
        customer:
          user && !user.deletedAt
            ? {
                id: user.id,
                phone: user.phoneVerifiedAt ? user.phone : null,
                phoneHash: user.phoneVerifiedAt ? user.phoneHash : null,
                email: user.emailVerifiedAt ? user.email : null,
              }
            : null,
      };
    },
    async update(id, patch) {
      await db.supportTicket.update({ where: { id }, data: patch, select: { id: true } });
    },

    async messages({ ticketId, phoneHash, limit }) {
      const rows = await db.message.findMany({
        where: phoneHash ? { OR: [{ ticketId }, { phoneHash }] } : { ticketId },
        orderBy: { createdAt: "desc" },
        take: limit,
        select: { id: true, direction: true, author: true, staffId: true, kind: true, body: true, status: true, createdAt: true },
      });
      const names = await staffNames(
        db,
        rows.map((r) => r.staffId),
      );
      // Sans contenu : messages techniques (connexion, STOP…) ou effacés après 12 mois.
      return rows
        .filter((r) => r.body !== null)
        .reverse()
        .map(({ staffId, ...row }) => ({ ...row, staffName: staffId ? (names.get(staffId) ?? null) : null }));
    },
    async addMessage(data) {
      // processedAt : déjà traité, sinon la reprise du worker (handle-inbound) le prendrait pour un message du webhook.
      const row = await db.message.create({ data: { ...data, processedAt: data.createdAt }, select: { id: true } });
      return row.id;
    },
    async markMessage(id, result) {
      await db.message.update({ where: { id }, data: result, select: { id: true } });
    },
    async staffReplyFor(messageId, phoneHash) {
      const row = await db.message.findFirst({ where: { id: messageId, phoneHash, author: "staff", direction: "out" }, select: { body: true } });
      return row?.body ?? null;
    },

    async notes(ticketId) {
      const rows = await db.ticketNote.findMany({
        where: { ticketId },
        orderBy: { createdAt: "asc" },
        select: { id: true, staffId: true, noteText: true, createdAt: true },
      });
      const names = await staffNames(
        db,
        rows.map((r) => r.staffId),
      );
      return rows.map(({ staffId, noteText, ...row }) => ({ ...row, text: noteText, staffName: names.get(staffId) ?? null }));
    },
    async addNote({ text, ...data }) {
      await db.ticketNote.create({ data: { ...data, noteText: text }, select: { id: true } });
    },

    async staff() {
      const rows = await db.staffUser.findMany({ where: { active: true }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } });
      return rows.flatMap((r) => (isStaffRole(r.role) ? [{ id: r.id, name: r.name, role: r.role }] : []));
    },

    async canned() {
      return db.cannedResponse.findMany({ select: { id: true, title: true, text: true }, orderBy: { title: "asc" } });
    },
    async saveCanned({ id, title, text }) {
      if (id) await db.cannedResponse.update({ where: { id }, data: { title, text }, select: { id: true } });
      else await db.cannedResponse.create({ data: { title, text, tags: [] }, select: { id: true } });
    },
    async deleteCanned(id) {
      await db.cannedResponse.deleteMany({ where: { id } });
    },

    async customerTickets(userId, limit) {
      const rows = await db.supportTicket.findMany({ where: { userId }, select: TICKET_SELECT, orderBy: { createdAt: "desc" }, take: limit });
      return rows.map(toTicket);
    },
    async openWhatsAppTicket(userId) {
      const row = await db.supportTicket.findFirst({
        where: { userId, channel: "whatsapp", status: { not: "resolved" } },
        select: TICKET_SELECT,
        orderBy: { createdAt: "desc" },
      });
      return row ? toTicket(row) : null;
    },

    async overdue(before) {
      const rows = await db.supportTicket.findMany({
        where: { status: "open", waitingSince: { lt: before }, slaAlertedAt: null },
        select: { id: true, waitingSince: true },
        orderBy: { waitingSince: "asc" },
        take: 500,
      });
      return rows.flatMap((r) => (r.waitingSince ? [{ id: r.id, waitingSince: r.waitingSince }] : []));
    },
    async markAlerted(ids, now) {
      await db.supportTicket.updateMany({ where: { id: { in: [...ids] } }, data: { slaAlertedAt: now } });
    },
  };
}
