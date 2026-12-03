/**
 * Sessions maison (documentation/securite.md, section 4.1) :
 * - jeton aléatoire de 256 bits dans un cookie HttpOnly ; seule son empreinte SHA-256 est en base ;
 * - 30 jours glissants : la date de fin est repoussée au plus une fois par jour d'activité ;
 * - un nouveau jeton à chaque connexion (jamais de réutilisation d'un identifiant existant) ;
 * - déconnexion à distance depuis « Mes appareils ».
 */
import { AuthError } from "../errors";
import { recordAudit } from "../security";
import { type AccountUser, type AuthDeps, type AuthMethod, nowOf, type SessionRecord } from "./types";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Intervalle minimal entre deux prolongations (évite une écriture en base à chaque page). */
export const SESSION_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** Un jeton plus long est forcément faux : inutile de le hacher ni d'interroger la base. */
const MAX_TOKEN_LENGTH = 128;

export function isActiveUser(user: AccountUser | null): user is AccountUser {
  return user !== null && user.deletedAt === null && user.status === "active";
}

export type StartedSession = { readonly token: string; readonly sessionId: string; readonly expiresAt: Date };

export async function startSession(
  deps: AuthDeps,
  input: { userId: string; method: AuthMethod; device: string | null; ipHash: string | null },
): Promise<StartedSession> {
  const now = nowOf(deps);
  const user = await deps.store.findUser(input.userId);
  if (!isActiveUser(user)) {
    await recordAudit(deps.audit, {
      action: "security.login_refused",
      actorType: "system",
      targetType: "user",
      targetId: input.userId,
      ipHash: input.ipHash,
      metadata: { method: input.method, reason: "inactive_account" },
    });
    throw new AuthError(
      "inactive_account",
      "Ce compte n'est pas accessible pour le moment. Contactez le service client.",
    );
  }

  const token = deps.crypto.randomToken();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  const session = await deps.store.createSession({
    now,
    tokenHash: deps.crypto.tokenHash(token),
    userId: user.id,
    method: input.method,
    device: input.device,
    ipHash: input.ipHash,
    expiresAt,
  });
  await recordAudit(deps.audit, {
    action: "auth.login",
    actorType: "user",
    actorId: user.id,
    targetType: "session",
    targetId: session.id,
    ipHash: input.ipHash,
    metadata: { method: input.method },
  });
  return { token, sessionId: session.id, expiresAt };
}

export type ValidSession = {
  readonly sessionId: string;
  readonly userId: string;
  readonly user: AccountUser;
  readonly expiresAt: Date;
};

/** Jeton du cookie → session valide, ou null (absente, expirée, compte inactif). */
export async function validateSession(deps: AuthDeps, token: string | null | undefined): Promise<ValidSession | null> {
  if (!token || token.length > MAX_TOKEN_LENGTH) return null;
  const now = nowOf(deps);
  const found = await deps.store.findSessionByTokenHash(deps.crypto.tokenHash(token));
  if (!found) return null;

  const { session, user } = found;
  if (session.expiresAt.getTime() <= now.getTime()) {
    await deps.store.deleteSession(session.id);
    return null;
  }
  if (!isActiveUser(user)) return null;

  let expiresAt = session.expiresAt;
  if (now.getTime() - session.lastSeenAt.getTime() >= SESSION_REFRESH_INTERVAL_MS) {
    expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    await deps.store.extendSession(session.id, now, expiresAt);
  }
  return { sessionId: session.id, userId: session.userId, user, expiresAt };
}

/** Déconnexion de cet appareil. */
export async function endSession(deps: AuthDeps, session: Pick<ValidSession, "sessionId" | "userId">): Promise<void> {
  await deps.store.deleteSession(session.sessionId);
  await recordAudit(deps.audit, {
    action: "auth.logout",
    actorType: "user",
    actorId: session.userId,
    targetType: "session",
    targetId: session.sessionId,
  });
}

/** Déconnexion à distance (« Mes appareils ») : seulement une session du même compte. */
export async function revokeSession(
  deps: AuthDeps,
  input: { userId: string; sessionId: string },
): Promise<boolean> {
  const deleted = await deps.store.deleteUserSession(input.userId, input.sessionId);
  if (deleted) {
    await recordAudit(deps.audit, {
      action: "auth.session_revoked",
      actorType: "user",
      actorId: input.userId,
      targetType: "session",
      targetId: input.sessionId,
    });
  }
  return deleted;
}

export type DeviceView = {
  readonly id: string;
  readonly device: string;
  readonly method: string | null;
  readonly lastSeenAt: Date;
  readonly createdAt: Date;
  readonly current: boolean;
};

/** Sessions actives d'un compte, la session courante en premier. */
export async function listDevices(deps: AuthDeps, current: Pick<ValidSession, "sessionId" | "userId">): Promise<DeviceView[]> {
  const sessions: SessionRecord[] = await deps.store.listSessions(current.userId, nowOf(deps));
  return sessions
    .map((s) => ({
      id: s.id,
      device: s.device ?? "Appareil inconnu",
      method: s.method,
      lastSeenAt: s.lastSeenAt,
      createdAt: s.createdAt,
      current: s.id === current.sessionId,
    }))
    .sort((a, b) => Number(b.current) - Number(a.current) || b.lastSeenAt.getTime() - a.lastSeenAt.getTime());
}
