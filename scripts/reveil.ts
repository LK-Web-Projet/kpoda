/**
 * Réveil automatique (documentation/pipeline.md, étape 9 quater, partie 2).
 *
 *   pnpm reveil activer https://adresse-du-site   la base appelle Kpoda toutes les 15 minutes
 *   pnpm reveil couper                            plus aucun appel (tout de suite)
 *   pnpm reveil etat                              dernier passage, tâches, échecs
 *
 * Demande une base hébergée chez Supabase (extensions pg_cron, pg_net et coffre « vault »).
 * Le secret est tiré au hasard à chaque activation, rangé dans le coffre de la base, jamais affiché ni écrit
 * ailleurs ; Kpoda n'en garde que l'empreinte. Relancer « activer » change donc aussi le secret.
 *
 * ⚠️ « activer » fait un premier passage aussitôt : les rappels en attente partent pour de vrai.
 */
import "dotenv/config";
import { Client } from "pg";
import { hashToken, randomToken } from "../src/lib/crypto/hash";

const JOB = "kpoda-reveil";
const CLEANUP = "kpoda-reveil-menage";
const SECRET = "kpoda_reveil";

const USAGE = `Usage :
  pnpm reveil activer https://adresse-du-site
  pnpm reveil couper
  pnpm reveil etat`;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Adresse complète et publique ; rien d'autre qu'un hôte (elle est écrite dans une commande SQL). */
function alarmUrl(raw: string | undefined): string | null {
  try {
    const url = new URL(raw ?? "");
    if (url.protocol !== "https:" || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname) || url.port || url.username) return null;
    return `https://${url.hostname}/api/reveil`;
  } catch {
    return null;
  }
}

/** L'appel, identique à l'essai et dans l'horaire : le secret est lu dans le coffre au moment de partir. */
const callSql = (url: string) => `SELECT net.http_post(
  url := '${url}',
  headers := jsonb_build_object(
    'content-type', 'application/json',
    'authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = '${SECRET}')
  ),
  body := '{}'::jsonb,
  timeout_milliseconds := 20000
) AS id`;

const ANSWERS: Record<number, string> = {
  401: "L'hébergeur du site demande un mot de passe (protection des déploiements) : donnez l'adresse publique.",
  404: "Cette version de Kpoda n'est pas encore en ligne à cette adresse, ou elle utilise une autre base.",
  409: "APP_URL, chez l'hébergeur du site, n'est pas cette adresse : les liens des messages seraient faux.",
};

async function unschedule(db: Client): Promise<void> {
  const { rows } = await db.query<{ ok: boolean }>("SELECT to_regclass('cron.job') IS NOT NULL AS ok");
  if (rows[0]?.ok) await db.query("SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = ANY($1)", [[JOB, CLEANUP]]);
}

async function turnOff(db: Client): Promise<void> {
  await unschedule(db);
  await db.query(`UPDATE "ScheduledTask" SET "tokenHash" = NULL WHERE "name" = 'reveil'`);
  const { rows } = await db.query<{ ok: boolean }>("SELECT to_regclass('vault.secrets') IS NOT NULL AS ok");
  if (rows[0]?.ok) await db.query("DELETE FROM vault.secrets WHERE name = $1", [SECRET]);
}

async function turnOn(db: Client, url: string): Promise<number> {
  await db.query("CREATE EXTENSION IF NOT EXISTS pg_cron");
  await db.query("CREATE EXTENSION IF NOT EXISTS pg_net");

  const token = randomToken();
  await db.query("DELETE FROM vault.secrets WHERE name = $1", [SECRET]);
  await db.query("SELECT vault.create_secret($1, $2, $3)", [token, SECRET, "Réveil automatique de Kpoda"]);
  await db.query(
    `INSERT INTO "ScheduledTask" ("name", "tokenHash") VALUES ('reveil', $1)
     ON CONFLICT ("name") DO UPDATE SET "tokenHash" = EXCLUDED."tokenHash", "lockedUntil" = NULL`,
    [hashToken(token)],
  );

  console.log("Essai d'appel…");
  const { rows } = await db.query<{ id: string }>(callSql(url));
  let answer: { status_code: number | null; error_msg: string | null } | undefined;
  for (let i = 0; i < 30 && !answer; i += 1) {
    await wait(1000);
    answer = (await db.query<{ status_code: number | null; error_msg: string | null }>("SELECT status_code, error_msg FROM net._http_response WHERE id = $1", [rows[0]?.id])).rows[0];
  }
  if (answer?.status_code !== 202) {
    await turnOff(db);
    const code = answer?.status_code;
    console.error(`❌ Le site n'a pas accepté l'appel (${code ?? answer?.error_msg ?? "aucune réponse"}). Rien n'est activé.`);
    if (code && ANSWERS[code]) console.error(`   ${ANSWERS[code]}`);
    return 1;
  }

  await db.query("SELECT cron.schedule($1, $2, $3)", [JOB, "*/15 * * * *", callSql(url)]);
  // L'historique de pg_cron grossit sans fin : 7 jours suffisent.
  await db.query("SELECT cron.schedule($1, $2, $3)", [CLEANUP, "20 1 * * *", "DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days'"]);
  console.log("✅ Réveil activé : toutes les 15 minutes. Premier passage en cours ; suite : pnpm reveil etat");
  return 0;
}

async function status(db: Client): Promise<number> {
  const at = (date: Date | null) => (date ? date.toISOString().slice(0, 16).replace("T", " ") + " UTC" : "jamais");
  const { rows } = await db.query<{ name: string; active: boolean; startedAt: Date | null; succeededAt: Date | null; result: unknown; error: string | null }>(
    `SELECT "name", "tokenHash" IS NOT NULL AS "active", "startedAt" AT TIME ZONE 'UTC' AS "startedAt", "succeededAt" AT TIME ZONE 'UTC' AS "succeededAt", "result", "error"
     FROM "ScheduledTask" ORDER BY "name"`,
  );
  const pass = rows.find((r) => r.name === "reveil");
  console.log(pass?.active ? `Réveil activé. Dernier passage : ${at(pass.startedAt)}.` : "Réveil coupé.");
  for (const row of rows) {
    if (row.name === "reveil") continue;
    console.log(`${row.error ? "❌" : "✅"} ${row.name.padEnd(24)} ${at(row.startedAt)}  ${row.error ?? JSON.stringify(row.result)}`);
  }
  return 0;
}

async function main(): Promise<number> {
  const [action, rawUrl] = process.argv.slice(2);
  const url = alarmUrl(rawUrl);
  if (!action || !["activer", "couper", "etat"].includes(action) || (action === "activer" && !url)) {
    console.error(USAGE);
    return 2;
  }
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 20_000 });
  await db.connect();
  try {
    if (action === "activer") return await turnOn(db, url!);
    if (action === "etat") return await status(db);
    await turnOff(db);
    console.log("Réveil coupé : la base n'appelle plus Kpoda.");
    return 0;
  } finally {
    await db.end();
  }
}

main().then(
  (code) => (process.exitCode = code),
  (error: unknown) => {
    console.error("[reveil] Échec :", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  },
);
