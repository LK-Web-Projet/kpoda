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
 *
 * Accès dans l'app (partie 2, sharing.ts) : si la personne l'ouvre, un proche qui a un compte Kpoda
 * peut voir ces MÊMES services, en lecture seule, après son accord. Il est alors prévenu par son
 * compte, plus par la liste des proches : jamais deux fois le même rappel.
 *
 * Partage en retour (shareBack) : une personne qui partage ses services avec moi devient mon proche
 * sans que j'aie à saisir son adresse, ni à la connaître. Tout se passe dans son compte : elle y voit
 * la proposition, et aucun message ne part tant qu'elle n'a pas accepté.
 */
import { track } from "../analytics";
import { maskEmail, normalizeEmail } from "../auth/identity";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { isAllowedPhoneCountry, maskPhone, normalizePhone } from "../format/phone";
import { enforce, recordAudit } from "../security";
import { cleanLabel, serviceName } from "./services";
import { contactHashesOf, listReceivedPeople, muteSharedServices, reconcileViewer } from "./sharing";
import { loadAccount } from "./sync";
import {
  type ContactChannel,
  type ContactKind,
  type ContactRecord,
  type ContactServices,
  type ContactStatus,
  DEFAULT_LIMITS,
  DuplicateContactError,
  personKey,
  type ServiceDeps,
  type ShareRecord,
  type ShareStatus,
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
  /** Désigné par son compte Kpoda (partage en retour) : ni email ni numéro à montrer. */
  readonly account: ContactWay | null;
  /** Peut voir ces services dans son propre compte Kpoda. */
  readonly appAccess: boolean;
  /** Sa réponse ; null : il n'a pas encore répondu (ou n'a pas de compte). */
  readonly share: ShareStatus | null;
} & ContactServices;

/** Choix des services d'un proche : tous, ou ces suivis (Follow.id). */
export type ServiceChoice = "all" | readonly string[];

const MASKED: Record<ContactKind, (address: string) => string> = { email: maskEmail, whatsapp: maskPhone, account: () => "Compte Kpoda" };
const way = (c: ContactRecord): ContactWay => ({ id: c.id, masked: MASKED[c.channel](c.address), status: c.status });

function group(rows: readonly ContactRecord[], shares: readonly ShareRecord[]): ContactView[] {
  const people = new Map<string, ContactView>();
  for (const row of rows) {
    const key = personKey(row);
    const current = people.get(key) ?? {
      id: key,
      label: row.label,
      email: null,
      whatsapp: null,
      account: null,
      allServices: row.allServices,
      followIds: row.followIds,
      appAccess: row.appAccess,
      share: shares.find((s) => s.contactId === key)?.status ?? null,
    };
    const label = current.label ?? row.label;
    people.set(key, { ...current, label, [row.channel]: way(row) });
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
  return group(await deps.store.listContacts(input.userId), await deps.store.listSharesGiven(input.userId));
}

/** Toutes les lignes d'un proche de cette personne. */
async function requirePerson(deps: ServiceDeps, userId: string, personId: string): Promise<ContactRecord[]> {
  const rows = (await deps.store.listContacts(userId)).filter((c) => personKey(c) === personId);
  if (rows.length === 0) throw new NotFoundError(`destinataire ${personId}`);
  return rows;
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

const DUPLICATE_PERSON = "Cette personne est déjà dans vos proches.";
const DUPLICATE_MESSAGE = {
  whatsapp: "Ce numéro est déjà dans vos proches.",
  email: "Cette adresse est déjà dans vos proches.",
} as const satisfies Record<ContactChannel, string>;

/** Enregistre une ligne ; déjà là (double clic, deux onglets) : le même message que si on l'avait vue avant. */
async function createRow(deps: ServiceDeps, data: Parameters<ServiceDeps["store"]["createContact"]>[0], now: Date): Promise<ContactRecord> {
  try {
    return await deps.store.createContact(data, now);
  } catch (error) {
    if (error instanceof DuplicateContactError) {
      throw new ConflictError(data.channel === "account" ? DUPLICATE_PERSON : DUPLICATE_MESSAGE[data.channel], "destinataire en double");
    }
    throw error;
  }
}

async function requireRoom(deps: ServiceDeps, userId: string): Promise<void> {
  const max = (deps.limits ?? DEFAULT_LIMITS).maxContactsPerUser;
  if (new Set((await deps.store.listContacts(userId)).map(personKey)).size >= max) throw new ValidationError(`${max} proches au plus pour le moment.`);
}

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
    /** Peut aussi les voir dans son compte Kpoda (lecture seule). Par défaut : non. */
    appAccess?: boolean;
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
  // Déjà mon proche par son compte (partage en retour) : l'ajouter encore lui enverrait tout deux fois.
  for (const row of await deps.store.listContacts(input.userId)) {
    if (row.channel !== "account") continue;
    const hashes = await contactHashesOf(deps, row.address);
    if (ways.some((w) => hashes.includes(w.hash))) throw new ConflictError(DUPLICATE_PERSON, "destinataire en double");
  }

  await requireRoom(deps, input.userId);
  await enforce(deps.rateLimits, [["contactInvitePerUserDay", input.userId]], now);

  const created: ContactRecord[] = [];
  for (const w of ways) {
    const personId = created[0]?.id ?? null;
    created.push(
      await createRow(deps, { userId: input.userId, channel: w.channel, personId, address: w.address, addressHash: w.hash, label, appAccess: input.appAccess === true, ...services }, now),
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
  deps.announce?.({ kind: "contact", ownerId: input.userId, personId: key, added: true });
  return group(created, [])[0]!;
}

/** Ce qui empêche de partager en retour avec cette personne ; null : possible. */
export type ShareBackBlock = "already" | "no_service" | "full";

export async function shareBackBlock(deps: ServiceDeps, input: { userId: string; shareId: string }): Promise<ShareBackBlock | null> {
  const person = (await listReceivedPeople(deps, { userId: input.userId })).find((p) => p.shareId === input.shareId);
  if (!person || person.contactId) return "already";
  if ((await deps.store.listFollows(input.userId)).length === 0) return "no_service";
  const people = new Set((await deps.store.listContacts(input.userId)).map(personKey));
  return people.size >= (deps.limits ?? DEFAULT_LIMITS).maxContactsPerUser ? "full" : null;
}

/**
 * « Partager aussi mes services avec Awa » : seulement avec quelqu'un dont j'ai ACCEPTÉ le partage.
 * Rien n'est visible pour elle avant son accord, comme pour tout proche.
 */
export async function shareBack(deps: ServiceDeps, input: { userId: string; shareId: string; services: ServiceChoice; via: Via }): Promise<ContactView> {
  const person = (await listReceivedPeople(deps, { userId: input.userId })).find((p) => p.shareId === input.shareId);
  // Partage d'une autre personne, proposé, refusé ou terminé : même réponse.
  if (!person) throw new NotFoundError(`partage ${input.shareId}`);
  if (person.contactId) throw new ConflictError(DUPLICATE_PERSON, "destinataire en double");
  if ((await deps.store.listFollows(input.userId)).length === 0) throw new ValidationError("Ajoutez d'abord un service, puis partagez-le.", "services");
  const services = await parseServices(deps, input.userId, input.services);
  await requireRoom(deps, input.userId);
  const now = deps.now();
  await enforce(deps.rateLimits, [["contactInvitePerUserDay", input.userId]], now);

  const row = await createRow(
    deps,
    {
      userId: input.userId,
      channel: "account",
      personId: null,
      address: person.ownerId,
      addressHash: deps.crypto.index("contact:account", person.ownerId),
      label: cleanLabel(person.ownerName),
      appAccess: true,
      ...services,
    },
    now,
  );
  await recordAudit(deps.audit, {
    action: "contact.add",
    actorType: "user",
    actorId: input.userId,
    targetType: "contact",
    targetId: row.id,
    metadata: { channel: "account" },
  });
  await track(deps.analytics, "contact.invited", { via: input.via, channels: ["account"] }, { source: input.via, userId: input.userId, now });
  deps.announce?.({ kind: "contact", ownerId: input.userId, personId: row.id, added: true });
  return group([row], [])[0]!;
}

/**
 * Change les services d'un proche (tous ses moyens à la fois) : ceux de ses rappels, et ceux qu'il
 * voit dans son compte s'il a accepté le partage.
 */
export async function setContactServices(
  deps: ServiceDeps,
  input: {
    userId: string;
    personId: string;
    services: ServiceChoice;
    /** Absent : inchangé. */
    appAccess?: boolean;
    via: Via;
  },
): Promise<ContactView> {
  const rows = await requirePerson(deps, input.userId, input.personId);
  if (input.appAccess === false) refuseAccountClosing(rows);
  const services = await parseServices(deps, input.userId, input.services);
  await deps.store.setContactServices(rows.map((r) => r.id), services);
  const before = rows[0]!.appAccess;
  const appAccess = input.appAccess ?? before;
  if (appAccess !== before) await changeAccess(deps, { ...input, appAccess }, rows);
  else {
    const share = await shareOf(deps, input.userId, input.personId);
    if (share?.status === "accepted") await reconcileViewer(deps, share.viewerId);
  }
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
  return group(
    rows.map((r) => ({ ...r, ...services, appAccess })),
    await deps.store.listSharesGiven(input.userId),
  )[0]!;
}

/** Connu seulement par son compte : fermer l'accès ne laisserait rien. Le partage s'arrête en retirant le proche. */
function refuseAccountClosing(rows: readonly ContactRecord[]): void {
  if (rows.some((r) => r.channel === "account")) throw new ConflictError("Pour arrêter ce partage, retirez cette personne de vos proches.", "accès d'un compte");
}

async function shareOf(deps: ServiceDeps, userId: string, personId: string): Promise<ShareRecord | null> {
  return (await deps.store.listSharesGiven(userId)).find((s) => s.contactId === personId) ?? null;
}

/** Termine un partage : les suivis du proche disparaissent avec lui. */
async function endShare(deps: ServiceDeps, share: ShareRecord): Promise<void> {
  await deps.store.deleteShare(share.id);
  await reconcileViewer(deps, share.viewerId); // un autre proche partage peut-être le même compteur
}

async function changeAccess(
  deps: ServiceDeps,
  input: { userId: string; personId: string; appAccess: boolean; via: Via },
  rows: readonly ContactRecord[],
): Promise<void> {
  await deps.store.setContactAccess(rows.map((r) => r.id), input.appAccess);
  const share = await shareOf(deps, input.userId, input.personId);
  // Fermé : perdu tout de suite ; rouvert plus tard, son accord sera redemandé.
  // Un refus ou un départ reste enregistré : fermer puis rouvrir ne le sollicite pas à nouveau.
  if (!input.appAccess && share?.status === "accepted") await endShare(deps, share);
  await recordAudit(deps.audit, {
    action: "contact.access",
    actorType: "user",
    actorId: input.userId,
    targetType: "contact",
    targetId: input.personId,
    metadata: { open: input.appAccess },
  });
  await track(
    deps.analytics,
    "contact.access_changed",
    { via: input.via, open: input.appAccess },
    { source: input.via, userId: input.userId, now: deps.now() },
  );
  if (input.appAccess) deps.announce?.({ kind: "contact", ownerId: input.userId, personId: input.personId, added: false });
}

/** Ouvre ou ferme l'accès d'un proche dans l'app. */
export async function setContactAccess(
  deps: ServiceDeps,
  input: { userId: string; personId: string; appAccess: boolean; via: Via },
): Promise<void> {
  const rows = await requirePerson(deps, input.userId, input.personId);
  if (!input.appAccess) refuseAccountClosing(rows);
  if (rows[0]!.appAccess !== input.appAccess) await changeAccess(deps, input, rows);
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
  await deps.store.setContactStatus([contact.id], status, { consentAt: input.accept ? now : null, answeredAt: now });
  await track(deps.analytics, "contact.answered", { accepted: input.accept }, { source: "whatsapp", now });
  if (input.accept) deps.announce?.({ kind: "accepted", ownerId: contact.userId, personId: personKey(contact), what: "reminders" });
  return { status };
}

/** « STOP » envoyé sur WhatsApp par un destinataire : plus aucun message, de la part de personne. */
export async function stopContact(deps: ServiceDeps, input: { senderPhone: string }): Promise<{ stopped: number }> {
  const { hash } = phoneOf(deps, input.senderPhone);
  return stopAddress(deps, hash, "whatsapp");
}

async function stopAddress(deps: ServiceDeps, hash: string, source: "whatsapp" | "web"): Promise<{ stopped: number }> {
  const rows = (await deps.store.listContactsByAddress(hash)).filter((c) => c.status === "PENDING" || c.status === "ACTIVE");
  const ids = rows.map((c) => c.id);
  if (ids.length === 0) return { stopped: 0 };
  const now = deps.now();
  await deps.store.setContactStatus(ids, "STOPPED", { consentAt: null, answeredAt: now });
  // Ce proche a un compte et voit ces services : ils ne l'alertent plus non plus par son compte.
  await muteSharedServices(deps, rows);
  await track(deps.analytics, "contact.stopped", {}, { source, now });
  return { stopped: ids.length };
}

/** Retire un proche (tous ses moyens). Un refus reste affiché : sinon, retirer puis réinviter le contournerait. */
export async function removeContact(deps: ServiceDeps, input: { userId: string; personId: string; via: Via }): Promise<void> {
  const rows = await requirePerson(deps, input.userId, input.personId);
  // Son accès dans l'app s'arrête d'abord, même si un refus doit rester affiché ensuite.
  const share = await shareOf(deps, input.userId, input.personId);
  if (share) await endShare(deps, share);
  const removable = rows.filter((c) => c.status === "PENDING" || c.status === "ACTIVE");
  if (removable.length === 0) {
    throw new ConflictError(
      "Cette personne a refusé vos rappels : elle reste affichée pour ne pas être sollicitée à nouveau.",
      "suppression d'un refus",
    );
  }
  for (const row of removable) await deps.store.deleteContact(row.id);
  const refused = rows.filter((c) => !removable.includes(c)).map((c) => c.id);
  if (refused.length > 0) await deps.store.setContactAccess(refused, false);
  await recordAudit(deps.audit, {
    action: "contact.remove",
    actorType: "user",
    actorId: input.userId,
    targetType: "contact",
    targetId: input.personId,
  });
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
