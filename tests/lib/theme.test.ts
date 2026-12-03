import { describe, expect, it } from "vitest";
import { isThemePreference, resolveTheme, THEME_SCRIPT, THEME_STORAGE_KEY } from "@/lib/theme";

describe("thème", () => {
  it("n'accepte que les trois préférences connues", () => {
    expect(isThemePreference("system")).toBe(true);
    expect(isThemePreference("light")).toBe(true);
    expect(isThemePreference("dark")).toBe(true);
    expect(isThemePreference("Dark")).toBe(false);
    expect(isThemePreference("")).toBe(false);
    expect(isThemePreference(null)).toBe(false);
    expect(isThemePreference(1)).toBe(false);
  });

  it("« Automatique » suit le téléphone ; Clair et Sombre l'emportent", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  /** Exécute le script d'en-tête dans un faux navigateur et renvoie le thème appliqué. */
  function runScript(stored: string | null, systemDark: boolean, storageThrows = false) {
    const classes = new Set<string>();
    const documentElement = {
      classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) },
      style: { colorScheme: "" },
    };
    const localStorage = {
      getItem: (key: string) => {
        if (storageThrows) throw new Error("stockage bloqué");
        return key === THEME_STORAGE_KEY ? stored : null;
      },
    };
    const window = { matchMedia: () => ({ matches: systemDark }) };
    new Function("localStorage", "window", "document", THEME_SCRIPT)(localStorage, window, { documentElement });
    return { dark: classes.has("dark"), colorScheme: documentElement.style.colorScheme };
  }

  it("le script d'en-tête donne le même résultat que resolveTheme", () => {
    for (const stored of [null, "system", "light", "dark", "n'importe quoi"]) {
      for (const systemDark of [true, false]) {
        const pref = isThemePreference(stored) ? stored : "system";
        const expected = resolveTheme(pref, systemDark);
        expect(runScript(stored, systemDark)).toEqual({ dark: expected === "dark", colorScheme: expected });
      }
    }
  });

  it("le script d'en-tête ne plante pas si le stockage est bloqué", () => {
    expect(() => runScript(null, true, true)).not.toThrow();
  });
});
