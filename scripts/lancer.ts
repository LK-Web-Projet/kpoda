/**
 * Une seule commande pour tout lancer en développement : `pnpm lancer`.
 *
 *   1. vérifie .env (présence des clés, jamais leurs valeurs) ;
 *   2. base locale (`prisma dev`) si DATABASE_URL pointe vers localhost, et attend qu'elle réponde ;
 *   3. applique les migrations en attente (`prisma migrate deploy`) ;
 *   4. lance ensemble le site (next dev), le worker (relancé à chaque modification)
 *      et le tunnel ngrok si APP_URL est une adresse https publique.
 *
 * Chaque ligne affichée commence par le nom de son programme ([site], [worker]…).
 * Ctrl+C arrête tout. Si le site s'arrête, tout s'arrête.
 *
 * Options :
 *   --sans-worker      seulement le site
 *   --sans-tunnel      pas de tunnel, même si APP_URL est publique
 *   --sans-migration   ne pas appliquer les migrations au démarrage
 *
 * Sécurité : ce script n'affiche jamais une valeur de .env (une capture d'écran circule vite).
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { connect } from "node:net";
import { createInterface } from "node:readline";
import { config } from "dotenv";

const args = new Set(process.argv.slice(2));
const KNOWN = ["--sans-worker", "--sans-tunnel", "--sans-migration"];
const unknown = [...args].filter((a) => !KNOWN.includes(a));
if (unknown.length > 0) {
  console.error(`Option inconnue : ${unknown.join(", ")}. Options possibles : ${KNOWN.join(", ")}.`);
  process.exit(2);
}

const COLORS = { kpoda: 35, base: 34, migration: 36, site: 32, worker: 33, tunnel: 95 } as const;
type Name = keyof typeof COLORS;
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const tag = (name: Name) => {
  const label = `[${name}]`.padEnd(12);
  return useColor ? `\x1b[${COLORS[name]}m${label}\x1b[0m` : label;
};
const say = (message: string) => console.log(`${tag("kpoda")}${message}`);

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
function parseUrl(value: string | undefined): URL | null {
  try {
    return value ? new URL(value) : null;
  } catch {
    return null;
  }
}

/** Lance un programme Node du projet (sans passer par un shell) et préfixe ses lignes. */
function run(name: Name, script: string, scriptArgs: string[]): ChildProcess {
  return attach(name, spawn(process.execPath, [script, ...scriptArgs], { env: { ...process.env, FORCE_COLOR: useColor ? "1" : "0" } }));
}

function attach(name: Name, child: ChildProcess): ChildProcess {
  for (const stream of [child.stdout, child.stderr]) {
    if (!stream) continue;
    createInterface({ input: stream }).on("line", (line) => console.log(`${tag(name)}${line}`));
  }
  return child;
}

/** Arrête un programme et tous ceux qu'il a lancés (sous Windows, kill seul laisse des orphelins). */
function stop(child: ChildProcess): void {
  if (child.exitCode !== null || child.pid === undefined) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

function waitForPort(host: string, port: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const attempt = () => {
      const socket = connect({ host, port });
      socket.once("connect", () => {
        socket.destroy();
        resolve(true);
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() > deadline) resolve(false);
        else setTimeout(attempt, 500);
      });
    };
    attempt();
  });
}

function hasCommand(command: string): boolean {
  const finder = process.platform === "win32" ? "where" : "which";
  return spawnSync(finder, [command], { stdio: "ignore" }).status === 0;
}

const BIN = {
  next: "node_modules/next/dist/bin/next",
  tsx: "node_modules/tsx/dist/cli.mjs",
  prisma: "node_modules/prisma/build/index.js",
};

async function main(): Promise<number> {
  // ── 1. Configuration ──────────────────────────────────────────────
  if (!existsSync(".env")) {
    say("Fichier .env absent : copiez .env.example en .env, complétez-le, puis relancez.");
    return 1;
  }
  config({ quiet: true });
  for (const path of Object.values(BIN)) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- chemins fixes du projet (BIN)
    if (!existsSync(path)) {
      say("Dépendances absentes : lancez d'abord pnpm install.");
      return 1;
    }
  }
  const database = parseUrl(process.env.DATABASE_URL);
  if (!database) {
    say("DATABASE_URL est vide ou mal écrite dans .env (voir .env.example).");
    return 1;
  }
  const appUrl = parseUrl(process.env.APP_URL ?? "http://localhost:3000");
  if (!appUrl) {
    say("APP_URL est mal écrite dans .env (voir .env.example).");
    return 1;
  }
  if (!existsSync("src/generated/prisma")) {
    say("Client Prisma absent : lancez d'abord pnpm db:generate.");
    return 1;
  }

  const children: ChildProcess[] = [];
  let stopping = false;
  const stopAll = (code: number) => {
    if (stopping) return;
    stopping = true;
    say("Arrêt de tout…");
    for (const child of children) stop(child);
    process.exit(code);
  };
  process.on("SIGINT", () => stopAll(0));
  process.on("SIGTERM", () => stopAll(0));

  // ── 2. Base locale ────────────────────────────────────────────────
  const localDatabase = LOCAL_HOSTS.has(database.hostname);
  if (localDatabase) {
    say("Base locale (prisma dev) : démarrage…");
    const base = run("base", BIN.prisma, ["dev", "--name", "kpoda"]);
    children.push(base);
    const port = Number(database.port || 5432);
    if (!(await waitForPort(database.hostname, port, 60_000))) {
      say("La base locale ne répond pas après 60 s. Vérifiez que le port de DATABASE_URL est celui affiché par prisma dev.");
      stopAll(1);
      return 1;
    }
    say("Base locale prête.");
  } else {
    say("Base en ligne (DATABASE_URL).");
  }

  // ── 3. Migrations ─────────────────────────────────────────────────
  if (!args.has("--sans-migration")) {
    say("Migrations en attente : application…");
    const code = await new Promise<number>((resolve) => {
      const migrate = run("migration", BIN.prisma, ["migrate", "deploy"]);
      migrate.once("exit", (c) => resolve(c ?? 1));
    });
    if (code !== 0) {
      say("Les migrations ont échoué (message ci-dessus). Rien d'autre n'est lancé.");
      say("Erreur P1001 isolée avec la base en ligne : relancez simplement la commande.");
      stopAll(1);
      return 1;
    }
  }

  // ── 4. Site, worker, tunnel ───────────────────────────────────────
  const site = run("site", BIN.next, ["dev"]);
  children.push(site);
  site.once("exit", (code) => {
    if (stopping) return;
    say(`Le site s'est arrêté (code ${code ?? "?"}) : arrêt de tout.`);
    stopAll(code ?? 1);
  });

  if (args.has("--sans-worker")) {
    say("Worker non lancé (--sans-worker).");
  } else if (localDatabase) {
    say("Worker non lancé : la base locale (prisma dev) n'accepte qu'une connexion à la fois.");
    say("Pour le worker, utilisez la base en ligne dans DATABASE_URL (voir README).");
  } else {
    const worker = run("worker", BIN.tsx, ["watch", "--conditions=react-server", "worker.ts"]);
    children.push(worker);
    worker.once("exit", (code) => {
      if (!stopping) say(`Le worker s'est arrêté (code ${code ?? "?"}) ; le site continue. Relancez pnpm lancer pour le redémarrer.`);
    });
  }

  const publicHttps = appUrl.protocol === "https:" && !LOCAL_HOSTS.has(appUrl.hostname);
  if (!publicHttps) {
    say("Pas de tunnel : APP_URL est l'adresse locale.");
  } else if (args.has("--sans-tunnel")) {
    say("Tunnel non lancé (--sans-tunnel).");
  } else if (!hasCommand("ngrok")) {
    say("APP_URL est publique mais ngrok n'est pas installé : pas de tunnel (le site reste ouvert en local).");
  } else {
    // Journal limité aux avertissements : l'adresse du tunnel n'est pas répétée à l'écran.
    const tunnel = attach(
      "tunnel",
      spawn("ngrok", ["http", "3000", `--url=${appUrl.origin}`, "--log=stdout", "--log-level=warn"], { shell: false }),
    );
    children.push(tunnel);
    tunnel.once("error", () => say("ngrok n'a pas pu démarrer."));
    tunnel.once("exit", (code) => {
      if (!stopping) say(`Le tunnel s'est arrêté (code ${code ?? "?"}) ; le site reste ouvert en local.`);
    });
    say("Tunnel ngrok : lancé vers l'adresse APP_URL de .env.");
  }

  say("Site : http://localhost:3000 · Ctrl+C pour tout arrêter.");
  return 0;
}

main().then(
  (code) => {
    if (code !== 0) process.exit(code);
  },
  (error: unknown) => {
    console.error(`${tag("kpoda")}Erreur inattendue : ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
