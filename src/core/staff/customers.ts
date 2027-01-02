/**
 * Fiche client du back-office (documentation/back-office.md, 3.2).
 *
 * - Recherche par numéro, adresse email (via leur empreinte HMAC), identifiant, référence de
 *   compteur ou prénom. Le motif de recherche n'est jamais journalisé, seulement sa nature.
 * - Fiche : numéro et adresse MASQUÉS ; les afficher en entier exige la permission users.reveal
 *   et un motif, et laisse une trace (user.reveal_phone / user.reveal_email).
 * - Chaque consultation de fiche est journalisée (user.view).
 * - Dépannage : vérification forcée chez le fournisseur, déconnexion de toutes les sessions,
 *   suspension et réactivation, levée d'un blocage. Toujours par les cas d'usage, jamais en direct.
 */
import { z } from "zod";
import type { AuthCrypto } from "../auth/types";
import { maskEmail, normalizeEmail } from "../auth/identity";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { maskPhone, normalizePhone } from "../format/phone";
import { isAutomatic, parseIdentifiers, type ProviderDefinition } from "../providers/contract";
import { type AuditStore, type BlockedIdentityType, enforce, type RateLimitStore, recordAudit } from "../security";
import { requireReadableFollow } from "../use-cases/services";
import { syncAccount } from "../use-cases/sync";
import type { ServiceDeps } from "../use-cases/types";
import { assertCan, type StaffActor } from "./team";
import type { StaffRequestContext } from "./types";

// ─── Données lues en base (déchiffrées par l'extension Prisma) ───

export type CustomerHitRow = {
  readonly id: string;
  readonly displayName: string | null;
  readonly phone: string | null;
  readonly email: string | null;
  readonly status: string;
  readonly createdAt: Date;
  readonly deletedAt: Date | null;
  readonly servicesCount: number;
  readonly role: string;
  readonly testerSince: Date | null;
  /** Première ouverture depuis l'icône de l'application installée. */
  readonly appInstalledAt: Date | null;
  readonly appPlatform: string | null;
};

export type CustomerRow = {
  readonly id: string;
  readonly displayName: string | null;
  readonly phone: string | null;
  readonly phoneHash: string | null;
  readonly phoneVerifiedAt: Date | null;
  readonly email: string | null;
  readonly emailHash: string | null;
  readonly emailVerifiedAt: Date | null;
  readonly status: string;
  readonly role: string;
  readonly testerSince: Date | null;
  readonly signupChannel: string;
  readonly notifyByEmail: boolean;
  readonly notifyByWhatsapp: boolean;
  /** Appareils où les notifications du téléphone sont activées. */
  readonly pushDevices: number;
  /** Application installée : première et dernière ouverture depuis l'icône, appareil. */
  readonly appInstalledAt: Date | null;
  readonly appOpenedAt: Date | null;
  readonly appPlatform: string | null;
  readonly reminderDay: number;
  readonly reminderHour: number;
  readonly commune: string | null;
  readonly createdAt: Date;
  readonly onboardedAt: Date | null;
  readonly deletedAt: Date | null;
  readonly authMethods: readonly string[];
  readonly consents: ReadonlyArray<{ purpose: string; version: string; granted: boolean; channel: string; createdAt: Date }>;
  readonly services: ReadonlyArray<{
    followId: string;
    label: string | null;
    role: string;
    /** Service partagé par un autre client : lequel. */
    sharedBy: { readonly id: string; readonly displayName: string | null } | null;
    muted: boolean;
    createdAt: Date;
    accountId: string;
    providerCode: string;
    accountStatus: string;
    lastSyncedAt: Date | null;
    lastSyncStatus: string | null;
    nextSyncAt: Date | null;
    openDues: number;
    openAmount: number;
    /** Identifiants du compte (déchiffrés) : référence, numéro d'abonné… Jamais transmis tels quels à la page. */
    identifiers: Readonly<Record<string, string>>;
    runs:ReadonlyArray<{ trigger: string; status: string; startedAt: Date; durationMs: number | null; duesCount: number | null; error: string | null }>;
  }>;
  readonly contacts: ReadonlyArray<{ id: string; channel: string; address: string; label: string | null; status: string; createdAt: Date; allServices: boolean; serviceCount: number; appAccess: boolean; /** Réponse de ce proche au partage. */ share: string | null }>;
  /** Partages reçus d'autres clients (étape 9 bis), avec la réponse donnée. */
  readonly sharesReceived: ReadonlyArray<{ id: string; ownerId: string; ownerName: string | null; status: string; answeredAt: Date }>;
  readonly notifications: ReadonlyArray<{ id: string; eventType: string; channel: string; status: string; error: string | null; createdAt: Date; sentAt: Date | null }>;
  readonly messages: ReadonlyArray<{ id: string; direction: string; author: string; kind: string; body: string | null; status: string | null; createdAt: Date }>;
  readonly tickets: ReadonlyArray<{ id: string; channel: string; status: string; category: string | null; subject: string | null; createdAt: Date; resolvedAt: Date | null }>;
  readonly sessions: ReadonlyArray<{ id: string; method: string | null; device: string | null; lastSeenAt: Date; createdAt: Date; expiresAt: Date }>;
  readonly blocks: ReadonlyArray<{ type: string; reason: string; until: Date | null }>;
};

export interface CustomerAdminStore {
  findIdByPhoneHash(hash: string): Promise<string | null>;
  findIdByEmailHash(hash: string): Promise<string | null>;
  /** Comptes qui suivent ce compte de service. */
  findIdsByAccountKey(providerCode: string, referenceKey: string): Promise<string[]>;
  /** Prénom qui contient le texte (sans tenir compte des majuscules). */
  findIdsByName(text: string, limit: number): Promise<string[]>;
  hits(ids: readonly string[]): Promise<CustomerHitRow[]>;
  /** Membres testeurs (current) ou anciens membres testeurs (former), les plus récents d'abord. */
  findIdsByTester(kind: TesterKind, limit: number): Promise<string[]>;
  /** Comptes qui ont ouvert l'application installée, les plus récentes ouvertures d'abord. */
  findIdsWithApp(limit: number): Promise<string[]>;
  /** Une page de tous les comptes non supprimés, les plus récents d'abord. */
  pageOfIds(offset: number, limit: number): Promise<string[]>;
  /** Nombre de comptes non supprimés. */
  countCustomers(): Promise<number>;
  /** true : membre testeur (testerSince posé la première fois seulement) ; false : client (testerSince gardé). */
  setTester(userId: string, tester: boolean, now: Date): Promise<void>;
  /** Fiche complète ; les listes sont limitées aux éléments récents. Null si le compte n'existe pas. */
  record(userId: string, now: Date): Promise<CustomerRow | null>;
  /** Valeurs en clair, seulement pour l'affichage motivé. */
  contactValues(userId: string): Promise<{ phone: string | null; email: string | null } | null>;
  setStatus(userId: string, status: "active" | "suspended"): Promise<void>;
  deleteSessions(userId: string): Promise<number>;
  /** Lève les blocages de ces empreintes ; renvoie le nombre levé. */
  unblock(identities: ReadonlyArray<readonly [BlockedIdentityType, string]>): Promise<number>;
}

export type CustomerAdminDeps = {
  readonly customers: CustomerAdminStore;
  /** Cas d'usage des services (vérification forcée, empreinte de référence). */
  readonly services: ServiceDeps;
  readonly crypto: Pick<AuthCrypto, "index">;
  readonly providers: readonly ProviderDefinition[];
  readonly rateLimits: RateLimitStore;
  readonly audit: AuditStore;
  readonly now?: () => Date;
};

const nowOf = (deps: Pick<CustomerAdminDeps, "now">) => deps.now?.() ?? new Date();

const reasonSchema = z
  .string()
  .trim()
  .min(5, "Expliquez en quelques mots pourquoi (au moins 5 caractères).")
  .max(500, "Le motif est trop long.");

function parseReason(value: string): string {
  const result = reasonSchema.safeParse(value);
  if (!result.success) throw new ValidationError(result.error.issues[0]?.message ?? "Motif invalide.", "reason");
  return result.data;
}

// ─── Recherche ───

export type SearchKind = "phone" | "email" | "id" | "reference" | "name";

export type CustomerHit = {
  readonly id: string;
  readonly displayName: string | null;
  readonly maskedPhone: string | null;
  readonly maskedEmail: string | null;
  readonly status: "active" | "suspended" | "deleted";
  readonly createdAt: Date;
  readonly servicesCount: number;
  /** Membre testeur aujourd'hui, ancien membre testeur, ou jamais. */
  readonly tester: TesterKind | null;
  readonly testerSince: Date | null;
  readonly appInstalledAt: Date | null;
  readonly appPlatform: string | null;
  /** Fournisseurs dont la référence correspond (recherche par référence). */
  readonly matchedProviders?: readonly string[];
};

/** current : membre testeur ; former : ancien membre testeur, redevenu client. */
export type TesterKind = "current" | "former";

export const testerOf = (row: { role: string; testerSince: Date | null }): TesterKind | null =>
  row.role === "tester" ? "current" : row.testerSince ? "former" : null;

/** Plus que la recherche : la liste des membres testeurs reste courte (une bêta, pas un fichier client). */
export const TESTER_LIST_LIMIT = 200;

export type CustomerSearch = { readonly kinds: readonly SearchKind[]; readonly hits: readonly CustomerHit[] };

export const SEARCH_LIMIT = 20;
const CUID = /^c[a-z0-9]{20,32}$/;

const statusOf = (row: { status: string; deletedAt: Date | null }): CustomerHit["status"] =>
  row.deletedAt ? "deleted" : row.status === "suspended" ? "suspended" : "active";

export async function searchCustomers(
  deps: CustomerAdminDeps,
  actor: StaffActor,
  input: { query: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<CustomerSearch> {
  assertCan(actor, "users.read");
  const query = input.query.trim().slice(0, 120);
  if (query.length < 2) throw new ValidationError("Tapez au moins 2 caractères.", "q");

  const kinds: SearchKind[] = [];
  const ids = new Set<string>();
  const matched = new Map<string, string[]>();
  const add = (id: string | null, kind: SearchKind) => {
    if (!id) return;
    ids.add(id);
    if (!kinds.includes(kind)) kinds.push(kind);
  };

  if (query.includes("@")) {
    const email = normalizeEmail(query);
    if (email) add(await deps.customers.findIdByEmailHash(deps.crypto.index("email", email)), "email");
  } else if (CUID.test(query)) {
    add((await deps.customers.hits([query]))[0]?.id ?? null, "id");
  } else {
    if (/^[+\d][\d\s.-]{5,}$/.test(query)) {
      const phone = normalizePhone(query);
      if (phone) add(await deps.customers.findIdByPhoneHash(deps.crypto.index("phone", phone)), "phone");
    }
    // Référence de compteur, d'abonné… : on calcule l'empreinte pour chaque fournisseur automatique.
    for (const provider of deps.providers) {
      const field = provider.fields[0];
      if (!isAutomatic(provider) || !field || provider.fields.length !== 1) continue;
      let key: string;
      try {
        const ids = parseIdentifiers(provider, { [field.key]: query });
        key = deps.services.crypto.index(`reference:${provider.code}`, provider.referenceKey(ids));
      } catch {
        continue;
      }
      for (const id of await deps.customers.findIdsByAccountKey(provider.code, key)) {
        add(id, "reference");
        matched.set(id, [...(matched.get(id) ?? []), provider.label]);
      }
    }
    if (/\p{L}/u.test(query)) {
      for (const id of await deps.customers.findIdsByName(query, SEARCH_LIMIT)) add(id, "name");
    }
  }

  const rows = ids.size > 0 ? await deps.customers.hits([...ids].slice(0, SEARCH_LIMIT)) : [];
  await recordAudit(deps.audit, {
    action: "user.search",
    actorType: "staff",
    actorId: actor.id,
    ipHash: context.ipHash,
    metadata: { kinds, results: rows.length },
  });
  return {
    kinds,
    hits: rows
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((row) => ({ ...toHit(row), ...(matched.has(row.id) ? { matchedProviders: matched.get(row.id) } : {}) })),
  };
}

function toHit(row: CustomerHitRow): CustomerHit {
  return {
    id: row.id,
    displayName: row.displayName,
    maskedPhone: row.phone ? maskPhone(row.phone) : null,
    maskedEmail: row.email ? maskEmail(row.email) : null,
    status: statusOf(row),
    createdAt: row.createdAt,
    servicesCount: row.servicesCount,
    tester: testerOf(row),
    testerSince: row.testerSince,
    appInstalledAt: row.appInstalledAt,
    appPlatform: row.appPlatform,
  };
}

// ─── Application installée ───

/** Comptes qui ont installé l'application (ouverte au moins une fois depuis l'icône) : masqués et journalisés comme la recherche. */
export async function listAppUsers(
  deps: CustomerAdminDeps,
  actor: StaffActor,
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<readonly CustomerHit[]> {
  assertCan(actor, "users.read");
  const ids = await deps.customers.findIdsWithApp(TESTER_LIST_LIMIT);
  const rows = ids.length > 0 ? await deps.customers.hits(ids) : [];
  await recordAudit(deps.audit, {
    action: "user.search",
    actorType: "staff",
    actorId: actor.id,
    ipHash: context.ipHash,
    metadata: { list: "app_installed", results: rows.length },
  });
  return rows
    .filter((row) => row.appInstalledAt !== null && !row.deletedAt)
    .sort((a, b) => (b.appInstalledAt?.getTime() ?? 0) - (a.appInstalledAt?.getTime() ?? 0))
    .map(toHit);
}

// ─── Tous les clients ───

export const CUSTOMER_PAGE_SIZE = 50;

export type CustomerPage = {
  readonly hits: readonly CustomerHit[];
  /** Comptes non supprimés, toutes pages confondues. */
  readonly total: number;
  readonly page: number;
  readonly pages: number;
};

/**
 * Liste complète des clients, page par page, les plus récents d'abord (super-administrateur seulement).
 * Numéro et adresse restent masqués ; chaque page consultée est journalisée comme une recherche.
 */
export async function listAllCustomers(
  deps: CustomerAdminDeps,
  actor: StaffActor,
  input: { page: number },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<CustomerPage> {
  assertCan(actor, "users.list");
  const total = await deps.customers.countCustomers();
  const pages = Math.max(1, Math.ceil(total / CUSTOMER_PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number.isFinite(input.page) ? Math.floor(input.page) : 1));
  const ids = total > 0 ? await deps.customers.pageOfIds((page - 1) * CUSTOMER_PAGE_SIZE, CUSTOMER_PAGE_SIZE) : [];
  const rows = ids.length > 0 ? await deps.customers.hits(ids) : [];
  await recordAudit(deps.audit, {
    action: "user.search",
    actorType: "staff",
    actorId: actor.id,
    ipHash: context.ipHash,
    metadata: { list: "all", page, results: rows.length },
  });
  return {
    hits: rows.filter((row) => !row.deletedAt).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map(toHit),
    total,
    page,
    pages,
  };
}

// ─── Membres testeurs ───

/** Liste des membres testeurs, ou des anciens : masquée comme la recherche, et journalisée de même. */
export async function listTesterMembers(
  deps: CustomerAdminDeps,
  actor: StaffActor,
  input: { kind: TesterKind },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<readonly CustomerHit[]> {
  assertCan(actor, "users.read");
  const ids = await deps.customers.findIdsByTester(input.kind, TESTER_LIST_LIMIT);
  const rows = ids.length > 0 ? await deps.customers.hits(ids) : [];
  await recordAudit(deps.audit, {
    action: "user.search",
    actorType: "staff",
    actorId: actor.id,
    ipHash: context.ipHash,
    metadata: { list: input.kind === "current" ? "testers" : "former_testers", results: rows.length },
  });
  // Le stockage peut renvoyer une ligne qui n'est plus dans la catégorie (changée entre-temps) : on refiltre.
  return rows
    .filter((row) => testerOf(row) === input.kind && !row.deletedAt)
    .sort((a, b) => (b.testerSince?.getTime() ?? 0) - (a.testerSince?.getTime() ?? 0))
    .map(toHit);
}

/**
 * Passer en membre testeur : la personne voit aussi les fournisseurs en essai (BETA).
 * Repasser en client : elle ne les voit plus ; compte, services et rappels ne changent pas.
 * La date du premier passage est gardée (« ancien membre testeur depuis le… »). Motif facultatif.
 */
export async function setCustomerTester(
  deps: CustomerAdminDeps,
  actor: StaffActor,
  input: { userId: string; tester: boolean; reason?: string | null },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<{ changed: boolean }> {
  assertCan(actor, "users.tester");
  const note = input.reason?.trim() ? input.reason.trim().slice(0, 500) : null;
  const row = await existing(deps, input.userId);
  if (row.deletedAt) throw new ConflictError("Ce compte a été supprimé.", "compte supprimé");
  if ((row.role === "tester") === input.tester) return { changed: false };

  await deps.customers.setTester(input.userId, input.tester, nowOf(deps));
  await recordAudit(deps.audit, {
    action: input.tester ? "user.tester_add" : "user.tester_remove",
    actorType: "staff",
    actorId: actor.id,
    targetType: "user",
    targetId: input.userId,
    ...(note ? { reason: note } : {}),
    ipHash: context.ipHash,
  });
  return { changed: true };
}

// ─── Fiche ───

export type CustomerRecord = Omit<CustomerRow, "phone" | "email" | "phoneHash" | "emailHash" | "services" | "contacts" | "status"> & {
  readonly status: CustomerHit["status"];
  readonly maskedPhone: string | null;
  readonly maskedEmail: string | null;
  readonly services: ReadonlyArray<
    Omit<CustomerRow["services"][number], "identifiers"> & {
      providerLabel: string;
      automatic: boolean;
      /** Référence masquée (4 derniers caractères), pour les services vérifiés chez le fournisseur. */
      references: ReadonlyArray<{ label: string; masked: string }>;
    }
  >;
  readonly contacts: ReadonlyArray<Omit<CustomerRow["contacts"][number], "address"> & { maskedAddress: string }>;
};

/** Destinataire masqué selon son canal. */
function maskAddress(channel: string, address: string): string {
  if (channel === "account") return address; // identifiant du compte : mène à sa fiche, ne dit rien de plus
  return channel === "email" ? maskEmail(address) : maskPhone(address);
}

export async function getCustomerRecord(
  deps: CustomerAdminDeps,
  actor: StaffActor,
  input: { userId: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<CustomerRecord> {
  assertCan(actor, "users.read");
  const row = await deps.customers.record(input.userId, nowOf(deps));
  if (!row) throw new NotFoundError(`client ${input.userId}`);
  await recordAudit(deps.audit, {
    action: "user.view",
    actorType: "staff",
    actorId: actor.id,
    targetType: "user",
    targetId: row.id,
    ipHash: context.ipHash,
  });

  const { phone, email, phoneHash: _p, emailHash: _e, services, contacts, status, ...rest } = row;
  void _p;
  void _e;
  return {
    ...rest,
    status: statusOf({ status, deletedAt: row.deletedAt }),
    maskedPhone: phone ? maskPhone(phone) : null,
    maskedEmail: email ? maskEmail(email) : null,
    services: services.map(({ identifiers, ...service }) => {
      const provider = deps.providers.find((p) => p.code === service.providerCode);
      const automatic = provider ? isAutomatic(provider) : false;
      return {
        ...service,
        providerLabel: provider?.label ?? service.providerCode,
        automatic,
        references: provider && automatic ? referencesOf(provider, identifiers).map(({ label, value }) => ({ label, masked: maskReference(value) })) : [],
      };
    }),
    contacts: contacts.map(({ address, ...contact }) => ({ ...contact, maskedAddress: maskAddress(contact.channel, address) })),
  };
}

// ─── Affichage motivé du numéro ou de l'adresse ───

export async function revealCustomerContact(
  deps: CustomerAdminDeps,
  actor: StaffActor,
  input: { userId: string; field: "phone" | "email"; reason: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<string> {
  assertCan(actor, "users.reveal");
  const reason = parseReason(input.reason);
  await enforce(deps.rateLimits, [["staffRevealPerStaffHour", actor.id]], nowOf(deps));
  const values = await deps.customers.contactValues(input.userId);
  if (!values) throw new NotFoundError(`client ${input.userId}`);
  const value = input.field === "phone" ? values.phone : values.email;
  if (!value) throw new NotFoundError(`${input.field} du client`);
  await recordAudit(deps.audit, {
    action: input.field === "phone" ? "user.reveal_phone" : "user.reveal_email",
    actorType: "staff",
    actorId: actor.id,
    targetType: "user",
    targetId: input.userId,
    reason,
    ipHash: context.ipHash,
  });
  return value;
}

// ─── Référence d'un service (compteur, abonné…) ───

/** « ••••••••••12AB » : les 4 derniers caractères suffisent pour que le client reconnaisse sa référence. */
export function maskReference(value: string): string {
  const clean = value.trim();
  if (clean.length <= 4) return "••••";
  return `${"•".repeat(Math.min(clean.length - 4, 10))}${clean.slice(-4)}`;
}

/** Champs de référence d'un fournisseur automatique, dans l'ordre du formulaire, avec leur valeur. */
function referencesOf(provider: ProviderDefinition, identifiers: Readonly<Record<string, string>>): Array<{ label: string; value: string }> {
  return provider.fields.flatMap((field) => {
    const value = identifiers[field.key];
    return value ? [{ label: field.label, value }] : [];
  });
}

/**
 * Référence en entier, pour aider un client dont la vérification ne passe pas (faute de frappe, mauvais numéro…).
 * Même règle que le numéro : permission users.reveal, motif obligatoire, limite par heure, trace au journal.
 * Seulement pour un service vérifié chez le fournisseur (un service manuel n'a pas de référence).
 */
export async function revealServiceReference(
  deps: CustomerAdminDeps,
  actor: StaffActor,
  input: { userId: string; followId: string; reason: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<ReadonlyArray<{ label: string; value: string }>> {
  assertCan(actor, "users.reveal");
  const reason = parseReason(input.reason);
  await enforce(deps.rateLimits, [["staffRevealPerStaffHour", actor.id]], nowOf(deps));
  const { account, provider } = await requireReadableFollow(deps.services, input.userId, input.followId);
  const references = isAutomatic(provider) ? referencesOf(provider, account.identifiers) : [];
  if (references.length === 0) throw new NotFoundError(`référence du service ${input.followId}`);
  await recordAudit(deps.audit, {
    action: "user.reveal_reference",
    actorType: "staff",
    actorId: actor.id,
    targetType: "user",
    targetId: input.userId,
    reason,
    ipHash: context.ipHash,
    metadata: { provider: provider.code },
  });
  return references;
}

// ─── Dépannage ───

export type ForcedSync = { readonly status: string; readonly openDues: number; readonly message: string | null };

/** Revérifie un service du client chez le fournisseur (3 fois par 10 minutes et par compte au plus). */
export async function forceCustomerSync(
  deps: CustomerAdminDeps,
  actor: StaffActor,
  input: { userId: string; followId: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<ForcedSync> {
  assertCan(actor, "users.assist");
  const { account, provider } = await requireReadableFollow(deps.services, input.userId, input.followId);
  if (!isAutomatic(provider)) throw new ValidationError("Ce service est suivi à la main : rien à vérifier chez un fournisseur.");
  await enforce(deps.rateLimits, [["adminSyncPerAccount", account.id]], nowOf(deps));
  const outcome = await syncAccount(deps.services, { accountId: account.id, trigger: "admin" });
  await recordAudit(deps.audit, {
    action: "user.sync_forced",
    actorType: "staff",
    actorId: actor.id,
    targetType: "user",
    targetId: input.userId,
    ipHash: context.ipHash,
    metadata: { provider: provider.code, status: outcome.status, openDues: outcome.openDues },
  });
  return { status: outcome.status, openDues: outcome.openDues, message: outcome.error?.userMessage ?? null };
}

async function existing(deps: CustomerAdminDeps, userId: string): Promise<CustomerHitRow> {
  const row = (await deps.customers.hits([userId]))[0];
  if (!row) throw new NotFoundError(`client ${userId}`);
  return row;
}

export async function revokeCustomerSessions(
  deps: CustomerAdminDeps,
  actor: StaffActor,
  input: { userId: string; reason: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<{ closed: number }> {
  assertCan(actor, "users.assist");
  const reason = parseReason(input.reason);
  await existing(deps, input.userId);
  const closed = await deps.customers.deleteSessions(input.userId);
  await recordAudit(deps.audit, {
    action: "user.sessions_revoked",
    actorType: "staff",
    actorId: actor.id,
    targetType: "user",
    targetId: input.userId,
    reason,
    ipHash: context.ipHash,
    metadata: { closed },
  });
  return { closed };
}

/**
 * Suspendre : plus de connexion (sessions fermées), plus de rappel, le bot ne répond plus au compte.
 * Réactiver : tout reprend. Un compte supprimé ne se réactive pas d'ici.
 */
export async function setCustomerSuspended(
  deps: CustomerAdminDeps,
  actor: StaffActor,
  input: { userId: string; suspended: boolean; reason: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<{ closed: number }> {
  assertCan(actor, "users.suspend");
  const reason = parseReason(input.reason);
  const row = await existing(deps, input.userId);
  if (row.deletedAt) throw new ConflictError("Ce compte a été supprimé.", "compte supprimé");
  if ((row.status === "suspended") === input.suspended) return { closed: 0 };

  await deps.customers.setStatus(input.userId, input.suspended ? "suspended" : "active");
  const closed = input.suspended ? await deps.customers.deleteSessions(input.userId) : 0;
  await recordAudit(deps.audit, {
    action: input.suspended ? "user.suspend" : "user.reactivate",
    actorType: "staff",
    actorId: actor.id,
    targetType: "user",
    targetId: input.userId,
    reason,
    ipHash: context.ipHash,
    metadata: input.suspended ? { closed } : null,
  });
  return { closed };
}

/** Lève le blocage temporaire du numéro et de l'adresse du client (trop de codes faux…). */
export async function unblockCustomer(
  deps: CustomerAdminDeps,
  actor: StaffActor,
  input: { userId: string; reason: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<{ lifted: number }> {
  assertCan(actor, "users.assist");
  const reason = parseReason(input.reason);
  const row = await deps.customers.record(input.userId, nowOf(deps));
  if (!row) throw new NotFoundError(`client ${input.userId}`);
  const identities: Array<readonly [BlockedIdentityType, string]> = [];
  if (row.phoneHash) identities.push(["phone", row.phoneHash]);
  if (row.emailHash) identities.push(["email", row.emailHash]);
  const lifted = identities.length > 0 ? await deps.customers.unblock(identities) : 0;
  await recordAudit(deps.audit, {
    action: "user.unblock",
    actorType: "staff",
    actorId: actor.id,
    targetType: "user",
    targetId: input.userId,
    reason,
    ipHash: context.ipHash,
    metadata: { lifted },
  });
  return { lifted };
}
