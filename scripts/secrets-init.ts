/**
 * Génère les clés manquantes dans un fichier .env (développement et préproduction).
 * Usage : pnpm secrets:init            (fichier .env)
 *         pnpm secrets:init .env.test  (autre fichier)
 *
 * ⚠️ Ne remplace JAMAIS une clé déjà renseignée : perdre une clé de chiffrement
 * rend les données chiffrées définitivement illisibles.
 * En production, les clés viennent du gestionnaire de secrets, pas de ce script.
 * N'affiche que le nom des clés, jamais leur valeur.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

const REQUIRED = ["ENCRYPTION_KEY_V1", "BLIND_INDEX_KEY", "ANALYTICS_PSEUDO_KEY", "OTP_PEPPER"] as const;

const file = resolve(process.argv[2] ?? ".env");
// Seul un fichier .env… du dossier courant est accepté (pas d'écriture ailleurs sur le disque).
if (dirname(file) !== process.cwd() || !basename(file).startsWith(".env") || basename(file) === ".env.example") {
  console.error("[secrets] Fichier refusé : un fichier .env… du dossier du projet est attendu (jamais .env.example).");
  process.exit(1);
}
// eslint-disable-next-line security/detect-non-literal-fs-filename -- chemin vérifié ci-dessus
const exists = existsSync(file);
// eslint-disable-next-line security/detect-non-literal-fs-filename -- chemin vérifié ci-dessus
const original = exists ? readFileSync(file, "utf8") : "";
const lines = original.split(/\r?\n/);
const created: string[] = [];
const kept: string[] = [];

const newKey = () => randomBytes(32).toString("base64");

for (const name of REQUIRED) {
  const index = lines.findIndex((line) => line.startsWith(`${name}=`));
  if (index === -1) {
    lines.push(`${name}=${newKey()}`);
    created.push(name);
    continue;
  }
  const value = lines[index]!.slice(name.length + 1).trim().replace(/^"|"$/g, "");
  if (value) {
    kept.push(name);
  } else {
    lines[index] = `${name}=${newKey()}`;
    created.push(name);
  }
}

if (created.length > 0) {
  let content = lines.join("\n");
  if (!content.endsWith("\n")) content += "\n";
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- chemin vérifié plus haut
  writeFileSync(file, content, { encoding: "utf8", mode: 0o600 });
}

console.log(`[secrets] ${file}`);
if (created.length) console.log(`[secrets] Créées : ${created.join(", ")}`);
if (kept.length) console.log(`[secrets] Déjà présentes, conservées : ${kept.join(", ")}`);
if (created.length) console.log("[secrets] Sauvegarder ces clés hors du dépôt : sans elles, les données chiffrées sont perdues.");
