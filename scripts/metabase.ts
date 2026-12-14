/**
 * Accès de Metabase à la base (documentation/donnees-et-ia.md, section 5.4).
 *
 *   pnpm metabase activer   crée (ou renouvelle) un compte de la base qui lit SEULEMENT les vues « analytics »
 *   pnpm metabase couper    ce compte ne peut plus se connecter ni rien lire
 *
 * Le mot de passe est tiré au hasard et affiché une seule fois, dans ce terminal : à coller dans Metabase.
 * Il n'est écrit nulle part. Relancer « activer » le change (l'ancien ne marche plus).
 * Ce compte ne voit ni les clients, ni les numéros, ni les références : la commande le vérifie avant de finir.
 */
import "dotenv/config";
import { Client } from "pg";
import { randomToken } from "../src/lib/crypto/hash";

const ROLE = "kpoda_lecture";
const USAGE = "Usage :\n  pnpm metabase activer\n  pnpm metabase couper";

const exists = async (db: Client) => (await db.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [ROLE])).rowCount === 1;

async function turnOn(db: Client): Promise<number> {
  const password = randomToken(24); // lettres, chiffres, - et _ seulement : sans danger dans la commande SQL
  const options = `LOGIN NOCREATEDB NOCREATEROLE NOINHERIT CONNECTION LIMIT 5 PASSWORD '${password}'`;
  await db.query("BEGIN");
  await db.query(`${(await exists(db)) ? "ALTER" : "CREATE"} ROLE ${ROLE} ${options}`);
  await db.query(`ALTER ROLE ${ROLE} SET default_transaction_read_only = on`);
  await db.query(`ALTER ROLE ${ROLE} SET statement_timeout = '60s'`);
  await db.query(`GRANT USAGE ON SCHEMA analytics TO ${ROLE}`);
  await db.query(`GRANT SELECT ON ALL TABLES IN SCHEMA analytics TO ${ROLE}`);
  await db.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA analytics GRANT SELECT ON TABLES TO ${ROLE}`);
  const { rows } = await db.query<{ name: string }>(
    `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm')
       AND has_schema_privilege($1, n.oid, 'USAGE') AND has_table_privilege($1, c.oid, 'SELECT, INSERT, UPDATE, DELETE')`,
    [ROLE],
  );
  if (rows.length > 0) {
    await db.query("ROLLBACK");
    console.error(`❌ Ce compte aurait pu ouvrir ${rows.length} table(s) de l'application. Rien n'est activé.`);
    return 1;
  }
  await db.query("COMMIT");

  // Connexion partagée (Supabase) : le nom du compte porte la référence du projet, « compte.projet ».
  const url = new URL(process.env.DATABASE_URL ?? "");
  const project = decodeURIComponent(url.username).split(".")[1];
  console.log(`✅ Accès prêt. Dans Metabase, ajoutez une base PostgreSQL :
   Hôte          ${url.hostname}
   Port          5432
   Base          ${url.pathname.slice(1)}
   Utilisateur   ${ROLE}${project ? `.${project}` : ""}
   Mot de passe  ${password}
   SSL           oui
   Schémas       analytics
Gardez ce mot de passe maintenant : il ne sera plus affiché.`);
  return 0;
}

async function turnOff(db: Client): Promise<number> {
  if (await exists(db)) {
    await db.query(`REVOKE ALL ON SCHEMA analytics FROM ${ROLE}`);
    await db.query(`ALTER ROLE ${ROLE} NOLOGIN`);
  }
  console.log("Accès coupé : Metabase ne lit plus rien.");
  return 0;
}

async function main(): Promise<number> {
  const action = process.argv[2];
  if (action !== "activer" && action !== "couper") {
    console.error(USAGE);
    return 2;
  }
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 20_000 });
  await db.connect();
  try {
    return action === "activer" ? await turnOn(db) : await turnOff(db);
  } finally {
    await db.end();
  }
}

main().then(
  (code) => (process.exitCode = code),
  (error: unknown) => {
    console.error("[metabase] Échec :", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  },
);
