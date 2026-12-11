"use server";

/**
 * Actions du back-office : connexion de l'équipe, déconnexion, gestion de l'équipe.
 * documentation/back-office.md ; securite.md, 4.2.
 *
 * Connexion : adresse professionnelle → code reçu par email → code de l'application (TOTP) → session 8 h.
 * Chaque action de gestion revérifie la session et la permission, puis passe par le noyau
 * (src/core/staff), qui contrôle encore la permission et journalise.
 */
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getEmailSender } from "@/channels/email";
import { enforce, type Permission } from "@/core/security";
import {
  createStaff,
  logoutStaff,
  requestStaffCode,
  resetStaffMfa,
  setStaffActive,
  STAFF_SESSION_TTL_MS,
  updateStaff,
  verifyStaffCode,
  verifyStaffMfa,
} from "@/core/staff";
import { COOKIES, PENDING_COOKIE_MAX_AGE, staffCookie } from "@/server/auth/cookies";
import { requestContext } from "@/server/auth/request";
import { staffDeps } from "@/server/staff/deps";
import { readStaffCodeCookie, encodeStaffCodeCookie } from "@/server/staff/pending";
import { requireStaff } from "@/server/staff/session";
import { type ActionState, idFrom, text, toActionState } from "./helpers";

// ─── Connexion ───

export async function requestStaffCodeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const email = text(formData, "email", 320);
  if (!email) return { error: "Indiquez votre adresse professionnelle.", field: "email" };
  const context = await requestContext();
  try {
    const requested = await requestStaffCode(staffDeps(), { email }, context, (to, code) =>
      getEmailSender().sendLoginCode(to, code, "staff"),
    );
    const jar = await cookies();
    jar.set(COOKIES.staffCode, encodeStaffCodeCookie(requested), { ...staffCookie, maxAge: PENDING_COOKIE_MAX_AGE });
    jar.delete(COOKIES.staffMfa);
  } catch (error) {
    return toActionState(error, "équipe : demande de code");
  }
  redirect("/admin/connexion/code");
}

export async function verifyStaffCodeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const code = text(formData, "code", 20) ?? "";
  const pending = await readStaffCodeCookie();
  if (!pending) return { error: "Cette demande a expiré. Recommencez la connexion." };
  const context = await requestContext();
  try {
    const mfa = await verifyStaffCode(staffDeps(), { tokenId: pending.tokenId, code }, context);
    const jar = await cookies();
    jar.delete(COOKIES.staffCode);
    jar.set(COOKIES.staffMfa, mfa.pending, { ...staffCookie, maxAge: PENDING_COOKIE_MAX_AGE });
  } catch (error) {
    return toActionState(error, "équipe : vérification du code");
  }
  redirect("/admin/connexion/double-authentification");
}

export async function verifyStaffMfaAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const code = text(formData, "code", 20) ?? "";
  const jar = await cookies();
  const context = await requestContext();
  try {
    const session = await verifyStaffMfa(staffDeps(), { pending: jar.get(COOKIES.staffMfa)?.value, code }, context);
    jar.delete(COOKIES.staffMfa);
    jar.set(COOKIES.staffSession, session.token, { ...staffCookie, maxAge: Math.floor(STAFF_SESSION_TTL_MS / 1000) });
  } catch (error) {
    return toActionState(error, "équipe : double authentification");
  }
  redirect("/admin");
}

export async function logoutStaffAction(): Promise<void> {
  const jar = await cookies();
  const context = await requestContext();
  await logoutStaff(staffDeps(), jar.get(COOKIES.staffSession)?.value, context);
  jar.delete(COOKIES.staffSession);
  redirect("/admin/connexion");
}

// ─── Gestion de l'équipe (SUPER_ADMIN) ───

/** Session de l'équipe + permission + 60 actions par minute au plus. */
async function staffActor(permission: Permission) {
  const current = await requireStaff(permission);
  await enforce(staffDeps().rateLimits, [["serverActionsPerSessionMinute", current.sessionId]], new Date());
  const context = await requestContext();
  return { actor: { id: current.staff.id, role: current.staff.role }, context };
}

export async function createStaffAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { actor, context } = await staffActor("team.manage");
    const created = await createStaff(
      staffDeps(),
      actor,
      { workEmail: text(formData, "workEmail", 320) ?? "", name: text(formData, "name", 80) ?? "", role: text(formData, "role", 20) ?? "" },
      context,
    );
    revalidatePath("/admin/equipe");
    return { ok: `${created.name} fait partie de l'équipe. À sa première connexion, il ou elle activera la double authentification.` };
  } catch (error) {
    return toActionState(error, "équipe : ajout");
  }
}

export async function updateStaffRoleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const staffId = idFrom(formData, "staffId");
  if (!staffId) return { error: "Membre introuvable." };
  try {
    const { actor, context } = await staffActor("team.manage");
    await updateStaff(staffDeps(), actor, { staffId, role: text(formData, "role", 20) ?? "" }, context);
    revalidatePath("/admin/equipe");
    return { ok: "Rôle enregistré." };
  } catch (error) {
    return toActionState(error, "équipe : rôle");
  }
}

export async function setStaffActiveAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const staffId = idFrom(formData, "staffId");
  if (!staffId) return { error: "Membre introuvable." };
  const active = formData.get("active") === "1";
  try {
    const { actor, context } = await staffActor("team.manage");
    const result = await setStaffActive(staffDeps(), actor, { staffId, active, reason: text(formData, "reason", 500) ?? "" }, context);
    revalidatePath("/admin/equipe");
    return {
      ok: active
        ? "Accès rétabli."
        : `Accès retiré${result.closedSessions > 0 ? ` : ${result.closedSessions} session${result.closedSessions > 1 ? "s" : ""} fermée${result.closedSessions > 1 ? "s" : ""}` : ""}.`,
    };
  } catch (error) {
    return toActionState(error, "équipe : accès");
  }
}

export async function resetStaffMfaAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const staffId = idFrom(formData, "staffId");
  if (!staffId) return { error: "Membre introuvable." };
  try {
    const { actor, context } = await staffActor("team.manage");
    await resetStaffMfa(staffDeps(), actor, { staffId, reason: text(formData, "reason", 500) ?? "" }, context);
    revalidatePath("/admin/equipe");
    return { ok: "Double authentification réinitialisée : une nouvelle clé sera demandée à la prochaine connexion." };
  } catch (error) {
    return toActionState(error, "équipe : double authentification");
  }
}
