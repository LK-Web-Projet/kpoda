import type { NextConfig } from "next";

/**
 * Adresse publique du site (APP_URL) quand ce n'est pas localhost : par exemple un tunnel
 * (ngrok, Cloudflare) pour tester depuis un téléphone. Next.js doit l'accepter :
 * - allowedDevOrigins : fichiers du serveur de développement ;
 * - serverActions.allowedOrigins : formulaires (protection CSRF, comparaison Origin / hôte).
 * Rien de plus n'est autorisé : uniquement l'hôte écrit dans .env.
 */
function publicHost(): string | null {
  try {
    const host = new URL(process.env.APP_URL ?? "").hostname;
    return host && host !== "localhost" && host !== "127.0.0.1" ? host : null;
  } catch {
    return null;
  }
}

const host = publicHost();

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Ancienne adresse de « Mes appareils », maintenant dans Réglages → Sécurité.
  redirects: async () => [{ source: "/parametres/appareils", destination: "/parametres/securite", permanent: false }],
  ...(host ? { allowedDevOrigins: [host], experimental: { serverActions: { allowedOrigins: [host] } } } : {}),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
