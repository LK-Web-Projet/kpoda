/**
 * Remet une notification au service du navigateur (Google, Mozilla, Apple, Microsoft).
 * `web-push` chiffre le message pour l'appareil et signe la demande ; l'envoi passe par `fetch`
 * (délai court, aucune redirection suivie). Aucune adresse d'appareil dans les erreurs ni les journaux.
 */
import "server-only";
import { generateRequestDetails } from "web-push";
import type { PushTransport } from "@/core/push";
import type { PushKeys } from "./keys";

const TIMEOUT_MS = 8_000;

export function createPushTransport(options: {
  readonly keys: () => Promise<PushKeys>;
  /** Adresse du site (https) : dit au service du navigateur qui envoie. Apple refuse « localhost ». */
  readonly appUrl: string;
  readonly fetch?: typeof fetch;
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
      let response: Response;
      try {
        response = await (options.fetch ?? fetch)(request.endpoint, {
          method: "POST",
          headers,
          body: new Uint8Array(request.body),
          redirect: "error",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw new Error("service de notification injoignable");
      }
      await response.body?.cancel();
      if (response.ok) return "sent";
      if (response.status === 404 || response.status === 410) return "gone";
      throw new Error(`service de notification : refus HTTP ${response.status}`);
    },
  };
}
