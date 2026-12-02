// Configuration Prisma 7 : l'URL de la base n'est plus dans schema.prisma, mais ici.
// Prisma ne charge pas .env tout seul : dotenv s'en charge.
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
    // Base « fantôme » pour prisma migrate dev, seulement si elle est définie
    ...(process.env["SHADOW_DATABASE_URL"]
      ? { shadowDatabaseUrl: process.env["SHADOW_DATABASE_URL"] }
      : {}),
  },
});
