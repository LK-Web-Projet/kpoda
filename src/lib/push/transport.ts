/**
 * Remet une notification au service du navigateur (Google, Mozilla, Apple, Microsoft).
 * `web-push` chiffre le message pour l'appareil et signe la demande ; l'envoi passe par `fetch`
 * (délai court, aucune redirection suivie). Un refus passager (service surchargé, coupure) a droit à un second
 * essai, pour chaque appareil ; pas un délai dépassé, qui ferait attendre les personnes suivantes.
 * Aucune adresse d'appareil dans les erreurs ni les journaux.
 */
import "server-only";
import { generateRequestDetails } from "web-push";
import type { PushTransport } from "@/core/push";
import type { PushKeys } from "./keys";

const TIMEOUT_MS = 8_000;
const RETRY_AFTER_MS = 1_000;
/** Trop de demandes, ou panne du service : le même envoi peut réussir juste après. */
const isPassing = (status: number) => status === 429 || status >= 500;

export function createPushTransport(options: {
  readonly keys: () => Promise<PushKeys>;
  /** Adresse du site (https) : dit au service du navigateur qui envoie. Apple refuse « localhost ». */
  readonly appUrl: string;
  readonly fetch?: typeof fetch;
  readonly retryAfterMs?: number;
}): PushTransport {
  const subject = options.appUrl.startsWith("https://") ? options.appUrl : "mailto:no-reply@example.com";
  return {
    async send(device, message, ttlSeconds) {
      const { publicKey, privateKey } = await options.keys();
      const request = generateRequestDetails(
        { endpoint: device.endpoint, keys: { p256dh: device.publicKey, auth: device.auth } },
        JSON.stringify(message),
        // « high » : affiché tout de suite, même téléphone en veille.
        { TTL: ttlSeconds, urgency: "high", vapidDetails: { subject, publicKey, privateKey } },
      );
      // La longueur est calculée par fetch.
      const headers = Object.fromEntries(
        Object.entries(request.headers).flatMap(([name, value]) => (name === "Content-Length" ? [] : [[name, String(value)]])),
      );
      const post = async () => {
        const response = await (options.fetch ?? fetch)(request.endpoint, {
          method: "POST",
          headers,
          body: new Uint8Array(request.body),
          redirect: "error",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        await response.body?.cancel();
        return response;
      };
      let response: Response | null = null;
      try {
        response = await post();
      } catch (error) {
        if (error instanceof Error && error.name === "TimeoutError") throw new Error("service de notification injoignable");
      }
      if (response === null || isPassing(response.status)) {
        await new Promise((resolve) => setTimeout(resolve, options.retryAfterMs ?? RETRY_AFTER_MS));
        try {
          response = await post();
        } catch {
          throw new Error("service de notification injoignable");
        }
      }
      if (response.ok) return "sent";
      if (response.status === 404 || response.status === 410) return "gone";
      throw new Error(`service de notification : refus HTTP ${response.status}`);
    },
  };
}
