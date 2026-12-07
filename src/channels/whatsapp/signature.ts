/**
 * Signature des appels du webhook WhatsApp (en-tête X-Hub-Signature-256 = « sha256=<hex> »,
 * HMAC-SHA256 du corps BRUT avec le secret de l'application Meta).
 * Toute requête non signée ou mal signée est rejetée avant la moindre lecture du contenu.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyWebhookSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !header.startsWith("sha256=")) return false;
  const received = Buffer.from(header.slice("sha256=".length), "hex");
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/** Pour les tests et le simulateur : signe un corps comme le ferait Meta. */
export function signWebhookBody(rawBody: string, appSecret: string): string {
  return `sha256=${createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex")}`;
}
