/**
 * Assemblage des cas d'usage (src/core/use-cases) avec PostgreSQL, les clés et le réseau.
 * Utilisé par les Server Actions et les pages (étape 6) ; le worker (étape 7) aura le sien.
 */
import "server-only";
import type { Tracker } from "@/core/analytics";
import { findProvider } from "@/core/providers/registry";
import type { ServiceDeps } from "@/core/use-cases";
import { getConfig } from "@/lib/config";
import { analyticsSubject, indexValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { createProviderHttp, minIntervalFromEnv } from "@/lib/providers/http";
import { prismaConsentStore } from "@/lib/stores/auth";
import { prismaAuditStore, prismaRateLimitStore } from "@/lib/stores/security";
import { prismaAnalyticsStore, prismaServiceStore } from "@/lib/stores/services";

const log = logger.child({ module: "services" });

function createTracker(): Tracker {
  const consents = prismaConsentStore(db);
  return {
    store: prismaAnalyticsStore(db),
    pseudonymize: analyticsSubject,
    // Opposition à l'amélioration du service : dernier choix « analytics » refusé.
    allowsAnalytics: async (userId) => {
      const [latest] = await consents.latest(userId, ["analytics"]);
      return latest?.granted !== false;
    },
    onError: (error, name) => log.warn("Événement analytics non enregistré", { name, error: String(error) }),
  };
}

let cached: ServiceDeps | undefined;

export function serviceDeps(): ServiceDeps {
  if (!cached) {
    const http = createProviderHttp({
      minIntervalMs: minIntervalFromEnv(process.env.PROVIDER_MIN_INTERVAL_MS),
      onRequest: ({ providerCode, host, status, durationMs }) =>
        log.info("Appel fournisseur", { providerCode, host, status, durationMs }),
    });
    cached = {
      store: prismaServiceStore(db),
      crypto: { index: (domain, value) => indexValue(domain, value) },
      rateLimits: prismaRateLimitStore(db),
      audit: prismaAuditStore(db),
      analytics: createTracker(),
      providerContext: (code) => http.forProvider(code),
      findProvider,
      now: () => new Date(),
      allowedCallingCodes: getConfig().allowedCallingCodes,
    };
  }
  return cached;
}
