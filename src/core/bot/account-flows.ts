/**
 * Parcours « compte » du bot (étape 8, partie 2) : Mes proches, Réglages, Mes données,
 * Parler à un conseiller. Mêmes cas d'usage et mêmes règles que les pages du site.
 */
import { track } from "../analytics";
import { isDomainError, ValidationError } from "../errors";
import {
  effectiveChannels,
  getConsents,
  getProfile,
  NOTIFICATION_TYPE_KEYS,
  NOTIFICATION_TYPES,
  type NotificationType,
  OPTIONAL_PURPOSES,
  type OptionalPurpose,
  REMINDER_DAY_MAX,
  REMINDER_HOURS,
  updateConsents,
  updateReceptionChannels,
  updateReminderSettings,
} from "../profile";
import { enforce } from "../security";
import { contactReceives } from "../use-cases/types";
import {
  answerShareOffer,
  type ContactView,
  type ContactWay,
  DEFAULT_LIMITS,
  inviteContact,
  leaveShare,
  listContacts,
  listReceivedPeople,
  listReceivedShares,
  listShareableServices,
  listShareOffers,
  removeContact,
  setContactAccess,
  setContactServices,
  shareBack,
  shareBackBlock,
  type ServiceChoice,
  sharedServicesLabel,
} from "../use-cases";
import { MAIN_IDS, type MainIntent, normalizeText } from "./router";
import { done, list, menuReply, type Step, text, type Turn, withButtons } from "./replies";
import { BOT_COPY } from "./texts";
import type { BotListRow, BotReply } from "./types";

/** « Parler à un conseiller » : le bot se tait au plus 48 h (le back-office peut rendre la main avant). */
export const HANDOVER_MS = 48 * 3600_000;
const SUPPORT_MESSAGE_MIN = 10;
const SUPPORT_MESSAGE_MAX = 1000;

const ID = "([A-Za-z0-9_-]{1,64})";
const C = {
  contactAdd: "bot:proche:ajouter",
  contactRemove: "bot:proche:retirer",
  contactEmail: "bot:proche:email",
  contactWhatsapp: "bot:proche:whatsapp",
  contactPick: (id: string) => `bot:proche:x:${id}`,
  contactConfirm: (id: string) => `bot:proche:x:ok:${id}`,
  contactServices: (id: string, page = 0) => `bot:proche:s:${id}:${page}`,
  contactToggle: (id: string, followId: string, page: number) => `bot:proche:t:${id}:${followId}:${page}`,
  contactAll: (id: string) => `bot:proche:tous:${id}`,
  contactAccess: (id: string, page: number) => `bot:proche:acces:${id}:${page}`,
  shareAnswer: (accept: boolean, id: string) => `bot:partage:${accept ? "oui" : "non"}:${id}`,
  shareLeave: (id: string) => `bot:partage:quitter:${id}`,
  shareLeaveOk: (id: string) => `bot:partage:quitter:ok:${id}`,
  sharePerson: (id: string) => `bot:partage:voir:${id}`,
  shareBack: (id: string, page = 0) => `bot:retour:${id}:${page}`,
  shareBackAll: (id: string) => `bot:retour:tous:${id}`,
  shareBackOne: (id: string, followId: string) => `bot:retour:un:${id}:${followId}`,
  settingsDay: "bot:reglages:jour",
  settingsHour: "bot:reglages:heure",
  settingsChannels: "bot:reglages:canaux",
  settingsTypes: "bot:reglages:types",
  channels: (c: "wa" | "email" | "both") => `bot:canaux:${c}`,
  type: (t: NotificationType) => `bot:type:${t}`,
  consent: (p: OptionalPurpose) => `bot:consent:${p}`,
  dataExport: "bot:donnees:export",
  dataDelete: "bot:donnees:supprimer",
} as const;
const CONTACT_CONFIRM = new RegExp(`^bot:proche:x:ok:${ID}$`);
const CONTACT_PICK = new RegExp(`^bot:proche:x:${ID}$`);
const CONTACT_SERVICES = new RegExp(`^bot:proche:s:${ID}:(\\d{1,2})$`);
const CONTACT_TOGGLE = new RegExp(`^bot:proche:t:${ID}:${ID}:(\\d{1,2})$`);
const CONTACT_ALL = new RegExp(`^bot:proche:tous:${ID}$`);
const CONTACT_ACCESS = new RegExp(`^bot:proche:acces:${ID}:(\\d{1,2})$`);
const SHARE_ANSWER = new RegExp(`^bot:partage:(oui|non):${ID}$`);
const SHARE_LEAVE = new RegExp(`^bot:partage:quitter:${ID}$`);
const SHARE_LEAVE_OK = new RegExp(`^bot:partage:quitter:ok:${ID}$`);
const SHARE_PERSON = new RegExp(`^bot:partage:voir:${ID}$`);
const SHARE_BACK_ALL = new RegExp(`^bot:retour:tous:${ID}$`);
const SHARE_BACK_ONE = new RegExp(`^bot:retour:un:${ID}:${ID}$`);
const SHARE_BACK = new RegExp(`^bot:retour:${ID}:(\\d{1,2})$`);
/** Une liste WhatsApp a 10 lignes : « Tous », 6 services, « Suite », l'accès dans l'app, « Mes proches ». */
const SERVICES_PER_PAGE = 6;
/** Mes proches : 2 proches, jusqu'à 5 partages reçus, ajouter, retirer, menu. */
const RECEIVED_SHARES_MAX = 5;
/** Partages proposés dans une même réponse (les autres viendront ensuite). */
const OFFERS_MAX = 2;
const CHANNELS = /^bot:canaux:(wa|email|both)$/;
const TYPE = /^bot:type:([a-z_]{3,30})$/;
const CONSENT = /^bot:consent:([a-z_]{3,30})$/;

/** Étapes « compte » où le bot attend un texte libre. */
export const ACCOUNT_FREE_TEXT_STATES = ["contact:label", "contact:address", "settings:day", "settings:hour", "support:message", "delete:confirm"] as const;

export type AccountStep = Step & { readonly handOverUntil?: Date };

export async function accountMain(t: Turn, userId: string, intent: Extract<MainIntent, "contacts" | "settings" | "data" | "support">): Promise<AccountStep> {
  switch (intent) {
    case "contacts":
      return done(await contactsReplies(t, userId));
    case "settings":
      return done(await settingsReplies(t, userId));
    case "data":
      return done(await dataReplies(t, userId));
    case "support":
      return { replies: [text(BOT_COPY.askSupport)], state: "support:message" };
  }
}

/** Boutons et lignes propres aux parcours « compte ». null : pas pour nous. */
export async function accountChoice(t: Turn, userId: string): Promise<AccountStep | null> {
  if (t.input.kind !== "choice") return null;
  const id = t.input.id;
  let m: RegExpExecArray | null;

  if (id === C.contactAdd) return startContact(t, userId);
  if (id === C.contactRemove) return done(await chooseContactToRemove(t, userId));
  if (id === C.contactEmail || id === C.contactWhatsapp) {
    if (t.state !== "contact:way") return startContact(t, userId);
    return chooseWay(t, id === C.contactEmail ? "email" : "whatsapp");
  }
  if ((m = CONTACT_SERVICES.exec(id))) return done(await contactServicesReplies(t, userId, m[1]!, Number(m[2])));
  if ((m = CONTACT_TOGGLE.exec(id))) return done(await toggleContactService(t, userId, { personId: m[1]!, followId: m[2]!, page: Number(m[3]) }));
  if ((m = CONTACT_ALL.exec(id))) {
    await setContactServices(t.deps.services, { userId, personId: m[1]!, services: "all", via: "whatsapp" });
    return done([text(BOT_COPY.saved), ...(await contactServicesReplies(t, userId, m[1]!, 0))]);
  }
  if ((m = CONTACT_ACCESS.exec(id))) return done(await toggleContactAccess(t, userId, m[1]!, Number(m[2])));
  if ((m = SHARE_ANSWER.exec(id))) return done(await answerOffer(t, userId, m[2]!, m[1] === "oui"));
  if ((m = SHARE_PERSON.exec(id))) return done(await receivedPersonReplies(t, userId, m[1]!));
  if ((m = SHARE_BACK_ALL.exec(id))) return done(await confirmShareBack(t, userId, m[1]!, "all"));
  if ((m = SHARE_BACK_ONE.exec(id))) return done(await confirmShareBack(t, userId, m[1]!, [m[2]!]));
  if ((m = SHARE_BACK.exec(id))) return done(await shareBackReplies(t, userId, m[1]!, Number(m[2])));
  if ((m = SHARE_LEAVE_OK.exec(id))) {
    await leaveShare(t.deps.services, { userId, shareId: m[1]!, via: "whatsapp" });
    return done(withButtons(BOT_COPY.shareLeft, [{ id: MAIN_IDS.bills, title: BOT_COPY.myBills }, { id: MAIN_IDS.menu, title: BOT_COPY.menu }]));
  }
  if ((m = SHARE_LEAVE.exec(id))) {
    const share = (await listReceivedShares(t.deps.services, { userId })).find((s) => s.id === m![1]);
    if (!share) return done(await contactsReplies(t, userId));
    return done(
      withButtons(BOT_COPY.confirmLeaveShare(share.ownerName), [
        { id: C.shareLeaveOk(share.id), title: BOT_COPY.confirmLeaveYes },
        { id: MAIN_IDS.contacts, title: BOT_COPY.no },
      ]),
    );
  }
  if ((m = CONTACT_CONFIRM.exec(id))) {
    await removeContact(t.deps.services, { userId, personId: m[1]!, via: "whatsapp" });
    return done(withButtons(BOT_COPY.contactRemoved, contactButtons()));
  }
  if ((m = CONTACT_PICK.exec(id))) {
    const person = (await listContacts(t.deps.services, { userId })).find((c) => c.id === m![1]);
    if (!person) return done(await contactsReplies(t, userId));
    return done(
      withButtons(BOT_COPY.confirmRemoveContact(contactName(person)), [
        { id: C.contactConfirm(person.id), title: BOT_COPY.confirmRemoveYes },
        { id: MAIN_IDS.contacts, title: BOT_COPY.no },
      ]),
    );
  }

  if (id === C.settingsDay) return { replies: [text(BOT_COPY.askDay)], state: "settings:day" };
  if (id === C.settingsHour) return { replies: [text(BOT_COPY.askHour)], state: "settings:hour" };
  if (id === C.settingsChannels) return done(await channelChoices(t, userId));
  if (id === C.settingsTypes) return done(await typeChoices(t, userId));
  if ((m = CHANNELS.exec(id))) return done(await setChannels(t, userId, m[1] as "wa" | "email" | "both"));
  if ((m = TYPE.exec(id)) && (NOTIFICATION_TYPE_KEYS as readonly string[]).includes(m[1]!)) {
    return done(await toggleType(t, userId, m[1] as NotificationType));
  }

  if ((m = CONSENT.exec(id)) && m[1]! in OPTIONAL_PURPOSES) {
    const purpose = m[1] as OptionalPurpose;
    const current = await getConsents(t.deps.profile, userId);
    await updateConsents(t.deps.profile, { userId, choices: { [purpose]: !current[purpose] }, via: "whatsapp" });
    return done([text(BOT_COPY.saved), ...(await dataReplies(t, userId))]);
  }
  if (id === C.dataExport) return done([text(BOT_COPY.dataExport(await t.deps.siteLink(userId)))]);
  if (id === C.dataDelete) return { replies: [text(BOT_COPY.deleteWarning)], state: "delete:confirm" };
  return null;
}

/** Réponse attendue à une étape « compte ». null : pas pour nous. */
export async function accountFlow(t: Turn, userId: string): Promise<AccountStep | null> {
  const answer = t.input.kind === "text" ? t.input.text.trim() : "";
  switch (t.state) {
    case "contact:label": {
      if (!answer) return { replies: [text(BOT_COPY.askContactLabel)], state: "contact:label" };
      const draft = { contactLabel: answer.slice(0, 80) };
      if (!t.deps.whatsappEnabled) return chooseWay({ ...t, draft }, "email");
      return {
        replies: withButtons(BOT_COPY.askContactWay, [
          { id: C.contactEmail, title: BOT_COPY.byEmail },
          { id: C.contactWhatsapp, title: BOT_COPY.byWhatsapp },
        ]),
        state: "contact:way",
        draft,
      };
    }
    case "contact:way": {
      const wanted = normalizeText(answer);
      if (wanted === "email" || wanted === "par email" || wanted === "mail") return chooseWay(t, "email");
      if (t.deps.whatsappEnabled && (wanted === "whatsapp" || wanted === "sur whatsapp")) return chooseWay(t, "whatsapp");
      return {
        replies: withButtons(BOT_COPY.askContactWay, [
          { id: C.contactEmail, title: BOT_COPY.byEmail },
          ...(t.deps.whatsappEnabled ? [{ id: C.contactWhatsapp, title: BOT_COPY.byWhatsapp }] : []),
        ]),
        state: "contact:way",
      };
    }
    case "contact:address":
      return finishContact(t, userId, answer);
    case "settings:day": {
      const day = /^\d{1,2}$/.test(answer) ? Number(answer) : NaN;
      if (!(day >= 1 && day <= REMINDER_DAY_MAX)) return { replies: [text(BOT_COPY.badDay)], state: "settings:day" };
      return done(await saveReminders(t, userId, { reminderDay: day }));
    }
    case "settings:hour": {
      // « 8 », « 8 h », « 8h00 », « 08:00 », « 19 heures » : on retire d'abord la fin, puis un nombre seul.
      const compact = answer.toLowerCase().replace(/\s+/g, "").replace(/(heures?|h|:)(00)?$/, "");
      const hour = /^\d{1,2}$/.test(compact) ? Number(compact) : NaN;
      if (!(hour >= REMINDER_HOURS.min && hour <= REMINDER_HOURS.max)) return { replies: [text(BOT_COPY.badHour)], state: "settings:hour" };
      return done(await saveReminders(t, userId, { reminderHour: hour }));
    }
    case "support:message":
      return sendSupport(t, userId, answer);
    case "delete:confirm": {
      if (answer.toUpperCase() !== "SUPPRIMER") return done([text(BOT_COPY.deleteCancelled), menuReply()]);
      await t.deps.account.deleteAccount(userId);
      return { replies: [text(BOT_COPY.deleted)], state: "idle", forget: true };
    }
    default:
      return null;
  }
}

// ───────────────────────────── Mes proches ─────────────────────────────

const STATUS_LABELS: Record<ContactWay["status"], string> = {
  PENDING: "en attente",
  ACTIVE: "reçoit vos rappels",
  DECLINED: "a refusé",
  STOPPED: "ne veut plus rien recevoir",
};

/** Au moins un moyen ouvert (ni refus, ni STOP). */
const isReachable = (p: ContactView) => [p.email, p.whatsapp, p.account].some((w) => w && (w.status === "PENDING" || w.status === "ACTIVE"));

/** Reçoit encore quelque chose : joignable, et n'a pas quitté le partage. */
const isServed = (p: ContactView) => isReachable(p) && p.share !== "left" && !(p.account && p.share === "declined");

const contactName = (c: ContactView) => c.label ?? c.email?.masked ?? c.whatsapp?.masked ?? "Proche";

function contactButtons(canAdd = true, canRemove = true) {
  return [
    ...(canAdd ? [{ id: C.contactAdd, title: BOT_COPY.addContact }] : []),
    ...(canRemove ? [{ id: C.contactRemove, title: BOT_COPY.removeContact }] : []),
    { id: MAIN_IDS.menu, title: BOT_COPY.menu },
  ];
}

/** Partages proposés à la personne, en attente de sa réponse : un prénom et un nombre, rien de plus. */
export async function shareOfferReplies(t: Turn, userId: string): Promise<BotReply[]> {
  const offers = await listShareOffers(t.deps.services, { userId });
  return offers.slice(0, OFFERS_MAX).flatMap((o) =>
    withButtons(BOT_COPY.shareOffer(o.ownerName, o.services), [
      { id: C.shareAnswer(true, o.id), title: BOT_COPY.shareAccept },
      { id: C.shareAnswer(false, o.id), title: BOT_COPY.shareDecline },
    ]),
  );
}

async function answerOffer(t: Turn, userId: string, offerId: string, accept: boolean): Promise<BotReply[]> {
  const { ownerName, shareId } = await answerShareOffer(t.deps.services, { userId, offerId, accept, via: "whatsapp" });
  // C'est le moment où l'on pense à partager aussi les siens : proposé, jamais fait d'office.
  const canShareBack = accept && (await shareBackBlock(t.deps.services, { userId, shareId })) === null;
  const body = accept ? [BOT_COPY.shareAccepted(ownerName), ...(canShareBack ? [BOT_COPY.shareBackHint] : [])].join("\n\n") : BOT_COPY.shareDeclined;
  return withButtons(body, [
    ...(canShareBack ? [{ id: C.shareBack(shareId), title: BOT_COPY.shareBackButton }] : []),
    { id: MAIN_IDS.bills, title: BOT_COPY.myBills },
    { id: MAIN_IDS.menu, title: BOT_COPY.menu },
  ]);
}

/** Quelqu'un qui partage ses services avec moi : partager aussi les miens, ou quitter. */
async function receivedPersonReplies(t: Turn, userId: string, shareId: string): Promise<BotReply[]> {
  const person = (await listReceivedPeople(t.deps.services, { userId })).find((p) => p.shareId === shareId);
  if (!person) return contactsReplies(t, userId);
  const canShareBack = (await shareBackBlock(t.deps.services, { userId, shareId })) === null;
  return withButtons([BOT_COPY.receivedPerson(person.ownerName, person.services), ...(canShareBack ? [BOT_COPY.shareBackHint] : [])].join("\n\n"), [
    ...(canShareBack ? [{ id: C.shareBack(shareId), title: BOT_COPY.shareBackButton }] : []),
    { id: C.shareLeave(shareId), title: BOT_COPY.leaveShareButton },
    { id: MAIN_IDS.contacts, title: BOT_COPY.myContacts },
  ]);
}

/** Choix des services à partager en retour : tous, ou un premier (la liste à cocher suit). */
async function shareBackReplies(t: Turn, userId: string, shareId: string, page: number): Promise<BotReply[]> {
  const block = await shareBackBlock(t.deps.services, { userId, shareId });
  if (block === "already") return contactsReplies(t, userId);
  if (block === "no_service") return withButtons(BOT_COPY.noServiceToShare, [{ id: MAIN_IDS.add, title: BOT_COPY.addFirstService }, { id: MAIN_IDS.menu, title: BOT_COPY.menu }]);
  if (block === "full") {
    const max = t.deps.services.limits?.maxContactsPerUser ?? DEFAULT_LIMITS.maxContactsPerUser;
    return [text(BOT_COPY.shareBackFull(max)), ...(await contactsReplies(t, userId))];
  }
  const person = (await listReceivedPeople(t.deps.services, { userId })).find((p) => p.shareId === shareId);
  const services = await listShareableServices(t.deps.services, { userId });
  const pages = Math.ceil(services.length / SERVICES_PER_PAGE);
  const current = page < pages ? page : 0;
  return [
    list(BOT_COPY.shareBackChoose(person?.ownerName ?? null), BOT_COPY.chooseButton, [
      { id: C.shareBackAll(shareId), title: BOT_COPY.allServices, description: "Y compris ceux ajoutés plus tard" },
      ...services.slice(current * SERVICES_PER_PAGE, (current + 1) * SERVICES_PER_PAGE).map((s) => ({ id: C.shareBackOne(shareId, s.followId), title: s.name, description: s.providerCode })),
      ...(pages > 1 ? [{ id: C.shareBack(shareId, (current + 1) % pages), title: BOT_COPY.moreServices }] : []),
      { id: MAIN_IDS.contacts, title: BOT_COPY.myContacts },
    ]),
  ];
}

async function confirmShareBack(t: Turn, userId: string, shareId: string, services: ServiceChoice): Promise<BotReply[]> {
  const person = await shareBack(t.deps.services, { userId, shareId, services, via: "whatsapp" });
  return withButtons(BOT_COPY.shareBackDone(person.label), [
    { id: C.contactServices(person.id), title: BOT_COPY.chooseContactServices },
    { id: MAIN_IDS.contacts, title: BOT_COPY.myContacts },
    { id: MAIN_IDS.menu, title: BOT_COPY.menu },
  ]);
}

/** Ce que voit un proche dans son propre compte ; null : accès fermé. */
function accessLine(p: ContactView): string | null {
  if (p.share === "left") return BOT_COPY.contactSees.left;
  if (!p.appAccess) return null;
  return BOT_COPY.contactSees[p.share ?? "waiting"];
}

async function contactsReplies(t: Turn, userId: string): Promise<BotReply[]> {
  const offers = await shareOfferReplies(t, userId);
  const received = (await listReceivedPeople(t.deps.services, { userId })).slice(0, RECEIVED_SHARES_MAX);
  const people = await listContacts(t.deps.services, { userId });
  const services = people.length > 0 ? await listShareableServices(t.deps.services, { userId }) : [];
  const max = t.deps.services.limits?.maxContactsPerUser ?? DEFAULT_LIMITS.maxContactsPerUser;
  const lines = people.map((p) => {
    const state = (way: ContactWay) => (p.share === "left" ? "" : ` (${STATUS_LABELS[way.status]})`);
    const ways = [
      p.email ? `📧 ${p.email.masked}${state(p.email)}` : null,
      p.whatsapp ? `💬 ${p.whatsapp.masked}${state(p.whatsapp)}` : null,
      p.account ? BOT_COPY.contactByAccount : null,
    ].filter(Boolean);
    const theirs = received.find((r) => r.contactId === p.id);
    const shared = sharedServicesLabel(p, services);
    const details = [
      isServed(p) ? (p.account ? BOT_COPY.contactSharedWith(shared) : BOT_COPY.contactGets(shared)) : null,
      accessLine(p),
      theirs ? BOT_COPY.contactSharesToo(theirs.services) : null,
    ].filter(Boolean);
    return [`• *${contactName(p)}* : ${ways.join(" · ")}`, ...details.map((d) => `  ${d}`)].join("\n");
  });
  const reachable = people.filter(isReachable);
  const receivedOnly = received.filter((r) => r.contactId === null);
  const body = [
    BOT_COPY.contactsTitle(max),
    lines.length > 0 ? lines.join("\n") : BOT_COPY.noContacts,
    ...(receivedOnly.length > 0 ? [BOT_COPY.receivedShares(receivedOnly.map((s) => s.ownerName ?? "un proche").join(", "))] : []),
  ].join("\n\n");
  if (reachable.length === 0 && received.length === 0) return [...withButtons(body, contactButtons(people.length < max, false)), ...offers];
  return [
    list(body, BOT_COPY.chooseButton, [
      ...people.filter(isServed).map((p) => ({
        id: C.contactServices(p.id),
        title: BOT_COPY.contactServicesRow(contactName(p)),
        description: `${p.account ? "Partagés" : "Reçoit"} : ${sharedServicesLabel(p, services)}`,
      })),
      ...(people.length < max ? [{ id: C.contactAdd, title: BOT_COPY.addContactRow }] : []),
      ...(reachable.length > 0 ? [{ id: C.contactRemove, title: BOT_COPY.removeContactRow }] : []),
      ...received.map((r) => ({ id: C.sharePerson(r.shareId), title: BOT_COPY.receivedRow(r.ownerName), description: BOT_COPY.receivedHint })),
      { id: MAIN_IDS.menu, title: BOT_COPY.menuRow },
    ]),
    ...offers,
  ];
}

/** Ouvre ou ferme « Voir dans son compte » pour un proche. */
async function toggleContactAccess(t: Turn, userId: string, personId: string, page: number): Promise<BotReply[]> {
  const person = (await listContacts(t.deps.services, { userId })).find((c) => c.id === personId);
  if (!person) return contactsReplies(t, userId);
  const open = !person.appAccess;
  await setContactAccess(t.deps.services, { userId, personId, appAccess: open, via: "whatsapp" });
  const name = contactName(person);
  return [text(open ? BOT_COPY.contactAccessOpened(name) : BOT_COPY.contactAccessClosed(name)), ...(await contactServicesReplies(t, userId, personId, page))];
}

/** Liste à cocher : les services dont ce proche reçoit les rappels. */
async function contactServicesReplies(t: Turn, userId: string, personId: string, page: number): Promise<BotReply[]> {
  const person = (await listContacts(t.deps.services, { userId })).find((c) => c.id === personId);
  if (!person || !isServed(person)) return contactsReplies(t, userId);
  const services = await listShareableServices(t.deps.services, { userId });
  if (services.length === 0) return withButtons(BOT_COPY.noServiceToShare, [{ id: MAIN_IDS.add, title: BOT_COPY.addFirstService }, { id: MAIN_IDS.menu, title: BOT_COPY.menu }]);
  const pages = Math.ceil(services.length / SERVICES_PER_PAGE);
  const current = page < pages ? page : 0;
  const mark = (checked: boolean) => (checked ? "✅" : "⬜");
  return [
    list(BOT_COPY.contactServicesTitle(contactName(person)), BOT_COPY.chooseButton, [
      { id: C.contactAll(person.id), title: `${mark(person.allServices)} ${BOT_COPY.allServices}`, description: "Y compris ceux ajoutés plus tard" },
      ...services.slice(current * SERVICES_PER_PAGE, (current + 1) * SERVICES_PER_PAGE).map((s) => ({
        id: C.contactToggle(person.id, s.followId, current),
        title: `${mark(contactReceives(person, s.followId))} ${s.name}`,
        description: s.providerCode,
      })),
      ...(pages > 1 ? [{ id: C.contactServices(person.id, (current + 1) % pages), title: BOT_COPY.moreServices }] : []),
      // Connu par son compte : il ne voit ces services que là, il n'y a pas d'accès à fermer (on le retire).
      ...(person.account ? [] : [{ id: C.contactAccess(person.id, current), title: `${mark(person.appAccess)} ${BOT_COPY.contactAccessRow}`, description: BOT_COPY.contactAccessHint }]),
      { id: MAIN_IDS.contacts, title: BOT_COPY.myContacts },
    ]),
  ];
}

/** Coche ou décoche un service ; depuis « Tous », décocher un service garde tous les autres. */
async function toggleContactService(t: Turn, userId: string, pick: { personId: string; followId: string; page: number }): Promise<BotReply[]> {
  const person = (await listContacts(t.deps.services, { userId })).find((c) => c.id === pick.personId);
  if (!person) return contactsReplies(t, userId);
  const checked = (await listShareableServices(t.deps.services, { userId })).map((s) => s.followId).filter((id) => contactReceives(person, id));
  const next = checked.includes(pick.followId) ? checked.filter((id) => id !== pick.followId) : [...checked, pick.followId];
  if (next.length === 0) return [text(BOT_COPY.keepOneService(contactName(person))), ...(await contactServicesReplies(t, userId, person.id, pick.page))];
  await setContactServices(t.deps.services, { userId, personId: person.id, services: next, via: "whatsapp" });
  return [text(BOT_COPY.saved), ...(await contactServicesReplies(t, userId, person.id, pick.page))];
}

async function startContact(t: Turn, userId: string): Promise<AccountStep> {
  const max = t.deps.services.limits?.maxContactsPerUser ?? DEFAULT_LIMITS.maxContactsPerUser;
  if ((await listContacts(t.deps.services, { userId })).length >= max) {
    return done([text(`${max} proches au plus pour le moment.`), ...(await contactsReplies(t, userId))]);
  }
  return { replies: [text(BOT_COPY.askContactLabel)], state: "contact:label", draft: {} };
}

function chooseWay(t: Turn, way: "email" | "whatsapp"): AccountStep {
  return {
    replies: [text(way === "email" ? BOT_COPY.askContactEmail : BOT_COPY.askContactPhone)],
    state: "contact:address",
    draft: { ...t.draft, contactWay: way },
  };
}

async function finishContact(t: Turn, userId: string, answer: string): Promise<AccountStep> {
  const way = t.draft.contactWay ?? "email";
  if (!answer) return chooseWay(t, way);
  let person: ContactView;
  try {
    person = await inviteContact(t.deps.services, {
      userId,
      email: way === "email" ? answer : null,
      phone: way === "whatsapp" ? answer : null,
      label: t.draft.contactLabel ?? null,
      appAccess: true, // dit dans le message qui suit ; se ferme dans « Ses services »
      via: "whatsapp",
    });
  } catch (error) {
    if (error instanceof ValidationError && (error.field === "email" || error.field === "phone")) {
      return { replies: [text(error.userMessage), text(way === "email" ? BOT_COPY.askContactEmail : BOT_COPY.askContactPhone)], state: "contact:address" };
    }
    if (isDomainError(error)) return done([text(error.userMessage), ...(await contactsReplies(t, userId))]);
    throw error;
  }
  return done(
    withButtons(way === "email" ? BOT_COPY.contactAddedEmail : BOT_COPY.contactAddedWhatsapp, [
      { id: C.contactServices(person.id), title: BOT_COPY.chooseContactServices },
      { id: MAIN_IDS.contacts, title: BOT_COPY.myContacts },
      { id: MAIN_IDS.menu, title: BOT_COPY.menu },
    ]),
  );
}

async function chooseContactToRemove(t: Turn, userId: string): Promise<BotReply[]> {
  const removable = (await listContacts(t.deps.services, { userId })).filter(isReachable);
  if (removable.length === 0) return contactsReplies(t, userId);
  return [
    list(
      BOT_COPY.chooseContactToRemove,
      BOT_COPY.chooseButton,
      removable.map((p) => ({ id: C.contactPick(p.id), title: contactName(p), description: [p.email?.masked, p.whatsapp?.masked, p.account?.masked].filter(Boolean).join(" · ") })),
    ),
  ];
}

// ───────────────────────────── Réglages ─────────────────────────────

const CHANNEL_LABELS = { whatsapp: "WhatsApp", email: "email", push: "notifications du téléphone" } as const;

function channelsLabel(channels: ReturnType<typeof effectiveChannels>): string {
  const labels = channels.map((c) => CHANNEL_LABELS[c]);
  if (labels.length === 0) return "aucun (vous ne recevez rien)";
  return labels.length > 1 ? `${labels.slice(0, -1).join(", ")} et ${labels.at(-1)}` : labels[0]!;
}

async function settingsReplies(t: Turn, userId: string): Promise<BotReply[]> {
  const profile = await getProfile(t.deps.profile, userId);
  const enabled = NOTIFICATION_TYPE_KEYS.filter((k) => profile.notifications[k]).map((k) => NOTIFICATION_TYPES[k].label.toLowerCase());
  const body = [
    BOT_COPY.settingsTitle,
    "",
    BOT_COPY.settingsSummary(profile.reminderDay, profile.reminderHour),
    BOT_COPY.settingsChannels(channelsLabel(effectiveChannels(profile, t.deps.whatsappEnabled))),
    BOT_COPY.settingsTypes(enabled.length > 0 ? enabled.join(", ") : "aucun"),
    "",
    BOT_COPY.settingsChoose,
  ].join("\n");
  const rows: BotListRow[] = [
    { id: C.settingsDay, title: "📅 Jour du résumé", description: `Aujourd'hui : le ${profile.reminderDay} du mois` },
    { id: C.settingsHour, title: "🕗 Heure des messages", description: `Aujourd'hui : ${profile.reminderHour} h` },
    { id: C.settingsChannels, title: "📬 Où recevoir", description: "WhatsApp, email, ou les deux" },
    { id: C.settingsTypes, title: "🔔 Types de messages", description: "Nouvelle facture, rappel, réglée…" },
    { id: MAIN_IDS.menu, title: "🏠 Menu" },
  ];
  return [list(body, BOT_COPY.chooseButton, rows)];
}

async function saveReminders(
  t: Turn,
  userId: string,
  change: { reminderDay?: number; reminderHour?: number; notifications?: readonly string[] },
): Promise<BotReply[]> {
  const profile = await getProfile(t.deps.profile, userId);
  await updateReminderSettings(t.deps.profile, {
    userId,
    reminderDay: change.reminderDay ?? profile.reminderDay,
    reminderHour: change.reminderHour ?? profile.reminderHour,
    notifications: change.notifications ?? NOTIFICATION_TYPE_KEYS.filter((k) => profile.notifications[k]),
    via: "whatsapp",
  });
  return [text(BOT_COPY.saved), ...(await settingsReplies(t, userId))];
}

async function channelChoices(t: Turn, userId: string): Promise<BotReply[]> {
  const profile = await getProfile(t.deps.profile, userId);
  if (!profile.email) return [text(BOT_COPY.noEmailYet(t.deps.appUrl)), ...(await settingsReplies(t, userId))];
  return [
    list(BOT_COPY.channelsChoose, BOT_COPY.chooseButton, [
      { id: C.channels("both"), title: "💬📧 Les deux", description: "Le même rappel des deux côtés" },
      { id: C.channels("wa"), title: "💬 WhatsApp seulement" },
      { id: C.channels("email"), title: "📧 Email seulement" },
    ]),
  ];
}

async function setChannels(t: Turn, userId: string, choice: "wa" | "email" | "both"): Promise<BotReply[]> {
  await updateReceptionChannels(t.deps.profile, { userId, whatsapp: choice !== "email", email: choice !== "wa", via: "whatsapp" });
  const profile = await getProfile(t.deps.profile, userId);
  const warning = effectiveChannels(profile, t.deps.whatsappEnabled).length === 0 ? [text(BOT_COPY.noChannelWarning)] : [];
  return [...warning, text(BOT_COPY.saved), ...(await settingsReplies(t, userId))];
}

async function typeChoices(t: Turn, userId: string): Promise<BotReply[]> {
  const profile = await getProfile(t.deps.profile, userId);
  return [
    list(
      BOT_COPY.typesChoose,
      BOT_COPY.chooseButton,
      NOTIFICATION_TYPE_KEYS.map((k) => ({
        id: C.type(k),
        title: `${profile.notifications[k] ? "✅" : "⬜"} ${NOTIFICATION_TYPES[k].label}`,
        description: NOTIFICATION_TYPES[k].hint,
      })),
    ),
  ];
}

async function toggleType(t: Turn, userId: string, type: NotificationType): Promise<BotReply[]> {
  const profile = await getProfile(t.deps.profile, userId);
  const enabled = NOTIFICATION_TYPE_KEYS.filter((k) => (k === type ? !profile.notifications[k] : profile.notifications[k]));
  await saveReminders(t, userId, { notifications: enabled });
  return [text(BOT_COPY.saved), ...(await typeChoices(t, userId))];
}

// ───────────────────────────── Mes données ─────────────────────────────

const PURPOSE_TITLES: Record<OptionalPurpose, string> = {
  analytics: "Mesure d'usage",
  model_training: "Amélioration par l'IA",
  marketing: "Nouveautés et offres",
};

async function dataReplies(t: Turn, userId: string): Promise<BotReply[]> {
  const consents = await getConsents(t.deps.profile, userId);
  const purposes = Object.keys(OPTIONAL_PURPOSES) as OptionalPurpose[];
  const rows: BotListRow[] = [
    ...purposes.map((p) => ({ id: C.consent(p), title: `${consents[p] ? "✅" : "⬜"} ${PURPOSE_TITLES[p]}`, description: OPTIONAL_PURPOSES[p].label })),
    { id: C.dataExport, title: "📦 Télécharger", description: "Toutes vos données, depuis le site" },
    { id: C.dataDelete, title: "🗑️ Supprimer mon compte", description: "Définitif" },
    { id: MAIN_IDS.menu, title: "🏠 Menu" },
  ];
  return [list(BOT_COPY.dataTitle, BOT_COPY.chooseButton, rows)];
}

// ───────────────────────────── Conseiller ─────────────────────────────

/** Caractères de contrôle remplacés par une espace (retours à la ligne gardés). */
const withoutControlChars = (value: string) => [...value].map((c) => (c === "\n" || (c >= " " && c !== "\u007f") ? c : " ")).join("");

async function sendSupport(t: Turn, userId: string, answer: string): Promise<AccountStep> {
  const message = withoutControlChars(answer).trim().slice(0, SUPPORT_MESSAGE_MAX);
  if (message.length < SUPPORT_MESSAGE_MIN) return { replies: [text(BOT_COPY.supportTooShort)], state: "support:message" };
  await enforce(t.deps.services.rateLimits, [["supportTicketPerUserDay", userId]], t.now);
  await t.deps.account.openSupportTicket(userId, message);
  await track(t.deps.services.analytics, "support.contacted", { category: "other", via: "whatsapp" }, { source: "whatsapp", userId, now: t.now });
  return { replies: [text(BOT_COPY.supportSent)], state: "idle", handOverUntil: new Date(t.now.getTime() + HANDOVER_MS) };
}
