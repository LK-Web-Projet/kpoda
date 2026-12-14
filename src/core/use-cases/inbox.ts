/**
 * Cloche (« Notifications » du site) : ce qui est arrivé ces 30 derniers jours sur les services de la personne,
 * à elle ou partagés avec elle.
 *
 * - Rien n'est recopié : la liste est lue dans les événements des échéances (DueEvent). Elle marche donc sans
 *   aucun envoi (email, WhatsApp), et un service retiré en disparaît aussitôt.
 * - Une échéance = une ligne : son événement le plus récent encore vrai. Réglée, ses rappels disparaissent.
 * - Entre personnes : partages proposés, réponses de ses proches, ajout comme proche, réponse du service client.
 *   Lus eux aussi là où ils sont, sans copie.
 * - Mêmes choix que pour les messages : types décochés dans Réglages, service coupé, cases du service.
 * - « Nouveau » : arrivé depuis la dernière ouverture (User.inboxSeenAt).
 */
import { type DueNews, type FollowRecord, personKey, type ServiceDeps } from "./types";
import { calendarDaysFrom, DUE_DATE_PENDING, formatDueHint, formatFcfa, formatFullDate } from "../format";
import { followSwitchFor, isNewsFor, isStillTrue, preferenceFor } from "../notifications/compose";
import type { NotificationType } from "../profile";
import type { ProviderCategory } from "../providers/contract";
import { serviceName } from "./services";
import { listMentions, sharedByLabel } from "./sharing";
import { loadAccount } from "./sync";

export const INBOX_DAYS = 30;
export const INBOX_MAX = 50;
/** Événements lus au plus : 20 services ont rarement plus de quelques événements par mois. */
const NEWS_LIMIT = 400;
const DAY_MS = 86_400_000;

/** late : en retard ou expiré ; soon : 3 jours ou moins ; ok : bonne nouvelle ; info : le reste. */
export type InboxTone = "late" | "soon" | "ok" | "info";

export type InboxItem = {
  readonly id: string;
  readonly tone: InboxTone;
  readonly title: string;
  readonly text: string;
  /** Service partagé : « Partagé par Awa ». */
  readonly note: string | null;
  /** null : attend une réponse (partage proposé), sans date. */
  readonly at: Date | null;
  readonly unread: boolean;
  readonly target: { readonly kind: "due"; readonly dueId: string } | { readonly kind: "offer" | "contacts" | "support" | "none" };
  readonly service: { readonly category: ProviderCategory; readonly providerCode: string } | null;
};

type Input = {
  readonly userId: string;
  /** Types de messages choisis dans Réglages ; absent = activé. */
  readonly preferences: Readonly<Partial<Record<NotificationType, boolean>>>;
};

function isWanted(news: DueNews, follow: FollowRecord, preferences: Input["preferences"]): boolean {
  if (follow.muted) return false;
  const preference = preferenceFor(news.type, news.due.type);
  if (preference === null || preferences[preference] === false) return false;
  const box = followSwitchFor(news.type);
  return box === null || follow[box];
}

/** « J'ai payé » par la personne elle-même : rien à lui apprendre, et les rappels d'avant n'ont plus lieu d'être. */
const isOwnDoing = (news: DueNews, follow: FollowRecord) => news.type === "settled" && news.due.settledBy === "user" && follow.role === "owner";

async function collect(deps: ServiceDeps, { userId, preferences }: Input) {
  const now = deps.now();
  const since = new Date(now.getTime() - INBOX_DAYS * DAY_MS);
  const [own, shared, seenAt, { offers, added }, answers, contacts, replies] = await Promise.all([
    deps.store.listFollows(userId),
    deps.store.listSharedFollows(userId),
    deps.store.inboxSeenAt(userId),
    listMentions(deps, { userId, since }),
    deps.store.listSharesGiven(userId),
    deps.store.listContacts(userId),
    deps.store.listSupportReplies(userId, since),
  ]);
  const follows = new Map([...own, ...shared].map((f) => [f.serviceAccountId, f]));
  const isNew = (at: Date) => seenAt === null || at > seenAt;

  const told = new Set<string>();
  const dues: Array<{ news: DueNews; follow: FollowRecord; unread: boolean }> = [];
  for (const news of await deps.store.listNews([...follows.keys()], since, NEWS_LIMIT)) {
    const follow = follows.get(news.due.serviceAccountId);
    if (!follow || told.has(news.due.id) || !isNewsFor(news, follow)) continue;
    if (isOwnDoing(news, follow)) {
      told.add(news.due.id);
      continue;
    }
    if (!isStillTrue(news.type, news.due.status) || !isWanted(news, follow, preferences)) continue;
    told.add(news.due.id);
    dues.push({ news, follow, unread: isNew(news.occurredAt) });
  }

  const person = (id: string, at: Date, title: string, about: Pick<InboxItem, "text" | "tone">, target: "contacts" | "support" | "none"): InboxItem => ({
    id,
    title,
    ...about,
    note: null,
    at,
    unread: isNew(at),
    target: { kind: target },
    service: null,
  });
  const labelOf = (personId: string) => contacts.find((c) => personKey(c) === personId && c.label)?.label ?? "Votre proche";
  const people = [
    ...answers.filter((s) => s.answeredAt >= since).map((s) => person(`partage-${s.id}`, s.answeredAt, labelOf(s.contactId), ANSWERS[s.status], "contacts")),
    ...contacts.flatMap((c) => {
      const about = c.status === "PENDING" ? null : REMINDER_ANSWERS[c.status];
      return about && c.answeredAt && c.answeredAt >= since ? [person(`proche-${c.id}`, c.answeredAt, labelOf(personKey(c)), about, "contacts")] : [];
    }),
    ...added.map((a) => person(`ajout-${a.id}`, a.at, a.ownerName ?? "Quelqu'un", ADDED, "none")),
    ...replies.map((r) => person(`aide-${r.ticketId}`, r.at, "Service client", { text: `A répondu à votre demande${r.subject ? ` : ${r.subject}` : ""}`, tone: "info" }, "support")),
  ];
  return { now, dues, people, offers };
}

/** Pastille de la cloche : `unread` s'efface à l'ouverture de la liste, `waiting` (partages proposés) à la réponse. */
export async function countNews(deps: ServiceDeps, input: Input): Promise<{ readonly unread: number; readonly waiting: number; readonly now: Date }> {
  const { now, dues, people, offers } = await collect(deps, input);
  return { unread: dues.filter((d) => d.unread).length + people.filter((p) => p.unread).length, waiting: offers.length, now };
}

/** Phrase et couleur d'une nouvelle, selon la date d'AUJOURD'HUI (un rappel d'hier dit « en retard » s'il l'est). */
export function describeNews(news: DueNews, follow: Pick<FollowRecord, "role">, now: Date): { text: string; tone: InboxTone } {
  const { due } = news;
  const renewal = due.type === "RENEWAL";
  const amount = due.balance ?? due.amount;
  const price = amount === null ? null : formatFcfa(amount);
  const days = due.dueDate ? calendarDaysFrom(now, due.dueDate) : null;
  const late = days !== null && days < 0;
  const hint = due.dueDate ? formatDueHint(due.dueDate, now) : null;
  /** « , à payer dans 3 jours », « , en retard de 2 jours » ; vide sans date. */
  const when = hint === null ? "" : `, ${late ? "" : renewal ? "à renouveler " : "à payer "}${hint}`;
  const tone: InboxTone = days === null ? "info" : late ? "late" : days <= 3 ? "soon" : "info";
  switch (news.type) {
    case "appeared":
      return { text: `Nouvelle facture${price ? ` de ${price}` : ""}${when || `. ${DUE_DATE_PENDING}`}`, tone };
    case "created":
      return { text: `Échéance${price ? ` de ${price}` : ""}${when}`, tone };
    case "due_soon":
    case "due_today":
    case "overdue":
      return { text: `${renewal ? "Abonnement" : "Rappel"}${price ? ` : ${price}` : ""}${when}`, tone };
    case "reopened":
      return { text: `De nouveau à payer${price ? ` : ${price}` : ""}. Le fournisseur la montre encore impayée`, tone: tone === "info" ? "soon" : tone };
    case "partially_paid":
      return { text: `Paiement partiel reçu${price ? `, reste ${price} à payer` : ""}`, tone };
    case "settled": {
      const total = due.amount === null ? "" : ` de ${formatFcfa(due.amount)}`;
      return { text: due.settledBy === "user" && follow.role === "viewer" ? `Facture${total} marquée comme payée` : `Facture${total} réglée`, tone: "ok" };
    }
    case "renewed": {
      const until = typeof news.after?.expiresAt === "string" ? new Date(news.after.expiresAt) : null;
      return { text: `Abonnement renouvelé${until && !Number.isNaN(until.getTime()) ? ` jusqu'au ${formatFullDate(until)}` : ""}`, tone: "ok" };
    }
    case "expired":
      return { text: `Abonnement expiré${due.dueDate ? ` le ${formatFullDate(due.dueDate)}` : ""}`, tone: "late" };
  }
}

const ANSWERS = {
  accepted: { text: "A accepté : voit les services que vous partagez", tone: "ok" },
  declined: { text: "N'a pas voulu voir vos services dans son compte", tone: "info" },
  left: { text: "A quitté le partage : ne voit plus vos services", tone: "info" },
} as const;

/** Réponse d'un proche à propos des messages de rappel (bouton ou STOP sur WhatsApp, lien de l'email). */
const REMINDER_ANSWERS = {
  ACTIVE: { text: "A accepté de recevoir vos rappels", tone: "ok" },
  DECLINED: { text: "Ne souhaite pas recevoir vos rappels", tone: "info" },
  STOPPED: { text: "Ne souhaite plus recevoir vos rappels", tone: "info" },
} as const;

const ADDED = { text: "Vous a ajouté à ses proches, pour vous envoyer ses rappels de factures", tone: "info" } as const;

/** Liste de la page « Notifications » : ce qui attend une réponse, puis du plus récent au plus ancien. */
export async function listInbox(deps: ServiceDeps, input: Input): Promise<{ readonly items: readonly InboxItem[]; readonly now: Date }> {
  const { now, dues, people, offers } = await collect(deps, input);

  const pending = offers.map(
    (o): InboxItem => ({
      id: `offre-${o.id}`,
      tone: "info",
      title: o.ownerName ?? "Un proche",
      text: `Partage ${o.services === 1 ? "1 service" : `${o.services} services`} avec vous : à vous d'accepter ou de refuser`,
      note: null,
      at: null,
      unread: true,
      target: { kind: "offer" },
      service: null,
    }),
  );
  const recent = dues.slice(0, INBOX_MAX);
  const accounts = new Map(
    await Promise.all([...new Set(recent.map((d) => d.follow.serviceAccountId))].map(async (id) => [id, await loadAccount(deps, id)] as const)),
  );
  const bills = recent.flatMap(({ news, follow, unread }): InboxItem[] => {
    const found = accounts.get(follow.serviceAccountId);
    if (!found) return [];
    return [
      {
        id: news.id,
        ...describeNews(news, follow, now),
        title: serviceName(follow, found.account, found.provider),
        note: follow.role === "viewer" ? sharedByLabel(follow.shared?.ownerName ?? null) : null,
        at: news.occurredAt,
        unread,
        target: { kind: "due", dueId: news.due.id },
        service: { category: found.provider.category, providerCode: found.provider.code },
      },
    ];
  });
  // Arrivées à la même vérification : ce qui reste à payer passe avant ce qui est réglé.
  const dated = [...people, ...bills]
    .sort((a, b) => b.at!.getTime() - a.at!.getTime() || Number(a.tone === "ok") - Number(b.tone === "ok"))
    .slice(0, INBOX_MAX);
  return { items: [...pending, ...dated], now };
}

/** La personne vient de voir la liste affichée à `upTo` : ce qui arrive après reste nouveau. */
export async function markInboxSeen(deps: ServiceDeps, input: { userId: string; upTo: Date }): Promise<void> {
  const now = deps.now();
  await deps.store.markInboxSeen(input.userId, input.upTo < now ? input.upTo : now);
}
