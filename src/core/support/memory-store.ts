/** Stockage du service client en mémoire vive : implémentation de référence (tests). */
import type { Assignee, CannedResponse, NewSupportMessage, SupportStore, TicketCustomer, TicketRow } from "./types";

type StoredMessage = NewSupportMessage & { id: string; waMessageId: string | null };
type StoredTicket = { -readonly [K in keyof Omit<TicketRow, "assigneeName" | "customerName">]: TicketRow[K] } & { slaAlertedAt: Date | null };

export type MemorySupportStore = SupportStore & {
  readonly tickets: Map<string, StoredTicket>;
  readonly messageRows: StoredMessage[];
  readonly customers: Map<string, TicketCustomer & { displayName: string | null }>;
  readonly team: Assignee[];
};

export function createMemorySupportStore(): MemorySupportStore {
  let sequence = 0;
  const nextId = (prefix: string) => `${prefix}${String((sequence += 1)).padStart(12, "0")}`;
  const tickets = new Map<string, StoredTicket>();
  const messageRows: StoredMessage[] = [];
  const customers = new Map<string, TicketCustomer & { displayName: string | null }>();
  const team: Assignee[] = [];
  const noteRows: Array<{ id: string; ticketId: string; staffId: string; text: string; createdAt: Date }> = [];
  const cannedRows = new Map<string, CannedResponse>();

  const staffName = (id: string | null) => team.find((s) => s.id === id)?.name ?? null;
  const toRow = ({ slaAlertedAt: _alerted, ...ticket }: StoredTicket): TicketRow => {
    void _alerted;
    return { ...ticket, assigneeName: staffName(ticket.assigneeId), customerName: customers.get(ticket.userId ?? "")?.displayName ?? null };
  };
  const byDate = (a: { createdAt: Date }, b: { createdAt: Date }) => a.createdAt.getTime() - b.createdAt.getTime();
  const all = () => [...tickets.values()].sort(byDate);

  return {
    tickets,
    messageRows,
    customers,
    team,

    async create({ now, ...data }) {
      const id = nextId("ticket");
      tickets.set(id, {
        ...data,
        id,
        status: "open",
        priority: "normal",
        assigneeId: null,
        createdAt: now,
        waitingSince: now,
        firstResponseAt: null,
        resolvedAt: null,
        csat: null,
        slaAlertedAt: null,
      });
      return id;
    },
    async list(view, staffId, limit) {
      const match: Record<typeof view, (t: StoredTicket) => boolean> = {
        open: (t) => t.status === "open",
        mine: (t) => t.assigneeId === staffId && t.status !== "resolved",
        pending: (t) => t.status === "pending_user",
        resolved: (t) => t.status === "resolved",
      };
      const rows = all().filter(match[view]);
      return (view === "pending" || view === "resolved" ? rows.reverse() : rows).slice(0, limit).map(toRow);
    },
    async counts(staffId) {
      return {
        open: all().filter((t) => t.status === "open").length,
        mine: all().filter((t) => t.assigneeId === staffId && t.status !== "resolved").length,
        pending: all().filter((t) => t.status === "pending_user").length,
      };
    },
    async metrics(since) {
      return all().filter((t) => t.createdAt >= since);
    },
    async find(id) {
      const ticket = tickets.get(id);
      if (!ticket) return null;
      const found = customers.get(ticket.userId ?? "");
      return { ticket: toRow(ticket), customer: found ? { id: found.id, phone: found.phone, phoneHash: found.phoneHash, email: found.email } : null };
    },
    async update(id, patch) {
      const ticket = tickets.get(id);
      if (!ticket) throw new Error(`demande inconnue : ${id}`);
      tickets.set(id, { ...ticket, ...patch });
    },

    async messages({ ticketId, phoneHash, limit }) {
      return messageRows
        .filter((m) => m.ticketId === ticketId || (phoneHash !== null && m.phoneHash === phoneHash))
        .sort(byDate)
        .slice(-limit)
        .map((m) => ({
          id: m.id,
          direction: m.direction,
          author: m.author,
          staffName: staffName(m.staffId),
          kind: m.kind,
          body: m.body,
          status: m.status,
          createdAt: m.createdAt,
        }));
    },
    async addMessage(data) {
      const id = nextId("message");
      messageRows.push({ ...data, id, waMessageId: null });
      return id;
    },
    async markMessage(id, result) {
      const index = messageRows.findIndex((m) => m.id === id);
      if (index >= 0) messageRows[index] = { ...messageRows[index]!, ...result };
    },
    async staffReplyFor(messageId, phoneHash) {
      return messageRows.find((m) => m.id === messageId && m.phoneHash === phoneHash && m.author === "staff")?.body ?? null;
    },

    async notes(ticketId) {
      return noteRows.filter((n) => n.ticketId === ticketId).map((n) => ({ id: n.id, text: n.text, createdAt: n.createdAt, staffName: staffName(n.staffId) }));
    },
    async addNote(data) {
      noteRows.push({ ...data, id: nextId("note") });
    },

    async staff() {
      return [...team];
    },

    async canned() {
      return [...cannedRows.values()].sort((a, b) => a.title.localeCompare(b.title, "fr"));
    },
    async saveCanned({ id, title, text }) {
      const key = id ?? nextId("canned");
      cannedRows.set(key, { id: key, title, text });
    },
    async deleteCanned(id) {
      cannedRows.delete(id);
    },

    async customerTickets(userId, limit) {
      return all()
        .filter((t) => t.userId === userId)
        .reverse()
        .slice(0, limit)
        .map(toRow);
    },
    async openWhatsAppTicket(userId) {
      const found = all()
        .reverse()
        .find((t) => t.userId === userId && t.channel === "whatsapp" && t.status !== "resolved");
      return found ? toRow(found) : null;
    },

    async overdue(before) {
      return all().flatMap((t) =>
        t.status === "open" && t.waitingSince && t.waitingSince < before && !t.slaAlertedAt ? [{ id: t.id, waitingSince: t.waitingSince }] : [],
      );
    },
    async markAlerted(ids, now) {
      for (const id of ids) {
        const ticket = tickets.get(id);
        if (ticket) tickets.set(id, { ...ticket, slaAlertedAt: now });
      }
    },
  };
}
