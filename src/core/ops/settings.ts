/**
 * Réglages système modifiables sans déploiement (table SystemSetting ; back-office.md, 3.9).
 *
 * Un réglage = une ligne de SETTINGS : sa forme, sa valeur par défaut, et s'il faut un motif.
 * Une valeur absente ou illisible en base vaut la valeur par défaut : l'application ne tombe jamais
 * à cause d'un réglage.
 */
import { z } from "zod";
import { ValidationError } from "../errors";
import { type AuditStore, recordAudit } from "../security";
import { assertCan, type StaffActor } from "../staff/team";
import type { StaffRequestContext } from "../staff/types";
import { parseReason } from "./reason";

const integer = (min: number, max: number) =>
  z.number({ error: "Mettez un nombre entier." }).int("Mettez un nombre entier.").min(min, `Au moins ${min}.`).max(max, `Au plus ${max}.`);

const define = <S extends z.ZodType>(definition: {
  readonly schema: S;
  readonly fallback: z.output<S>;
  /** Cette valeur arrête quelque chose pour les clients : motif obligatoire. */
  readonly needsReason?: (value: z.output<S>) => boolean;
  /** Se change seulement par son propre cas d'usage (et sa propre permission), jamais par updateSetting. */
  readonly internal?: true;
}) => definition;

export const SETTINGS = {
  /** Aucun rappel ni invitation ne part (WhatsApp et email). */
  "reminders.paused": define({ schema: z.boolean(), fallback: false, needsReason: (v) => v }),
  /** Plus de vérification automatique chez les fournisseurs (les demandes d'un client restent possibles). */
  "sync.paused": define({ schema: z.boolean(), fallback: false, needsReason: (v) => v }),
  /** false : aucun nouveau compte ; les clients existants se connectent normalement. */
  "signups.open": define({ schema: z.boolean(), fallback: true, needsReason: (v) => !v }),
  /** Message affiché en haut de l'espace client ; vide = rien. */
  "site.notice": define({ schema: z.string().trim().max(200, "200 caractères au plus."), fallback: "" }),
  /** Disjoncteur : part des comptes passés de « à payer » à « rien » qui retient les messages « réglée » (%). */
  "breaker.threshold": define({ schema: integer(10, 90), fallback: 30 }),
  /** Disjoncteur : en dessous de ce nombre de comptes vérifiés, il ne conclut pas. */
  "breaker.min_accounts": define({ schema: integer(3, 1000), fallback: 10 }),
  /** Prix d'un modèle WhatsApp en FCFA, pour l'estimation du coût ; 0 = non renseigné. */
  "whatsapp.template_price": define({ schema: integer(0, 1000), fallback: 0 }),
  /**
   * Invitation à installer l'application : date du lancement (millisecondes), 0 = aucune.
   * Chaque appareil où Kpoda n'est pas installée la voit une fois, à la première ouverture qui suit.
   */
  "install.campaign": define({ schema: z.number().int().min(0), fallback: 0, internal: true }),
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type Settings = { readonly [K in SettingKey]: z.output<(typeof SETTINGS)[K]["schema"]> };

export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];

export function isSettingKey(value: unknown): value is SettingKey {
  return typeof value === "string" && Object.hasOwn(SETTINGS, value);
}

export type SettingChange = { readonly updatedAt: Date; readonly staffName: string | null };

export interface SettingsStore {
  values(): Promise<Readonly<Record<string, unknown>>>;
  /** Dernière modification de chaque réglage (affichage). */
  changes(): Promise<Readonly<Record<string, SettingChange>>>;
  save(key: SettingKey, value: unknown, staffId: string): Promise<void>;
}

export function parseSettings(values: Readonly<Record<string, unknown>>): Settings {
  return Object.fromEntries(
    SETTING_KEYS.map((key) => {
      const { schema, fallback } = SETTINGS[key];
      const parsed = schema.safeParse(values[key]);
      return [key, parsed.success ? parsed.data : fallback];
    }),
  ) as Settings;
}

export const DEFAULT_SETTINGS: Settings = parseSettings({});

export type SettingsDeps = { readonly settings: SettingsStore; readonly audit: AuditStore };

export async function getSettings(
  deps: SettingsDeps,
  actor: StaffActor,
): Promise<{ values: Settings; changes: Readonly<Record<string, SettingChange>> }> {
  assertCan(actor, "settings.manage");
  const [values, changes] = await Promise.all([deps.settings.values(), deps.settings.changes()]);
  return { values: parseSettings(values), changes };
}

export async function updateSetting(
  deps: SettingsDeps,
  actor: StaffActor,
  input: { key: string; value: unknown; reason?: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<void> {
  assertCan(actor, "settings.manage");
  if (!isSettingKey(input.key)) throw new ValidationError("Réglage inconnu.");
  const definition = SETTINGS[input.key] as { schema: z.ZodType; needsReason?: (value: never) => boolean; internal?: true };
  if (definition.internal) throw new ValidationError("Réglage inconnu.");
  const parsed = definition.schema.safeParse(input.value);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "Valeur invalide.", "value");
  const reason = definition.needsReason?.(parsed.data as never) ? parseReason(input.reason) : (input.reason?.trim() || null);

  const before = parseSettings(await deps.settings.values())[input.key];
  if (before === parsed.data) return;
  await deps.settings.save(input.key, parsed.data, actor.id);
  await recordAudit(deps.audit, {
    action: "setting.update",
    actorType: "staff",
    actorId: actor.id,
    targetType: "setting",
    targetId: input.key,
    reason,
    ipHash: context.ipHash,
    metadata: { from: before, to: parsed.data },
  });
}

/**
 * Lancer (ou arrêter) l'invitation à installer l'application : une annonce à tous les clients,
 * donc réservée comme les annonces (announcements.send, super-administrateur). Journalisée.
 */
export async function setInstallCampaign(
  deps: SettingsDeps & { readonly now?: () => Date },
  actor: StaffActor,
  input: { launch: boolean },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<{ launchedAt: number }> {
  assertCan(actor, "announcements.send");
  const before = parseSettings(await deps.settings.values())["install.campaign"];
  const launchedAt = input.launch ? (deps.now?.() ?? new Date()).getTime() : 0;
  if (!input.launch && before === 0) return { launchedAt: 0 };
  await deps.settings.save("install.campaign", launchedAt, actor.id);
  await recordAudit(deps.audit, {
    action: "setting.update",
    actorType: "staff",
    actorId: actor.id,
    targetType: "setting",
    targetId: "install.campaign",
    reason: null,
    ipHash: context.ipHash,
    metadata: { from: before, to: launchedAt },
  });
  return { launchedAt };
}
