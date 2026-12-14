/**
 * Cas d'usage des services suivis (documentation/idéé.md, section 12.5) :
 * ajouter, vérifier sans enregistrer, actualiser, renommer / mettre en sourdine,
 * ne plus suivre, afficher le titulaire (bouton « œil »), résumé, historique.
 *
 * Autorisation : une personne n'agit que sur SES suivis (Follow). Un identifiant qui ne lui
 * appartient pas donne la même réponse qu'un identifiant inexistant (NotFoundError).
 *
 * Service partagé par un proche (rôle « viewer ») : LECTURE SEULE.
 * - requireFollow : modifier, supprimer, voir le nom complet du titulaire → refusé (ForbiddenError) ;
 * - requireReadableFollow : consulter, actualiser, régler SES alertes → permis.
 * Dans le doute, un nouveau cas d'usage prend requireFollow.
 */
import { track } from "../analytics";
import { DUE_STATUS_LABELS, type DueDisplayStatus, dueDisplayStatus } from "../due-display";
import { dayUtc, MANUAL_FREQUENCIES, MAX_RECURRING_DAY, type ManualFrequency } from "../engines/manual";
import { readSubscriptionState, type SubscriptionInfo } from "../engines/subscription";
import { isOpen, type LocalDue } from "../engines/types";
import { ConflictError, ForbiddenError, InvalidReferenceError, NotFoundError, ProviderFormatError, ProviderUnavailableError, ValidationError } from "../errors";
import { calendarDaysFrom, formatMonthYear } from "../format/date";
import { maskName } from "../format/name";
import { type FetchResult, isAutomatic, parseField, parseIdentifiers, type ProviderCategory, type ProviderDefinition } from "../providers/contract";
import { consume, enforce } from "../security";
import { reconcileViewer, reconcileViewersOf } from "./sharing";
import { FRESH_SYNC_MS, loadAccount, runManualSchedule, scanReminders, type SyncOutcome, syncAccount } from "./sync";
import {
  type AccountRecord,
  DEFAULT_LIMITS,
  DuplicateFollowError,
  type FollowOrigin,
  type FollowPatch,
  type FollowRecord,
  type ServiceDeps,
  type SyncStatus,
  type Via,
} from "./types";

const LABEL_MAX = 40;
const MAX_AMOUNT = 100_000_000; // 100 millions de FCFA : au-delà, c'est une faute de frappe

// ───────────────────────────── Outils ─────────────────────────────

export function cleanLabel(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new ValidationError("Nom du service invalide.", "label");
  const cleaned = value.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length > LABEL_MAX) throw new ValidationError(`Nom du service : ${LABEL_MAX} caractères au plus.`, "label");
  return cleaned === "" ? null : cleaned;
}

/** « AAAA-MM-JJ » → minuit UTC de ce jour, ou ValidationError. */
export function parseDay(value: unknown, field: string): Date {
  const match = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim()) : null;
  if (match) {
    const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = dayUtc(y, m, d);
    if (date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d) return date;
  }
  throw new ValidationError("Date invalide.", field);
}

/** CONSULTER : un service de la personne, ou partagé avec elle. Sinon, même réponse qu'un suivi inexistant. */
export async function requireReadableFollow(deps: ServiceDeps, userId: string, followId: string) {
  const follow = await deps.store.getFollow(followId);
  if (!follow || follow.userId !== userId) throw new NotFoundError(`suivi ${followId}`);
  const { account, provider } = await loadAccount(deps, follow.serviceAccountId);
  return { follow, account, provider };
}

/** Refuse toute action sur un service reçu en partage (lecture seule). */
export function assertOwn(follow: FollowRecord): void {
  if (follow.role === "owner") return;
  throw new ForbiddenError(
    `service partagé ${follow.id}, lecture seule`,
    `Ce service est à ${follow.shared?.ownerName ?? "un proche"} : vous pouvez le consulter, pas le modifier.`,
  );
}

/** AGIR : seulement sur un service à soi. */
export async function requireFollow(deps: ServiceDeps, userId: string, followId: string) {
  const found = await requireReadableFollow(deps, userId, followId);
  assertOwn(found.follow);
  return found;
}

const isFresh = (account: AccountRecord, now: Date) =>
  account.lastSyncStatus === "ok" &&
  account.lastSyncedAt !== null &&
  now.getTime() - account.lastSyncedAt.getTime() < FRESH_SYNC_MS;

function referenceKeyOf(deps: ServiceDeps, provider: ProviderDefinition, ids: Readonly<Record<string, string>>) {
  return deps.crypto.index(`reference:${provider.code}`, provider.referenceKey(ids));
}

// ───────────────────────────── Ajouter un service ─────────────────────────────

export type ScheduleInput = {
  readonly amount?: number | null;
  readonly frequency: ManualFrequency;
  /** « AAAA-MM-JJ » */
  readonly firstDueDate: string;
  readonly endsAt?: string | null;
};

export type AddServiceInput = {
  readonly userId: string;
  readonly providerCode: string;
  /** Champs du formulaire ou réponses au bot, non vérifiés. */
  readonly fields: Readonly<Record<string, unknown>>;
  readonly label?: string | null;
  readonly via: Via;
  /** Obligatoire pour une échéance manuelle. */
  readonly schedule?: ScheduleInput;
};

export type AddServiceResult = {
  readonly followId: string;
  readonly accountId: string;
  /** Le compteur était déjà suivi par quelqu'un d'autre : ses factures sont déjà connues. */
  readonly shared: boolean;
  readonly syncStatus: SyncStatus | "cached" | null;
  readonly openDues: number;
};

function validateSchedule(input: ScheduleInput | undefined, now: Date) {
  if (!input) throw new ValidationError("Indiquez la date de la prochaine échéance.", "firstDueDate");
  if (!(MANUAL_FREQUENCIES as readonly string[]).includes(input.frequency)) {
    throw new ValidationError("Fréquence invalide.", "frequency");
  }
  const amount = input.amount ?? null;
  if (amount !== null && (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_AMOUNT)) {
    throw new ValidationError("Montant invalide.", "amount");
  }
  const first = parseDay(input.firstDueDate, "firstDueDate");
  const daysAway = calendarDaysFrom(now, first, "UTC");
  if (daysAway < -60 || daysAway > 730) {
    throw new ValidationError("Choisissez une date entre il y a deux mois et dans deux ans.", "firstDueDate");
  }
  if (input.frequency !== "once" && first.getUTCDate() > MAX_RECURRING_DAY) {
    throw new ValidationError(
      `Pour une échéance qui revient, choisissez un jour entre le 1er et le ${MAX_RECURRING_DAY} (tous les mois en ont un).`,
      "firstDueDate",
    );
  }
  const endsAt = input.endsAt ? parseDay(input.endsAt, "endsAt") : null;
  if (endsAt && endsAt.getTime() < first.getTime()) {
    throw new ValidationError("La date de fin doit suivre la première échéance.", "endsAt");
  }
  return {
    amount,
    frequency: input.frequency,
    dayOfMonth: input.frequency === "once" ? null : first.getUTCDate(),
    nextDueDate: first,
    endsAt,
  };
}

async function follow(deps: ServiceDeps, userId: string, account: AccountRecord, label: string | null): Promise<FollowRecord> {
  // Un proche partageait déjà ce compteur avec elle : il devient le sien, sans doublon.
  const current = await deps.store.findFollowOf(userId, account.id);
  if (current?.role === "viewer") await deps.store.deleteFollow(current.id);
  try {
    const created = await deps.store.createFollow({ userId, serviceAccountId: account.id, label, role: "owner" }, deps.now());
    if (account.status === "PAUSED") await deps.store.updateAccount(account.id, { status: "ACTIVE" });
    return created;
  } catch (error) {
    if (error instanceof DuplicateFollowError) {
      throw new ConflictError("Vous suivez déjà ce service.", `suivi en double ${account.id}`);
    }
    throw error;
  }
}

export async function addService(deps: ServiceDeps, input: AddServiceInput): Promise<AddServiceResult> {
  const provider = deps.findProvider(input.providerCode);
  if (!provider) throw new ValidationError("Service inconnu.", "provider");
  const label = cleanLabel(input.label);
  const ids = parseIdentifiers(provider, input.fields);
  const now = deps.now();
  const schedule = isAutomatic(provider) ? null : validateSchedule(input.schedule, now);

  if (!(await deps.store.isProviderOpenTo(provider.code, input.userId))) {
    throw new ValidationError("Ce service n'est pas encore disponible.", "provider");
  }
  const limits = deps.limits ?? DEFAULT_LIMITS;
  if ((await deps.store.listFollows(input.userId)).length >= limits.maxServicesPerUser) {
    throw new ValidationError(`Vous suivez déjà ${limits.maxServicesPerUser} services, le maximum pour le moment.`);
  }

  const referenceKey = referenceKeyOf(deps, provider, ids);
  let result: AddServiceResult;

  if (!isAutomatic(provider)) {
    // Échéance manuelle : un compte à soi, jamais partagé (clé aléatoire).
    const account = await deps.store.createAccount({ providerCode: provider.code, referenceKey, identifiers: ids, status: "ACTIVE" }, now);
    await deps.store.createSchedule({ serviceAccountId: account.id, ...schedule! });
    const created = await follow(deps, input.userId, account, label);
    await runManualSchedule(deps, account.id);
    const openDues = (await deps.store.listDues(account.id)).filter((d) => isOpen(d.status)).length;
    result = { followId: created.id, accountId: account.id, shared: false, syncStatus: null, openDues };
  } else {
    const existing = await deps.store.findAccountByKey(provider.code, referenceKey);
    if (existing) {
      if ((await deps.store.findFollowOf(input.userId, existing.id))?.role === "owner") {
        throw new ConflictError("Vous suivez déjà ce service.", `suivi en double ${existing.id}`);
      }
      const created = await follow(deps, input.userId, existing, label);
      const outcome: SyncOutcome | null = isFresh(existing, now) ? null : await syncAccount(deps, { accountId: existing.id, trigger: "add" });
      const openDues = outcome?.openDues ?? (await deps.store.listDues(existing.id)).filter((d) => isOpen(d.status)).length;
      result = { followId: created.id, accountId: existing.id, shared: true, syncStatus: outcome?.status ?? "cached", openDues };
    } else {
      // Première vérification AVANT toute création : une référence inconnue n'enregistre rien.
      let fetched: FetchResult | Error;
      try {
        fetched = await provider.fetch(ids, deps.providerContext(provider.code));
      } catch (error) {
        if (error instanceof InvalidReferenceError) throw error;
        if (!(error instanceof ProviderUnavailableError || error instanceof ProviderFormatError)) throw error;
        // Fournisseur injoignable : le service est ajouté, la vérification se fera plus tard.
        fetched = error;
      }
      const account = await deps.store.createAccount({ providerCode: provider.code, referenceKey, identifiers: ids, status: "ACTIVE" }, now);
      const created = await follow(deps, input.userId, account, label);
      const outcome = await syncAccount(deps, { accountId: account.id, trigger: "add", prefetched: fetched });
      result = { followId: created.id, accountId: account.id, shared: false, syncStatus: outcome.status, openDues: outcome.openDues };
    }
  }

  // Proches qui reçoivent « tous les services » : celui-ci aussi.
  await reconcileViewersOf(deps, input.userId);
  await track(
    deps.analytics,
    "service.added",
    { provider: provider.code, kind: provider.kind, via: input.via, shared: result.shared, dues: result.openDues },
    { source: input.via, userId: input.userId, now },
  );
  return result;
}

// ───────────────────────────── Vérifier une référence sans l'enregistrer ─────────────────────────────

export type PreviewResult = {
  readonly holderNameMasked: string | null;
  readonly dues: ReadonlyArray<{ title: string | null; amount: number | null; balance: number | null; dueDate: Date | null }>;
  readonly total: number;
  /** Abonnement (famille SUBSCRIPTION) : date de fin, formule, état. */
  readonly subscription: SubscriptionInfo | null;
};

export async function previewService(
  deps: ServiceDeps,
  input: { userId: string; providerCode: string; fields: Readonly<Record<string, unknown>>; via: Via },
): Promise<PreviewResult> {
  const provider = deps.findProvider(input.providerCode);
  if (!provider || !isAutomatic(provider)) throw new ValidationError("Ce service ne se vérifie pas automatiquement.", "provider");
  const ids = parseIdentifiers(provider, input.fields);
  const now = deps.now();
  await enforce(deps.rateLimits, [["referencePreviewPerUserDay", input.userId]], now);

  let fetched: FetchResult;
  try {
    fetched = await provider.fetch(ids, deps.providerContext(provider.code));
  } catch (error) {
    const outcome = error instanceof InvalidReferenceError ? "invalid" : error instanceof ProviderUnavailableError ? "unavailable" : "format_error";
    await track(deps.analytics, "service.previewed", { provider: provider.code, outcome, dues: 0 }, { source: input.via, userId: input.userId, now });
    throw error;
  }
  await track(deps.analytics, "service.previewed", { provider: provider.code, outcome: "ok", dues: fetched.dues.length }, { source: input.via, userId: input.userId, now });
  return {
    holderNameMasked: fetched.holderName ? maskName(fetched.holderName) : null,
    dues: fetched.dues.map((d) => ({ title: d.title ?? null, amount: d.amount ?? null, balance: d.balance ?? null, dueDate: d.dueDate ?? null })),
    total: fetched.dues.reduce((sum, d) => sum + (d.balance ?? 0), 0),
    subscription: provider.kind === "SUBSCRIPTION" ? readSubscriptionState(fetched.state) : null,
  };
}

// ───────────────────────────── Actualiser ─────────────────────────────

export type RefreshResult = {
  readonly status: SyncStatus | "cached";
  readonly openDues: number;
  /** Message à montrer si la vérification n'a pas abouti. */
  readonly message: string | null;
};

export async function refreshAccount(
  deps: ServiceDeps,
  input: { userId: string; followId: string; via: Via },
): Promise<RefreshResult> {
  const { account, provider } = await requireReadableFollow(deps, input.userId, input.followId);
  if (!isAutomatic(provider)) throw new ValidationError("Ce service est suivi à la main : rien à actualiser.");
  const now = deps.now();
  let result: RefreshResult;
  if (isFresh(account, now)) {
    const openDues = (await deps.store.listDues(account.id)).filter((d) => isOpen(d.status)).length;
    result = { status: "cached", openDues, message: null };
  } else {
    await enforce(deps.rateLimits, [["manualRefreshPerAccount", account.id]], now);
    const outcome = await syncAccount(deps, { accountId: account.id, trigger: input.via === "web" ? "user_web" : "user_whatsapp" });
    result = { status: outcome.status, openDues: outcome.openDues, message: outcome.error?.userMessage ?? null };
  }
  await track(deps.analytics, "service.refreshed", { provider: provider.code, via: input.via, outcome: result.status }, { source: input.via, userId: input.userId, now });
  return result;
}

// ───────────────────────────── Actualisation à l'ouverture ─────────────────────────────

/** À l'ouverture de l'app (ou de « Mes factures » sur WhatsApp) : revérifier ce qui date de plus d'une heure. */
export const OPEN_REFRESH_AFTER_MS = 60 * 60_000;

/** Vérification datée de plus d'une heure, ou dernière vérification en échec. */
export function needsOpenRefresh(account: AccountRecord, now: Date): boolean {
  if (account.lastSyncStatus !== "ok" || !account.lastSyncedAt) return true;
  return now.getTime() - account.lastSyncedAt.getTime() >= OPEN_REFRESH_AFTER_MS;
}

/**
 * Revérifie chez le fournisseur les services de la personne qui en ont besoin (needsOpenRefresh),
 * l'un après l'autre. Politesse : au plus une fois par 10 minutes et par compte par ce biais
 * (des rechargements répétés n'appellent pas le fournisseur), distinct du bouton « Actualiser ».
 * Ne lève jamais pour un compte : fournisseur en panne ou base momentanément lente, la page garde
 * l'état connu et les autres comptes sont quand même vérifiés. `errors` : les erreurs rencontrées
 * (à journaliser par l'appelant).
 * `changed` : quelque chose a changé (échéance apparue, réglée… ou état de la vérification) → réafficher.
 */
export async function refreshStaleAccounts(
  deps: ServiceDeps,
  input: { userId: string; via: Via },
): Promise<{ checked: number; changed: boolean; errors: unknown[] }> {
  const now = deps.now();
  const seen = new Set<string>();
  const errors: unknown[] = [];
  let checked = 0;
  // Rattrapage : les services partagés par des proches sont remis d'accord avec leur choix actuel.
  let { changed } = await reconcileViewer(deps, input.userId);
  const follows = [...(await deps.store.listFollows(input.userId)), ...(await deps.store.listSharedFollows(input.userId))];
  // Une fois par heure, les échéances et rappels du jour sont préparés ici aussi (mêmes tâches que le travail
  // planifié, dédupliquées en base) : la cloche est à jour même si celui-ci est en retard ou arrêté.
  const prepare = (await consume(deps.rateLimits, "openRemindersPerUser", input.userId, now)).allowed;
  for (const follow of follows) {
    if (seen.has(follow.serviceAccountId)) continue;
    seen.add(follow.serviceAccountId);
    try {
      const { account, provider } = await loadAccount(deps, follow.serviceAccountId);
      if (isAutomatic(provider) && needsOpenRefresh(account, now) && (await consume(deps.rateLimits, "openRefreshPerAccount", account.id, now)).allowed) {
        const outcome = await syncAccount(deps, { accountId: account.id, trigger: input.via === "web" ? "open_web" : "open_whatsapp" });
        checked += 1;
        if (outcome.eventsCreated > 0 || outcome.status !== account.lastSyncStatus) changed = true;
      }
      if (prepare) {
        const created = isAutomatic(provider) ? 0 : (await runManualSchedule(deps, account.id)).created;
        if (created + (await scanReminders(deps, account.id)).eventsCreated > 0) changed = true;
      }
    } catch (error) {
      errors.push(error);
    }
  }
  return { checked, changed, errors };
}

// ───────────────────────────── Renommer, sourdine, ne plus suivre ─────────────────────────────

export async function updateFollow(
  deps: ServiceDeps,
  input: {
    userId: string;
    followId: string;
    label?: string | null;
    /** Catégorie d'une « Autre échéance » ; vide : aucune. */
    category?: string | null;
    muted?: boolean;
    /** Cases « Nouvelle facture disponible » et « Rappel avant la date ». */
    notifyNew?: boolean;
    notifyReminders?: boolean;
    via: Via;
  },
): Promise<FollowRecord> {
  const { follow: current, account, provider } = await requireReadableFollow(deps, input.userId, input.followId);
  // Service partagé : on règle ses propres alertes, pas le nom choisi par l'autre personne.
  if (input.label !== undefined || input.category !== undefined) assertOwn(current);
  const patch: FollowPatch = {};
  if (input.label !== undefined) patch.label = cleanLabel(input.label);
  if (input.muted !== undefined) patch.muted = Boolean(input.muted);
  if (input.notifyNew !== undefined) patch.notifyNew = Boolean(input.notifyNew);
  if (input.notifyReminders !== undefined) patch.notifyReminders = Boolean(input.notifyReminders);
  if (input.category !== undefined) {
    const field = categoryField(provider);
    if (!field) throw new ValidationError("Ce service n'a pas de catégorie à choisir.", "category");
    const category = parseField(field, input.category ?? "");
    // Compte manuel : à cette personne seule (clé aléatoire), personne d'autre ne voit sa catégorie changer.
    const others = Object.fromEntries(Object.entries(account.identifiers).filter(([key]) => key !== field.key));
    await deps.store.updateAccount(account.id, { identifiers: category === null ? others : { ...others, [field.key]: category } });
  }
  const updated = await deps.store.updateFollow(current.id, patch);
  await track(
    deps.analytics,
    "service.updated",
    { provider: provider.code, renamed: input.label !== undefined, muted: input.muted ?? null },
    { source: input.via, userId: input.userId, now: deps.now() },
  );
  return updated;
}

export async function unfollowService(deps: ServiceDeps, input: { userId: string; followId: string; via: Via }): Promise<void> {
  const { follow: current, account, provider } = await requireFollow(deps, input.userId, input.followId);
  const viewers = (await deps.store.listSharesGiven(input.userId)).filter((s) => s.status === "accepted").map((s) => s.viewerId);
  // Les proches qui voyaient ce service le perdent en même temps (sourceFollowId, en cascade)…
  await deps.store.deleteFollow(current.id);
  // … sauf si quelqu'un d'autre le partage aussi avec eux. Et un proche le partage peut-être avec elle.
  for (const viewerId of new Set([...viewers, input.userId])) await reconcileViewer(deps, viewerId);
  // Plus personne ne suit ce compte : on cesse de le synchroniser (les données restent).
  const lastFollower = (await deps.store.countFollowers(account.id)) === 0;
  if (lastFollower) await deps.store.updateAccount(account.id, { status: "PAUSED" });
  await track(deps.analytics, "service.removed", { provider: provider.code, via: input.via, lastFollower }, { source: input.via, userId: input.userId, now: deps.now() });
}

// ───────────────────────────── Titulaire (bouton « œil ») ─────────────────────────────

/** Nom complet du titulaire, seulement pour une personne qui suit elle-même ce compte (pas en partage). */
export async function revealHolderName(deps: ServiceDeps, input: { userId: string; followId: string; via: Via }): Promise<string | null> {
  const { account, provider } = await requireFollow(deps, input.userId, input.followId);
  await track(deps.analytics, "service.holder_revealed", { provider: provider.code }, { source: input.via, userId: input.userId, now: deps.now() });
  return account.holderName;
}

// ───────────────────────────── Résumé et historique ─────────────────────────────

export type DueView = {
  readonly id: string;
  readonly title: string | null;
  readonly amount: number | null;
  readonly balance: number | null;
  readonly dueDate: Date | null;
  readonly status: LocalDue["status"];
  readonly display: DueDisplayStatus;
  readonly displayLabel: string;
  readonly settledAt: Date | null;
  readonly settledBy: LocalDue["settledBy"];
};

export type ServiceView = {
  readonly followId: string;
  /** Service d'un proche, en lecture seule ; null : service à soi. */
  readonly shared: FollowOrigin | null;
  readonly accountId: string;
  readonly providerCode: string;
  /** « SBEE – Électricité », « Loyer » ; la catégorie choisie pour une « Autre échéance ». */
  readonly providerLabel: string;
  /** Le même, en court : « SBEE ». Filtres de « Mes services ». */
  readonly typeLabel: string;
  /** Catégorie d'une « Autre échéance » (null : aucune) ; undefined : ce service n'en a pas à choisir. */
  readonly customCategory: string | null | undefined;
  readonly icon: string;
  readonly category: ProviderCategory;
  readonly kind: ProviderDefinition["kind"];
  /** Nom choisi, sinon nom de l'échéance manuelle, sinon nom court du fournisseur. */
  readonly name: string;
  /** Référence abonné (services automatiques), à afficher avec un bouton « Copier ». */
  readonly reference: string | null;
  /** Nom de cette référence chez le fournisseur : « Référence abonné », « Code de réabonnement ». */
  readonly referenceLabel: string;
  readonly holderNameMasked: string | null;
  readonly muted: boolean;
  /** Cases du service : « Nouvelle facture disponible », « Rappel avant la date ». */
  readonly notifyNew: boolean;
  readonly notifyReminders: boolean;
  /** Abonnement (famille SUBSCRIPTION) : date de fin, formule, état ; null sinon. */
  readonly subscription: SubscriptionInfo | null;
  readonly lastSyncedAt: Date | null;
  readonly providerUnavailable: boolean;
  readonly paymentUrl: string | null;
  readonly openDues: readonly DueView[];
  readonly amountDue: number;
};

const byDueDate = (a: DueView, b: DueView) => (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity);

/** Nom d'un service : celui choisi, sinon celui de l'échéance manuelle, sinon le nom court du fournisseur. */
export const serviceName = (
  follow: Pick<FollowRecord, "label">,
  account: Pick<AccountRecord, "identifiers">,
  provider: Pick<ProviderDefinition, "shortLabel">,
): string => follow.label ?? account.identifiers.name ?? provider.shortLabel;

/** Champ « Catégorie » d'un service saisi à la main, s'il en a un. */
const categoryField = (provider: Pick<ProviderDefinition, "fields">) => provider.fields.find((f) => f.key === "category");

/** Ce qu'est ce service : sa catégorie si la personne en a donné une, sinon son fournisseur. */
export const serviceType = (account: Pick<AccountRecord, "identifiers">, provider: Pick<ProviderDefinition, "label" | "fields">): string =>
  (categoryField(provider) && account.identifiers.category) || provider.label;

/** Échéance saisie à la main : toujours le nom ACTUEL du service, même renommé depuis sa création. */
export const dueTitle = (due: Pick<LocalDue, "type" | "title" | "dueDate">, name: string): string | null =>
  due.type === "MANUAL" && due.dueDate ? `${name} – ${formatMonthYear(due.dueDate, "UTC")}` : due.title;

export function dueView(due: LocalDue, now: Date, providerUnavailable: boolean, name: string): DueView {
  const display = dueDisplayStatus({ status: due.status, dueDate: due.dueDate }, now, { providerUnavailable });
  return {
    id: due.id,
    title: dueTitle(due, name),
    amount: due.amount,
    balance: due.balance,
    dueDate: due.dueDate,
    status: due.status,
    display,
    displayLabel: DUE_STATUS_LABELS[display],
    settledAt: due.settledAt,
    settledBy: due.settledBy,
  };
}

export function serviceView(follow: FollowRecord, account: AccountRecord, provider: ProviderDefinition, dues: readonly LocalDue[], now: Date): ServiceView {
  const providerUnavailable = account.lastSyncStatus === "unavailable" || account.lastSyncStatus === "format_error";
  const name = serviceName(follow, account, provider);
  const openDues = dues.filter((d) => isOpen(d.status)).map((d) => dueView(d, now, providerUnavailable, name)).sort(byDueDate);
  const type = serviceType(account, provider);
  return {
    followId: follow.id,
    shared: follow.shared,
    accountId: account.id,
    providerCode: provider.code,
    providerLabel: type,
    typeLabel: type === provider.label ? provider.shortLabel : type,
    customCategory: categoryField(provider) ? (account.identifiers.category ?? null) : undefined,
    icon: provider.icon,
    category: provider.category,
    kind: provider.kind,
    name,
    reference: isAutomatic(provider) ? (account.identifiers.reference ?? null) : null,
    referenceLabel: provider.fields.find((f) => f.key === "reference")?.label ?? "Référence abonné",
    holderNameMasked: account.holderName ? maskName(account.holderName) : null,
    muted: follow.muted,
    notifyNew: follow.notifyNew,
    notifyReminders: follow.notifyReminders,
    subscription: provider.kind === "SUBSCRIPTION" ? readSubscriptionState(account.state) : null,
    lastSyncedAt: account.lastSyncedAt,
    providerUnavailable,
    paymentUrl: provider.paymentLink?.(account.identifiers) ?? null,
    openDues,
    amountDue: openDues.reduce((sum, d) => sum + (d.balance ?? 0), 0),
  };
}

export type Summary = {
  /** Services à soi : eux seuls comptent dans les totaux. */
  readonly services: readonly ServiceView[];
  /** Services partagés par des proches, en lecture seule. */
  readonly shared: readonly ServiceView[];
  readonly openDues: number;
  readonly amountDue: number;
};

export async function getSummary(deps: ServiceDeps, input: { userId: string; via: Via }): Promise<Summary> {
  const now = deps.now();
  const viewsOf = async (follows: readonly FollowRecord[]) => {
    const views: ServiceView[] = [];
    for (const f of follows) {
      const { account, provider } = await loadAccount(deps, f.serviceAccountId);
      views.push(serviceView(f, account, provider, await deps.store.listDues(account.id), now));
    }
    return views;
  };
  const services = await viewsOf(await deps.store.listFollows(input.userId));
  const shared = await viewsOf(await deps.store.listSharedFollows(input.userId));
  const openDues = services.reduce((n, s) => n + s.openDues.length, 0);
  const amountDue = services.reduce((n, s) => n + s.amountDue, 0);
  await track(deps.analytics, "summary.viewed", { via: input.via, services: services.length, openDues }, { source: input.via, userId: input.userId, now });
  return { services, shared, openDues, amountDue };
}

export type ServiceHistory = {
  readonly service: ServiceView;
  /** Échéances réglées, de la plus récente à la plus ancienne. */
  readonly history: readonly DueView[];
  /** Moyenne des montants des 6 dernières échéances (FCFA), ou null. */
  readonly averageAmount: number | null;
};

export async function getServiceHistory(deps: ServiceDeps, input: { userId: string; followId: string }): Promise<ServiceHistory> {
  const { follow: f, account, provider } = await requireReadableFollow(deps, input.userId, input.followId);
  const now = deps.now();
  const dues = await deps.store.listDues(account.id);
  const service = serviceView(f, account, provider, dues, now);
  const when = (d: LocalDue) => (d.periodStart ?? d.dueDate ?? d.firstSeenAt).getTime();
  const history = dues
    .filter((d) => !isOpen(d.status))
    .sort((a, b) => when(b) - when(a))
    .map((d) => dueView(d, now, false, service.name));
  const recent = [...dues].sort((a, b) => when(b) - when(a)).slice(0, 6).flatMap((d) => (d.amount === null ? [] : [d.amount]));
  const averageAmount = recent.length > 0 ? Math.round(recent.reduce((a, b) => a + b, 0) / recent.length) : null;
  return { service, history, averageAmount };
}
