/**
 * Session de l'équipe (back-office), lue une fois par requête.
 *
 * - `getCurrentStaff()` : session valide ou null ;
 * - `requireStaff(permission?)` : redirige vers /admin/connexion sans session ; sans la permission,
 *   renvoie vers l'accueil du back-office (le menu ne montre de toute façon que ce qui est permis).
 *
 * Chaque page et chaque action revérifie elle-même : le menu et proxy.ts ne sont que des raccourcis.
 */
import "server-only";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { can, type Permission } from "@/core/security";
import { type ValidStaffSession, validateStaffSession } from "@/core/staff";
import { COOKIES } from "@/server/auth/cookies";
import { staffDeps } from "./deps";

export type CurrentStaff = ValidStaffSession;

export const getCurrentStaff = cache(async (): Promise<CurrentStaff | null> => {
  const token = (await cookies()).get(COOKIES.staffSession)?.value;
  await io();
  return validateStaffSession(staffDeps(), token);
});

export async function requireStaff(permission?: Permission): Promise<CurrentStaff> {
  const current = await getCurrentStaff();
  if (!current) redirect("/admin/connexion");
  if (permission && !can(current.staff.role, permission)) redirect("/admin?refus=1");
  return current;
}
