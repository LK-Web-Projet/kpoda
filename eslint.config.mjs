import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import pluginSecurity from "eslint-plugin-security";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Règles de sécurité (expressions régulières dangereuses, eval, chemins de fichiers dynamiques…)
  pluginSecurity.configs.recommended,
  {
    rules: {
      // Trop de faux positifs sur tout accès obj[clé] ; les entrées sont validées par Zod.
      "security/detect-object-injection": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Client Prisma généré
    "src/generated/**",
    // Hors code applicatif
    ".agents/**",
    ".claude/**",
    ".windsurf/**",
    "design/**",
    "documentation/**",
  ]),
]);

export default eslintConfig;
