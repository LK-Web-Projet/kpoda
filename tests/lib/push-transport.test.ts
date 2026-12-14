/** Remise au service du navigateur : message vraiment chiffré pour l'appareil (RFC 8291), demande signée (RFC 8292). */
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { parsePushSubscription } from "@/core/push";
import { fromBase64Url, pushAbility, toBase64Url } from "@/lib/push-device";

vi.mock("server-only", () => ({}));
const { createPushTransport } = await import("@/lib/push/transport");

const browser = createECDH("prime256v1");
browser.generateKeys();
const auth = randomBytes(16);
const device = {
  id: "d1",
  ...parsePushSubscription({ endpoint: "https://fcm.googleapis.com/fcm/send/secret-appareil", publicKey: browser.getPublicKey("base64url"), auth: auth.toString("base64url") }),
};
const message = { title: "Kpoda", body: "1 facture à regarder.", path: "/notifications", tag: "n1" };
const keys = generateVAPIDKeys();

/** Ce que fait le navigateur à la réception. */
function open(body: Uint8Array): unknown {
  const data = Buffer.from(body);
  const salt = data.subarray(0, 16);
  const sender = data.subarray(21, 21 + data[20]!);
  const sealed = data.subarray(21 + data[20]!);
  const hkdf = (secret: Buffer, from: Buffer, info: Buffer, length: number) => Buffer.from(hkdfSync("sha256", secret, from, info, length));
  const ikm = hkdf(browser.computeSecret(sender), auth, Buffer.concat([Buffer.from("WebPush: info\0"), browser.getPublicKey(), sender]), 32);
  const key = hkdf(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
  const decipher = createDecipheriv("aes-128-gcm", key, nonce, { authTagLength: 16 });
  decipher.setAuthTag(sealed.subarray(-16));
  const clear = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
  return JSON.parse(clear.subarray(0, clear.lastIndexOf(2)).toString("utf8"));
}

function setup(respond: () => Response | Promise<Response>, appUrl = "https://kpoda.test") {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return respond();
  }) as unknown as typeof fetch;
  return { calls, transport: createPushTransport({ keys: async () => keys, appUrl, fetch: fake, retryAfterMs: 0 }) };
}

describe("remise d'une notification", () => {
  it("l'appareil seul peut la lire ; la demande est signée au nom de Kpoda", async () => {
    const { calls, transport } = setup(() => new Response(null, { status: 201 }));
    expect(await transport.send(device, message, 86_400)).toBe("sent");
    const { url, init } = calls[0]!;
    const headers = init.headers as Record<string, string>;
    expect(url).toBe(device.endpoint);
    expect(init).toMatchObject({ method: "POST", redirect: "error" });
    expect(headers).toMatchObject({ TTL: "86400", Urgency: "high", "Content-Encoding": "aes128gcm" });
    expect(Buffer.from(init.body as Uint8Array).includes("facture")).toBe(false);
    expect(open(init.body as Uint8Array)).toEqual(message);

    const [, token = "", key = ""] = /^vapid t=([^,]+), k=(.+)$/.exec(headers.Authorization!) ?? [];
    expect(key).toBe(keys.publicKey);
    const [head, payload, signature] = token.split(".") as [string, string, string];
    expect(JSON.parse(Buffer.from(payload, "base64url").toString())).toMatchObject({ aud: "https://fcm.googleapis.com", sub: "https://kpoda.test" });
    const point = Buffer.from(keys.publicKey, "base64url");
    const jwk = { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") };
    const publicKey = createPublicKey({ key: jwk, format: "jwk" });
    expect(verify("sha256", Buffer.from(`${head}.${payload}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
  });

  it("appareil disparu : « gone » ; tout autre refus : une erreur sans l'adresse de l'appareil", async () => {
    for (const status of [404, 410]) expect(await setup(() => new Response(null, { status })).transport.send(device, message, 60)).toBe("gone");
    for (const status of [400, 403, 413, 429, 500]) {
      await expect(setup(() => new Response("détail", { status })).transport.send(device, message, 60)).rejects.toThrow(`refus HTTP ${status}`);
    }
    const down = setup(() => Promise.reject(new TypeError(`fetch failed ${device.endpoint}`)));
    await expect(down.transport.send(device, message, 60)).rejects.toThrow(/^service de notification injoignable$/);
  });

  it("refus passager : un second essai, un seul ; refus définitif ou délai dépassé : aucun", async () => {
    const answers = (...list: Array<number | Error>) =>
      setup(() => {
        const next = list.shift()!;
        return typeof next === "number" ? new Response(null, { status: next }) : Promise.reject(next);
      });
    for (const first of [503, 429, new TypeError("fetch failed")]) {
      const t = answers(first, 201);
      expect(await t.transport.send(device, message, 60)).toBe("sent");
      expect(t.calls).toHaveLength(2);
    }
    const twice = answers(503, 503, 201);
    await expect(twice.transport.send(device, message, 60)).rejects.toThrow("refus HTTP 503");
    const late = answers(new DOMException("trop long", "TimeoutError"), 201);
    await expect(late.transport.send(device, message, 60)).rejects.toThrow("injoignable");
    const refused = answers(403, 201);
    await expect(refused.transport.send(device, message, 60)).rejects.toThrow("refus HTTP 403");
    expect([twice, late, refused].map((t) => t.calls.length)).toEqual([2, 1, 1]);
  });
});

describe("côté appareil", () => {
  it("ce qu'on propose selon le téléphone", () => {
    expect(pushAbility({ supported: true, permission: "default", install: "menu" })).toBe("ready");
    expect(pushAbility({ supported: true, permission: "granted", install: "installed" })).toBe("ready");
    expect(pushAbility({ supported: true, permission: "denied", install: "prompt" })).toBe("blocked");
    // iPhone dans Safari : seulement une fois installé sur l'écran d'accueil.
    expect(pushAbility({ supported: false, permission: null, install: "ios" })).toBe("install");
    expect(pushAbility({ supported: false, permission: null, install: "menu" })).toBe("unsupported");
    expect(pushAbility({ supported: false, permission: null, install: "installed" })).toBe("unsupported");
  });

  it("clés en base64url, dans les deux sens", () => {
    const bytes = fromBase64Url(keys.publicKey);
    expect(bytes).toHaveLength(65);
    expect(toBase64Url(bytes.buffer)).toBe(keys.publicKey);
  });
});
