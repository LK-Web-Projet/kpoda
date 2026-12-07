import { describe, expect, it } from "vitest";
import { createProviderHttp, minIntervalFromEnv, PROVIDER_USER_AGENT } from "@/lib/providers/http";

/** Horloge simulée : sleep() avance le temps sans attendre. */
function fakeClock() {
  let t = Date.parse("2026-12-04T09:00:00Z");
  const sleeps: number[] = [];
  return {
    now: () => new Date(t),
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
    advance: (ms: number) => {
      t += ms;
    },
    sleeps,
  };
}

const okFetch = (calls: { url: string; init?: RequestInit }[] = []) =>
  (async (url: URL | RequestInfo, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response('{"result":[]}', { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

describe("accès réseau des fournisseurs", () => {
  it("espace les requêtes vers un même hôte, pas entre hôtes différents", async () => {
    const clock = fakeClock();
    const http = createProviderHttp({ minIntervalMs: 2000, fetchImpl: okFetch(), now: clock.now, sleep: clock.sleep });
    const ctx = http.forProvider("SONEB");
    await Promise.all([ctx.http("https://a.example/x"), ctx.http("https://a.example/y"), ctx.http("https://b.example/z")]);
    expect(clock.sleeps).toEqual([2000]);
  });

  it("n'attend pas si l'intervalle est déjà écoulé", async () => {
    const clock = fakeClock();
    const http = createProviderHttp({ minIntervalMs: 2000, fetchImpl: okFetch(), now: clock.now, sleep: clock.sleep });
    const ctx = http.forProvider("SONEB");
    await ctx.http("https://a.example/x");
    clock.advance(5000);
    await ctx.http("https://a.example/x");
    expect(clock.sleeps).toEqual([]);
  });

  it("GET sans redirection, User-Agent générique, corps lu", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const http = createProviderHttp({ minIntervalMs: 0, fetchImpl: okFetch(calls) });
    const res = await http.forProvider("SBEE").http("https://a.example/bill?subscriber=123456789012AB");
    expect(res).toEqual({ status: 200, contentType: "application/json", body: '{"result":[]}' });
    expect(calls[0]?.init?.method).toBe("GET");
    expect(calls[0]?.init?.redirect).toBe("manual");
    expect((calls[0]?.init?.headers as Record<string, string>)["user-agent"]).toBe(PROVIDER_USER_AGENT);
  });

  it("refuse une adresse non HTTPS", async () => {
    const http = createProviderHttp({ minIntervalMs: 0, fetchImpl: okFetch() });
    await expect(http.forProvider("SBEE").http("http://a.example/x")).rejects.toThrow(/HTTPS/);
  });

  it("erreur réseau ou délai dépassé : fournisseur indisponible", async () => {
    const failing = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const timeout = (async () => {
      throw new DOMException("trop long", "TimeoutError");
    }) as typeof fetch;
    for (const [fetchImpl, reason] of [
      [failing, /erreur réseau/],
      [timeout, /délai dépassé/],
    ] as const) {
      const http = createProviderHttp({ minIntervalMs: 0, fetchImpl });
      const error = await http.forProvider("SBEE").http("https://a.example/x").catch((e: unknown) => e);
      expect((error as { code: string }).code).toBe("PROVIDER_UNAVAILABLE");
      expect((error as Error).message).toMatch(reason);
    }
  });

  it("une réponse trop volumineuse est refusée", async () => {
    const big = (async () => new Response("x".repeat(2000), { status: 200 })) as typeof fetch;
    const http = createProviderHttp({ minIntervalMs: 0, maxBytes: 1000, fetchImpl: big });
    await expect(http.forProvider("SBEE").http("https://a.example/x")).rejects.toMatchObject({
      code: "PROVIDER_UNAVAILABLE",
    });
  });

  it("lit PROVIDER_MIN_INTERVAL_MS avec repli sur 2 s", () => {
    expect(minIntervalFromEnv(undefined)).toBe(2000);
    expect(minIntervalFromEnv("")).toBe(2000);
    expect(minIntervalFromEnv("500")).toBe(500);
    expect(minIntervalFromEnv("-1")).toBe(2000);
    expect(minIntervalFromEnv("abc")).toBe(2000);
  });
});
