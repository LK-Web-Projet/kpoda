import { describe, expect, it } from "vitest";
import { cleanTag, countryOf, deviceOf, hostOf, isBot, isTrackedPath, sourceOf } from "@/core/analytics/site-visit";
import { ForbiddenError } from "@/core/errors";
import { getSiteTraffic, type SiteTrafficStore, topShares, trafficSeries, trafficUnit, trend, visitDays } from "@/core/ops";
import { dailyVisitor } from "@/lib/crypto/hash";
import { appPlatformOf, openedFromIcon } from "@/lib/install";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; TECNO KI5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

describe("visite de la vitrine : tri", () => {
  it("seules les pages prévues sont mesurées, jamais une page à jeton", () => {
    expect(["/", "/connexion", "/conditions", "/confidentialite"].every(isTrackedPath)).toBe(true);
    expect(["/p/abc123", "/arret/jeton", "/accueil", "/?utm_source=x", "", null, 42].some(isTrackedPath)).toBe(false);
  });

  it("robots, aperçus de liens et outils sont écartés ; les vrais navigateurs passent", () => {
    for (const ua of ["Googlebot/2.1 (+http://www.google.com/bot.html)", "facebookexternalhit/1.1", "Mozilla/5.0 HeadlessChrome/131.0", "curl/8.4.0", "python-requests/2.31", "", null, "Mozilla/5.0"]) {
      expect(isBot(ua), String(ua)).toBe(true);
    }
    for (const ua of [IPHONE, ANDROID, ANDROID_TABLET, WINDOWS]) expect(isBot(ua)).toBe(false);
  });

  it("appareil : téléphone, tablette, ordinateur", () => {
    expect([deviceOf(IPHONE), deviceOf(ANDROID), deviceOf(ANDROID_TABLET), deviceOf(WINDOWS), deviceOf(null)]).toEqual(["mobile", "mobile", "tablet", "desktop", "desktop"]);
  });

  it("l'étiquette du lien gagne, et ses variantes sont ramenées au même nom", () => {
    expect(sourceOf({ utmSource: "WA", referrer: "https://www.google.com/", ownHost: "kpoda.vercel.app" })).toEqual({ source: "whatsapp", referrer: null });
    expect(sourceOf({ utmSource: "Amie Sèna", referrer: undefined, ownHost: null })).toEqual({ source: "amie-sena", referrer: null });
    expect(cleanTag("<script>")).toBe("script");
    expect(cleanTag("   ")).toBeNull();
    expect(cleanTag("x".repeat(80))).toHaveLength(40);
  });

  it("sans étiquette : réseau reconnu, autre site (nom seul), ou direct", () => {
    const from = (referrer: unknown) => sourceOf({ utmSource: null, referrer, ownHost: "kpoda.vercel.app" });
    expect(from("https://l.facebook.com/l.php?u=xyz")).toEqual({ source: "facebook", referrer: null });
    expect(from("https://lm.facebook.com")).toEqual({ source: "facebook", referrer: null });
    expect(from("https://www.google.bj/")).toEqual({ source: "google", referrer: null });
    expect(from("https://t.co")).toEqual({ source: "x", referrer: null });
    expect(from("https://blog.exemple.org")).toEqual({ source: "site", referrer: "blog.exemple.org" });
    expect(from("https://kpoda.vercel.app")).toEqual({ source: "direct", referrer: null });
    expect(from("")).toEqual({ source: "direct", referrer: null });
    expect(from("javascript:alert(1)")).toEqual({ source: "direct", referrer: null });
    expect(hostOf("pas une adresse")).toBeNull();
  });

  it("pays : deux lettres, sinon inconnu", () => {
    expect([countryOf("bj"), countryOf("FR"), countryOf("XX"), countryOf("T1"), countryOf("BEN"), countryOf(null)]).toEqual(["BJ", "FR", null, null, null, null]);
  });

  it("l'empreinte du visiteur change chaque jour et ne contient ni l'adresse ni le navigateur", () => {
    const key = Buffer.alloc(32, 7);
    const monday = dailyVisitor("2027-01-04", "197.234.1.2", IPHONE, key);
    expect(dailyVisitor("2027-01-04", "197.234.1.2", IPHONE, key)).toBe(monday);
    expect(dailyVisitor("2027-01-05", "197.234.1.2", IPHONE, key)).not.toBe(monday);
    expect(dailyVisitor("2027-01-04", "197.234.1.3", IPHONE, key)).not.toBe(monday);
    expect(monday).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(monday).not.toContain("197");
  });
});

describe("application installée", () => {
  it("appareil lu dans le navigateur", () => {
    expect([appPlatformOf(ANDROID), appPlatformOf(ANDROID_TABLET), appPlatformOf(IPHONE), appPlatformOf(WINDOWS), appPlatformOf(null)]).toEqual(["android", "android", "ios", "desktop", "desktop"]);
  });

  it("ouverte depuis l'icône : mode application (Android, ordinateur) ou écran d'accueil (iPhone)", () => {
    const win = (standalone: boolean | undefined, modes: string[]) => ({ navigator: { standalone } as Navigator & { standalone?: boolean }, matchMedia: (q: string) => ({ matches: modes.some((m) => q.includes(m)) }) as MediaQueryList });
    expect(openedFromIcon(win(undefined, ["standalone"]))).toBe(true);
    expect(openedFromIcon(win(true, []))).toBe(true);
    expect(openedFromIcon(win(false, []))).toBe(false);
    expect(openedFromIcon(win(undefined, ["browser"]))).toBe(false);
  });
});

describe("rubrique Visites : calculs", () => {
  it("période lue dans l'adresse, et taille des barres", () => {
    expect([visitDays("7"), visitDays("90"), visitDays("365"), visitDays("12"), visitDays(undefined)]).toEqual([7, 90, 365, 30, 30]);
    expect([trafficUnit(7), trafficUnit(30), trafficUnit(90), trafficUnit(365)]).toEqual(["day", "day", "week", "month"]);
  });

  it("chaque jour de la période a sa barre, même sans visite", () => {
    const series = trafficSeries([{ period: "2027-01-02", visits: 5, visitors: 3 }], [{ period: "2027-01-02", signups: 1 }], "day", "2026-12-31", "2027-01-02");
    expect(series).toEqual([
      { start: "2026-12-31", visits: 0, visitors: 0, signups: 0 },
      { start: "2027-01-01", visits: 0, visitors: 0, signups: 0 },
      { start: "2027-01-02", visits: 5, visitors: 3, signups: 1 },
    ]);
    expect(trafficSeries([], [], "week", "2026-12-31", "2027-01-05").map((p) => p.start)).toEqual(["2026-12-28", "2027-01-04"]);
    expect(trafficSeries([], [], "month", "2026-11-15", "2027-01-05").map((p) => p.start)).toEqual(["2026-11-01", "2026-12-01", "2027-01-01"]);
  });

  it("les lignes les plus fréquentes d'abord, le reste regroupé dans « autres »", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ dimension: "country" as const, key: `P${i}`, visits: i + 1, visitors: i + 1 }));
    const top = topShares([...rows, { dimension: "device", key: "mobile", visits: 99, visitors: 99 }], "country", 4);
    expect(top.map((r) => r.key)).toEqual(["P9", "P8", "P7", "autres"]);
    expect(top.at(-1)).toEqual({ key: "autres", visits: 28, visitors: 28 });
  });

  it("évolution par rapport à la période d'avant", () => {
    expect([trend(15, 10), trend(5, 10), trend(3, 0)]).toEqual([50, -50, null]);
  });
});

describe("rubrique Visites : accès et assemblage", () => {
  const now = new Date("2027-01-04T10:00:00Z"); // lundi
  const asked: string[] = [];
  const store: SiteTrafficStore = {
    totals: async (since, until) => (asked.push(`totals ${since} ${until}`), since === "2026-12-06" ? { visits: 40, visitors: 20 } : { visits: 60, visitors: 30 }),
    liveVisitors: async (since) => (asked.push(`live ${since.toISOString()}`), 2),
    periods: async (unit, since) => (asked.push(`periods ${unit} ${since}`), [{ period: "2027-01-04", visits: 6, visitors: 4 }]),
    breakdown: async () => [{ dimension: "source", key: "whatsapp", visits: 50, visitors: 25 }],
    signups: async () => [{ period: "2027-01-04", signups: 2 }],
    heardFrom: async () => [{ source: null, accounts: 1 }, { source: "whatsapp", accounts: 2 }],
    appInstalls: async (since, activeSince) => (asked.push(`apps ${since} ${activeSince}`), [{ platform: "ios", total: 1, recent: 0, active: 1 }, { platform: "android", total: 4, recent: 2, active: 3 }]),
  };
  const deps = { traffic: store, now: () => now };

  it("l'analyste voit les visites, le service client non", async () => {
    await expect(getSiteTraffic(deps, { id: "s1", role: "SUPPORT" }, { days: 30 })).rejects.toBeInstanceOf(ForbiddenError);
    expect(asked).toEqual([]);
    const traffic = await getSiteTraffic(deps, { id: "s2", role: "ANALYST" }, { days: 30 });
    expect(asked).toEqual([
      "totals 2026-12-06 2027-01-05",
      "totals 2026-11-06 2026-12-06",
      "totals 2027-01-04 2027-01-05",
      "live 2027-01-04T09:30:00.000Z",
      "periods day 2026-12-06",
      "apps 2026-12-06 2026-12-06",
    ]);
    expect(traffic.apps).toMatchObject({ total: 5, recent: 2, active: 4 });
    expect(traffic.apps.platforms.map((p) => p.platform)).toEqual(["android", "ios"]);
    expect(traffic).toMatchObject({ visitors: 20, visitorsTrend: -33, live: 2, signups: 3, conversion: 15, unit: "day" });
    expect(traffic.series).toHaveLength(30);
    expect(traffic.series.at(-1)).toEqual({ start: "2027-01-04", visits: 6, visitors: 4, signups: 2 });
    expect(traffic.heardFrom[0]).toEqual({ source: "whatsapp", accounts: 2 });
    expect(traffic.breakdown.source).toEqual([{ key: "whatsapp", visits: 50, visitors: 25 }]);
    expect(traffic.breakdown.device).toEqual([]);
  });
});
