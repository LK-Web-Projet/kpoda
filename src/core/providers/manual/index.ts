/**
 * Échéances saisies par la personne (loyer, scolarité, tontine, abonnement…) : documentation/idéé.md, section 7.5.
 * Le montant, la date et la récurrence sont stockés dans ManualSchedule ; le moteur `manual`
 * crée chaque échéance à sa date.
 */
import { defineProvider, type ProviderCategory, type ProviderDefinition } from "../contract";

function manual(
  code: string,
  label: string,
  icon: string,
  category: ProviderCategory,
  defaultSortOrder: number,
  example: string,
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
      {
        key: "name",
        label: "Nom",
        hint: `Ex. ${example}`,
        example,
        maxLength: 60,
        normalize: (v) => v.replace(/\s+/g, " ").trim(),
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
  manual("AUTRE", "Autre échéance", "📌", "other", 900, "Cotisation association"),
];
