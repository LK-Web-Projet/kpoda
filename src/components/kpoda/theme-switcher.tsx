"use client";

/**
 * Choix de l'apparence : Automatique (suit le téléphone), Clair, Sombre.
 * Boutons radio natifs (accessibles au clavier et aux lecteurs d'écran), présentés en tuiles.
 */
import { Moon, Smartphone, Sun, type LucideIcon } from "lucide-react";
import { useId } from "react";
import type { ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useThemePreference } from "./theme";

const OPTIONS: { value: ThemePreference; label: string; hint: string; icon: LucideIcon }[] = [
  { value: "system", label: "Automatique", hint: "Comme le téléphone", icon: Smartphone },
  { value: "light", label: "Clair", hint: "Fond sable", icon: Sun },
  { value: "dark", label: "Sombre", hint: "Fond nuit", icon: Moon },
];

export function ThemeSwitcher({ legend = "Apparence", className }: { legend?: string; className?: string }) {
  const [preference, setPreference] = useThemePreference();
  const name = useId();

  return (
    <fieldset className={cn("flex flex-col gap-3", className)}>
      <legend className="mb-1 font-heading text-lg font-bold">{legend}</legend>
      <div className="grid grid-cols-3 gap-2">
        {OPTIONS.map(({ value, label, hint, icon: Icon }) => (
          <label
            key={value}
            className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-card bg-card p-3 text-center ring-1 ring-border transition hover:ring-input has-checked:bg-accent has-checked:text-accent-foreground has-checked:ring-2 has-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
          >
            <input
              type="radio"
              name={name}
              value={value}
              checked={preference === value}
              onChange={() => setPreference(value)}
              className="sr-only"
            />
            <Icon aria-hidden className="size-6" />
            <span className="text-base font-semibold">{label}</span>
            <span className="text-sm text-muted-foreground">{hint}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
