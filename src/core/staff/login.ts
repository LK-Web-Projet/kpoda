/**
 * Connexion de l'équipe au back-office (documentation/back-office.md ; securite.md, 4.2).
 *
 * 1. Code à 6 chiffres envoyé sur l'adresse professionnelle (10 min, 5 essais, usage unique).
 *    Réponse identique que l'adresse appartienne à l'équipe ou non : un leurre est créé.
 * 2. Double authentification obligatoire par application (TOTP) ; jamais par SMS.
 *    À la première connexion, le membre enregistre la clé dans son application.
 *    Un code TOTP ne sert qu'une fois (anti-rejeu par pas de 30 s).
 * 3. Session de 8 h, sans prolongation : il faut se reconnecter chaque jour de travail.
 *
 * Entre les deux étapes, le navigateur garde un jeton « en attente » (cookie de 10 min) :
 * `${tokenId}.${secret}`, dont seule l'empreinte du secret est en base.
 */
import { enforceWithAudit, FAILURE_BLOCK_MS, registerFailure } from "../auth/login-code";
import { maskEmail, normalizeEmail } from "../auth/identity";
import type { AuthTokenRecord } from "../auth/types";
import { AuthError, ValidationError } from "../errors";
import { assertNotBlocked, consume, recordAudit } from "../security";
import { type StaffDeps, type StaffRecord, type StaffRequestContext, staffNow } from "./types";

export const STAFF_CODE_TTL_MS = 10 * 60 * 1000;
export const STAFF_MFA_TTL_MS = 10 * 60 * 1000;
export const STAFF_MAX_ATTEMPTS = 5;
/** Session de l'équipe : 8 h, durée absolue. */
export const STAFF_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const MAX_TOKEN_LENGTH = 160;

const EXPIRED_MESSAGE = "Ce code n'est plus valable. Recommencez la connexion.";
const codeContext = (targetHash: string) => `staff_code:${targetHash}`;

export type StaffCodeSender = (to: string, code: string) => Promise<void>;

export type RequestedStaffCode = { readonly tokenId: string; readonly expiresAt: Date; readonly maskedTarget: string };

/**
 * Étape 1 : envoi du code. L'email ne part que vers un membre actif de l'équipe, mais la réponse
 * est la même dans tous les cas (aucune énumération des adresses de l'équipe).
 */
export async function requestStaffCode(
  deps: StaffDeps,
  input: { email: string },
  context: StaffRequestContext,
  send: StaffCodeSender,
): Promise<RequestedStaffCode> {
  const now = staffNow(deps);
  const email = normalizeEmail(input.email);
  if (!email) throw new ValidationError("Cette adresse email ne semble pas valide.", "email");
  const targetHash = deps.crypto.index("email", email);

  await assertNotBlocked(
    deps.blocklist,
    context.ipHash ? [["email", targetHash], ["ip", context.ipHash]] : [["email", targetHash]],
    now,
  );
  await enforceWithAudit(
    deps,
    context.ipHash
      ? [
          ["staffCodeRequestPerEmailHour", targetHash],
          ["codeRequestPerIpHour", context.ipHash],
        ]
      : [["staffCodeRequestPerEmailHour", targetHash]],
    context.ipHash,
  );

  const staff = await deps.staff.findByEmail(email);
  const member = staff?.active ? staff : null;

  await deps.tokens.revokeOpenTokens("staff_code", targetHash, now);
  const code = deps.crypto.numericCode();
  const expiresAt = new Date(now.getTime() + STAFF_CODE_TTL_MS);
  const token = await deps.tokens.createToken({
    kind: "staff_code",
    channel: "email",
    targetHash,
    target: email,
    codeHash: deps.crypto.codeHash(code, codeContext(targetHash)),
    device: context.device,
    // Leurre sans membre : aucun code ne pourra l'ouvrir (voir verifyStaffCode).
    userId: member?.id ?? null,
    expiresAt,
  });
  if (member) await send(email, code);
  return { tokenId: token.id, expiresAt, maskedTarget: maskEmail(email) };
}

function isOpen(token: AuthTokenRecord | null, kind: "staff_code" | "staff_mfa", now: Date): token is AuthTokenRecord {
  return (
    token !== null &&
    token.kind === kind &&
    token.usedAt === null &&
    token.expiresAt.getTime() > now.getTime() &&
    token.attempts < STAFF_MAX_ATTEMPTS
  );
}

function wrongCodeMessage(attempts: number): string {
  const remaining = STAFF_MAX_ATTEMPTS - attempts;
  return remaining > 0
    ? `Code incorrect. Il vous reste ${remaining} essai${remaining > 1 ? "s" : ""}.`
    : "Code incorrect. Recommencez la connexion.";
}

function cleanSixDigits(code: string): string {
  const value = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(value)) throw new ValidationError("Le code a 6 chiffres.", "code");
  return value;
}

export type PendingStaffMfa = {
  /** Valeur du cookie « en attente » : `${tokenId}.${secret}`. */
  readonly pending: string;
  readonly expiresAt: Date;
  /** Vrai à la première connexion : il faut d'abord enregistrer la clé dans l'application. */
  readonly enrolling: boolean;
};

/** Étape 2 : code reçu par email → passage à la double authentification. */
export async function verifyStaffCode(
  deps: StaffDeps,
  input: { tokenId: string; code: string },
  context: StaffRequestContext,
): Promise<PendingStaffMfa> {
  const now = staffNow(deps);
  const code = cleanSixDigits(input.code);
  if (context.ipHash) await enforceWithAudit(deps, [["codeVerifyPerIpHour", context.ipHash]], context.ipHash);

  const token = await deps.tokens.findToken(input.tokenId);
  if (!isOpen(token, "staff_code", now) || !token.targetHash) throw new AuthError("expired", EXPIRED_MESSAGE);

  await assertNotBlocked(
    deps.blocklist,
    context.ipHash ? [["email", token.targetHash], ["ip", context.ipHash]] : [["email", token.targetHash]],
    now,
  );

  if (!deps.crypto.codeMatches(code, token.codeHash, codeContext(token.targetHash))) {
    const attempts = await deps.tokens.recordFailedAttempt(token.id);
    await recordAudit(deps.audit, {
      action: "security.otp_failed",
      actorType: "system",
      targetType: "auth_token",
      targetId: token.id,
      ipHash: context.ipHash,
      metadata: { channel: "email", stage: "staff_code", attempts },
    });
    await registerFailure(deps, "email", token.targetHash, context.ipHash);
    throw new AuthError("invalid_code", wrongCodeMessage(attempts));
  }

  if (!token.userId || !(await deps.tokens.consumeToken(token.id, now))) {
    throw new AuthError("expired", EXPIRED_MESSAGE);
  }
  const staff = await deps.staff.find(token.userId);
  if (!staff?.active) throw new AuthError("inactive_account", "Ce compte de l'équipe est désactivé.");

  const enrolling = staff.mfaSecret === null;
  const secret = deps.crypto.randomToken();
  const expiresAt = new Date(now.getTime() + STAFF_MFA_TTL_MS);
  await deps.tokens.revokeOpenTokens("staff_mfa", token.targetHash, now);
  const mfa = await deps.tokens.createToken({
    kind: "staff_mfa",
    channel: "email",
    targetHash: token.targetHash,
    // Première connexion : la clé TOTP proposée, chiffrée en base jusqu'à sa confirmation.
    target: enrolling ? deps.totp.newSecret() : null,
    codeHash: deps.crypto.tokenHash(secret),
    device: context.device,
    userId: staff.id,
    expiresAt,
  });
  return { pending: `${mfa.id}.${secret}`, expiresAt, enrolling };
}

type OpenMfa = { readonly token: AuthTokenRecord; readonly staff: StaffRecord; readonly totpSecret: string; readonly enrolling: boolean };

/** Jeton « en attente » valide et cohérent avec l'état du membre, ou null. */
async function openMfa(deps: StaffDeps, pending: string | null | undefined, now: Date): Promise<OpenMfa | null> {
  if (!pending || pending.length > MAX_TOKEN_LENGTH) return null;
  const dot = pending.indexOf(".");
  if (dot <= 0) return null;
  const token = await deps.tokens.findToken(pending.slice(0, dot));
  if (!isOpen(token, "staff_mfa", now) || !token.userId) return null;
  if (deps.crypto.tokenHash(pending.slice(dot + 1)) !== token.codeHash) return null;

  const staff = await deps.staff.find(token.userId);
  if (!staff?.active) return null;
  if (token.target !== null) {
    // Inscription en cours : refusée si une clé a été enregistrée entre-temps (autre onglet).
    return staff.mfaSecret === null ? { token, staff, totpSecret: token.target, enrolling: true } : null;
  }
  return staff.mfaSecret ? { token, staff, totpSecret: staff.mfaSecret, enrolling: false } : null;
}

export type StaffMfaChallenge = {
  readonly name: string;
  readonly maskedEmail: string;
  readonly expiresAt: Date;
  /** Présent seulement à la première connexion : clé à enregistrer dans l'application. */
  readonly enrollment: { readonly secret: string; readonly uri: string } | null;
};

/** Écran de double authentification : ce qu'il faut afficher, ou null (recommencer la connexion). */
export async function getStaffMfaChallenge(deps: StaffDeps, pending: string | null | undefined): Promise<StaffMfaChallenge | null> {
  const open = await openMfa(deps, pending, staffNow(deps));
  if (!open) return null;
  return {
    name: open.staff.name,
    maskedEmail: maskEmail(open.staff.workEmail),
    expiresAt: open.token.expiresAt,
    enrollment: open.enrolling
      ? { secret: open.totpSecret, uri: deps.totp.uri(open.totpSecret, open.staff.workEmail) }
      : null,
  };
}

export type StartedStaffSession = { readonly token: string; readonly expiresAt: Date; readonly staffId: string };

/** Étape 3 : code de l'application → session de 8 h. */
export async function verifyStaffMfa(
  deps: StaffDeps,
  input: { pending: string | null | undefined; code: string },
  context: StaffRequestContext,
): Promise<StartedStaffSession> {
  const now = staffNow(deps);
  const code = cleanSixDigits(input.code);
  if (context.ipHash) await enforceWithAudit(deps, [["codeVerifyPerIpHour", context.ipHash]], context.ipHash);

  const open = await openMfa(deps, input.pending, now);
  if (!open || !open.token.targetHash) throw new AuthError("expired", EXPIRED_MESSAGE);
  const { token, staff } = open;
  const targetHash = open.token.targetHash;
  await assertNotBlocked(
    deps.blocklist,
    context.ipHash ? [["email", targetHash], ["ip", context.ipHash]] : [["email", targetHash]],
    now,
  );

  const step = deps.totp.verify(open.totpSecret, code, now);
  if (step === null) {
    const attempts = await deps.tokens.recordFailedAttempt(token.id);
    await recordAudit(deps.audit, {
      action: "security.otp_failed",
      actorType: "system",
      targetType: "staff",
      targetId: staff.id,
      ipHash: context.ipHash,
      metadata: { stage: open.enrolling ? "staff_mfa_enroll" : "staff_mfa", attempts },
    });
    const perStaff = await consume(deps.rateLimits, "staffMfaFailuresPerStaffHour", staff.id, now);
    if (!perStaff.allowed) {
      await deps.blocklist.block("email", targetHash, new Date(now.getTime() + FAILURE_BLOCK_MS), "Trop de codes faux (équipe)");
      await recordAudit(deps.audit, {
        action: "security.blocked",
        actorType: "system",
        targetType: "staff",
        targetId: staff.id,
        ipHash: context.ipHash,
        metadata: { type: "email", rule: "staffMfaFailuresPerStaffHour", minutes: FAILURE_BLOCK_MS / 60_000 },
      });
    }
    await registerFailure(deps, "email", targetHash, context.ipHash);
    throw new AuthError("invalid_code", wrongCodeMessage(attempts));
  }

  // Un code déjà accepté ne rouvre jamais une session (code vu par-dessus l'épaule, rejoué).
  if (!(await deps.staff.claimMfaStep(staff.id, step))) {
    throw new AuthError("invalid_code", "Ce code a déjà servi. Attendez le suivant dans l'application.");
  }
  if (!(await deps.tokens.consumeToken(token.id, now))) throw new AuthError("expired", EXPIRED_MESSAGE);

  if (open.enrolling) {
    await deps.staff.update(staff.id, { mfaSecret: open.totpSecret });
    await recordAudit(deps.audit, {
      action: "staff.mfa_enrolled",
      actorType: "staff",
      actorId: staff.id,
      targetType: "staff",
      targetId: staff.id,
      ipHash: context.ipHash,
      metadata: { method: "totp" },
    });
  }

  const sessionToken = deps.crypto.randomToken();
  const expiresAt = new Date(now.getTime() + STAFF_SESSION_TTL_MS);
  const session = await deps.staff.createSession(
    { tokenHash: deps.crypto.tokenHash(sessionToken), staffId: staff.id, ipHash: context.ipHash, expiresAt },
    now,
  );
  await deps.staff.update(staff.id, { lastLoginAt: now });
  await recordAudit(deps.audit, {
    action: "staff.login",
    actorType: "staff",
    actorId: staff.id,
    targetType: "staff_session",
    targetId: session.id,
    ipHash: context.ipHash,
    metadata: { mfa: "totp", enrolled: open.enrolling },
  });
  return { token: sessionToken, expiresAt, staffId: staff.id };
}

export type ValidStaffSession = { readonly sessionId: string; readonly staff: StaffRecord; readonly expiresAt: Date };

/** Jeton du cookie → session valide, ou null (absente, expirée, membre désactivé). */
export async function validateStaffSession(deps: StaffDeps, token: string | null | undefined): Promise<ValidStaffSession | null> {
  if (!token || token.length > MAX_TOKEN_LENGTH) return null;
  const now = staffNow(deps);
  const session = await deps.staff.findSession(deps.crypto.tokenHash(token));
  if (!session) return null;
  if (session.expiresAt.getTime() <= now.getTime()) {
    await deps.staff.deleteSession(session.id);
    return null;
  }
  const staff = await deps.staff.find(session.staffId);
  if (!staff?.active) return null;
  return { sessionId: session.id, staff, expiresAt: session.expiresAt };
}

export async function logoutStaff(deps: StaffDeps, token: string | null | undefined, context: StaffRequestContext): Promise<void> {
  const valid = await validateStaffSession(deps, token);
  if (!valid) return;
  await deps.staff.deleteSession(valid.sessionId);
  await recordAudit(deps.audit, {
    action: "staff.logout",
    actorType: "staff",
    actorId: valid.staff.id,
    targetType: "staff_session",
    targetId: valid.sessionId,
    ipHash: context.ipHash,
  });
}
