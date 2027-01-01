/**
 * Visite de la vitrine, envoyée par le navigateur (src/components/kpoda/visit-beacon.tsx).
 * Règles : src/core/analytics/site-visit.ts. Ni cookie posé, ni adresse IP gardée.
 *
 * Répond toujours 204, même quand la visite est écartée : rien à dire à la page, rien à apprendre à un robot.
 * Écartées : autre site que Kpoda, robots, page non mesurée, client déjà connecté, trop de visites d'une même adresse.
 */
import type { NextRequest } from "next/server";
import { countryOf, deviceOf, isBot, isTrackedPath, sourceOf, cleanTag } from "@/core/analytics/site-visit";
import { beninDay } from "@/core/ops";
import { consume } from "@/core/security";
import { ipIndex, visitorOfDay } from "@/lib/crypto";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { prismaRateLimitStore } from "@/lib/stores/security";
import { prismaSiteVisitStore } from "@/lib/stores/site-visits";
import { COOKIES } from "@/server/auth/cookies";
import { clientIp } from "@/server/auth/request";

const MAX_BODY = 4096;
const done = () => new Response(null, { status: 204 });

type Payload = { path?: unknown; referrer?: unknown; utmSource?: unknown; utmCampaign?: unknown };

export async function POST(request: NextRequest) {
  try {
    const h = request.headers;
    const ownHost = request.nextUrl.host;
    // Même site seulement : une autre page ne peut pas gonfler les chiffres.
    const fetchSite = h.get("sec-fetch-site");
    if (fetchSite !== null && fetchSite !== "same-origin") return done();
    const origin = h.get("origin");
    if (origin !== null && !sameHost(origin, ownHost)) return done();

    const userAgent = h.get("user-agent") ?? "";
    if (isBot(userAgent)) return done();
    // Un client connecté n'est pas un nouveau visiteur (et l'équipe qui teste non plus, une fois connectée).
    if (request.cookies.has(COOKIES.session)) return done();

    const text = await request.text();
    if (text.length === 0 || text.length > MAX_BODY) return done();
    const payload = parse(text);
    if (!payload || !isTrackedPath(payload.path)) return done();

    const ip = clientIp(h);
    if (ip) {
      const limit = await consume(prismaRateLimitStore(db), "siteVisitPerIpHour", ipIndex(ip));
      if (!limit.allowed) return done();
    }

    const { source, referrer } = sourceOf({ utmSource: payload.utmSource, referrer: payload.referrer, ownHost });
    await prismaSiteVisitStore(db).append({
      path: payload.path,
      source,
      referrer,
      campaign: cleanTag(payload.utmCampaign),
      device: deviceOf(userAgent),
      country: countryOf(h.get("x-vercel-ip-country") ?? h.get("cf-ipcountry")),
      visitor: visitorOfDay(beninDay(new Date()), ip ?? "local", userAgent.slice(0, 512)),
    });
  } catch (error) {
    // Une visite perdue ne gêne personne : on le note, la page ne voit rien.
    logger.warn("Visite non enregistrée", { error: error instanceof Error ? error.name : "inconnue" });
  }
  return done();
}

function sameHost(origin: string, host: string): boolean {
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function parse(text: string): Payload | null {
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Payload) : null;
  } catch {
    return null;
  }
}
