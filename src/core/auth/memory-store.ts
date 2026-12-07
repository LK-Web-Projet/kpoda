/**
 * Stockage en mémoire de l'authentification : tests, et vérification du comportement attendu
 * du stockage PostgreSQL (src/lib/stores/auth.ts), qu'il doit reproduire à l'identique.
 */
import {
  type AccountUser,
  type AuthIdentityRecord,
  type AuthStore,
  type AuthTokenRecord,
  DuplicateAccountError,
  type NewUser,
  type SessionRecord,
} from "./types";

type MemoryUser = AccountUser & {
  emailHash: string | null;
  email: string | null;
  emailVerifiedAt: Date | null;
  phoneHash: string | null;
  phone: string | null;
  phoneVerifiedAt: Date | null;
  signupChannel: string;
};

export type MemoryAuthStore = AuthStore & {
  readonly users: Map<string, MemoryUser>;
  readonly tokens: Map<string, AuthTokenRecord>;
  readonly sessions: Map<string, SessionRecord & { tokenHash: string; ipHash: string | null }>;
  readonly identities: AuthIdentityRecord[];
};

export function createMemoryAuthStore(): MemoryAuthStore {
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}_${++seq}`;
  const users = new Map<string, MemoryUser>();
  const tokens = new Map<string, AuthTokenRecord>();
  const sessions = new Map<string, SessionRecord & { tokenHash: string; ipHash: string | null }>();
  const identities: AuthIdentityRecord[] = [];

  const update = (id: string, patch: Partial<AuthTokenRecord>) => {
    const token = tokens.get(id);
    if (token) tokens.set(id, { ...token, ...patch });
  };
  const publicUser = (u: MemoryUser): AccountUser => ({
    id: u.id,
    status: u.status,
    displayName: u.displayName,
    deletedAt: u.deletedAt,
  });

  return {
    users,
    tokens,
    sessions,
    identities,

    async createToken(data) {
      const record: AuthTokenRecord = {
        id: nextId("tok"),
        kind: data.kind,
        channel: data.channel,
        targetHash: data.targetHash ?? null,
        target: data.target ?? null,
        codeHash: data.codeHash,
        browserHash: data.browserHash ?? null,
        device: data.device ?? null,
        userId: data.userId ?? null,
        confirmedAt: null,
        attempts: 0,
        expiresAt: data.expiresAt,
        usedAt: null,
      };
      tokens.set(record.id, record);
      return record;
    },
    async findToken(id) {
      return tokens.get(id) ?? null;
    },
    async findOpenWaLoginByCode(codeHash, now) {
      for (const t of tokens.values()) {
        if (
          t.kind === "wa_login" &&
          t.codeHash === codeHash &&
          t.usedAt === null &&
          t.targetHash === null &&
          t.expiresAt.getTime() > now.getTime()
        ) {
          return t;
        }
      }
      return null;
    },
    async findWaLoginByBrowser(browserHash) {
      for (const t of tokens.values()) if (t.kind === "wa_login" && t.browserHash === browserHash) return t;
      return null;
    },
    async recordFailedAttempt(id) {
      const token = tokens.get(id);
      if (!token) return Number.POSITIVE_INFINITY;
      update(id, { attempts: token.attempts + 1 });
      return token.attempts + 1;
    },
    async consumeToken(id, now) {
      const token = tokens.get(id);
      if (!token || token.usedAt !== null) return false;
      update(id, { usedAt: now });
      return true;
    },
    async revokeOpenTokens(kind, targetHash, now) {
      for (const t of tokens.values()) {
        if (t.kind === kind && t.targetHash === targetHash && t.usedAt === null) update(t.id, { usedAt: now });
      }
    },
    async attachWaSender(id, sender, now) {
      const t = tokens.get(id);
      if (!t || t.kind !== "wa_login" || t.usedAt !== null || t.targetHash !== null || t.expiresAt <= now) return false;
      update(id, { targetHash: sender.targetHash, target: sender.target });
      return true;
    },
    async confirmWaLogin(id, userId, now) {
      const t = tokens.get(id);
      if (!t || t.usedAt !== null || t.confirmedAt !== null || t.expiresAt <= now) return false;
      update(id, { userId, confirmedAt: now });
      return true;
    },
    async findOpenPhoneVerifyByCode(codeHash, now) {
      for (const t of tokens.values()) {
        if (
          t.kind === "phone_verify" &&
          t.codeHash === codeHash &&
          t.usedAt === null &&
          t.targetHash === null &&
          t.expiresAt.getTime() > now.getTime()
        ) {
          return t;
        }
      }
      return null;
    },
    async findLatestPhoneVerify(userId) {
      let latest: AuthTokenRecord | null = null;
      for (const t of tokens.values()) if (t.kind === "phone_verify" && t.userId === userId) latest = t;
      return latest;
    },
    async attachPhoneVerifySender(id, sender, now) {
      const t = tokens.get(id);
      if (!t || t.kind !== "phone_verify" || t.usedAt !== null || t.targetHash !== null || t.expiresAt <= now) return false;
      update(id, { targetHash: sender.targetHash, target: sender.target });
      return true;
    },

    async findUser(userId) {
      const u = users.get(userId);
      return u ? publicUser(u) : null;
    },
    async findUserIdByIdentity(method, subjectHash) {
      return identities.find((i) => i.method === method && i.subjectHash === subjectHash)?.userId ?? null;
    },
    async findUserIdByEmailHash(emailHash) {
      for (const u of users.values()) if (u.emailHash === emailHash) return u.id;
      return null;
    },
    async findUserIdByPhoneHash(phoneHash) {
      for (const u of users.values()) if (u.phoneHash === phoneHash) return u.id;
      return null;
    },
    async createUser(data: NewUser) {
      for (const u of users.values()) {
        if ((data.email && u.emailHash === data.email.hash) || (data.phone && u.phoneHash === data.phone.hash)) {
          throw new DuplicateAccountError("Compte déjà existant");
        }
      }
      const id = nextId("usr");
      users.set(id, {
        id,
        status: "active",
        displayName: data.displayName ?? null,
        deletedAt: null,
        signupChannel: data.signupChannel,
        email: data.email?.value ?? null,
        emailHash: data.email?.hash ?? null,
        emailVerifiedAt: data.email?.verifiedAt ?? null,
        phone: data.phone?.value ?? null,
        phoneHash: data.phone?.hash ?? null,
        phoneVerifiedAt: data.phone?.verifiedAt ?? null,
      });
      return id;
    },
    async markEmailVerified(userId, now) {
      const u = users.get(userId);
      if (u && !u.emailVerifiedAt) users.set(userId, { ...u, emailVerifiedAt: now });
    },
    async markPhoneVerified(userId, now) {
      const u = users.get(userId);
      if (u && !u.phoneVerifiedAt) users.set(userId, { ...u, phoneVerifiedAt: now });
    },
    async setVerifiedEmail(userId, email, now) {
      for (const u of users.values()) {
        if (u.id !== userId && u.emailHash === email.hash) throw new DuplicateAccountError("Adresse déjà rattachée");
      }
      const u = users.get(userId);
      if (u) users.set(userId, { ...u, email: email.value, emailHash: email.hash, emailVerifiedAt: now });
      // L'ancienne adresse ne permet plus de se connecter à ce compte (Google, lui, reste).
      for (let i = identities.length - 1; i >= 0; i--) {
        const identity = identities[i];
        if (identity && identity.userId === userId && identity.method === "email" && identity.subjectHash !== email.hash) {
          identities.splice(i, 1);
        }
      }
    },
    async setVerifiedPhone(userId, phone, now) {
      for (const u of users.values()) {
        if (u.id !== userId && u.phoneHash === phone.hash) throw new DuplicateAccountError("Numéro déjà rattaché");
      }
      const u = users.get(userId);
      if (u) users.set(userId, { ...u, phone: phone.value, phoneHash: phone.hash, phoneVerifiedAt: now });
      // L'ancien numéro ne permet plus de se connecter à ce compte.
      for (let i = identities.length - 1; i >= 0; i--) {
        const identity = identities[i];
        if (identity && identity.userId === userId && identity.method === "whatsapp" && identity.subjectHash !== phone.hash) {
          identities.splice(i, 1);
        }
      }
    },
    async upsertIdentity(userId, method, subjectHash, now) {
      const existing = identities.find((i) => i.method === method && i.subjectHash === subjectHash);
      if (existing) {
        if (existing.userId !== userId) throw new DuplicateAccountError("Identité rattachée à un autre compte");
        existing.lastUsedAt = now;
      } else {
        identities.push({ userId, method, subjectHash, lastUsedAt: now });
      }
    },

    async createSession(data) {
      const now = data.now;
      const record = {
        id: nextId("ses"),
        userId: data.userId,
        method: data.method,
        device: data.device,
        ipHash: data.ipHash,
        tokenHash: data.tokenHash,
        lastSeenAt: now,
        createdAt: now,
        expiresAt: data.expiresAt,
      };
      sessions.set(record.id, record);
      return record;
    },
    async findSessionByTokenHash(tokenHash) {
      for (const s of sessions.values()) {
        if (s.tokenHash === tokenHash) {
          const u = users.get(s.userId);
          return u ? { session: s, user: publicUser(u) } : null;
        }
      }
      return null;
    },
    async extendSession(id, lastSeenAt, expiresAt) {
      const s = sessions.get(id);
      if (s) sessions.set(id, { ...s, lastSeenAt, expiresAt });
    },
    async deleteSession(id) {
      sessions.delete(id);
    },
    async deleteUserSession(userId, sessionId) {
      const s = sessions.get(sessionId);
      if (!s || s.userId !== userId) return false;
      sessions.delete(sessionId);
      return true;
    },
    async listSessions(userId, now) {
      return [...sessions.values()].filter((s) => s.userId === userId && s.expiresAt.getTime() > now.getTime());
    },
  };
}
