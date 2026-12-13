/**
 * Notifications sur cet appareil, côté navigateur : logique sans React (règles et envoi : src/core/push).
 *
 * - L'accord du navigateur n'est demandé qu'après « Oui » ou « Activer » : refusé une fois, il ne peut plus
 *   être redemandé.
 * - iPhone et iPad n'en reçoivent que si Kpoda est installé sur l'écran d'accueil : on l'explique d'abord.
 */
import type { InstallMode } from "./install";

export type PushAbility =
  /** Peut être activé (ou l'est déjà). */
  | "ready"
  /** iPhone, iPad : installer Kpoda d'abord. */
  | "install"
  /** Refusé par la personne : à rouvrir dans les réglages de l'appareil. */
  | "blocked"
  | "unsupported";

export function pushAbility(input: { supported: boolean; permission: string | null; install: InstallMode }): PushAbility {
  if (!input.supported) return input.install === "ios" ? "install" : "unsupported";
  return input.permission === "denied" ? "blocked" : "ready";
}

/** « Plus tard » : même durée que l'invitation à installer (src/lib/install.ts, isPostponed). */
export const PUSH_LATER_KEY = "kpoda-prevenir-plus-tard";
/** Marque de la personne qui a activé les notifications ici (src/server/push/deps.ts). */
export const PUSH_OWNER_KEY = "kpoda-prevenir";
export const PUSH_CHANGE_EVENT = "kpoda-push";

export function toBase64Url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}

/** Première activation sur un appareil neuf, réseau lent : le navigateur peut ne jamais répondre. */
const SUBSCRIBE_TIMEOUT_MS = 45_000;

/** Message à montrer tel quel. */
export class PushDeviceError extends Error {}

async function pushManager(): Promise<PushManager> {
  // Enregistré par <ServiceWorker />, en production seulement.
  if (!(await navigator.serviceWorker.getRegistration("/"))) {
    throw new PushDeviceError("Kpoda n'est pas encore prêt sur cet appareil. Rechargez la page, puis réessayez.");
  }
  return (await navigator.serviceWorker.ready).pushManager;
}

export type DeviceSubscription = { readonly endpoint: string; readonly publicKey: string; readonly auth: string };

/** Abonne cet appareil (accord déjà donné) ; un abonnement fait avec d'autres clés est refait. */
export async function subscribeDevice(serverKey: string): Promise<DeviceSubscription> {
  const manager = await pushManager();
  let subscription = await manager.getSubscription();
  const usedKey = subscription?.options.applicationServerKey;
  if (subscription && usedKey && toBase64Url(usedKey) !== serverKey) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await Promise.race([
    manager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(serverKey) }).catch(() => {
      throw new PushDeviceError("Ce navigateur ne laisse pas passer les notifications. Essayez avec Chrome.");
    }),
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new PushDeviceError("L'activation prend trop de temps. Vérifiez votre connexion, puis réessayez.")), SUBSCRIBE_TIMEOUT_MS);
    }),
  ]);
  const publicKey = subscription.getKey("p256dh");
  const auth = subscription.getKey("auth");
  if (!publicKey || !auth) throw new PushDeviceError("Ce navigateur n'est pas encore pris en charge. Essayez avec Chrome.");
  return { endpoint: subscription.endpoint, publicKey: toBase64Url(publicKey), auth: toBase64Url(auth) };
}

export async function currentEndpoint(): Promise<string | null> {
  return (await (await pushManager()).getSubscription())?.endpoint ?? null;
}

export async function unsubscribeDevice(): Promise<void> {
  await (await (await pushManager()).getSubscription())?.unsubscribe();
}
