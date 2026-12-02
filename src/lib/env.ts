import { z } from "zod";

/**
 * Variables d'environnement validées au démarrage.
 * À compléter au fil des phases (WhatsApp, clés de chiffrement…) : voir .env.example.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  APP_URL: z.url().default("http://localhost:3000"),
});

export const env = envSchema.parse(process.env);
