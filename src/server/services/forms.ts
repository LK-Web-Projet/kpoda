/**
 * Données simples (sérialisables) pour les formulaires d'ajout de service.
 * Le contrat d'un fournisseur contient des fonctions (fetch, normalize…) qui ne doivent pas
 * partir vers le navigateur : on n'envoie que ce qui sert à l'affichage.
 */
import "server-only";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { isAutomatic, type ProviderDefinition, type ProviderFieldHelp } from "@/core/providers/contract";
import type { AddServiceProvider } from "@/components/kpoda/services/add-service-form";

/** Image d'aide servie depuis public/aide, seulement si le fichier existe (sinon : texte seul). */
export function helpImageIfPresent(image: ProviderFieldHelp["image"]): ProviderFieldHelp["image"] {
  if (!image || !/^\/aide\/[a-z0-9-]+\.(jpg|png|webp)$/.test(image.src)) return undefined;
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- chemin vérifié ci-dessus, dans public/aide
  return existsSync(join(process.cwd(), "public", image.src)) ? image : undefined;
}

/** Aide d'un champ, prête pour le navigateur : l'image seulement si elle existe. */
export function fieldHelp(help: ProviderFieldHelp | undefined): ProviderFieldHelp | undefined {
  if (!help) return undefined;
  const image = helpImageIfPresent(help.image);
  return {
    text: help.text,
    ...(help.caution ? { caution: help.caution } : {}),
    ...(help.seeLabel ? { seeLabel: help.seeLabel } : {}),
    ...(image ? { image } : {}),
  };
}

export function addServiceProvider(provider: ProviderDefinition): AddServiceProvider {
  return {
    code: provider.code,
    shortLabel: provider.shortLabel,
    automatic: isAutomatic(provider),
    fields: provider.fields.map((f) => ({
      key: f.key,
      label: f.label,
      hint: f.hint,
      example: f.example,
      maxLength: f.inputMaxLength ?? f.maxLength,
      uppercase: f.uppercase ?? false,
      optional: f.optional ?? false,
      suggestions: f.suggestions,
      help: fieldHelp(f.help),
    })),
  };
}

/** « AAAA-MM-JJ » d'aujourd'hui au Bénin. */
export function todayIso(now: Date, timeZone = "Africa/Porto-Novo"): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Description courte sous une tuile. */
export function providerTileDescription(provider: ProviderDefinition): string {
  if (isAutomatic(provider)) return provider.label.split("–")[1]?.trim() ?? "Suivi automatique";
  const examples: Record<string, string> = {
    LOYER: "Votre loyer chaque mois",
    SCOLARITE: "Frais d'école",
    TONTINE: "Votre cotisation",
    ABONNEMENT: "Télé, internet…",
    AUTRE: "Toute autre échéance",
  };
  return examples[provider.code] ?? "À saisir vous-même";
}
