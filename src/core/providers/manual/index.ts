/**
 * Échéances saisies par la personne (loyer, scolarité, tontine, abonnement…) : documentation/idéé.md, section 7.5.
 * Le montant, la date et la récurrence sont stockés dans ManualSchedule ; le moteur `manual`
 * crée chaque échéance à sa date.
 *
 * Un seul nom est demandé : c'est celui qu'on voit partout. « Autre échéance » demande aussi une catégorie,
 * facultative (« Location véhicule ») : elle prend la place de « Autre échéance » à l'écran et dans les filtres.
 */
import { defineProvider, type ProviderCategory, type ProviderDefinition, type ProviderField } from "../contract";

const oneLine = (value: string) => value.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim();

const CATEGORY: ProviderField = {
  key: "category",
  label: "Catégorie (facultatif)",
  hint: "Touchez une suggestion, ou écrivez la vôtre",
  maxLength: 30,
  optional: true,
  suggestions: ["Location véhicule", "Assurance", "Crédit", "Cotisation", "Impôts et taxes", "Santé", "Transport", "Gardiennage"],
  normalize: (v) => {
    const text = oneLine(v);
    return text.charAt(0).toLocaleUpperCase("fr") + text.slice(1);
  },
  botQuestion: "Quelle catégorie ? Choisissez dans la liste, ou écrivez la vôtre.",
};

function manual(
  code: string,
  label: string,
  icon: string,
  category: ProviderCategory,
  defaultSortOrder: number,
  example: string,
  before: readonly ProviderField[] = [],
): ProviderDefinition {
  return defineProvider({
    code,
    label,
    shortLabel: label,
    icon,
    category,
    kind: "MANUAL",
    version: "1.0.0",
    defaultSortOrder,
    fields: [
      ...before,
      {
        key: "name",
        label: "Nom",
        hint: "Vous le verrez dans votre liste et dans les rappels",
        example,
        maxLength: 40, // comme le nom d'un service (cleanLabel)
        normalize: oneLine,
        botQuestion: `Comment voulez-vous appeler cette échéance ? (ex. ${example})`,
      },
    ],
    // Une échéance manuelle n'est jamais partagée automatiquement avec quelqu'un d'autre :
    // chaque création donne un compte distinct.
    referenceKey: () => crypto.randomUUID(),
    reminders: { daysBefore: [3, 0] },
  });
}

export const manualProviders: readonly ProviderDefinition[] = [
  manual("LOYER", "Loyer", "🏠", "housing", 100, "Loyer maison"),
  manual("SCOLARITE", "Scolarité", "🎒", "school", 110, "Scolarité Afi"),
  manual("TONTINE", "Tontine", "🤝", "other", 120, "Tontine du marché"),
  // Abonnement sans API (télévision, internet, salle de sport…) : la personne saisit
  // le montant et la date de renouvellement, et reçoit les mêmes rappels.
  manual("ABONNEMENT", "Abonnement", "🔁", "subscription", 130, "Abonnement télé"),
  manual("AUTRE", "Autre échéance", "📌", "other", 900, "Toyota de Koffi", [CATEGORY]),
];
