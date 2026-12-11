/**
 * Point d'entrée des actions du back-office : session de l'équipe + permission + 60 actions par
 * minute au plus. Le noyau revérifie la permission ; ceci évite d'aller plus loin pour rien.
 */
import "server-only";
import { enforce, type Permission } from "@/core/security";
import { requestContext } from "@/server/auth/request";
import { staffDeps } from "./deps";
import { requireStaff } from "./session";

export async function staffActor(permission: Permission) {
  const current = await requireStaff(permission);
  await enforce(staffDeps().rateLimits, [["serverActionsPerSessionMinute", current.sessionId]], new Date());
  const context = await requestContext();
  return { actor: { id: current.staff.id, role: current.staff.role }, context };
}
