/**
 * Destinataires supplémentaires, ou « proches » (documentation/idéé.md, section 11.3).
 *
 * Un proche a un email, un numéro WhatsApp, ou les deux (une ligne Contact par moyen,
 * reliées par personId). Au plus 2 proches par compte.
 *
 * WhatsApp : une personne ajoutée ne reçoit RIEN avant d'avoir accepté l'invitation :
 * PENDING → ACTIVE (accepté) ou DECLINED (refusé) ; « STOP » à tout moment → STOPPED.
 *
 * Email (décision du 2026-12-06 : pas de page accepter/refuser) : PENDING jusqu'à l'envoi
 * d'un premier email qui dit qui l'a ajoutée, puis ACTIVE. Chaque email porte un lien
 * « Ne plus recevoir » → STOPPED.
 *
 * Un refus reste enregistré (pas de réinvitation par la même personne, même après l'avoir
 * retirée de sa liste) ; un STOP vaut pour TOUT le monde : plus rien vers ce numéro ou
 * cette adresse. C'est au destinataire de revenir s'il change d'avis.
 *
 * Services (étape 9 bis, partie 1) : un proche reçoit les rappels de TOUS les services, ceux
 * ajoutés plus tard compris, ou seulement de ceux que la personne a choisis. Le choix vaut pour
 * tous ses moyens (email et WhatsApp), et s'applique aussi aux messages pas encore partis.
 */
import { track } from "../analytics";
import { maskEmail, normalizeEmail } from "../auth/identity";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { isAllowedPhoneCountry, maskPhone, normalizePhone } from "../format/phone";
import { enforce, recordAudit } from "../security";
import { cleanLabel, serviceName } from "./services";
import { loadAccount } from "./sync";
import {
  type ContactChannel,
  type ContactRecord,
  type ContactServices,
  type ContactStatus,
  DEFAULT_LIMITS,
  type ServiceDeps,
  type Via,
} from "./types";

export type ContactWay = {
  /** Identifiant de la ligne (réponse à l'invitation WhatsApp, lien « Ne plus recevoir »). */
  readonly id: string;
  readonly masked: string;
  readonly status: ContactStatus;
};

/** Un proche, avec ses moyens de le joindre. */
export type ContactView = {
  /** Clé du proche (personId, ou l'id de sa ligne unique). */
  readonly id: string;
  readonly label: string | null;
  readonly email: ContactWay | null;
  readonly whatsapp: ContactWay | null;
} & ContactServices;

/** Choix des services d'un proche : tous, ou ces suivis (Follow.id). */
export type ServiceChoice = "all" | readonly string[];

/** Clé du proche auquel appartient une ligne. */
export const personKey = (c: Pick<ContactRecord, "id" | "personId">) => c.personId ?? c.id;

const way = (c: ContactRecord): ContactWay => ({
  id: c.id,
  masked: c.channel === "email" ? maskEmail(c.address) : maskPhone(c.address),
  status: c.status,
});

function group(rows: readonly ContactRecord[]): ContactView[] {
  const people = new Map<string, ContactView>();
  for (const row of rows) {
    const key = personKey(row);
    const current = people.get(key) ?? {
      id: key,
      label: row.label,
      email: null,
      whatsapp: null,
      allServices: row.allServices,
      followIds: row.followIds,
    };
    const label = current.label ?? row.label;
    people.set(key, row.channel === "email" ? { ...current, label, email: way(row) } : { ...current, label, whatsapp: way(row) });
  }
  return [...people.values()];
}

function phoneOf(deps: ServiceDeps, input: string) {
  const e164 = normalizePhone(input);
  if (!e164 || !isAllowedPhoneCountry(e164, deps.allowedCallingCodes)) {
    throw new ValidationError("Numéro WhatsApp invalide.", "phone");
  }
  return { channel: "whatsapp" as const, address: e164, hash: deps.crypto.index("contact:whatsapp", e164) };
}

function emailOf(deps: ServiceDeps, input: string) {
  const email = normalizeEmail(input);
  if (!email) throw new ValidationError("Adresse email invalide.", "email");
  return { channel: "email" as const, address: email, hash: deps.crypto.index("contact:email", email) };
}

export async function listContacts(deps: ServiceDeps, input: { userId: string }): Promise<ContactView[]> {
  return group(await deps.store.listContacts(input.userId));
}

/** Services de la personne, à cocher pour un proche. */
export type ShareableService = { readonly followId: string; readonly name: string; readonly providerCode: string; readonly icon: string };

export async function listShareableServices(deps: ServiceDeps, input: { userId: string }): Promise<ShareableService[]> {
  const services: ShareableService[] = [];
  for (const follow of await deps.store.listFollows(input.userId)) {
    const { account, provider } = await loadAccount(deps, follow.serviceAccountId);
    services.push({ followId: follow.id, name: serviceName(follow, account, provider), providerCode: provider.code, icon: provider.icon });
  }
  return services;
}

/** Les services que reçoit un proche, en mots : « tous vos services », « Maison, Chez maman ». */
export function sharedServicesLabel(contact: ContactServices, services: ReadonlyArray<Pick<ShareableService, "followId" | "name">>): string {
  if (contact.allServices) return "tous vos services";
  const names = services.filter((s) => contact.followIds.includes(s.followId)).map((s) => s.name);
  return names.length > 0 ? names.join(", ") : "aucun service pour le moment";
}

/** Choix vérifié : seulement des services que la personne suit, et au moins un. */
async function parseServices(deps: ServiceDeps, userId: string, choice: ServiceChoice): Promise<ContactServices> {
  if (choice === "all") return { allServices: true, followIds: [] };
  const followIds = [...new Set(choice)];
  if (followIds.length === 0) throw new ValidationError("Cochez au moins un service, ou choisissez « Tous mes services ».", "services");
  const own = new Set((await deps.store.listFollows(userId)).map((f) => f.id));
  const foreign = followIds.find((id) => !own.has(id));
  // Suivi d'un autre compte, ou supprimé entre-temps : même réponse.
  if (foreign) throw new NotFoundError(`suivi ${foreign}`);
  return { allServices: false, followIds };
}

const REFUSED_MESSAGE = {
  whatsapp: "Ce numéro a choisi de ne pas recevoir de rappels. La personne peut nous écrire si elle change d'avis.",
  email: "Cette adresse a choisi de ne plus recevoir de rappels. La personne peut nous écrire si elle change d'avis.",
} as const satisfies Record<ContactChannel, string>;

const DUPLICATE_MESSAGE = {
  whatsapp: "Ce numéro est déjà dans vos proches.",
  email: "Cette adresse est déjà dans vos proches.",
} as const satisfies Record<ContactChannel, string>;

/**
 * Ajoute un proche : son email, son numéro WhatsApp, ou les deux (au moins l'un).
 * Rien n'est créé si l'un des deux est refusé.
 */
export async function inviteContact(
  deps: ServiceDeps,
  input: {
    userId: string;
    email?: string | null;
    phone?: string | null;
    label?: string | null;
    /** Par défaut : tous les services. */
    services?: ServiceChoice;
    via: Via;
  },
): Promise<ContactView> {
  const ways = [
    input.email?.trim() ? emailOf(deps, input.email) : null,
    input.phone?.trim() ? phoneOf(deps, input.phone) : null,
  ].filter((w) => w !== null);
  if (ways.length === 0) throw new ValidationError("Indiquez son email ou son numéro WhatsApp.", "email");
  const label = cleanLabel(input.label);
  const services = await parseServices(deps, input.userId, input.services ?? "all");
  const now = deps.now();

  for (const w of ways) {
    const existing = await deps.store.findContact(input.userId, w.channel, w.hash);
    const stoppedAnywhere = (await deps.store.listContactsByAddress(w.hash)).some((c) => c.status === "STOPPED");
    if (stoppedAnywhere || existing?.status === "DECLINED" || existing?.status === "STOPPED") {
      throw new ConflictError(REFUSED_MESSAGE[w.channel], "invitation refusée");
    }
    if (existing) throw new ConflictError(DUPLICATE_MESSAGE[w.channel], "destinataire en double");
  }

  const limits = deps.limits ?? DEFAULT_LIMITS;
  const people = new Set((await deps.store.listContacts(input.userId)).map(personKey));
  if (people.size >= limits.maxContactsPerUser) {
    throw new ValidationError(`${limits.maxContactsPerUser} proches au plus pour le moment.`);
  }
  await enforce(deps.rateLimits, [["contactInvitePerUserDay", input.userId]], now);

  const created: ContactRecord[] = [];
  for (const w of ways) {
    const personId = created[0]?.id ?? null;
    created.push(
      await deps.store.createContact({ userId: input.userId, channel: w.channel, personId, address: w.address, addressHash: w.hash, label, ...services }, now),
    );
  }
  const key = personKey(created[0]!);
  await recordAudit(deps.audit, {
    action: "contact.add",
    actorType: "user",
    actorId: input.userId,
    targetType: "contact",
    targetId: key,
  });
  await track(
    deps.analytics,
    "contact.invited",
    { via: input.via, channels: created.map((c) => c.channel) },
    { source: input.via, userId: input.userId, now },
  );
  return group(created)[0]!;
}

/** Change les services dont un proche reçoit les rappels (tous ses moyens à la fois). */
export async function setContactServices(
  deps: ServiceDeps,
  input: { userId: string; personId: string; services: ServiceChoice; via: Via },
): Promise<ContactView> {
  const rows = (await deps.store.listContacts(input.userId)).filter((c) => personKey(c) === input.personId);
  if (rows.length === 0) throw new NotFoundError(`destinataire ${input.personId}`);
  const services = await parseServices(deps, input.userId, input.services);
  await deps.store.setContactServices(rows.map((r) => r.id), services);
  await recordAudit(deps.audit, {
    action: "contact.services",
    actorType: "user",
    actorId: input.userId,
    targetType: "contact",
    targetId: input.personId,
  });
  await track(
    deps.analytics,
    "contact.services_changed",
    { via: input.via, all: services.allServices, count: services.followIds.length },
    { source: input.via, userId: input.userId, now: deps.now() },
  );
  return group(rows.map((r) => ({ ...r, ...services })))[0]!;
}

/**
 * Réponse du destinataire à UNE invitation WhatsApp (boutons du message).
 * Le numéro qui répond doit être celui qui a été invité.
 */
export async function answerContactInvitation(
  deps: ServiceDeps,
  input: { contactId: string; senderPhone: string; accept: boolean },
): Promise<{ status: ContactStatus }> {
  const { hash } = phoneOf(deps, input.senderPhone);
  const contact = await deps.store.getContact(input.contactId);
  if (!contact || contact.channel !== "whatsapp" || contact.addressHash !== hash) throw new NotFoundError(`invitation ${input.contactId}`);
  if (contact.status !== "PENDING") return { status: contact.status };

  const now = deps.now();
  const status: ContactStatus = input.accept ? "ACTIVE" : "DECLINED";
  await deps.store.setContactStatus([contact.id], status, input.accept ? now : null);
  await track(deps.analytics, "contact.answered", { accepted: input.accept }, { source: "whatsapp", now });
  return { status };
}

/** « STOP » envoyé sur WhatsApp par un destinataire : plus aucun message, de la part de personne. */
export async function stopContact(deps: ServiceDeps, input: { senderPhone: string }): Promise<{ stopped: number }> {
  const { hash } = phoneOf(deps, input.senderPhone);
  return stopAddress(deps, hash, "whatsapp");
}

async function stopAddress(deps: ServiceDeps, hash: string, source: "whatsapp" | "web"): Promise<{ stopped: number }> {
  const ids = (await deps.store.listContactsByAddress(hash))
    .filter((c) => c.status === "PENDING" || c.status === "ACTIVE")
    .map((c) => c.id);
  if (ids.length === 0) return { stopped: 0 };
  const now = deps.now();
  await deps.store.setContactStatus(ids, "STOPPED", null);
  await track(deps.analytics, "contact.stopped", {}, { source, now });
  return { stopped: ids.length };
}

/** Retire un proche (tous ses moyens). Un refus reste affiché : sinon, retirer puis réinviter le contournerait. */
export async function removeContact(deps: ServiceDeps, input: { userId: string; personId: string; via: Via }): Promise<void> {
  const rows = (await deps.store.listContacts(input.userId)).filter((c) => personKey(c) === input.personId);
  if (rows.length === 0) throw new NotFoundError(`destinataire ${input.personId}`);
  const removable = rows.filter((c) => c.status === "PENDING" || c.status === "ACTIVE");
  if (removable.length === 0) {
    throw new ConflictError(
      "Cette personne a refusé vos rappels : elle reste affichée pour ne pas être sollicitée à nouveau.",
      "suppression d'un refus",
    );
  }
  for (const row of removable) await deps.store.deleteContact(row.id);
  await track(deps.analytics, "contact.removed", { status: removable[0]!.status }, { source: input.via, userId: input.userId, now: deps.now() });
}

// ─────────────────────────── « Ne plus recevoir » (emails des proches) ───────────────────────────

/** Jeton du lien « Ne plus recevoir » : l'id de la ligne et sa signature (HMAC), sans rien stocker. */
export function contactUnsubscribeToken(crypto: Pick<ServiceDeps["crypto"], "index">, contactId: string): string {
  return `${contactId}.${crypto.index("contact:unsubscribe", contactId).slice(0, 32)}`;
}

export const contactUnsubscribeUrl = (appUrl: string, crypto: Pick<ServiceDeps["crypto"], "index">, contactId: string) =>
  `${appUrl}/arret/${contactUnsubscribeToken(crypto, contactId)}`;

/** Comparaison sans fuite de temps (le jeton vient d'une adresse publique). */
function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

async function contactFromToken(deps: ServiceDeps, token: string): Promise<ContactRecord | null> {
  const dot = token.indexOf(".");
  if (dot < 1 || token.length > 200) return null;
  const contactId = token.slice(0, dot);
  if (!sameText(token, contactUnsubscribeToken(deps.crypto, contactId))) return null;
  const contact = await deps.store.getContact(contactId);
  return contact?.channel === "email" ? contact : null;
}

/** Ce que montre la page « Ne plus recevoir » : l'adresse masquée, et si c'est déjà fait. */
export async function readContactUnsubscribe(deps: ServiceDeps, input: { token: string }): Promise<{ emailMasked: string; stopped: boolean } | null> {
  const contact = await contactFromToken(deps, input.token);
  return contact ? { emailMasked: maskEmail(contact.address), stopped: contact.status === "STOPPED" } : null;
}

/** « Ne plus recevoir » : plus aucun email de Kpoda à cette adresse, de la part de personne. */
export async function unsubscribeContact(deps: ServiceDeps, input: { token: string }): Promise<{ stopped: number }> {
  const contact = await contactFromToken(deps, input.token);
  if (!contact) throw new NotFoundError("lien « Ne plus recevoir »");
  return stopAddress(deps, contact.addressHash, "web");
}
