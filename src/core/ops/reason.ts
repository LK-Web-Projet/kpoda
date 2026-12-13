import { z } from "zod";
import { ValidationError } from "../errors";

const schema = z
  .string()
  .trim()
  .min(5, "Expliquez en quelques mots pourquoi (au moins 5 caractères).")
  .max(500, "Le motif est trop long.");

/** Motif écrit d'une action sensible de l'équipe (gardé dans le journal d'audit). */
export function parseReason(value: string | undefined): string {
  const result = schema.safeParse(value ?? "");
  if (!result.success) throw new ValidationError(result.error.issues[0]?.message ?? "Motif invalide.", "reason");
  return result.data;
}
