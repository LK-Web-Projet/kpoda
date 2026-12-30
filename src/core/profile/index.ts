/**
 * Profil, réglages des rappels, consentements et fin de l'inscription
 * (documentation/idéé.md, sections 12.1 et 12.2 ; donnees-et-ia.md, sections 3 et 4).
 *
 * Les réponses au profil (commune, foyer, « comment nous avez-vous connu ? ») sont
 * FACULTATIVES et prises dans des listes fermées : elles servent les statistiques, jamais à
 * identifier quelqu'un.
 */
import { forget, track, type Tracker } from "../analytics";
import { CONSENT_VERSIONS, type ConsentChoice, type ConsentStore } from "../consent";
import { ValidationError } from "../errors";
import { recordAudit, type AuditStore } from "../security";

// ───────────────────────────── Listes fermées ─────────────────────────────

/** Les 77 communes du Bénin, par ordre alphabétique. */
export const COMMUNES = [
  "Abomey", "Abomey-Calavi", "Adja-Ouèrè", "Adjarra", "Adjohoun", "Agbangnizoun", "Aguégués", "Akpro-Missérété",
  "Allada", "Aplahoué", "Athiémé", "Avrankou", "Banikoara", "Bantè", "Bassila", "Bembèrèkè", "Bohicon", "Bonou",
  "Bopa", "Boukoumbé", "Cobly", "Comè", "Copargo", "Cotonou", "Covè", "Dangbo", "Dassa-Zoumè", "Djakotomey",
  "Djidja", "Djougou", "Dogbo", "Glazoué", "Gogounou", "Grand-Popo", "Houéyogbé", "Ifangni", "Kalalé", "Kandi",
  "Karimama", "Kérou", "Kétou", "Klouékanmè", "Kouandé", "Kpomassè", "Lalo", "Lokossa", "Malanville", "Matéri",
  "N'Dali", "Natitingou", "Nikki", "Ouaké", "Ouèssè", "Ouidah", "Ouinhi", "Parakou", "Pèrèrè", "Péhunco", "Pobè",
  "Porto-Novo", "Sakété", "Savalou", "Savè", "Ségbana", "Sèmè-Kpodji", "Sinendé", "Sô-Ava", "Tanguiéta",
  "Tchaourou", "Toffo", "Tori-Bossito", "Toucountouna", "Toviklin", "Za-Kpota", "Zagnanado", "Zè", "Zogbodomey",
] as const;
/** Hors liste : personne vivant hors du Bénin (diaspora qui paie pour la famille). */
export const COMMUNE_ABROAD = "Hors du Bénin";

export const HOUSEHOLD_TYPES = {
  single: "Je vis seul(e)",
  family: "Je vis en famille",
  owner: "Je loue des logements à d'autres",
  manager: "Je gère les factures d'autres personnes",
} as const;
export type HouseholdType = keyof typeof HOUSEHOLD_TYPES;

export const ACQUISITION_SOURCES = {
  friend: "Un proche m'en a parlé",
  whatsapp: "WhatsApp",
  facebook: "Facebook",
  tiktok: "TikTok",
  radio_tv: "Radio ou télévision",
  poster: "Affiche ou prospectus",
  other: "Autre",
} as const;
export type AcquisitionSource = keyof typeof ACQUISITION_SOURCES;

/** Types de messages WhatsApp (NotificationPreference.eventType), tous activés par défaut. */
export const NOTIFICATION_TYPES = {
  new_due: { label: "Nouvelle facture", hint: "Dès qu'une facture apparaît" },
  due_soon: { label: "Rappel avant la date limite", hint: "Quelques jours avant, puis en cas de retard" },
  settled: { label: "Facture réglée", hint: "Quand un paiement est constaté" },
  monthly_summary: { label: "Résumé du mois", hint: "Le jour et à l'heure choisis ci-dessus" },
  expiring: { label: "Abonnement bientôt expiré", hint: "Télévision, internet…" },
} as const;
export type NotificationType = keyof typeof NOTIFICATION_TYPES;
export const NOTIFICATION_TYPE_KEYS = Object.keys(NOTIFICATION_TYPES) as NotificationType[];

export const DEFAULT_REMINDER_DAY = 25;
export const DEFAULT_REMINDER_HOUR = 8;
/** Heures permises : pas de message la nuit (heures silencieuses). */
export const REMINDER_HOURS = { min: 6, max: 21 } as const;
export const REMINDER_DAY_MAX = 28;
const DISPLAY_NAME_MAX = 40;
const LAST_NAME_MAX = 60;

// ───────────────────────────── Stockage ─────────────────────────────

export type ProfileRecord = {
  readonly userId: string;
  /** Prénom (pour saluer). */
  readonly displayName: string | null;
  /** Nom de famille, en clair une fois lu (chiffré en base). */
  readonly lastName: string | null;
  /** Recevoir ses rappels par email (si l'adresse est vérifiée). */
  readonly notifyByEmail: boolean;
  /** Recevoir ses rappels sur WhatsApp (si le numéro est vérifié et WhatsApp actif). */
  readonly notifyByWhatsapp: boolean;
  /** Appareils où les notifications sont activées (src/core/push). */
  readonly pushDevices: number;
  /** Détails lisibles écran verrouillé. */
  readonly pushDetails: boolean;
  /** En clair une fois lus (chiffrés en base). */
  readonly email: string | null;
  readonly phone: string | null;
  readonly phoneVerifiedAt: Date | null;
  readonly commune: string | null;
  readonly householdType: string | null;
  readonly acquisitionSource: string | null;
  readonly reminderDay: number;
  readonly reminderHour: number;
  readonly timezone: string;
  readonly onboardedAt: Date | null;
  readonly createdAt: Date;
  /** user ou tester ; donné par l'équipe seulement (back-office), jamais modifiable ici. */
  readonly role: string;
  /** Premier passage en membre testeur ; gardé quand la personne redevient cliente. */
  readonly testerSince: Date | null;
};

/** Membre testeur aujourd'hui, ancien membre testeur, ou jamais. */
export function memberTester(profile: Pick<ProfileRecord, "role" | "testerSince">): "current" | "former" | null {
  return profile.role === "tester" ? "current" : profile.testerSince ? "former" : null;
}

export type ProfilePatch = Partial<
  Pick<
    ProfileRecord,
    | "displayName"
    | "lastName"
    | "notifyByEmail"
    | "notifyByWhatsapp"
    | "commune"
    | "householdType"
    | "acquisitionSource"
    | "reminderDay"
    | "reminderHour"
    | "onboardedAt"
  >
>;

export interface ProfileStore {
  getProfile(userId: string): Promise<ProfileRecord | null>;
  updateProfile(userId: string, patch: ProfilePatch): Promise<void>;
  /** Choix enregistrés ; un type absent vaut « activé ». */
  getNotificationPreferences(userId: string): Promise<Partial<Record<string, boolean>>>;
  setNotificationPreferences(userId: string, prefs: Readonly<Record<NotificationType, boolean>>): Promise<void>;
  /** Nombre de services suivis (pour la fin de l'inscription). */
  countFollows(userId: string): Promise<number>;
}

export type ProfileDeps = {
  readonly store: ProfileStore;
  readonly consents: ConsentStore;
  readonly audit: AuditStore;
  readonly analytics: Tracker;
  readonly now: () => Date;
};

type Via = "web" | "whatsapp";

// ───────────────────────────── Lecture ─────────────────────────────

export type Profile = ProfileRecord & {
  readonly phoneVerified: boolean;
  readonly notifications: Readonly<Record<NotificationType, boolean>>;
};

export async function getProfile(deps: Pick<ProfileDeps, "store">, userId: string): Promise<Profile> {
  const record = await deps.store.getProfile(userId);
  if (!record) throw new ValidationError("Compte introuvable.");
  const saved = await deps.store.getNotificationPreferences(userId);
  const notifications = Object.fromEntries(NOTIFICATION_TYPE_KEYS.map((k) => [k, saved[k] ?? true])) as Record<NotificationType, boolean>;
  return { ...record, phoneVerified: record.phone !== null && record.phoneVerifiedAt !== null, notifications };
}

export type ReceptionChannel = "whatsapp" | "email" | "push";

/**
 * Moyens qui reçoivent VRAIMENT les rappels : cochés, vérifiés, et (WhatsApp) pas en pause ; « push » : au moins un appareil.
 * Même règle que l'envoi (src/core/notifications/dispatch.ts, userChannelsFor), pour l'affichage.
 */
export function effectiveChannels(
  profile: Pick<Profile, "email" | "phoneVerified" | "notifyByEmail" | "notifyByWhatsapp" | "pushDevices">,
  whatsappEnabled: boolean,
): ReadonlyArray<ReceptionChannel> {
  const channels: ReceptionChannel[] = [];
  if (whatsappEnabled && profile.notifyByWhatsapp && profile.phoneVerified) channels.push("whatsapp");
  if (profile.notifyByEmail && profile.email) channels.push("email");
  if (profile.pushDevices > 0) channels.push("push");
  return channels;
}

const CHANNEL_WORDS: Record<ReceptionChannel, string> = { email: "par email", whatsapp: "sur WhatsApp", push: "sur votre téléphone" };

/** « par email, sur WhatsApp et sur votre téléphone » ; vide s'il n'y a aucun moyen. */
export function channelsSentence(channels: ReadonlyArray<ReceptionChannel>): string {
  const words = (["email", "whatsapp", "push"] as const).filter((c) => channels.includes(c)).map((c) => CHANNEL_WORDS[c]);
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} et ${words.at(-1)}` : (words[0] ?? "");
}

// ───────────────────────────── Validation ─────────────────────────────

function intIn(value: unknown, min: number, max: number, field: string, message: string): number {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) throw new ValidationError(message, field);
  return n;
}

/** Choix facultatif dans une liste fermée : vide → null, inconnu → erreur. */
function choice(value: unknown, allowed: readonly string[], field: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !allowed.includes(value)) throw new ValidationError("Choix invalide.", field);
  return value;
}

/** Prénom ou nom : caractères de contrôle et chevrons retirés, espaces resserrés, longueur bornée. */
function cleanName(value: unknown, field: string, label: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new ValidationError(`${label} invalide.`, field);
  const cleaned = value.replace(/[\p{Cc}\p{Cf}<>]/gu, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length > max) throw new ValidationError(`${label} : ${max} caractères au plus.`, field);
  return cleaned === "" ? null : cleaned;
}

export const cleanDisplayName = (value: unknown): string | null => cleanName(value, "displayName", "Prénom", DISPLAY_NAME_MAX);
export const cleanLastName = (value: unknown): string | null => cleanName(value, "lastName", "Nom", LAST_NAME_MAX);

export type ReminderSettingsInput = {
  readonly reminderDay: unknown;
  readonly reminderHour: unknown;
  /** Types cochés ; les autres sont désactivés. */
  readonly notifications: readonly string[];
};

function parseReminders(input: ReminderSettingsInput) {
  return {
    reminderDay: intIn(input.reminderDay, 1, REMINDER_DAY_MAX, "reminderDay", `Choisissez un jour entre le 1er et le ${REMINDER_DAY_MAX}.`),
    reminderHour: intIn(
      input.reminderHour,
      REMINDER_HOURS.min,
      REMINDER_HOURS.max,
      "reminderHour",
      `Choisissez une heure entre ${REMINDER_HOURS.min} h et ${REMINDER_HOURS.max} h.`,
    ),
    notifications: Object.fromEntries(NOTIFICATION_TYPE_KEYS.map((k) => [k, input.notifications.includes(k)])) as Record<
      NotificationType,
      boolean
    >,
  };
}

export type ProfileInput = {
  readonly displayName?: unknown;
  readonly lastName?: unknown;
  readonly commune?: unknown;
  readonly householdType?: unknown;
  readonly acquisitionSource?: unknown;
};

function parseProfile(input: ProfileInput): ProfilePatch {
  const patch: { -readonly [K in keyof ProfilePatch]: ProfilePatch[K] } = {};
  if (input.displayName !== undefined) patch.displayName = cleanDisplayName(input.displayName);
  if (input.lastName !== undefined) patch.lastName = cleanLastName(input.lastName);
  if (input.commune !== undefined) patch.commune = choice(input.commune, [...COMMUNES, COMMUNE_ABROAD], "commune");
  if (input.householdType !== undefined) patch.householdType = choice(input.householdType, Object.keys(HOUSEHOLD_TYPES), "householdType");
  if (input.acquisitionSource !== undefined) {
    patch.acquisitionSource = choice(input.acquisitionSource, Object.keys(ACQUISITION_SOURCES), "acquisitionSource");
  }
  return patch;
}

// ───────────────────────────── Modifications ─────────────────────────────

export async function updateReminderSettings(
  deps: ProfileDeps,
  input: ReminderSettingsInput & { userId: string; via: Via },
): Promise<void> {
  const parsed = parseReminders(input);
  await deps.store.updateProfile(input.userId, { reminderDay: parsed.reminderDay, reminderHour: parsed.reminderHour });
  await deps.store.setNotificationPreferences(input.userId, parsed.notifications);
  await track(deps.analytics, "settings.updated", { section: "reminders", via: input.via }, { source: input.via, userId: input.userId, now: deps.now() });
}

export async function updateProfile(deps: ProfileDeps, input: ProfileInput & { userId: string; via: Via }): Promise<void> {
  await deps.store.updateProfile(input.userId, parseProfile(input));
  await track(deps.analytics, "settings.updated", { section: "profile", via: input.via }, { source: input.via, userId: input.userId, now: deps.now() });
}

/**
 * « Recevoir mes rappels par » : email, WhatsApp, ou les deux (le même rappel part des deux côtés).
 * Chaque case ne vaut que pour un moyen vérifié ; tout décocher est permis (plus aucun rappel),
 * l'écran prévient avant.
 */
export async function updateReceptionChannels(
  deps: ProfileDeps,
  input: { userId: string; email: boolean; whatsapp: boolean; via: Via },
): Promise<void> {
  await deps.store.updateProfile(input.userId, { notifyByEmail: input.email, notifyByWhatsapp: input.whatsapp });
  await track(deps.analytics, "settings.updated", { section: "channels", via: input.via }, { source: input.via, userId: input.userId, now: deps.now() });
}

/**
 * Dernière étape de l'inscription : rappels + questions facultatives + IA (décochée par défaut).
 * Sans effet si l'inscription est déjà terminée (double envoi du formulaire).
 */
export async function completeOnboarding(
  deps: ProfileDeps,
  input: ReminderSettingsInput & ProfileInput & { userId: string; modelTraining: boolean },
): Promise<{ alreadyDone: boolean }> {
  const current = await getProfile(deps, input.userId);
  if (current.onboardedAt) return { alreadyDone: true };
  const reminders = parseReminders(input);
  const profile = parseProfile({ commune: input.commune, householdType: input.householdType, acquisitionSource: input.acquisitionSource });
  const now = deps.now();

  await deps.store.setNotificationPreferences(input.userId, reminders.notifications);
  await saveConsents(deps, input.userId, { model_training: input.modelTraining }, "web");
  await deps.store.updateProfile(input.userId, {
    ...profile,
    reminderDay: reminders.reminderDay,
    reminderHour: reminders.reminderHour,
    onboardedAt: now,
  });
  await track(
    deps.analytics,
    "user.onboarded",
    {
      phoneVerified: current.phoneVerified,
      services: await deps.store.countFollows(input.userId),
      reminderDay: reminders.reminderDay,
      reminderHour: reminders.reminderHour,
      profileAnswers: [profile.commune, profile.householdType, profile.acquisitionSource].filter((v) => v !== null && v !== undefined).length,
    },
    { source: "web", userId: input.userId, now },
  );
  return { alreadyDone: false };
}

// ───────────────────────────── Consentements par finalité ─────────────────────────────

/** Finalités modifiables à tout moment dans « Mes données » (conditions et confidentialité exclues). */
export const OPTIONAL_PURPOSES = {
  analytics: {
    label: "Mesure d'usage pour améliorer Kpoda",
    hint: "Statistiques sous pseudonyme (jamais votre nom ni votre numéro). Si vous refusez, vos actions comptent seulement dans les totaux, sans lien avec vous.",
    default: true,
  },
  model_training: {
    label: "Amélioration des services par l'IA",
    hint: "Vos données, rendues anonymes, aident à entraîner nos modèles (prévision de factures, détection d'erreurs).",
    default: false,
  },
  marketing: {
    label: "Nouveautés et offres de Kpoda",
    hint: "Au plus un message par mois, sur WhatsApp ou par email.",
    default: false,
  },
} as const;
export type OptionalPurpose = keyof typeof OPTIONAL_PURPOSES;
const OPTIONAL_KEYS = Object.keys(OPTIONAL_PURPOSES) as OptionalPurpose[];

/** Version du texte affiché pour chaque finalité facultative. */
const versionOf = (purpose: OptionalPurpose): string =>
  purpose === "model_training" ? CONSENT_VERSIONS.model_training : CONSENT_VERSIONS.privacy;

export async function getConsents(deps: Pick<ProfileDeps, "consents">, userId: string): Promise<Record<OptionalPurpose, boolean>> {
  const latest = await deps.consents.latest(userId, OPTIONAL_KEYS);
  return Object.fromEntries(
    OPTIONAL_KEYS.map((p) => [p, latest.find((c) => c.purpose === p)?.granted ?? OPTIONAL_PURPOSES[p].default]),
  ) as Record<OptionalPurpose, boolean>;
}

async function saveConsents(
  deps: Pick<ProfileDeps, "consents" | "audit">,
  userId: string,
  choices: Partial<Record<OptionalPurpose, boolean>>,
  channel: Via,
): Promise<void> {
  const list: ConsentChoice[] = OPTIONAL_KEYS.flatMap((p) =>
    choices[p] === undefined ? [] : [{ purpose: p, version: versionOf(p), granted: choices[p] }],
  );
  if (list.length === 0) return;
  await deps.consents.append(userId, list, channel);
  await recordAudit(deps.audit, {
    action: "consent.update",
    actorType: "user",
    actorId: userId,
    metadata: Object.fromEntries(list.map((c) => [c.purpose, `${c.version}:${c.granted ? "oui" : "non"}`])),
  });
}

/** Enregistre seulement les finalités dont le choix change (journal en ajout seul). */
export async function updateConsents(
  deps: ProfileDeps,
  input: { userId: string; choices: Partial<Record<OptionalPurpose, boolean>>; via: Via },
): Promise<{ changed: OptionalPurpose[] }> {
  const current = await getConsents(deps, input.userId);
  const changed = OPTIONAL_KEYS.filter((p) => input.choices[p] !== undefined && input.choices[p] !== current[p]);
  await saveConsents(deps, input.userId, Object.fromEntries(changed.map((p) => [p, input.choices[p]])), input.via);
  if (changed.includes("analytics") && input.choices.analytics === false) await forget(deps.analytics, input.userId);
  if (changed.length > 0) {
    await track(deps.analytics, "settings.updated", { section: "consents", via: input.via }, { source: input.via, userId: input.userId, now: deps.now() });
  }
  return { changed };
}
