/**
 * Conversation avec le bot (documentation/idéé.md, section 11.4 ; pipeline, étape 8, partie 1).
 *
 * Un message entre, des réponses sortent. Le bot utilise EXACTEMENT les mêmes cas d'usage que le
 * site (src/core/use-cases) : mêmes règles, mêmes limites, mêmes messages d'erreur.
 *
 * - Inscription : un numéro inconnu qui écrit reçoit la présentation et [J'accepte] ; le compte
 *   est créé au clic (le numéro est prouvé : c'est lui qui écrit), puis le prénom, puis le
 *   premier service.
 * - Mémoire : l'étape en cours (ex. « ajout d'un service, 2e question ») est gardée 30 minutes
 *   après le dernier message ; au-delà, on repart du menu.
 * - Sécurité : chaque identifiant reçu d'un bouton (service, échéance) est revérifié par le cas
 *   d'usage (il doit appartenir au compte du numéro qui écrit). Aucune référence complète d'un
 *   tiers n'est affichée.
 */
import { track } from "../analytics";
import { DUE_STATUS_EMOJI } from "../due-display";
import { MANUAL_FREQUENCIES, type ManualFrequency } from "../engines/manual";
import {
  AuthError,
  InvalidReferenceError,
  isDomainError,
  NotFoundError,
  ProviderFormatError,
  ProviderUnavailableError,
  ValidationError,
} from "../errors";
import { formatDayMonth, formatDueHint, formatFcfa, formatFullDate, localParts, parseAmount } from "../format";
import { isAllowedPhoneCountry, type E164 } from "../format/phone";
import { isAutomatic, parseField, parseIdentifiers, type ProviderDefinition } from "../providers/contract";
import {
  addService,
  createPaymentLink,
  getSummary,
  loadAccount,
  markDuePaid,
  previewService,
  refreshAccount,
  refreshStaleAccounts,
  serviceView,
  type ServiceView,
  sharedByLabel,
} from "../use-cases";
import { ACCOUNT_FREE_TEXT_STATES, accountChoice, accountFlow, accountMain, type AccountStep, shareOfferReplies } from "./account-flows";
import { BACK_BUTTONS, done, list, menuReply, type Step, text, type Turn, withButtons } from "./replies";
import { isCancel, MAIN_IDS, type MainIntent, mainIntentOf, normalizeText } from "./router";
import { sharedDigest, sharedDigestText } from "../shared-digest";
import { CALENDAR_CHOICE, calendarReplies } from "./calendar";
import { BOT_COPY, FREQUENCY_LABELS } from "./texts";
import type { BotDeps, BotDraft, BotInput, BotReply, BotState } from "./types";

/** L'étape en cours est oubliée 30 minutes après le dernier message. */
export const BOT_SESSION_TTL_MS = 30 * 60_000;
/** Fenêtre de service de WhatsApp : réponses libres (et gratuites) pendant 24 h après un message du client. */
export const SERVICE_WINDOW_MS = 24 * 3600_000;
const ID = "([A-Za-z0-9_-]{1,64})";
const CHOICE = {
  accept: "bot:cgu:oui",
  decline: "bot:cgu:non",
  skipName: "bot:nom:passer",
  yes: "bot:add:oui",
  no: "bot:add:non",
  skip: "bot:add:passer",
  suggestion: (index: number) => `bot:add:s:${index}`,
  provider: (code: string) => `bot:add:p:${code}`,
  frequency: (f: ManualFrequency) => `bot:add:f:${f}`,
  pay: (followId: string) => `bot:pay:${followId}`,
  paid: (dueId: string) => `bot:paid:${dueId}`,
  paidOk: (dueId: string) => `bot:paid:ok:${dueId}`,
} as const;
const PROVIDER_CHOICE = /^bot:add:p:([A-Z0-9_]{2,20})$/;
const SUGGESTION_CHOICE = /^bot:add:s:([0-8])$/;
const FREQUENCY_CHOICE = /^bot:add:f:([a-z]{4,10})$/;
const PAY_CHOICE = new RegExp(`^bot:pay:${ID}$`);
const PAID_OK_CHOICE = new RegExp(`^bot:paid:ok:${ID}$`);
const PAID_CHOICE = new RegExp(`^bot:paid:${ID}$`);

/** Étapes où le bot attend un texte libre. */
const FREE_TEXT_STATES: ReadonlySet<BotState> = new Set<BotState>(["add:field", "add:label", "add:amount", "add:date", ...ACCOUNT_FREE_TEXT_STATES]);

/** Traite un message et renvoie les réponses à envoyer, dans l'ordre. */
export async function handleBotMessage(
  deps: BotDeps,
  input: { phone: string; phoneHash: string; message: BotInput },
): Promise<BotReply[]> {
  const now = deps.now();
  const stored = await deps.sessions.get(input.phoneHash);
  const live = stored && stored.expiresAt.getTime() > now.getTime() ? stored : null;
  // Conversation confiée à un conseiller : le bot se tait (au plus 48 h, ou jusqu'à ce que le
  // back-office rende la main). Les messages restent enregistrés pour le conseiller. Seul « menu »
  // rappelle le bot : la personne n'est jamais privée de ses factures en attendant une réponse.
  if (live?.mode === "human" && !asksForMenu(input.message)) {
    await deps.sessions.openWindow(input.phoneHash, new Date(now.getTime() + SERVICE_WINDOW_MS));
    return [];
  }

  const turn: Turn = {
    deps,
    phone: input.phone,
    phoneHash: input.phoneHash,
    input: input.message,
    now,
    state: live?.state ?? "idle",
    draft: live?.draft ?? {},
    user: await deps.users.findByPhone(input.phone),
  };

  let result: AccountStep;
  try {
    result = await step(turn);
  } catch (error) {
    if (!isDomainError(error)) throw error;
    result = done([text(error.userMessage), menuReply()]);
  }
  // Compte supprimé : rien n'est gardé de la conversation.
  if (result.forget) return result.replies;
  await deps.sessions.save(
    input.phoneHash,
    { state: result.state, draft: result.state === "idle" ? {} : (result.draft ?? turn.draft), expiresAt: new Date(now.getTime() + BOT_SESSION_TTL_MS) },
    new Date(now.getTime() + SERVICE_WINDOW_MS),
  );
  if (result.handOverUntil) await deps.sessions.handOver(input.phoneHash, result.handOverUntil);
  return result.replies;
}

/** « menu », écrit seul ou choisi dans la liste. */
function asksForMenu(input: BotInput): boolean {
  return input.kind === "choice" ? input.id === MAIN_IDS.menu : normalizeText(input.text) === "menu";
}

async function step(t: Turn): Promise<AccountStep> {
  if (!t.user) return signupStep(t);
  if (!t.user.active) return done([text(BOT_COPY.blocked)]);
  const userId = t.user.id;

  if (t.state === "signup:name") return nameStep(t, userId);
  if (t.state === "terms" || !(await t.deps.users.hasAcceptedTerms(userId))) return termsStep(t, userId);

  const main = mainIntentOf(t.input);
  const inFlow = t.state !== "idle";
  // Quand le bot attend un texte libre (nom, référence, montant, date), le texte est une réponse
  // (« Maison du site » n'ouvre pas le site) : seuls un bouton du menu ou « menu » / « annuler »
  // interrompent. Ailleurs (choix dans une liste, oui/non), les mots-clés restent actifs.
  if (main && (!FREE_TEXT_STATES.has(t.state) || main.via === "button" || isCancel(t.input))) {
    await track(t.deps.services.analytics, "bot.intent", { intent: main.intent, via: main.via }, { source: "whatsapp", userId, now: t.now });
    return runMain(t, userId, main.intent);
  }
  if (t.input.kind === "choice") {
    const chosen = (await choiceStep(t, userId)) ?? (await accountChoice(t, userId));
    if (chosen) return chosen;
  }
  if (inFlow) return (await accountFlow(t, userId)) ?? flowStep(t, userId);

  await track(
    t.deps.services.analytics,
    "bot.not_understood",
    { length: t.input.kind === "text" ? t.input.text.length : 0 },
    { source: "whatsapp", userId, now: t.now },
  );
  return done([text(BOT_COPY.notUnderstood), menuReply()]);
}

// ───────────────────────────── Inscription et conditions ─────────────────────────────

async function signupStep(t: Turn): Promise<Step> {
  const termsButtons = [
    { id: CHOICE.accept, title: BOT_COPY.acceptButton },
    { id: CHOICE.decline, title: BOT_COPY.declineButton },
  ];
  if (t.input.kind === "choice" && t.input.id === CHOICE.decline) return done([text(BOT_COPY.declined)]);
  if (t.input.kind === "choice" && t.input.id === CHOICE.accept) {
    // Même règle que les proches : seulement les pays ouverts (anti-fraude, coûts d'envoi).
    if (!isAllowedPhoneCountry(t.phone as E164, t.deps.services.allowedCallingCodes)) {
      return done([text("Kpoda n'est pas encore disponible dans votre pays. Merci de votre intérêt 🙏")]);
    }
    let account: { userId: string; created: boolean };
    try {
      account = await t.deps.users.createFromWhatsApp(t.phone);
    } catch (error) {
      if (error instanceof AuthError && error.reason === "signups_closed") return done([text(error.userMessage)]);
      throw error;
    }
    const { userId, created } = account;
    await t.deps.users.acceptTerms(userId);
    if (created) {
      await track(t.deps.services.analytics, "user.signed_up", { channel: "whatsapp", method: "whatsapp" }, { source: "whatsapp", userId, now: t.now });
    }
    return { replies: withButtons(BOT_COPY.accountCreated, [{ id: CHOICE.skipName, title: BOT_COPY.skipName }]), state: "signup:name" };
  }
  return { replies: withButtons(BOT_COPY.welcome(t.deps.appUrl), termsButtons), state: "signup:terms" };
}

async function termsStep(t: Turn, userId: string): Promise<Step> {
  if (t.input.kind === "choice" && t.input.id === CHOICE.accept) {
    await t.deps.users.acceptTerms(userId);
    return done([menuReply(BOT_COPY.greeting(t.user?.displayName ?? null))]);
  }
  if (t.input.kind === "choice" && t.input.id === CHOICE.decline) return done([text(BOT_COPY.declined)]);
  return {
    replies: withButtons(BOT_COPY.termsAgain(t.deps.appUrl), [
      { id: CHOICE.accept, title: BOT_COPY.acceptButton },
      { id: CHOICE.decline, title: BOT_COPY.declineButton },
    ]),
    state: "terms",
  };
}

async function nameStep(t: Turn, userId: string): Promise<Step> {
  const main = mainIntentOf(t.input);
  if (main?.via === "button") return runMain(t, userId, main.intent);
  let name: string | null = null;
  const skipped =
    (t.input.kind === "choice" && t.input.id === CHOICE.skipName) || (t.input.kind === "text" && normalizeText(t.input.text) === "passer");
  if (!skipped) {
    if (t.input.kind !== "text") return { replies: [text(BOT_COPY.accountCreated)], state: "signup:name" };
    try {
      await t.deps.users.setDisplayName(userId, t.input.text);
    } catch (error) {
      if (error instanceof ValidationError) return { replies: [text(error.userMessage)], state: "signup:name" };
      throw error;
    }
    name = (await t.deps.users.findByPhone(t.phone))?.displayName ?? null;
  }
  const next = await startAdd(t, userId);
  return { ...next, replies: [text(BOT_COPY.nameSaved(name)), ...next.replies] };
}

// ───────────────────────────── Menu principal ─────────────────────────────

async function runMain(t: Turn, userId: string, intent: MainIntent): Promise<AccountStep> {
  switch (intent) {
    case "menu":
      return done([menuReply(BOT_COPY.greeting(t.user?.displayName ?? null)), ...(await shareOfferReplies(t, userId))]);
    case "bills":
      return done([...(await billsReplies(t, userId, { refresh: true })), ...(await shareOfferReplies(t, userId))]);
    case "calendar":
      return done(await calendarReplies(t, userId));
    case "refresh":
      return done(await refreshReplies(t, userId));
    case "add":
      return startAdd(t, userId);
    case "pay":
      return done(await payReplies(t, userId));
    case "paid":
      return done(await paidListReplies(t, userId));
    case "site":
      return done([text(BOT_COPY.siteLink(await t.deps.siteLink(userId)))]);
    case "help":
      return done([text(BOT_COPY.help), menuReply()]);
    case "contacts":
    case "settings":
    case "data":
    case "support":
      return accountMain(t, userId, intent);
  }
}

/** Choix d'une ligne ou d'un bouton propre à un parcours (service à payer, échéance réglée…). */
async function choiceStep(t: Turn, userId: string): Promise<Step | null> {
  if (t.input.kind !== "choice") return null;
  const id = t.input.id;
  let m: RegExpExecArray | null;
  if ((m = PROVIDER_CHOICE.exec(id))) return chooseProvider(t, userId, m[1]!);
  if ((m = PAY_CHOICE.exec(id))) return done(await payLinkReplies(t, userId, m[1]!));
  if ((m = CALENDAR_CHOICE.exec(id))) return done(await calendarReplies(t, userId, m[1]!));
  if ((m = PAID_OK_CHOICE.exec(id))) return done(await markPaidReplies(t, userId, m[1]!));
  if ((m = PAID_CHOICE.exec(id))) return done(await confirmPaidReplies(t, userId, m[1]!));
  return null;
}

// ───────────────────────────── Mes factures ─────────────────────────────

/**
 * Services du compte, sans compter une consultation (statistiques) : pour Payer et « J'ai payé ».
 * `shared` : aussi ceux partagés par des proches (on peut les payer, jamais les déclarer payés).
 */
async function loadServices(t: Turn, userId: string, options: { shared?: boolean } = {}): Promise<ServiceView[]> {
  const deps = t.deps.services;
  const views: ServiceView[] = [];
  const follows = [...(await deps.store.listFollows(userId)), ...(options.shared ? await deps.store.listSharedFollows(userId) : [])];
  for (const follow of follows) {
    const { account, provider } = await loadAccount(deps, follow.serviceAccountId);
    views.push(serviceView(follow, account, provider, await deps.store.listDues(account.id), t.now));
  }
  return views;
}

function serviceLine(s: ServiceView, now: Date): string {
  const first = s.openDues[0];
  let line: string;
  if (!first) {
    line = s.subscription
      ? `${s.icon} *${s.name}* : abonnement jusqu'au ${formatDayMonth(s.subscription.expiresAt)}`
      : `${s.icon} *${s.name}* : ${BOT_COPY.nothingToPay}`;
  } else {
    const hint = first.dueDate ? formatDueHint(first.dueDate, now) : first.displayLabel.toLowerCase();
    const count = s.openDues.length > 1 ? ` (${s.openDues.length} factures)` : "";
    line = `${s.icon} *${s.name}* : ${formatFcfa(s.amountDue)}${count} · ${DUE_STATUS_EMOJI[first.display]} ${hint}`;
  }
  return s.providerUnavailable ? `${line} (vérification en attente)` : line;
}

/** « Partagé par Awa (lecture seule) », puis ses services. */
function sharedBlocks(shared: readonly ServiceView[], now: Date): string[] {
  const groups = new Map<string, ServiceView[]>();
  for (const s of shared) {
    const key = s.shared?.shareId ?? "";
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.values()].map((views) => [BOT_COPY.sharedTitle(views[0]!.shared?.ownerName ?? null), ...views.map((s) => serviceLine(s, now))].join("\n"));
}

async function billsReplies(t: Turn, userId: string, options: { refresh?: boolean } = {}): Promise<BotReply[]> {
  // « Mes factures » : ce qui date de plus d'une heure est revérifié d'abord (comme à l'ouverture du site).
  if (options.refresh) await refreshStaleAccounts(t.deps.services, { userId, via: "whatsapp" });
  const summary = await getSummary(t.deps.services, { userId, via: "whatsapp" });
  const shared = sharedBlocks(summary.shared, t.now);
  if (summary.services.length === 0 && shared.length === 0) {
    return withButtons(BOT_COPY.noServices, [
      { id: MAIN_IDS.add, title: "➕ Ajouter" },
      { id: MAIN_IDS.menu, title: BOT_COPY.menu },
    ]);
  }
  const lines = summary.services.map((s) => serviceLine(s, t.now));
  const footer = summary.amountDue > 0 ? BOT_COPY.total(formatFcfa(summary.amountDue)) : BOT_COPY.allPaid;
  // « Chez vos proches » : sous le total, une ligne par personne (le détail suit plus bas).
  const digest = lines.length > 0 ? sharedDigestText(sharedDigest(summary.shared)) : null;
  const body = [
    BOT_COPY.billsTitle(t.user?.displayName ?? null),
    // Le total ne compte que ses propres services.
    ...(lines.length > 0 ? [`${lines.join("\n")}\n─────────\n${footer}`] : []),
    ...(digest ? [digest] : []),
    ...shared,
  ].join("\n\n");
  return withButtons(
    body,
    summary.amountDue > 0 || summary.shared.some((s) => s.amountDue > 0 && s.paymentUrl)
      ? [
          { id: MAIN_IDS.pay, title: "💳 Payer" },
          { id: MAIN_IDS.refresh, title: "🔄 Actualiser" },
          { id: MAIN_IDS.menu, title: BOT_COPY.menu },
        ]
      : [
          { id: MAIN_IDS.add, title: "➕ Ajouter" },
          { id: MAIN_IDS.refresh, title: "🔄 Actualiser" },
          { id: MAIN_IDS.menu, title: BOT_COPY.menu },
        ],
  );
}

// ───────────────────────────── Actualiser ─────────────────────────────

async function refreshReplies(t: Turn, userId: string): Promise<BotReply[]> {
  const deps = t.deps.services;
  const problems: string[] = [];
  let checked = 0;
  for (const follow of [...(await deps.store.listFollows(userId)), ...(await deps.store.listSharedFollows(userId))]) {
    const { provider } = await loadAccount(deps, follow.serviceAccountId);
    if (!isAutomatic(provider)) continue;
    checked += 1;
    const name = follow.label ?? provider.shortLabel;
    try {
      const result = await refreshAccount(deps, { userId, followId: follow.id, via: "whatsapp" });
      if (result.message) problems.push(BOT_COPY.refreshProblem(name, result.message));
    } catch (error) {
      if (!isDomainError(error)) throw error;
      problems.push(BOT_COPY.refreshProblem(name, error.userMessage));
    }
  }
  const head = checked === 0 ? BOT_COPY.refreshNothing : [BOT_COPY.refreshed, ...problems].join("\n");
  return [text(head), ...(await billsReplies(t, userId))];
}

// ───────────────────────────── Ajouter un service ─────────────────────────────

async function openProviders(t: Turn, userId: string): Promise<ProviderDefinition[]> {
  const open: ProviderDefinition[] = [];
  for (const provider of t.deps.providers()) {
    if (await t.deps.services.store.isProviderOpenTo(provider.code, userId)) open.push(provider);
  }
  return open;
}

async function startAdd(t: Turn, userId: string): Promise<Step> {
  const providers = (await openProviders(t, userId)).slice(0, 10);
  const rows = providers.map((p) => ({
    id: CHOICE.provider(p.code),
    title: `${p.icon} ${p.shortLabel}`,
    description: isAutomatic(p) ? "Suivi automatique" : "Vous indiquez le montant et la date",
  }));
  return { replies: [list(BOT_COPY.chooseProvider, BOT_COPY.chooseButton, rows)], state: "add:provider", draft: {} };
}

function askField(provider: ProviderDefinition, index: number): BotReply {
  const field = provider.fields[index]!;
  if (field.suggestions) {
    const rows = field.suggestions.slice(0, 9).map((title, i) => ({ id: CHOICE.suggestion(i), title }));
    return list(field.botQuestion, BOT_COPY.chooseButton, field.optional ? [...rows, { id: CHOICE.skip, title: BOT_COPY.skip }] : rows);
  }
  return text(field.example ? `${field.botQuestion}\n${BOT_COPY.exampleHint(field.example)}` : field.botQuestion);
}

async function chooseProvider(t: Turn, userId: string, code: string): Promise<Step> {
  const provider = (await openProviders(t, userId)).find((p) => p.code === code);
  if (!provider) return startAdd(t, userId);
  return { replies: [askField(provider, 0)], state: "add:field", draft: { providerCode: provider.code, fields: {}, fieldIndex: 0 } };
}

function draftProvider(t: Turn): ProviderDefinition | null {
  return t.draft.providerCode ? (t.deps.services.findProvider(t.draft.providerCode) ?? null) : null;
}

const YES = /^(oui|o|ok|yes|d accord|daccord|c est ca|exact)$/;
const NO = /^(non|n|no|pas moi|ce n est pas moi)$/;

async function flowStep(t: Turn, userId: string): Promise<Step> {
  if (t.state === "add:provider") {
    if (t.input.kind === "text") {
      const wanted = normalizeText(t.input.text);
      const match = (await openProviders(t, userId)).find(
        (p) => normalizeText(p.shortLabel) === wanted || p.code.toLowerCase() === wanted,
      );
      if (match) return chooseProvider(t, userId, match.code);
    }
    return startAdd(t, userId);
  }

  const provider = draftProvider(t);
  if (!provider) return startAdd(t, userId);
  const answer = t.input.kind === "text" ? t.input.text.trim().slice(0, 200) : null;
  const choice = t.input.kind === "choice" ? t.input.id : null;
  const normalized = answer === null ? "" : normalizeText(answer);

  switch (t.state) {
    case "add:field": {
      const index = t.draft.fieldIndex ?? 0;
      const field = provider.fields[index]!;
      const picked = SUGGESTION_CHOICE.exec(choice ?? "")?.[1];
      const skipped = field.optional === true && (choice === CHOICE.skip || normalized === "passer");
      const value = skipped ? "" : (answer || (picked === undefined ? undefined : field.suggestions?.[Number(picked)]));
      if (value === undefined) return { replies: [askField(provider, index)], state: "add:field" };
      const fields = { ...t.draft.fields, [field.key]: value };
      if (index + 1 < provider.fields.length) {
        try {
          parseField(field, value);
        } catch (error) {
          if (!(error instanceof ValidationError)) throw error;
          return { replies: [text(error.userMessage), askField(provider, index)], state: "add:field" };
        }
        return { replies: [askField(provider, index + 1)], state: "add:field", draft: { ...t.draft, fields, fieldIndex: index + 1 } };
      }
      return afterFields(t, userId, provider, fields);
    }

    case "add:confirm": {
      if (choice === CHOICE.yes || YES.test(normalized)) {
        return { replies: withButtons(BOT_COPY.askLabel, [{ id: CHOICE.skip, title: BOT_COPY.skip }]), state: "add:label" };
      }
      if (choice === CHOICE.no || NO.test(normalized)) return done([text(BOT_COPY.notAdded), menuReply()]);
      return {
        replies: withButtons("Touchez « Oui » ou « Non ».", [
          { id: CHOICE.yes, title: BOT_COPY.yes },
          { id: CHOICE.no, title: BOT_COPY.no },
        ]),
        state: "add:confirm",
      };
    }

    case "add:label": {
      const skipped = choice === CHOICE.skip || normalized === "passer";
      if (!skipped && !answer) {
        return { replies: withButtons(BOT_COPY.askLabel, [{ id: CHOICE.skip, title: BOT_COPY.skip }]), state: "add:label" };
      }
      return finishAdd(t, userId, provider, { label: skipped ? null : answer });
    }

    case "add:amount": {
      let amount: number | null = null;
      if (!(choice === CHOICE.skip || normalized === "je ne sais pas" || normalized === "passer")) {
        amount = answer === null ? null : parseAmount(answer);
        if (amount === null) {
          return { replies: withButtons(BOT_COPY.badAmount, [{ id: CHOICE.skip, title: BOT_COPY.unknownAmount }]), state: "add:amount" };
        }
      }
      return { replies: [text(BOT_COPY.askDate)], state: "add:date", draft: { ...t.draft, amount } };
    }

    case "add:date": {
      const firstDueDate = answer === null ? null : parseDueDate(answer, t.now);
      if (!firstDueDate) return { replies: [text(BOT_COPY.badDate)], state: "add:date" };
      return { replies: [frequencyList()], state: "add:frequency", draft: { ...t.draft, firstDueDate } };
    }

    case "add:frequency": {
      const fromChoice = choice ? FREQUENCY_CHOICE.exec(choice)?.[1] : undefined;
      const frequency = (MANUAL_FREQUENCIES as readonly string[]).includes(fromChoice ?? "")
        ? (fromChoice as ManualFrequency)
        : frequencyFromText(normalized);
      if (!frequency) return { replies: [frequencyList()], state: "add:frequency" };
      return finishAdd(t, userId, provider, { frequency });
    }

    default:
      return done([menuReply()]);
  }
}

/** Toutes les questions du fournisseur sont posées : on vérifie, puis on montre ce qui a été trouvé. */
async function afterFields(t: Turn, userId: string, provider: ProviderDefinition, fields: Readonly<Record<string, string>>): Promise<Step> {
  const askAgain = (message: string, key: string | undefined): Step => {
    const index = Math.max(0, provider.fields.findIndex((f) => f.key === key));
    return { replies: [text(message), askField(provider, index)], state: "add:field", draft: { ...t.draft, fields, fieldIndex: index } };
  };
  try {
    parseIdentifiers(provider, fields);
  } catch (error) {
    if (error instanceof ValidationError) return askAgain(error.userMessage, error.field);
    throw error;
  }
  const draft: BotDraft = { ...t.draft, fields, fieldIndex: provider.fields.length };
  if (!isAutomatic(provider)) {
    return { replies: withButtons(BOT_COPY.askAmount, [{ id: CHOICE.skip, title: BOT_COPY.unknownAmount }]), state: "add:amount", draft };
  }

  const confirmButtons = [
    { id: CHOICE.yes, title: BOT_COPY.yes },
    { id: CHOICE.no, title: BOT_COPY.no },
  ];
  try {
    const preview = await previewService(t.deps.services, { userId, providerCode: provider.code, fields, via: "whatsapp" });
    let body = BOT_COPY.previewFound(preview.holderNameMasked, preview.dues.length, formatFcfa(preview.total));
    if (preview.subscription) body += `\nAbonnement jusqu'au ${formatFullDate(preview.subscription.expiresAt)}.`;
    return { replies: withButtons(body, confirmButtons), state: "add:confirm", draft };
  } catch (error) {
    if (error instanceof InvalidReferenceError) return askAgain(error.userMessage, provider.fields[0]?.key);
    if (error instanceof ProviderUnavailableError || error instanceof ProviderFormatError) {
      return { replies: withButtons(BOT_COPY.previewUnavailable(provider.shortLabel), confirmButtons), state: "add:confirm", draft };
    }
    throw error;
  }
}

async function finishAdd(
  t: Turn,
  userId: string,
  provider: ProviderDefinition,
  extra: { label?: string | null; frequency?: ManualFrequency },
): Promise<Step> {
  const fields = t.draft.fields ?? {};
  try {
    const result = await addService(t.deps.services, {
      userId,
      providerCode: provider.code,
      fields,
      label: extra.label ?? null,
      via: "whatsapp",
      schedule:
        extra.frequency && t.draft.firstDueDate
          ? { amount: t.draft.amount ?? null, frequency: extra.frequency, firstDueDate: t.draft.firstDueDate }
          : undefined,
    });
    const name = extra.label ?? fields.name ?? provider.shortLabel;
    const parts = [BOT_COPY.added(name)];
    if (result.openDues > 0) parts.push(BOT_COPY.addedDues(result.openDues));
    if (result.syncStatus === "unavailable" || result.syncStatus === "format_error") parts.push(BOT_COPY.addedLater);
    return done(
      withButtons(parts.join("\n"), [
        { id: MAIN_IDS.bills, title: BOT_COPY.myBills },
        { id: MAIN_IDS.add, title: BOT_COPY.anotherService },
        { id: MAIN_IDS.menu, title: BOT_COPY.menu },
      ]),
    );
  } catch (error) {
    if (error instanceof ValidationError && (error.field === "firstDueDate" || error.field === "endsAt")) {
      return { replies: [text(error.userMessage), text(BOT_COPY.askDate)], state: "add:date" };
    }
    if (error instanceof ValidationError && error.field === "amount") {
      return { replies: [text(error.userMessage), text(BOT_COPY.askAmount)], state: "add:amount" };
    }
    if (isDomainError(error)) return done([text(error.userMessage), menuReply()]);
    throw error;
  }
}

function frequencyList(): BotReply {
  return list(
    BOT_COPY.askFrequency,
    BOT_COPY.chooseButton,
    (["monthly", "quarterly", "yearly", "once"] as const).map((f) => ({ id: CHOICE.frequency(f), title: FREQUENCY_LABELS[f] })),
  );
}

function frequencyFromText(text: string): ManualFrequency | null {
  if (/^(tous les mois|chaque mois|mensuel|mois)$/.test(text)) return "monthly";
  if (/^(tous les 3 mois|trimestre|trimestriel|3 mois)$/.test(text)) return "quarterly";
  if (/^(tous les ans|chaque annee|annuel|an|annee)$/.test(text)) return "yearly";
  if (/^(une seule fois|une fois|1 fois)$/.test(text)) return "once";
  return null;
}

/**
 * Date saisie « 05/01 », « 5/1/27 », « 05-01-2027 » → « 2027-01-05 ».
 * Sans année : cette année, ou l'an prochain si la date est passée depuis plus de deux mois.
 */
export function parseDueDate(input: string, now: Date): string | null {
  // Séparateurs ramenés à « / » d'abord : l'expression reste simple (pas de retour arrière coûteux).
  const compact = input.trim().slice(0, 20).replace(/\s*[/.\- ]\s*/g, "/");
  const parts = compact.split("/");
  const [dayText, monthText, yearText] = parts;
  const digits = (value: string | undefined, sizes: readonly number[]) => value !== undefined && /^\d+$/.test(value) && sizes.includes(value.length);
  if (parts.length < 2 || parts.length > 3 || !digits(dayText, [1, 2]) || !digits(monthText, [1, 2])) return null;
  if (yearText !== undefined && !digits(yearText, [2, 4])) return null;
  const m = [compact, dayText, monthText, yearText] as const;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const today = localParts(now);
  let year = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : today.year;
  const valid = (y: number) => {
    const date = new Date(Date.UTC(y, month - 1, day));
    return date.getUTCFullYear() === y && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
  };
  let date = valid(year);
  if (!date) return null;
  if (!m[3]) {
    const todayUtc = Date.UTC(today.year, today.month - 1, today.day);
    if (date.getTime() < todayUtc - 60 * 86_400_000) {
      year += 1;
      date = valid(year);
      if (!date) return null;
    }
  }
  return date.toISOString().slice(0, 10);
}

// ───────────────────────────── Payer ─────────────────────────────

async function payReplies(t: Turn, userId: string): Promise<BotReply[]> {
  const services = await loadServices(t, userId, { shared: true });
  const payable = services.filter((s) => s.amountDue > 0 && s.paymentUrl);
  if (payable.length === 0) {
    const manualOpen = services.some((s) => !s.shared && s.openDues.length > 0);
    return manualOpen
      ? withButtons(BOT_COPY.payManual, [
          { id: MAIN_IDS.paid, title: "✅ J'ai payé" },
          { id: MAIN_IDS.menu, title: BOT_COPY.menu },
        ])
      : [text(BOT_COPY.nothingDue), menuReply()];
  }
  if (payable.length === 1) return payLinkReplies(t, userId, payable[0]!.followId, services);
  return [
    list(
      BOT_COPY.choosePay,
      BOT_COPY.chooseButton,
      payable.slice(0, 10).map((s) => ({
        id: CHOICE.pay(s.followId),
        title: `${s.icon} ${s.name}`,
        description: s.shared ? `${formatFcfa(s.amountDue)} · ${sharedByLabel(s.shared.ownerName).toLowerCase()}` : formatFcfa(s.amountDue),
      })),
    ),
  ];
}

async function payLinkReplies(t: Turn, userId: string, followId: string, loaded?: ServiceView[]): Promise<BotReply[]> {
  const service = (loaded ?? (await loadServices(t, userId, { shared: true }))).find((s) => s.followId === followId);
  if (!service) throw new NotFoundError(`service ${followId}`);
  const { token } = await createPaymentLink(t.deps.services, { userId, followId });
  const url = `${t.deps.appUrl}/p/${token}`;
  // Service partagé : la personne à qui il est dira elle-même qu'il est payé.
  return withButtons(`${BOT_COPY.payLink(service.name, formatFcfa(service.amountDue), url)}\n\n${service.shared ? BOT_COPY.afterPayShared : BOT_COPY.afterPay}`, [
    ...(service.shared ? [] : [{ id: MAIN_IDS.paid, title: "✅ J'ai payé" }]),
    ...BACK_BUTTONS,
  ]);
}

// ───────────────────────────── J'ai payé ─────────────────────────────

type OpenDue = { readonly service: ServiceView; readonly due: ServiceView["openDues"][number] };

const openDuesOf = (services: readonly ServiceView[]): OpenDue[] =>
  services.flatMap((service) => service.openDues.map((due) => ({ service, due })));

const dueAmount = (d: OpenDue) => formatFcfa(d.due.balance ?? d.due.amount ?? 0);

async function paidListReplies(t: Turn, userId: string): Promise<BotReply[]> {
  const open = openDuesOf(await loadServices(t, userId));
  if (open.length === 0) return [text(BOT_COPY.nothingDue), menuReply()];
  if (open.length === 1) return confirmPaidReplies(t, userId, open[0]!.due.id);
  return [
    list(
      BOT_COPY.choosePaid,
      BOT_COPY.chooseButton,
      open.slice(0, 10).map((d) => ({
        id: CHOICE.paid(d.due.id),
        title: `${d.service.icon} ${d.service.name}`,
        description: d.due.dueDate ? `${dueAmount(d)} · ${formatDueHint(d.due.dueDate, t.now)}` : dueAmount(d),
      })),
    ),
  ];
}

async function confirmPaidReplies(t: Turn, userId: string, dueId: string): Promise<BotReply[]> {
  const found = openDuesOf(await loadServices(t, userId)).find((d) => d.due.id === dueId);
  if (!found) return withButtons(BOT_COPY.alreadyPaid, BACK_BUTTONS);
  return withButtons(BOT_COPY.confirmPaid(found.service.name, dueAmount(found)), [
    { id: CHOICE.paidOk(dueId), title: BOT_COPY.confirmPaidYes },
    { id: MAIN_IDS.menu, title: BOT_COPY.no },
  ]);
}

async function markPaidReplies(t: Turn, userId: string, dueId: string): Promise<BotReply[]> {
  const found = openDuesOf(await loadServices(t, userId)).find((d) => d.due.id === dueId);
  const { alreadySettled } = await markDuePaid(t.deps.services, { userId, dueId, via: "whatsapp" });
  if (alreadySettled) return withButtons(BOT_COPY.alreadyPaid, BACK_BUTTONS);
  const automatic = found !== undefined && found.service.kind !== "MANUAL";
  const body = automatic ? `${BOT_COPY.paidDone}\n${BOT_COPY.paidProvider(found.service.providerLabel)}` : BOT_COPY.paidDone;
  return withButtons(body, BACK_BUTTONS);
}
