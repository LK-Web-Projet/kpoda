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
      // SQL brut non paramétré interdit (documentation/securite.md, règle 3) :
      // utiliser Prisma, ou $queryRaw / $executeRaw avec un gabarit (`…${valeur}…`).
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[property.name=/^\\$(queryRawUnsafe|executeRawUnsafe)$/]",
          message: "SQL brut non paramétré interdit : utiliser $queryRaw`…` ou $executeRaw`…` (gabarit paramétré).",
        },
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "dangerouslySetInnerHTML interdit (documentation/securite.md, règle 5).",
        },
      ],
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
