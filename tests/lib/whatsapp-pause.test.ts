/**
 * En production, WhatsApp en pause et sans clés : préparer les envois ne doit jamais échouer,
 * sinon les rappels par email ne partent pas non plus.
 */
import { afterEach, expect, it, vi } from "vitest";

// Le module est rechargé à chaque test : long sur une machine chargée.
vi.setConfig({ testTimeout: 60_000 });

// Hors de Next.js, ce garde-fou refuse tout chargement.
vi.mock("server-only", () => ({}));

const KEYS = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "WA_PHONE_NUMBER_ID", "WA_TOKEN", "WA_APP_SECRET", "WA_BUSINESS_NUMBER", "WA_WEBHOOK_VERIFY_TOKEN"];

function production(whatsapp: "true" | "false") {
  vi.resetModules();
  for (const key of KEYS) vi.stubEnv(key, "");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("APP_URL", "https://kpoda.test");
  vi.stubEnv("BREVO_API_KEY", "fictive");
  vi.stubEnv("TURNSTILE_SITE_KEY", "fictive");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "fictive");
  vi.stubEnv("WHATSAPP_ENABLED", whatsapp);
  return import("@/channels/whatsapp/client");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("en pause : l'expéditeur existe, et refuse seulement au moment d'écrire", async () => {
  const { getWhatsAppSender } = await production("false");
  const sender = getWhatsAppSender();
  await expect(sender.sendText("+2290100000000", "essai")).rejects.toThrow("WhatsApp en pause");
});

it("ouvert mais sans clés : refusé dès la configuration", async () => {
  const { getWhatsAppSender } = await production("true");
  expect(() => getWhatsAppSender()).toThrow(/Configuration manquante/);
});
