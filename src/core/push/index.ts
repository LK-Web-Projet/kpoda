/**
 * Notifications sur le téléphone, reçues même quand Kpoda est fermé
 * (documentation/pipeline.md, étape 9 quater, partie 3).
 *
 * - Un appareil s'abonne depuis Réglages ou l'accueil, après l'accord donné au navigateur. Il est lié à sa
 *   connexion : se déconnecter, ici ou depuis « Mes appareils », coupe aussi ses notifications.
 * - L'adresse d'envoi vient du navigateur : elle n'est acceptée que chez les quatre services connus, pour que
 *   personne ne puisse faire appeler une autre adresse par notre serveur.
 * - Le message est chiffré pour l'appareil : le service du navigateur le transporte sans pouvoir le lire.
 * - Discret par défaut : l'écran verrouillé se lit sans ouvrir le téléphone. Les détails sont un choix.
 */
import { track } from "../analytics";
import { ValidationError } from "../errors";
import { enforce } from "../security";
import type { ServiceDeps } from "../use-cases/types";

/** Au-delà, l'appareil abonné depuis le plus longtemps est retiré. */
export const MAX_PUSH_DEVICES = 10;
/** Téléphone éteint : le message attend un jour, pas plus (un rappel d'hier serait faux). */
export const PUSH_TTL_SECONDS = 86_400;

/** Services des navigateurs : Chrome, Edge, Opera, Samsung (Google) ; Firefox ; Safari ; Edge sous Windows. */
const PUSH_HOSTS = ["fcm.googleapis.com", ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"] as const;

export type PushSubscriptionKeys = { readonly endpoint: string; readonly publicKey: string; readonly auth: string };

export type PushDevice = PushSubscriptionKeys & { readonly id: string };

export type PushMessage = {
  readonly title: string;
  readonly body: string;
  /** Page ouverte au toucher : chemin du site, jamais une adresse entière. */
  readonly path: string;
  /** Deux messages de même marque se remplacent au lieu de s'empiler. */
  readonly tag: string;
};

export interface PushStore {
  /**
   * Abonne l'appareil de cette connexion. Une connexion = un appareil, une adresse = un appareil :
   * ce qui existait pour l'une ou l'autre est remplacé. Garde les `keep` plus récents de la personne.
   */
  save(input: PushSubscriptionKeys & { userId: string; sessionId: string; keep: number }, now: Date): Promise<void>;
  /** L'appareil de cette connexion, s'il est abonné. */
  ofSession(sessionId: string): Promise<PushDevice | null>;
  listForUser(userId: string): Promise<PushDevice[]>;
  removeForSession(sessionId: string): Promise<void>;
  /** Adresse refusée définitivement par le service du navigateur. */
  remove(id: string): Promise<void>;
  markSent(ids: readonly string[], now: Date): Promise<void>;
  setDetails(userId: string, details: boolean): Promise<void>;
}

/** Remet le message au service du navigateur. « gone » : l'appareil n'existe plus ; une erreur : réessayer plus tard. */
export interface PushTransport {
  send(device: PushDevice, message: PushMessage, ttlSeconds: number): Promise<"sent" | "gone">;
}

export type PushDeps = { readonly store: PushStore; readonly transport: PushTransport };

export type PushDelivery = { readonly devices: number; readonly delivered: number; readonly error: string | null };

// ───────────────────────────── Abonner un appareil ─────────────────────────────

const PUSH_UNSUPPORTED = "Ce navigateur n'est pas encore pris en charge. Essayez avec Chrome.";

function isPushHost(hostname: string): boolean {
  return PUSH_HOSTS.some((host) => (host.startsWith(".") ? hostname.endsWith(host) : hostname === host));
}

/** Abonnement reçu du navigateur → adresse et clés vérifiées. */
export function parsePushSubscription(input: unknown): PushSubscriptionKeys {
  const bad = () => new ValidationError("Activation impossible. Réessayez dans un instant.");
  if (input === null || typeof input !== "object") throw bad();
  const { endpoint, publicKey, auth } = input as Record<string, unknown>;
  if (typeof endpoint !== "string" || typeof publicKey !== "string" || typeof auth !== "string" || endpoint.length > 1024) throw bad();
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw bad();
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") throw bad();
  if (!isPushHost(url.hostname)) throw new ValidationError(PUSH_UNSUPPORTED);
  // Point P-256 non compressé (65 octets, le premier vaut 4) et secret de 16 octets, en base64url.
  if (!/^B[A-P][A-Za-z0-9_-]{85}$/.test(publicKey) || !/^[A-Za-z0-9_-]{22}$/.test(auth)) throw bad();
  return { endpoint: url.href, publicKey, auth };
}

type Who = { readonly userId: string; readonly sessionId: string };
type UseCaseDeps = PushDeps & { readonly services: Pick<ServiceDeps, "rateLimits" | "analytics" | "now"> };

const tracked = (deps: UseCaseDeps, userId: string) =>
  track(deps.services.analytics, "settings.updated", { section: "push", via: "web" }, { source: "web", userId, now: deps.services.now() });

export async function enablePush(deps: UseCaseDeps, input: Who & { subscription: unknown }): Promise<void> {
  const subscription = parsePushSubscription(input.subscription);
  const now = deps.services.now();
  await enforce(deps.services.rateLimits, [["pushEnablePerUserHour", input.userId]], now);
  await deps.store.save({ ...subscription, userId: input.userId, sessionId: input.sessionId, keep: MAX_PUSH_DEVICES }, now);
  await tracked(deps, input.userId);
}

export async function disablePush(deps: UseCaseDeps, input: Who): Promise<void> {
  await deps.store.removeForSession(input.sessionId);
  await tracked(deps, input.userId);
}

/** Détails (service, montant, date) sur l'écran verrouillé : pour tous les appareils de la personne. */
export async function setPushDetails(deps: UseCaseDeps, input: { userId: string; details: boolean }): Promise<void> {
  await deps.store.setDetails(input.userId, input.details);
  await tracked(deps, input.userId);
}

/** « M'envoyer un essai » : sur cet appareil seulement. */
export async function sendTestPush(deps: UseCaseDeps, input: Who): Promise<void> {
  const now = deps.services.now();
  const device = await deps.store.ofSession(input.sessionId);
  if (!device) throw new ValidationError("Activez d'abord les notifications sur cet appareil.");
  await enforce(deps.services.rateLimits, [["pushTestPerUserHour", input.userId]], now);
  const { delivered, error } = await deliver(deps, [device], { title: "Kpoda", body: "Tout marche ! Vos rappels arriveront ici.", path: "/notifications", tag: "essai" }, now);
  if (delivered > 0) return;
  throw new ValidationError(
    error === null
      ? "Cet appareil ne reçoit plus les notifications. Activez-les à nouveau."
      : "L'essai n'est pas parti. Réessayez dans un instant.",
  );
}

// ───────────────────────────── Envoyer ─────────────────────────────

async function deliver(deps: PushDeps, devices: readonly PushDevice[], message: PushMessage, now: Date): Promise<PushDelivery> {
  const reached: string[] = [];
  let error: string | null = null;
  await Promise.all(
    devices.map(async (device) => {
      try {
        if ((await deps.transport.send(device, message, PUSH_TTL_SECONDS)) === "sent") reached.push(device.id);
        // Application désinstallée, accord retiré : l'adresse ne servira plus jamais.
        else await deps.store.remove(device.id);
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause);
      }
    }),
  );
  if (reached.length > 0) await deps.store.markSent(reached, now);
  return { devices: devices.length, delivered: reached.length, error };
}

/** Le même message sur chaque appareil abonné de la personne. */
export async function pushToUser(deps: PushDeps, userId: string, message: PushMessage, now: Date): Promise<PushDelivery> {
  return deliver(deps, await deps.store.listForUser(userId), message, now);
}
