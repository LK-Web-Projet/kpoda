/**
 * Assemblage du noyau d'authentification avec PostgreSQL et les clés de l'environnement.
 */
import "server-only";
import { type AuthCrypto, type AuthDeps, READABLE_CODE_ALPHABET, READABLE_CODE_LENGTH } from "@/core/auth";
import { track } from "@/core/analytics";
import type { ConsentStore } from "@/core/consent";
import {
  generateOtp,
  generateReadableCode,
  hashToken,
  indexValue,
  otpHash,
  otpMatches,
  randomToken,
} from "@/lib/crypto";
import { db } from "@/lib/db";
import { prismaAuthStore, prismaBlocklistWriter, prismaConsentStore } from "@/lib/stores/auth";
import { prismaAuditStore, prismaBlocklistStore, prismaRateLimitStore } from "@/lib/stores/security";
import { currentSettings } from "@/server/ops/settings";
import { serviceDeps } from "@/server/services/deps";

const authCrypto: AuthCrypto = {
  index: (domain, value) => indexValue(domain, value),
  codeHash: (code, context) => otpHash(code, context),
  codeMatches: (code, hash, context) => otpMatches(code, hash, context),
  tokenHash: hashToken,
  randomToken: () => randomToken(32),
  numericCode: () => generateOtp(6),
  readableCode: () => generateReadableCode(READABLE_CODE_ALPHABET, READABLE_CODE_LENGTH),
};

let cached: (AuthDeps & { consents: ConsentStore }) | undefined;

export function authDeps(): AuthDeps & { consents: ConsentStore } {
  cached ??= {
    store: prismaAuthStore(db),
    crypto: authCrypto,
    rateLimits: prismaRateLimitStore(db),
    blocklist: { ...prismaBlocklistStore(db), ...prismaBlocklistWriter(db) },
    audit: prismaAuditStore(db),
    consents: prismaConsentStore(db),
    signupsOpen: async () => (await currentSettings())["signups.open"],
    onWebSignUp: ({ userId, method }) =>
      track(serviceDeps().analytics, "user.signed_up", { channel: "web", method }, { source: "web", userId, now: new Date() }),
  };
  return cached;
}
