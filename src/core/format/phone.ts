/**
 * Numéros de téléphone : normalisation E.164, affichage et masquage.
 *
 * Bénin : depuis le 30/11/2024, les numéros ont 10 chiffres et commencent par 01
 * (01 97 00 00 81). Un ancien numéro à 8 chiffres (97 00 00 81) est complété
 * automatiquement par 01 : beaucoup de personnes saisissent encore l'ancien format.
 */
import { type CountryCode, parsePhoneNumberFromString, type PhoneNumber } from "libphonenumber-js/max";

/** Numéro au format international E.164 (+2290197000081), validé. */
export type E164 = string & { readonly __brand: "E164" };

function parseValid(input: string, defaultCountry: CountryCode): PhoneNumber | undefined {
  const parsed = parsePhoneNumberFromString(input, defaultCountry);
  return parsed?.isValid() ? parsed : undefined;
}

/** Candidats « ancien format béninois » : 8 chiffres nationaux → préfixe 01. */
function legacyBeninCandidates(input: string, defaultCountry: CountryCode): string[] {
  const digits = input.replace(/\D/g, "");
  const candidates: string[] = [];
  if (defaultCountry === "BJ" && digits.length === 8) candidates.push(`01${digits}`);
  if (digits.length === 11 && digits.startsWith("229")) candidates.push(`+22901${digits.slice(3)}`);
  if (digits.length === 13 && digits.startsWith("00229")) candidates.push(`+22901${digits.slice(5)}`);
  return candidates;
}

/** Normalise une saisie libre. Renvoie null si le numéro n'est pas valide. */
export function normalizePhone(input: string, defaultCountry: CountryCode = "BJ"): E164 | null {
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 32) return null;

  const parsed =
    parseValid(trimmed, defaultCountry) ??
    legacyBeninCandidates(trimmed, defaultCountry)
      .map((candidate) => parseValid(candidate, defaultCountry))
      .find(Boolean);

  return parsed ? (parsed.number as E164) : null;
}

/** Indicatif du pays, sans « + » : « 229 ». */
export function callingCode(e164: E164): string {
  return parsePhoneNumberFromString(e164)?.countryCallingCode ?? "";
}

/** Vrai si l'indicatif fait partie des pays autorisés (anti-fraude aux envois, ALLOWED_PHONE_COUNTRIES). */
export function isAllowedPhoneCountry(e164: E164, allowedCallingCodes: readonly string[]): boolean {
  return allowedCallingCodes.includes(callingCode(e164));
}

/** « +229 01 97 00 00 81 » */
export function formatPhoneInternational(e164: E164): string {
  return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164;
}

/** « 01 97 00 00 81 » (format local, pour un numéro du pays de l'utilisateur) */
export function formatPhoneNational(e164: E164): string {
  return parsePhoneNumberFromString(e164)?.formatNational() ?? e164;
}

/**
 * « +229 01 ** ** ** 81 » : pour les journaux, l'administration et les messages
 * de sécurité. Garde l'indicatif, le premier et le dernier groupe.
 */
export function maskPhone(e164: string): string {
  const parsed = parsePhoneNumberFromString(e164);
  const groups = (parsed?.formatInternational() ?? e164).split(" ");
  if (groups.length < 3) {
    const digits = e164.replace(/\D/g, "");
    return digits.length > 4 ? `+${digits.slice(0, 3)}${"*".repeat(digits.length - 5)}${digits.slice(-2)}` : "***";
  }
  return groups
    .map((group, index) =>
      index === 0 || index === 1 || index === groups.length - 1 ? group : group.replace(/[0-9]/g, "*"),
    )
    .join(" ");
}
