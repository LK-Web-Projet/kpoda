/**
 * Accès réseau des fournisseurs (`ctx.http` du contrat, src/core/providers/contract.ts).
 *
 * - GET en HTTPS seulement, sans suivre les redirections ;
 * - délai d'attente (15 s par défaut) ;
 * - requêtes espacées par hôte (PROVIDER_MIN_INTERVAL_MS, 2 s par défaut) : on reste un
 *   client discret pour des serveurs publics qui ne nous ont rien promis ;
 * - réponse lue avec une taille maximale (1 Mo) ;
 * - toute erreur réseau devient une ProviderUnavailableError (nouvel essai plus tard).
 *
 * Sans "server-only" : utilisé aussi par les scripts (pnpm kpoda) et le worker.
 * Aucune donnée personnelle n'est envoyée en en-tête (User-Agent générique).
 */
import { ProviderUnavailableError } from "@/core/errors";
import type { HttpResult, ProviderContext } from "@/core/providers/contract";

export type ProviderHttpOptions = {
  readonly minIntervalMs?: number;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
  /** Remplaçable dans les tests. */
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => Date;
  readonly sleep?: (ms: number) => Promise<void>;
  /** Journal d'un appel (sans l'adresse complète : elle contient la référence). */
  readonly onRequest?: (info: { providerCode: string; host: string; status: number | null; durationMs: number }) => void;
};

const DEFAULTS = { minIntervalMs: 2000, timeoutMs: 15_000, maxBytes: 1_000_000 } as const;

export const PROVIDER_USER_AGENT = "Kpoda/1.0 (suivi de factures)";

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Lit PROVIDER_MIN_INTERVAL_MS (entier ≥ 0), ou la valeur par défaut. */
export function minIntervalFromEnv(value: string | undefined): number {
  if (value === undefined || value.trim() === "") return DEFAULTS.minIntervalMs;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : DEFAULTS.minIntervalMs;
}

/**
 * Crée l'accès réseau partagé par tous les fournisseurs d'un même processus.
 * `forProvider(code)` donne le contexte à passer à `provider.fetch(ids, ctx)`.
 */
export function createProviderHttp(options: ProviderHttpOptions = {}) {
  const minIntervalMs = options.minIntervalMs ?? DEFAULTS.minIntervalMs;
  const timeoutMs = options.timeoutMs ?? DEFAULTS.timeoutMs;
  const maxBytes = options.maxBytes ?? DEFAULTS.maxBytes;
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? defaultSleep;

  // Pour chaque hôte : la file des requêtes (une à la fois) et l'heure de la dernière.
  const queues = new Map<string, Promise<unknown>>();
  const lastStart = new Map<string, number>();

  async function waitTurn(host: string): Promise<void> {
    const last = lastStart.get(host);
    const wait = last === undefined ? 0 : last + minIntervalMs - now().getTime();
    if (wait > 0) await sleep(wait);
    lastStart.set(host, now().getTime());
  }

  async function request(providerCode: string, url: URL): Promise<HttpResult> {
    await waitTurn(url.host);
    const started = now().getTime();
    let status: number | null = null;
    try {
      const res = await fetchImpl(url, {
        method: "GET",
        redirect: "manual",
        headers: { accept: "application/json", "user-agent": PROVIDER_USER_AGENT },
        signal: AbortSignal.timeout(timeoutMs),
      });
      status = res.status;
      const body = await readLimited(res, maxBytes);
      return { status: res.status, contentType: res.headers.get("content-type"), body };
    } catch (error) {
      if (error instanceof ProviderUnavailableError) throw error;
      const reason = error instanceof Error && error.name === "TimeoutError" ? "délai dépassé" : "erreur réseau";
      throw new ProviderUnavailableError(providerCode, reason);
    } finally {
      options.onRequest?.({ providerCode, host: url.host, status, durationMs: now().getTime() - started });
    }
  }

  function http(providerCode: string, rawUrl: string): Promise<HttpResult> {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:") {
      return Promise.reject(new TypeError(`Adresse de fournisseur non HTTPS : ${url.protocol}`));
    }
    // Chaînage par hôte : les requêtes vers un même serveur partent l'une après l'autre.
    const previous = queues.get(url.host) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(() => request(providerCode, url));
    queues.set(url.host, next);
    return next;
  }

  return {
    forProvider(providerCode: string): ProviderContext {
      return { http: (url) => http(providerCode, url), now };
    },
  };
}

async function readLimited(res: Response, maxBytes: number): Promise<string> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel();
    throw new TypeError("Réponse trop volumineuse");
  }
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new TypeError("Réponse trop volumineuse");
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}
