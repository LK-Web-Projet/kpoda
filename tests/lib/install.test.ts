import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { installMode, IOS_GUIDE, isIosSafari, isPostponed, shouldAnnounce } from "@/lib/install";

const ANDROID = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
const mode = (over: Partial<Parameters<typeof installMode>[0]>) =>
  installMode({ standalone: false, justInstalled: false, canPrompt: false, userAgent: ANDROID, touchPoints: 5, ...over });

describe("Installer Kpoda : ce qu'on propose", () => {
  it("selon l'appareil", () => {
    expect(mode({ canPrompt: true })).toBe("prompt");
    expect(mode({})).toBe("menu");
    expect(mode({ userAgent: IPHONE })).toBe("ios");
    expect(mode({ userAgent: MAC, touchPoints: 5 })).toBe("ios"); // iPad récent
    expect(mode({ userAgent: MAC, touchPoints: 0 })).toBe("menu");
  });

  it("installée : plus rien à proposer", () => {
    expect(mode({ standalone: true, canPrompt: true })).toBe("installed");
    expect(mode({ justInstalled: true })).toBe("done");
  });

  it("« Plus tard » vaut 30 jours ; une valeur abîmée ne bloque rien", () => {
    const now = Date.UTC(2026, 11, 13);
    const day = 24 * 60 * 60 * 1000;
    expect(isPostponed(null, now)).toBe(false);
    expect(isPostponed(String(now - 29 * day), now)).toBe(true);
    expect(isPostponed(String(now - 30 * day), now)).toBe(false);
    expect(isPostponed(String(now + day), now)).toBe(false);
    expect(isPostponed("abc", now)).toBe(false);
  });
});

describe("Manifeste", () => {
  it("a ce que Chrome exige : nom, départ, affichage, icônes 192 et 512 aux bonnes tailles", () => {
    const m = manifest();
    expect(m).toMatchObject({ short_name: "Kpoda", start_url: "/accueil", display: "standalone" });
    for (const purpose of ["any", "maskable"]) {
      expect(m.icons!.filter((i) => i.purpose === purpose).map((i) => i.sizes)).toEqual(["192x192", "512x512"]);
    }
    for (const icon of m.icons!) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- chemins du manifeste, dans le dépôt
      const png = readFileSync(`public${icon.src}`);
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(icon.sizes); // en-tête PNG
    }
  });
});

describe("Service worker : rien de privé sur l'appareil", () => {
  it("ne garde que la page « Pas de connexion »", () => {
    const code = readFileSync("public/sw.js", "utf8");
    expect(code.match(/cache\.(add|addAll|put)\(/g)).toEqual(["cache.add("]);
    expect(code).toContain('OFFLINE_PAGE = "/hors-ligne.html"');
    expect(readFileSync("public/hors-ligne.html", "utf8")).not.toMatch(/<script/);
  });
});

describe("Invitation à installer lancée depuis le back-office", () => {
  const LAUNCH = Date.UTC(2027, 0, 2, 10);

  it("une fois par appareil : montrée si l'appareil ne l'a pas vue depuis le lancement", () => {
    expect(shouldAnnounce(0, null)).toBe(false); // jamais lancée
    expect(shouldAnnounce(LAUNCH, null)).toBe(true); // jamais vue sur cet appareil
    expect(shouldAnnounce(LAUNCH, String(LAUNCH - 60_000))).toBe(true); // vue avant ce lancement
    expect(shouldAnnounce(LAUNCH, String(LAUNCH + 60_000))).toBe(false); // déjà vue : plus jamais, jusqu'au prochain lancement
    expect(shouldAnnounce(LAUNCH, "n'importe quoi")).toBe(true);
    expect(shouldAnnounce(Number.NaN, null)).toBe(false);
  });

  it("iPhone : Safari, ou un autre navigateur (il faudra passer par Safari)", () => {
    expect(isIosSafari(IPHONE)).toBe(true);
    expect(isIosSafari("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/143.0 Mobile/15E148 Safari/604.1")).toBe(false);
    expect(isIosSafari("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/FBIOS;FBAV/500.0]")).toBe(false);
  });

  it("les captures du guide iPhone existent, en WebP, avec un texte de remplacement", () => {
    const images = IOS_GUIDE.flatMap((step) => (step.image ? [step.image] : []));
    expect(images.length).toBeGreaterThanOrEqual(4);
    for (const image of images) {
      const file = "public" + image.src;
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- chemins écrits dans le code (IOS_GUIDE)
      expect(existsSync(file), file).toBe(true);
      expect(image.alt.length).toBeGreaterThan(20);
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- idem
      const bytes = readFileSync(file);
      expect(bytes.subarray(0, 4).toString()).toBe("RIFF");
      expect(bytes.subarray(8, 12).toString()).toBe("WEBP");
    }
  });
});
