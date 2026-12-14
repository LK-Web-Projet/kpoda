/**
 * Stockage en mémoire des cas d'usage : tests, et comportement de référence que le stockage
 * PostgreSQL (src/lib/stores/services.ts) doit reproduire à l'identique.
 */
import type { SyncCycleStats } from "../engines/circuit-breaker";
import type { DueEventType, EngineResult, EventSnapshot, LocalDue, NewDue } from "../engines/types";
import {
  type AccountRecord,
  type ContactRecord,
  DuplicateFollowError,
  DuplicateContactError,
  DuplicateShareError,
  type DueEventRecord,
  type DueNews,
  type FollowRecord,
  type PaymentLinkRecord,
  type ScheduleRecord,
  type ServiceStore,
  type ShareRecord,
  type SupportReplyNews,
  type SyncRunInput,
} from "./types";

export type MemoryDue = LocalDue & {
  serviceAccountId: string;
  periodEnd: Date | null;
  data: Readonly<Record<string, unknown>> | null;
  raw: unknown;
};

export type MemoryDueEvent = {
  id: string;
  dueId: string;
  type: DueEventType;
  before: EventSnapshot | null;
  after: EventSnapshot | null;
  dedupeKey: string | null;
  occurredAt: Date;
};

export type MemoryServiceStore = ServiceStore & {
  readonly accounts: Map<string, AccountRecord>;
  readonly follows: Map<string, FollowRecord>;
  readonly dues: Map<string, MemoryDue>;
  readonly events: MemoryDueEvent[];
  /** L'événement avec l'état actuel de son échéance ; vide si elle n'existe plus. */
  newsOf(event: MemoryDueEvent): DueNews[];
  readonly schedules: Map<string, ScheduleRecord>;
  readonly syncRuns: Array<SyncRunInput & { serviceAccountId: string }>;
  readonly contacts: Map<string, ContactRecord>;
  readonly paymentLinks: Map<string, PaymentLinkRecord>;
  /** Réponses des proches (le prénom est relu dans `people`). */
  readonly shares: Map<string, Omit<ShareRecord, "ownerName">>;
  /** Prénom, email et numéro VÉRIFIÉS de chaque personne. */
  readonly people: Map<string, { displayName: string | null; email: string | null; phone: string | null }>;
  /** Réponses du service client, par personne. */
  readonly supportReplies: Map<string, SupportReplyNews[]>;
  /** Fournisseurs non proposés (DISABLED, ou BETA pour les non-testeurs). */
  readonly closedProviders: Set<string>;
};

export function createMemoryServiceStore(): MemoryServiceStore {
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}_${++seq}`;
  const accounts = new Map<string, AccountRecord>();
  const follows = new Map<string, FollowRecord>();
  const dues = new Map<string, MemoryDue>();
  const events: MemoryDueEvent[] = [];
  const schedules = new Map<string, ScheduleRecord>();
  const syncRuns: Array<SyncRunInput & { serviceAccountId: string }> = [];
  const contacts = new Map<string, ContactRecord>();
  const paymentLinks = new Map<string, PaymentLinkRecord>();
  const closedProviders = new Set<string>();
  const shares = new Map<string, Omit<ShareRecord, "ownerName">>();
  const people = new Map<string, { displayName: string | null; email: string | null; phone: string | null }>();

  const supportReplies = new Map<string, SupportReplyNews[]>();

  const inboxSeen = new Map<string, Date>();

  const nameOf = (userId: string) => people.get(userId)?.displayName ?? null;
  /** Comme en base : le nom d'un service partagé est celui que lui donne la personne qui partage, relu à chaque fois. */
  const readFollow = (f: FollowRecord): FollowRecord => {
    const source = f.shared ? follows.get(f.shared.sourceFollowId) : undefined;
    return f.shared && source ? { ...f, label: source.label, shared: { ...f.shared, ownerName: nameOf(source.userId) } } : f;
  };
  const followsOf = (userId: string, role: FollowRecord["role"]) =>
    [...follows.values()]
      .filter((f) => f.userId === userId && f.role === role)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(readFollow);
  // Suppressions en cascade, comme en base (ON DELETE CASCADE).
  const dropFollow = (id: string) => {
    follows.delete(id);
    for (const c of contacts.values()) if (c.followIds.includes(id)) contacts.set(c.id, { ...c, followIds: c.followIds.filter((f) => f !== id) });
    for (const f of [...follows.values()]) if (f.shared?.sourceFollowId === id) dropFollow(f.id);
  };
  const dropShare = (id: string) => {
    shares.delete(id);
    for (const f of [...follows.values()]) if (f.shared?.shareId === id) dropFollow(f.id);
  };
  const readShare = (s: Omit<ShareRecord, "ownerName">): ShareRecord => ({ ...s, ownerName: nameOf(s.ownerId) });

  const toLocal = (d: MemoryDue): LocalDue & { serviceAccountId: string; periodEnd: Date | null } => ({ ...d });
  const accountDues = (accountId: string) => [...dues.values()].filter((d) => d.serviceAccountId === accountId);

  function newDue(accountId: string, due: NewDue, now: Date): MemoryDue {
    return {
      id: nextId("due"),
      serviceAccountId: accountId,
      externalId: due.externalId,
      type: due.type,
      source: due.source,
      status: due.status,
      title: due.title,
      amount: due.amount,
      balance: due.balance,
      dueDate: due.dueDate,
      periodStart: due.periodStart,
      periodEnd: due.periodEnd,
      data: due.data,
      raw: due.raw,
      settledAt: null,
      settledBy: null,
      firstSeenAt: now,
      lastSeenAt: now,
    };
  }

  const newsOf = (e: MemoryDueEvent): DueNews[] => {
    const due = dues.get(e.dueId);
    if (!due) return [];
    const { id, serviceAccountId, type, status, title, amount, balance, dueDate, settledBy } = due;
    return [{ id: e.id, type: e.type, occurredAt: e.occurredAt, after: e.after, due: { id, serviceAccountId, type, status, title, amount, balance, dueDate, settledBy } }];
  };

  return {
    accounts,
    follows,
    dues,
    events,
    newsOf,
    schedules,
    syncRuns,
    contacts,
    paymentLinks,
    shares,
    people,
    supportReplies,
    closedProviders,

    async isProviderOpenTo(providerCode) {
      return !closedProviders.has(providerCode);
    },

    async findAccountByKey(providerCode, referenceKey) {
      return [...accounts.values()].find((a) => a.providerCode === providerCode && a.referenceKey === referenceKey) ?? null;
    },
    async createAccount(data, now) {
      const existing = await this.findAccountByKey(data.providerCode, data.referenceKey);
      if (existing) return existing;
      const account: AccountRecord = {
        id: nextId("acc"),
        ...data,
        holderName: null,
        state: null,
        lastSyncedAt: null,
        lastSyncStatus: null,
        nextSyncAt: now,
        createdAt: now,
      };
      accounts.set(account.id, account);
      return account;
    },
    async getAccount(id) {
      return accounts.get(id) ?? null;
    },
    async updateAccount(id, patch) {
      const account = accounts.get(id);
      if (account) accounts.set(id, { ...account, ...patch });
    },

    async getFollow(id) {
      const follow = follows.get(id);
      return follow ? readFollow(follow) : null;
    },
    async findFollowOf(userId, accountId) {
      const follow = [...follows.values()].find((f) => f.userId === userId && f.serviceAccountId === accountId);
      return follow ? readFollow(follow) : null;
    },
    async listFollows(userId) {
      return followsOf(userId, "owner");
    },
    async listSharedFollows(userId) {
      return followsOf(userId, "viewer");
    },
    async createFollow(data, now) {
      if (await this.findFollowOf(data.userId, data.serviceAccountId)) throw new DuplicateFollowError("Déjà suivi");
      const follow: FollowRecord = { id: nextId("fol"), ...data, shared: null, muted: false, notifyNew: true, notifyReminders: true, createdAt: now };
      follows.set(follow.id, follow);
      return follow;
    },
    async updateFollow(id, patch) {
      const follow = follows.get(id);
      if (!follow) throw new Error(`Suivi introuvable : ${id}`);
      const updated = { ...follow, ...patch };
      follows.set(id, updated);
      return updated;
    },
    async deleteFollow(id) {
      dropFollow(id);
    },
    async countFollowers(accountId) {
      return [...follows.values()].filter((f) => f.serviceAccountId === accountId).length;
    },

    async verifiedAddresses(userId) {
      const person = people.get(userId);
      return { email: person?.email ?? null, phone: person?.phone ?? null };
    },
    async displayNameOf(userId) {
      return nameOf(userId);
    },
    async listSharesGiven(ownerId) {
      return [...shares.values()].filter((s) => s.ownerId === ownerId).map(readShare);
    },
    async listSharesReceived(viewerId) {
      return [...shares.values()].filter((s) => s.viewerId === viewerId).map(readShare);
    },
    async createShare(data, now) {
      if ([...shares.values()].some((s) => s.contactId === data.contactId)) throw new DuplicateShareError(data.contactId);
      const share = { id: nextId("shr"), ...data, answeredAt: now };
      shares.set(share.id, share);
      return readShare(share);
    },
    async setShareStatus(id, status, now) {
      const share = shares.get(id);
      if (share) shares.set(id, { ...share, status, answeredAt: now });
    },
    async deleteShare(id) {
      dropShare(id);
    },
    async replaceSharedFollows(viewerId, { remove, create }, now) {
      for (const id of remove) if (follows.get(id)?.userId === viewerId && follows.get(id)?.role === "viewer") dropFollow(id);
      for (const { shareId, sourceFollowId, serviceAccountId, muted } of create) {
        if (await this.findFollowOf(viewerId, serviceAccountId)) continue; // contrainte unique (personne, compte)
        const id = nextId("fol");
        follows.set(id, {
          id,
          userId: viewerId,
          serviceAccountId,
          label: null,
          role: "viewer",
          shared: { shareId, sourceFollowId, ownerName: null },
          muted,
          notifyNew: true,
          notifyReminders: true,
          createdAt: now,
        });
      }
    },

    async listDues(accountId) {
      return accountDues(accountId).map(toLocal);
    },
    async getDue(id) {
      const due = dues.get(id);
      return due ? toLocal(due) : null;
    },
    async listDueEvents(dueId): Promise<DueEventRecord[]> {
      return events
        .filter((e) => e.dueId === dueId)
        .map(({ id, type, before, after, occurredAt }) => ({ id, type, before, after, occurredAt }));
    },
    async listNews(accountIds, since, limit) {
      return events
        .filter((e) => e.occurredAt >= since && accountIds.includes(dues.get(e.dueId)?.serviceAccountId ?? ""))
        .reverse() // ajoutés dans l'ordre : le plus récent d'abord, même à la même seconde
        .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
        .slice(0, limit)
        .flatMap(newsOf);
    },
    async inboxSeenAt(userId) {
      return inboxSeen.get(userId) ?? null;
    },
    async markInboxSeen(userId, at) {
      const seen = inboxSeen.get(userId);
      if (!seen || seen < at) inboxSeen.set(userId, at);
    },
    async applyChanges(accountId, result: EngineResult, extra, now) {
      // En mémoire, « une transaction » = tout appliquer d'un bloc, sans await intermédiaire.
      const byExternal = new Map(accountDues(accountId).map((d) => [d.externalId, d]));
      for (const create of result.creates) {
        if (byExternal.has(create.externalId)) continue; // contrainte unique (compte, externalId)
        const due = newDue(accountId, create, now);
        dues.set(due.id, due);
        byExternal.set(due.externalId, due);
      }
      for (const { externalId, patch } of result.updates) {
        const due = byExternal.get(externalId);
        if (!due) throw new Error(`Échéance inconnue : ${externalId}`);
        const updated: MemoryDue = { ...due, ...patch };
        dues.set(due.id, updated);
        byExternal.set(externalId, updated);
      }
      let eventsCreated = 0;
      const keys = new Set(events.flatMap((e) => (e.dedupeKey ? [e.dedupeKey] : [])));
      for (const event of result.events) {
        const due = byExternal.get(event.externalId);
        if (!due) throw new Error(`Événement sans échéance : ${event.externalId}`);
        if (event.dedupeKey && keys.has(event.dedupeKey)) continue;
        events.push({
          id: nextId("evt"),
          dueId: due.id,
          type: event.type,
          before: event.before,
          after: event.after,
          dedupeKey: event.dedupeKey ?? null,
          occurredAt: now,
        });
        if (event.dedupeKey) keys.add(event.dedupeKey);
        eventsCreated += 1;
      }
      if (extra.account) {
        const account = accounts.get(accountId);
        if (account) accounts.set(accountId, { ...account, ...extra.account });
      }
      if (extra.schedule) {
        const schedule = schedules.get(accountId);
        if (schedule) {
          schedules.set(accountId, {
            ...schedule,
            nextDueDate: extra.schedule.nextDueDate,
            ...(extra.schedule.endsAt !== undefined ? { endsAt: extra.schedule.endsAt } : {}),
          });
        }
      }
      if (extra.syncRun) syncRuns.push({ ...extra.syncRun, serviceAccountId: accountId });
      return { eventsCreated };
    },
    async syncStats(providerCode, since): Promise<SyncCycleStats> {
      // Dernière synchronisation réussie de chaque compte sur la période.
      const last = new Map<string, SyncRunInput>();
      for (const run of syncRuns) {
        if (run.providerCode !== providerCode || run.status !== "ok" || run.startedAt < since) continue;
        last.set(run.serviceAccountId, run);
      }
      const runs = [...last.values()];
      return {
        accountsSynced: runs.length,
        accountsCleared: runs.filter((r) => (r.openBefore ?? 0) > 0 && r.duesCount === 0).length,
      };
    },

    async createPaymentLink(data, now) {
      paymentLinks.set(data.tokenHash, { ...data, createdAt: now });
    },
    async findPaymentLink(tokenHash) {
      return paymentLinks.get(tokenHash) ?? null;
    },

    async createSchedule(data) {
      schedules.set(data.serviceAccountId, data);
    },
    async getSchedule(accountId) {
      return schedules.get(accountId) ?? null;
    },

    async listContacts(userId) {
      return [...contacts.values()]
        .filter((c) => c.userId === userId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    },
    async getContact(id) {
      return contacts.get(id) ?? null;
    },
    async findContact(userId, channel, addressHash) {
      return [...contacts.values()].find((c) => c.userId === userId && c.channel === channel && c.addressHash === addressHash) ?? null;
    },
    async createContact(data, now) {
      if ([...contacts.values()].some((c) => c.userId === data.userId && c.channel === data.channel && c.addressHash === data.addressHash)) throw new DuplicateContactError(data.channel);
      const contact: ContactRecord = { id: nextId("con"), status: "PENDING", consentAt: null, answeredAt: null, createdAt: now, ...data };
      contacts.set(contact.id, contact);
      return contact;
    },
    async setContactServices(ids, { allServices, followIds }) {
      for (const id of ids) {
        const contact = contacts.get(id);
        if (contact) contacts.set(id, { ...contact, allServices, followIds: [...followIds] });
      }
    },
    async setContactAccess(ids, appAccess) {
      for (const id of ids) {
        const contact = contacts.get(id);
        if (contact) contacts.set(id, { ...contact, appAccess });
      }
    },
    async findUserIdByAddress(channel, address) {
      return [...people].find(([, p]) => (channel === "email" ? p.email : p.phone) === address)?.[0] ?? null;
    },
    async listSupportReplies(userId, since) {
      return (supportReplies.get(userId) ?? []).filter((r) => r.at >= since);
    },
    async listContactsByAddress(addressHash) {
      return [...contacts.values()].filter((c) => c.addressHash === addressHash);
    },
    async setContactStatus(ids, status, { consentAt, answeredAt }) {
      for (const id of ids) {
        const contact = contacts.get(id);
        if (contact) contacts.set(id, { ...contact, status, consentAt, answeredAt });
      }
    },
    async deleteContact(id) {
      contacts.delete(id);
      for (const s of [...shares.values()]) if (s.contactId === id) dropShare(s.id);
    },
  };
}
