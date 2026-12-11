/**
 * Assemblage du noyau de l'équipe (src/core/staff) avec PostgreSQL et les clés de l'environnement.
 * Même table de preuves, mêmes limites et même liste de blocage que la connexion des clients.
 */
import "server-only";
import type { StaffDeps } from "@/core/staff";
import { generateTotpSecret, totpUri, verifyTotp } from "@/lib/crypto/totp";
import { db } from "@/lib/db";
import { prismaStaffStore } from "@/lib/stores/staff";
import { authDeps } from "@/server/auth/deps";

let cached: StaffDeps | undefined;

export function staffDeps(): StaffDeps {
  if (!cached) {
    const auth = authDeps();
    cached = {
      staff: prismaStaffStore(db),
      tokens: auth.store,
      crypto: auth.crypto,
      totp: { newSecret: generateTotpSecret, verify: verifyTotp, uri: (secret, account) => totpUri(secret, account) },
      rateLimits: auth.rateLimits,
      blocklist: auth.blocklist,
      audit: auth.audit,
    };
  }
  return cached;
}
